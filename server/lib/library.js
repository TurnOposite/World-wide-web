/**
 * Library scanning.
 *
 * Walks the music directory, reads duration + tags for every audio file, and
 * caches the result to disk. The cache is keyed on (path, size, mtime) so a
 * rescan on a Raspberry Pi only pays the metadata cost for files that actually
 * changed — important when the library is thousands of files on a USB drive.
 */
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import config from '../config.js';
import { classify, GENRE_BY_SLUG } from './genre.js';
import { dedupeTracks } from './dedupe.js';

/** relPath → playlist folder names, from `<musicDir>/playlists.json` (library/bot.mjs). */
export async function readMembership(musicDir) {
  try {
    const doc = JSON.parse(await fs.readFile(path.join(musicDir, 'playlists.json'), 'utf8'));
    const out = new Map();
    for (const [rel, crates] of Object.entries(doc.files || {})) {
      if (Array.isArray(crates)) out.set(rel.replaceAll('\\', '/'), crates.map(String));
    }
    return out;
  } catch {
    return new Map();
  }
}

/**
 * Ortis's labels, from his sheet (scripts/labels-from-sheet.mjs writes server/data/labels.json): { tracks: { id: slug } }.
 * Kept in the code, not the music folder, so a push carries it to the tower; a missing or broken file is no labels.
 */
export async function readLabels(file = new URL('../data/labels.json', import.meta.url)) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')).tracks || {}; } catch { return {}; }
}

/** A track his sheet labels takes that label, slug, name and hue; a slug the tower does not know is ignored. */
export function applyLabels(tracks, labels = {}) {
  let n = 0;
  for (const t of tracks) {
    const g = GENRE_BY_SLUG.get(labels[t.id]);
    if (!g) continue;
    t.genreSlug = g.slug; t.genreLabel = g.label; t.genreAccent = g.accent;
    n++;
  }
  return n;
}

/**
 * The tempo of each song (BACKLOG W2), measured on the laptop by library/tempo.mjs into server/data/tempo.json:
 * { tracks: { id: bpm } }. In the code like labels.json, so a push carries it; a missing or broken file is no tempo.
 */
export async function readTempo(file = config.tempoFile || new URL('../data/tempo.json', import.meta.url)) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')).tracks || {}; } catch { return {}; }
}

/**
 * The labels whose music is never slow, and the tempo under which the measure has heard it at half speed. The
 * measure (library/tempo.mjs) finds the kick every other beat in drum and bass and breakcore: on 2026-12-07 their
 * median came out at 85 and 100, where the music runs at 160–180 and up. Doubled under 110, they read 160–220 —
 * what they are. Every other label keeps the measure as it is (docs/DECISIONS.md, 2026-12-07, the repertoire).
 */
export const DOUBLE_UNDER = Object.freeze({ 'dnb-jungle': 110, breakcore: 110 });

/** A measured tempo as the station states it: doubled for a fast label heard at half speed. Pure. */
export function statedBpm(bpm, genreSlug) {
  const under = DOUBLE_UNDER[genreSlug];
  return under && bpm < under ? Math.round(bpm * 20) / 10 : bpm;
}

/** A track the file measured carries `bpm`; one it did not (a long mix, a drone, a file added since) carries none. */
export function applyTempo(tracks, tempo = {}) {
  let n = 0;
  for (const t of tracks) {
    const bpm = tempo[t.id];
    if (Number.isFinite(bpm) && bpm > 0) { t.bpm = statedBpm(bpm, t.genreSlug); n++; } else delete t.bpm;
  }
  return n;
}

/** Stable, filesystem-independent id for a track. */
export function trackId(relPath) {
  return crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 12);
}

/** Recursively collect audio file paths under `dir`. */
export async function walk(dir, exts = config.audioExtensions, acc = []) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    // `_inbox/`, `_web/`, `_to_delete/`… are working folders: files waiting
    // to be sorted, transcodes made for another host, things on their way
    // out. None of them is the programme. (library/README.md, 2026-10-07.)
    if (entry.isDirectory() && entry.name.startsWith('_')) continue;
    if (entry.isDirectory()) {
      await walk(full, exts, acc);
    } else if (entry.isFile() && exts.includes(path.extname(entry.name).toLowerCase())) {
      acc.push(full);
    }
  }
  return acc;
}

function titleFromFilename(file) {
  return path
    .basename(file, path.extname(file))
    .replace(/^\d+[\s._-]+/, '')
    .replace(/[_]+/g, ' ')
    .trim();
}

async function readCache(cacheFile) {
  try {
    const raw = await fs.readFile(cacheFile, 'utf8');
    const parsed = JSON.parse(raw);
    const byKey = new Map();
    for (const t of parsed.tracks || []) byKey.set(`${t.relPath}:${t.size}:${t.mtimeMs}`, t);
    return byKey;
  } catch {
    return new Map();
  }
}

