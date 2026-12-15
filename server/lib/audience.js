/**
 * Who listens, from where, and when (Ortis, 2026-12-15: « establish a log of who's listening from where, to start
 * getting stats in peak hours »).
 *
 * The player already says, on each /api/station poll, whether it is playing and which browser it is (`device`, a
 * random id the site keeps) — the « someone tuned in » notification reads the same. Here a run of playing polls
 * from one device is a *session*: it opens on the first, and closes when no playing poll has come for `ttlMs`
 * (paused, closed, gone). A closed session is one line of `audience.jsonl`:
 *
 *   {"start":"2026-12-15T13:02:11.000Z","end":"…","minutes":12.4,"country":"FR","device":"iPhone","stream":"all","who":"3fa9c2e10b","own":false}
 *
 * What it does not keep: the address (looked up for its country when the session opens, then dropped), the
 * browser's id (only a salted hash, `who`, so the same listener coming back counts once), the user agent (only
 * the kind of device). `own` marks the station's own devices (the Booth was unlocked there): kept, left out of
 * the stats unless asked. Peak hours come from the sessions themselves — each one covers the minutes it lasted.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { deviceKind } from './notify.js';
import { countryName } from './geoip.js';

export { countryName };

const MIN = 60_000;
const DAY = 86400_000;

/** « An iPhone » → « iPhone »: the notification's words without the article. */
export const kindOf = (ua) => deviceKind(ua).replace(/^An? /, '');

export class Audience {
  /**
   * @param {object} o
   * @param {string|null} o.file       the log (null: memory only)
   * @param {object|null} o.geo        a GeoIP (country(ip)); null: no countries
   * @param {number} [o.ttlMs]         silence that ends a session (the listener count's TTL)
   * @param {string|null} [o.saltFile] the salt for `who`, made once
   */
  constructor({ file = null, geo = null, ttlMs = 45_000, saltFile = null, maxOpen = 5000, now = Date.now, log = console } = {}) {
    this.file = file;
    this.geo = geo;
    this.ttlMs = ttlMs;
    this.maxOpen = maxOpen;
    this.now = now;
    this.log = log;
    this.open = new Map(); // device -> session (Map order: least recently seen first)
    this.closed = []; // with no file: the sessions, in memory
    this.salt = this._salt(saltFile);
    this._warned = false;
  }

