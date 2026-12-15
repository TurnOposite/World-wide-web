/**
 * Downloads from the Crates (Ortis, 2026-12-15: « since I have the MP3 file playing on there already, can people
 * download it directly from there? »).
 *
 * The files are on the tower already, so a download is the file itself (`/api/track/:id/download`) or an album as
 * one zip of its tracks (`/api/album/download?ids=…`). What may be downloaded is decided in one place, the
 * `music.downloads.allow` list of collections/collection.json, and nothing is downloadable until it is on that list:
 * streaming an album on the radio and handing out copies of it are different things, so the list is for music that
 * may be shared — Ortis's own, and albums whose artists let them be passed around (a free or Creative Commons
 * release). Everything else keeps its « Find it on Bandcamp » link in the crate.
 *
 * A rule names an artist (all their tracks), or an artist and an album (that album), compared the way the Crates
 * group albums (case, accents and spacing ignored):
 *
 *   "downloads": { "allow": [ { "artist": "Zoneko" }, { "artist": "undersaken", "album": "By Thy Doors of Ash" } ] }
 *
 * The zip is « stored » (MP3s do not shrink) and written as it is sent, with every size and checksum known before the
 * first byte: Content-Length is exact and no unzip tool has to guess where a file ends.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import zlib from 'node:zlib';

/** The Crates' comparison (site/js/pages/rooms/crates.js fold): case, accents and runs of spaces ignored. */
export function fold(s) {
  return String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The allow list from the manifest's `music.downloads`, cleaned: rules without an artist are dropped. */
export function parseRules(music) {
  const allow = music?.downloads?.allow;
  if (!Array.isArray(allow)) return [];
  return allow
    .filter((r) => r && typeof r.artist === 'string' && r.artist.trim())
    .map((r) => ({ artist: r.artist.trim(), ...(typeof r.album === 'string' && r.album.trim() ? { album: r.album.trim() } : {}) }));
}

/** Whether one rule covers this track. */
export function ruleMatches(rule, track) {
  if (!rule || !track) return false;
  if (fold(rule.artist) !== fold(track.artist)) return false;
  return rule.album ? fold(rule.album) === fold(track.album) : true;
}

export function downloadable(rules, track) {
  return Array.isArray(rules) && rules.some((r) => ruleMatches(r, track));
}

/** A file name a disk will take: « Artist - Title.mp3 », with the characters Windows refuses taken out. */
export function fileNameFor(track, ext = 'mp3') {
  const clean = (s) => String(s ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  const base = clean(track.artist && track.title ? `${track.artist} - ${track.title}` : track.title || track.id) || 'track';
  return `${base.slice(0, 150)}.${ext}`;
}

// --- CRC-32 (zlib.crc32 where Node has it, Node 22.2+; a table otherwise) ------------------------------------------

let TABLE = null;
function crcTable() {
  TABLE ??= Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  return TABLE;
}
export function crc32(buf, prev = 0) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf, prev) >>> 0;
  const t = crcTable();
  let c = (prev ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A file's CRC-32, read once and remembered by path, size and modification time. */
const crcCache = new Map();
export async function fileCrc(abs) {
  const st = await fsp.stat(abs);
  const key = `${abs}\u0001${st.size}\u0001${st.mtimeMs}`;
  if (crcCache.has(key)) return { crc: crcCache.get(key), size: st.size };
  let crc = 0;
  for await (const chunk of fs.createReadStream(abs, { highWaterMark: 1 << 20 })) crc = crc32(chunk, crc);
  if (crcCache.size > 4000) crcCache.clear();
  crcCache.set(key, crc);
  return { crc, size: st.size };
}

// --- the zip --------------------------------------------------------------------------------------------------------

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Distinct names inside one zip: a second « Intro.mp3 » becomes « Intro (2).mp3 ». */
export function uniqueNames(names) {
  const seen = new Map();
  return names.map((n) => {
    const k = n.toLowerCase();
    const c = (seen.get(k) || 0) + 1;
    seen.set(k, c);
    return c === 1 ? n : n.replace(/(\.[^.]+)?$/, (ext) => ` (${c})${ext || ''}`);
  });
}

/**
 * The plan of a stored zip: each entry's headers, and the exact length of the whole.
 * @param {{name: string, crc: number, size: number}[]} files
 */
export function zipPlan(files, now = new Date()) {
  if (files.length > 0xfffe) throw new Error('too many files for one zip');
  const { time, date } = dosTime(now);
  let offset = 0;
  const entries = files.map((f) => {
    const name = Buffer.from(f.name, 'utf8');
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed: 2.0
    local.writeUInt16LE(0x0800, 6); // the name is UTF-8
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(f.crc >>> 0, 14);
    local.writeUInt32LE(f.size, 18);
    local.writeUInt32LE(f.size, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    const at = offset;
    offset += local.length + f.size;
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix, 2.0 (so the mode below is read)
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(f.crc >>> 0, 16);
    central.writeUInt32LE(f.size, 20);
    central.writeUInt32LE(f.size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((0o100644 << 16) >>> 0), 38); // a plain file, rw-r--r--
    central.writeUInt32LE(at, 42);
    name.copy(central, 46);
    return { ...f, local, central };
  });
  const cdStart = offset;
  const cdSize = entries.reduce((n, e) => n + e.central.length, 0);
  if (cdStart + cdSize > 0xfffffffe) throw new Error('too large for one zip (4 GB)');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(cdStart, 16);
  return { entries, end, length: cdStart + cdSize + end.length };
}

/**
 * Write the zip of `files` (`{abs, name}`) to a writable stream (an HTTP response). Sizes and checksums are worked out
 * first, so `onLength` can set Content-Length before anything is sent.
 */
export async function writeZip(out, files, { onLength = () => {}, now = new Date() } = {}) {
  const names = uniqueNames(files.map((f) => f.name));
  const sums = [];
  for (const f of files) sums.push(await fileCrc(f.abs));
  const plan = zipPlan(files.map((f, i) => ({ name: names[i], abs: f.abs, ...sums[i] })), now);
  onLength(plan.length);
  const write = (buf) => (out.write(buf) ? Promise.resolve() : new Promise((r) => out.once('drain', r)));
  for (const e of plan.entries) {
    if (out.destroyed) return;
    await write(e.local);
    if (e.size === 0) continue;
    // Exactly the bytes that were counted, even if the file grew since.
    for await (const chunk of fs.createReadStream(e.abs, { highWaterMark: 1 << 20, end: e.size - 1 })) {
      if (out.destroyed) return;
      await write(chunk);
    }
  }
  for (const e of plan.entries) await write(e.central);
  out.end(plan.end);
}
