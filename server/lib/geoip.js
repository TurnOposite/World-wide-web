/**
 * Which country an address is in — looked up on the tower, never sent anywhere (Ortis, 2026-12-15: « a log of
 * who's listening from where, to start getting stats in peak hours »).
 *
 * The table is DB-IP's free « IP to Country Lite » (CC BY 4.0: the page that shows the results links to db-ip.com),
 * a monthly CSV of `first,last,country` ranges. The tower fetches it itself — no account, no key, no dependency —
 * keeps only the IPv4 rows in a small file beside its cache, and looks addresses up by binary search. IPv4 is
 * enough: the tower's name (129-151-227-129.sslip.io) only resolves to an IPv4 address, so every listener reaches
 * it over IPv4. An address the table does not have, or a private one, has no country (null), never a guess.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export const DBIP_URL = (ym) => `https://download.db-ip.com/free/dbip-country-lite-${ym}.csv.gz`;
export const ATTRIBUTION = Object.freeze({ text: 'IP Geolocation by DB-IP', url: 'https://db-ip.com' });

/** « 1.2.3.4 » (or « ::ffff:1.2.3.4 ») → 16909060; anything else → null. */
export function ipv4ToInt(ip) {
  const s = String(ip ?? '').trim().replace(/^::ffff:/i, '');
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

/** Loopback, private, link-local, CGNAT: never in a country table, and never a listener's own country. */
export function isPrivateV4(n) {
  if (n === null) return true;
  const a = n >>> 24;
  const b = (n >>> 16) & 255;
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/**
 * The IPv4 rows of a DB-IP country CSV, as sorted arrays. Rows of another shape (IPv6, a header, a blank line)
 * are skipped; « ZZ » (unknown) is kept out, so it reads as no country.
 */
export function parseCountryCsv(text) {
  const starts = [];
  const ends = [];
  const codes = [];
  for (const line of String(text).split('\n')) {
    const [a, b, c] = line.trim().split(',');
    if (!c || !a.includes('.')) continue;
    const s = ipv4ToInt(a);
    const e = ipv4ToInt(b);
    const cc = c.replace(/"/g, '').trim().toUpperCase();
    if (s === null || e === null || !/^[A-Z]{2}$/.test(cc) || cc === 'ZZ') continue;
    starts.push(s);
    ends.push(e);
    codes.push(cc);
  }
  // The file comes sorted; sort anyway, the lookup depends on it.
  const order = starts.map((_, i) => i).sort((i, j) => starts[i] - starts[j]);
  return {
    starts: Uint32Array.from(order, (i) => starts[i]),
    ends: Uint32Array.from(order, (i) => ends[i]),
    codes: order.map((i) => codes[i]),
  };
}

export function lookupIn(table, ip) {
  const n = ipv4ToInt(ip);
  if (!table || n === null || isPrivateV4(n)) return null;
  const { starts, ends, codes } = table;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= n) lo = mid + 1; else hi = mid - 1;
  }
  return hi >= 0 && n <= ends[hi] ? codes[hi] : null;
}

/** « 2026-12 », and the month before it: the month's file appears on its first days, so the previous one is the fallback. */
export function monthsToTry(now = Date.now()) {
  const d = new Date(now);
  const ym = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
  const prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return [ym(d.getUTCFullYear(), d.getUTCMonth()), ym(prev.getUTCFullYear(), prev.getUTCMonth())];
}

let regionNames = null;
/** « FR » → « France »; null → « Unknown ». */
export function countryName(code) {
  if (!code) return 'Unknown';
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(code) || code;
  } catch { return code; }
}

export class GeoIP {
  /**
   * @param {object} o
   * @param {string|null} o.file   where the IPv4 table is kept (null: memory only, for tests)
   * @param {Function} [o.fetchImpl]
   * @param {number} [o.maxAgeDays]  fetch a new month's table past this age
   */
  constructor({ file = null, fetchImpl = globalThis.fetch, maxAgeDays = 35, now = Date.now, log = console } = {}) {
    this.file = file;
    this.fetchImpl = fetchImpl;
    this.maxAgeMs = maxAgeDays * 86400_000;
    this.now = now;
    this.log = log;
    this.table = null;
    this.month = null;
    this._busy = null;
  }

  get ready() { return Boolean(this.table?.starts.length); }

  /** Country code (« FR ») for an address, or null. */
  country(ip) { return lookupIn(this.table, ip); }

  useCsv(text, month = null) {
    this.table = parseCountryCsv(text);
    this.month = month;
    return this.table.starts.length;
  }

  /**
   * Read the kept table; with `download`, fetch a newer one if it is missing or old (only a running tower does:
   * a test that imports the server reads what is there and goes no further). Never throws: no table, no countries.
   */
  ensure({ download = true } = {}) {
    // One at a time; a download asked for while a read runs comes after it.
    if (this._busy) return download ? this._busy.then(() => this.ensure({ download })) : this._busy;
    this._busy = this._ensure(download).catch((err) => { this.log.warn?.(`[geoip] no country table: ${err.message}`); }).finally(() => { this._busy = null; });
    return this._busy;
  }

  async _ensure(download) {
    let age = Infinity;
    if (this.file && fs.existsSync(this.file)) {
      age = this.now() - fs.statSync(this.file).mtimeMs;
      if (!this.ready) this.useCsv(await fsp.readFile(this.file, 'utf8'), 'kept');
    }
    if (!download || (age < this.maxAgeMs && this.ready)) return;
    for (const ym of monthsToTry(this.now())) {
      const res = await this.fetchImpl(DBIP_URL(ym));
      if (!res.ok) continue;
      const csv = zlib.gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8');
      const v4 = csv.split('\n').filter((l) => /^\d+\.\d+\.\d+\.\d+,/.test(l)).join('\n');
      const rows = this.useCsv(v4, ym);
      if (!rows) throw new Error(`the ${ym} table had no IPv4 rows`);
      if (this.file) {
        await fsp.mkdir(path.dirname(this.file), { recursive: true });
        await fsp.writeFile(`${this.file}.tmp`, v4);
        await fsp.rename(`${this.file}.tmp`, this.file);
      }
      this.log.log?.(`[geoip] country table ${ym}: ${rows.toLocaleString('en')} IPv4 ranges (${ATTRIBUTION.text})`);
      return;
    }
    if (!this.ready) throw new Error(`DB-IP answered no table for ${monthsToTry(this.now()).join(' or ')}`);
  }
}

export default GeoIP;