  _salt(file) {
    if (!file) return crypto.randomBytes(16).toString('hex');
    try { return fs.readFileSync(file, 'utf8').trim(); } catch { /* first run */ }
    const s = crypto.randomBytes(16).toString('hex');
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, s, { mode: 0o600 }); } catch (err) { this.log.warn?.(`[audience] salt not kept: ${err.message}`); }
    return s;
  }

  who(device) { return crypto.createHash('sha256').update(`${this.salt}:${device}`).digest('hex').slice(0, 10); }

  /** One poll. Only playing polls count; a device's first one opens its session. */
  seen({ device, ip = null, ua = '', playing = false, own = false, stream = null } = {}) {
    if (!playing || !device || typeof device !== 'string') return;
    const key = device.slice(0, 64);
    const t = this.now();
    this.sweep(t);
    const s = this.open.get(key);
    if (s) {
      this.open.delete(key); // re-insert: least recently seen first
      s.last = t;
      if (own) s.own = true;
      this.open.set(key, s);
      return;
    }
    this.open.set(key, {
      start: t, last: t, country: this.geo?.country(ip) ?? null, device: kindOf(ua),
      stream: stream ? String(stream).slice(0, 40) : null, who: this.who(key), own: Boolean(own),
    });
    while (this.open.size > this.maxOpen) this._close(this.open.keys().next().value);
  }

  /** Close what has gone quiet. Cheap: the Map is in last-seen order, so it stops at the first live one. */
  sweep(t = this.now()) {
    for (const [key, s] of this.open) {
      if (t - s.last <= this.ttlMs) break;
      this._close(key);
    }
  }

  /** Close everything (going off air): each ends where it was last heard. */
  flush() { for (const key of [...this.open.keys()]) this._close(key); }

  _close(key) {
    const s = this.open.get(key);
    this.open.delete(key);
    if (!s) return;
    const row = toRow(s);
    if (!this.file) { this.closed.push(row); return; }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, `${JSON.stringify(row)}\n`);
    } catch (err) {
      if (!this._warned) this.log.warn?.(`[audience] not written: ${err.message}`);
      this._warned = true;
    }
  }

  /** Every session, closed ones from the log and open ones as they stand, oldest first. */
  sessions() {
    let rows = this.closed;
    if (this.file) {
      try {
        rows = fs.readFileSync(this.file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      } catch { rows = []; }
    }
    return [...rows, ...[...this.open.values()].map((s) => ({ ...toRow(s), open: true }))];
  }

  /** How many are listening now, and from where. */
  live() {
    this.sweep();
    const by = new Map();
    let own = 0;
    for (const s of this.open.values()) {
      if (s.own) { own++; continue; }
      by.set(s.country, (by.get(s.country) || 0) + 1);
    }
    return { listening: [...by.values()].reduce((a, b) => a + b, 0), own, countries: [...by].sort((a, b) => b[1] - a[1]).map(([code, n]) => ({ code, name: countryName(code), n })) };
  }

  stats({ days = 7, includeOwn = false, timeZone = 'Europe/Paris' } = {}) {
    const now = this.now();
    this.sweep(now);
    const all = this.sessions();
    const first = all.length ? Date.parse(all[0].start) : now;
    const from = days === 'all' || !Number.isFinite(Number(days)) ? Math.min(first, now - DAY) : now - Number(days) * DAY;
    return { ...summarize(all, { from, to: now, timeZone, includeOwn }), live: this.live(), since: all.length ? all[0].start : null };
  }
}

function toRow(s) {
  return {
    start: new Date(s.start).toISOString(),
    end: new Date(s.last).toISOString(),
    minutes: Math.round((s.last - s.start) / 6000) / 10,
    country: s.country, device: s.device, stream: s.stream, who: s.who, own: s.own,
  };
}