async function writeCache(cacheFile, tracks) {
  await fs.mkdir(path.dirname(cacheFile), { recursive: true });
  const tmp = `${cacheFile}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ version: 1, scannedAt: Date.now(), tracks }, null, 0));
  await fs.rename(tmp, cacheFile);
}

/**
 * Scan the music directory into a track list.
 *
 * The returned `tracks` are deduplicated: the library is assembled by hand
 * from several overlapping folders, and a duplicate would otherwise play
 * twice per cycle. `duplicates` reports what was dropped and why, so
 * `npm run scan` can show it rather than silently losing files.
 *
 * @returns {Promise<{tracks: Array, skipped: Array, duplicates: Array, totalSeconds: number, musicDir: string}>}
 */
export async function scanLibrary({
  musicDir = config.musicDir,
  cacheFile = config.cacheFile,
  useCache = true,
  dedupe = true,
  onProgress = null,
} = {}) {
  const files = (await walk(musicDir)).sort();
  const cache = useCache ? await readCache(cacheFile) : new Map();

  // music-metadata is ESM-only and heavy; import it lazily so unit tests that
  // never touch real audio stay fast.
  let parseFile = null;

  const tracks = [];
  const skipped = [];
  let done = 0;

  for (const file of files) {
    const relPath = path.relative(musicDir, file).split(path.sep).join('/');
    let stat;
    try {
      stat = await fs.stat(file);
    } catch {
      skipped.push({ relPath, reason: 'unreadable' });
      continue;
    }

    const key = `${relPath}:${stat.size}:${stat.mtimeMs}`;
    const cached = cache.get(key);
    if (cached) {
      tracks.push(cached);
      done++;
      onProgress?.(done, files.length, relPath, true);
      continue;
    }

    if (!parseFile) ({ parseFile } = await import('music-metadata'));

    try {
      const meta = await parseFile(file, { duration: true });
      const duration = Number(meta.format?.duration || 0);
      if (!Number.isFinite(duration) || duration <= 0.5) {
        skipped.push({ relPath, reason: 'no usable duration' });
        continue;
      }
      tracks.push({
        id: trackId(relPath),
        relPath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        duration: Math.round(duration * 1000) / 1000,
        title: (meta.common?.title || titleFromFilename(file)).trim(),
        artist: (meta.common?.artist || meta.common?.albumartist || 'Unknown artist').trim(),
        album: (meta.common?.album || '').trim(),
        year: meta.common?.year || null,
        genre: (meta.common?.genre || [])[0] || null,
        hasArt: Boolean(meta.common?.picture?.length),
        codec: meta.format?.codec || null,
        bitrate: meta.format?.bitrate ? Math.round(meta.format.bitrate) : null,
      });
    } catch (err) {
      skipped.push({ relPath, reason: err.message });
    }
    done++;
    onProgress?.(done, files.length, relPath, false);
  }

  // Classify after the metadata pass, and re-classify anything restored from
  // a cache written before genres existed — the rules in genre.js change more
  // often than the audio does, so the cache must never pin an old verdict.
  for (const track of tracks) {
    const verdict = classify(track);
    track.genreSlug = verdict.slug;
    track.genreLabel = verdict.label;
    // The hue the visualiser keys its palette off. Carried on the track (and
    // so through publicTrack to the API) rather than looked up client-side,
    // because that would mean a second copy of the GENRES table living in
    // the site — and a copy that silently drifts the first time someone adds a
    // bucket here. `server/lib/genre.js` stays the single source of truth.
    track.genreAccent = verdict.accent;
  }
  // His own labels win over the rules (BACKLOG W1, 2026-11-22): his sheet, track by track.
  applyLabels(tracks, await readLabels());
  // And the tempo, for the slider's bands (channels.js TEMPO_BANDS). After the cache: a re-measure needs no re-read.
  applyTempo(tracks, await readTempo());

  tracks.sort((a, b) => a.relPath.localeCompare(b.relPath));
  // Cache the full scan, duplicates included: the cache exists to avoid
  // re-reading tags off a slow USB drive, and a file that is a duplicate
  // today may be the survivor tomorrow if its twin is deleted.
  if (useCache) await writeCache(cacheFile, tracks);

  // Playlist membership from the library bot (library/bot.mjs): a song in
  // three playlists is one file in its first playlist's folder, and
  // playlists.json lists the other two. Read-only; a missing or broken file
  // just means every track belongs to its folder alone. Applied after the
  // cache write so a membership change never needs a re-read of the tags.
  const membership = await readMembership(musicDir);
  for (const track of tracks) {
    const crates = membership.get(track.relPath);
    if (crates?.length) track.crates = crates;
    else delete track.crates;
  }

  const { unique, duplicates } = dedupe ? dedupeTracks(tracks) : { unique: tracks, duplicates: [] };

  return {
    tracks: unique,
    skipped,
    duplicates,
    musicDir,
    totalSeconds: unique.reduce((s, t) => s + t.duration, 0),
  };
}

/**
 * Resolve a track id back to an absolute path, refusing anything that escapes
 * the music directory. This is the only place user input becomes a filesystem
 * path, so the containment check lives here and nowhere else.
 */
export function resolveTrackPath(track, musicDir = config.musicDir) {
  const abs = path.resolve(musicDir, track.relPath);
  const root = path.resolve(musicDir);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error(`path escapes music directory: ${track.relPath}`);
  }
  if (!fssync.existsSync(abs)) throw new Error(`missing file: ${track.relPath}`);
  return abs;
}

export default { scanLibrary, walk, trackId, resolveTrackPath };