/** The local hour, weekday and date of the hour that starts at `t` — cached, one Intl call per hour of data. */
function clockOf(timeZone) {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' });
  const cache = new Map();
  return (t) => {
    const h = Math.floor(t / 3600_000) * 3600_000; // every zone in use is whole hours off UTC at an hour's start, or half — close enough for a bar
    let v = cache.get(h);
    if (!v) {
      const p = Object.fromEntries(fmt.formatToParts(new Date(h)).map((x) => [x.type, x.value]));
      v = { hour: Number(p.hour), weekday: p.weekday, date: `${p.year}-${p.month}-${p.day}` };
      cache.set(h, v);
    }
    return v;
  };
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * The figures for [from, to): sessions that overlap it, clipped to it. Pure — the Booth's side and
 * `npm run audience` show what this returns.
 */
export function summarize(rows, { from, to, timeZone = 'Europe/Paris', includeOwn = false } = {}) {
  const clock = clockOf(timeZone);
  const span = Math.max(1, (to - from) / DAY);
  const tally = () => ({ sessions: 0, who: new Set(), minutes: 0 });
  const countries = new Map();
  const devices = new Map();
  const streams = new Map();
  const days = new Map();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, minutes: 0, sessions: 0, peak: 0 }));
  const weekdays = new Map(WEEKDAYS.map((d) => [d, 0]));
  const perMinute = new Map();
  const who = new Set();
  const lengths = [];
  let sessions = 0;
  let minutes = 0;
  let ownSessions = 0;
  const add = (map, key, s, m) => {
    let v = map.get(key);
    if (!v) map.set(key, (v = tally()));
    if (s.started) v.sessions++;
    v.who.add(s.who);
    v.minutes += m;
  };

  for (const r of rows) {
    const a = Date.parse(r.start);
    const b = Math.max(a, Date.parse(r.end));
    if (!Number.isFinite(a) || b < from || a >= to) continue;
    if (r.own && !includeOwn) { ownSessions++; continue; }
    const lo = Math.max(a, from);
    const hi = Math.min(b, to);
    const m = (hi - lo) / MIN;
    const started = a >= from;
    const s = { who: r.who, started };
    if (started) { sessions++; lengths.push((b - a) / MIN); hours[clock(a).hour].sessions++; }
    who.add(r.who);
    minutes += m;
    add(countries, r.country ?? null, s, m);
    add(devices, r.device || 'A device', s, m);
    add(streams, r.stream || 'all', s, m);
    // Minute by minute: where the hours' listening and the peaks come from. A poll comes every 10–15 s, so a
    // session that lasted under a minute still counts in the minute it started.
    const m0 = Math.floor(lo / MIN) * MIN;
    for (let t = m0; t < hi || t === m0; t += MIN) {
      perMinute.set(t, (perMinute.get(t) || 0) + 1);
    }
    const day = clock(a >= from ? a : lo).date;
    add(days, day, s, m);
  }

  let peak = { listeners: 0, at: null };
  for (const [t, n] of perMinute) {
    const c = clock(t);
    hours[c.hour].minutes += n;
    if (n > hours[c.hour].peak) hours[c.hour].peak = n;
    weekdays.set(c.weekday, (weekdays.get(c.weekday) || 0) + n);
    const d = days.get(c.date);
    if (d) d.peak = Math.max(d.peak || 0, n);
    if (n > peak.listeners) peak = { listeners: n, at: new Date(t).toISOString() };
  }
  lengths.sort((x, y) => x - y);
  const out = (map, name = (k) => k) => [...map].map(([k, v]) => ({ key: k, name: name(k), sessions: v.sessions, listeners: v.who.size, hours: Math.round(v.minutes / 0.6) / 100, ...(v.peak != null ? { peak: v.peak } : {}) }))
    .sort((x, y) => y.hours - x.hours || y.sessions - x.sessions);
  const busiest = [...hours].sort((x, y) => y.minutes - x.minutes)[0];

  return {
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    timeZone,
    totals: {
      sessions, listeners: who.size, hours: Math.round(minutes / 0.6) / 100,
      medianMinutes: lengths.length ? Math.round(lengths[Math.floor(lengths.length / 2)] * 10) / 10 : 0,
      ownSessions,
    },
    peak,
    busiestHour: busiest && busiest.minutes ? busiest.hour : null,
    // Average listeners in each hour of the day over the period (minutes listened ÷ 60 ÷ days), and the most at once.
    hours: hours.map((h) => ({ hour: h.hour, average: Math.round((h.minutes / 60 / span) * 100) / 100, peak: h.peak, sessions: h.sessions })),
    weekdays: WEEKDAYS.map((d) => ({ day: d, hours: Math.round((weekdays.get(d) || 0) / 6) / 10 })),
    countries: out(countries, countryName).map((c) => ({ ...c, code: c.key })),
    devices: out(devices),
    streams: out(streams, (k) => (k === 'all' ? 'Everything' : `${k[0].toUpperCase()}${k.slice(1)}`)),
    days: out(days).sort((x, y) => x.key.localeCompare(y.key)).map((d) => ({ date: d.key, sessions: d.sessions, listeners: d.listeners, hours: d.hours, peak: d.peak || 0 })),
  };
}

/** The log as CSV, for a spreadsheet. */
export function toCsv(rows) {
  const cols = ['start', 'end', 'minutes', 'country', 'device', 'stream', 'who', 'own'];
  const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return `${cols.join(',')}\n${rows.map((r) => cols.map((c) => esc(r[c])).join(',')).join('\n')}\n`;
}

export default Audience;
