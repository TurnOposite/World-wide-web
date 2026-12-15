// Who listens, from where and when (server/lib/audience.js, server/lib/geoip.js; Ortis, 2026-12-15).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { GeoIP, ipv4ToInt, isPrivateV4, lookupIn, monthsToTry, parseCountryCsv, countryName, DBIP_URL } from '../server/lib/geoip.js';
import { Audience, summarize, toCsv, kindOf } from '../server/lib/audience.js';
import { listenSummary, ListenAlert } from '../server/lib/notify.js';

const CSV = [
  '1.0.0.0,1.0.0.255,AU',
  '8.8.8.0,8.8.8.255,US',
  '2.0.0.0,2.15.255.255,FR',
  '41.94.0.0,41.94.255.255,MZ',
  '5.5.5.0,5.5.5.255,ZZ',
  '2001:200::,2001:200:ffff:ffff:ffff:ffff:ffff:ffff,JP',
  '',
].join('\n');

test('geoip: an IPv4 address → its country; IPv6 rows, « ZZ » and private addresses give none', () => {
  assert.equal(ipv4ToInt('1.2.3.4'), 16909060);
  assert.equal(ipv4ToInt('::ffff:8.8.8.8'), ipv4ToInt('8.8.8.8'));
  assert.equal(ipv4ToInt('256.1.1.1'), null);
  assert.equal(ipv4ToInt('2001:db8::1'), null);
  for (const p of ['10.1.2.3', '127.0.0.1', '192.168.1.20', '172.20.0.1', '100.64.0.1']) assert.ok(isPrivateV4(ipv4ToInt(p)), p);
  const t = parseCountryCsv(CSV);
  assert.equal(t.starts.length, 4, 'four IPv4 rows; the IPv6 row and « ZZ » left out');
  assert.equal(lookupIn(t, '2.7.1.1'), 'FR');
  assert.equal(lookupIn(t, '::ffff:41.94.3.3'), 'MZ');
  assert.equal(lookupIn(t, '8.8.8.8'), 'US');
  assert.equal(lookupIn(t, '8.8.9.1'), null, 'between two ranges: no country');
  assert.equal(lookupIn(t, '5.5.5.5'), null, '« ZZ » is unknown');
  assert.equal(lookupIn(t, '192.168.1.1'), null);
  assert.equal(lookupIn(null, '8.8.8.8'), null);
  assert.equal(countryName('FR'), 'France');
  assert.equal(countryName('MZ'), 'Mozambique');
  assert.equal(countryName(null), 'Unknown');
});

test('geoip: the tower fetches the month\'s table (or the month before), keeps the IPv4 rows, and reads them back', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rt-geo-'));
  const file = path.join(dir, 'geo.csv');
  const now = Date.parse('2026-12-02T10:00:00Z');
  assert.deepEqual(monthsToTry(now), ['2026-12', '2026-11']);
  assert.deepEqual(monthsToTry(Date.parse('2026-01-03T00:00:00Z')), ['2026-01', '2025-12']);
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (url === DBIP_URL('2026-12')) return { ok: false, status: 404 };
    const gz = zlib.gzipSync(Buffer.from(CSV));
    return { ok: true, arrayBuffer: async () => gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.length) };
  };
  const quiet = { log() {}, warn() {} };
  const g = new GeoIP({ file, fetchImpl, now: () => now, log: quiet });
  await g.ensure({ download: false });
  assert.equal(g.ready, false, 'nothing kept yet, and no download asked: no table');
  assert.equal(asked.length, 0);
  await g.ensure();
  assert.deepEqual(asked, [DBIP_URL('2026-12'), DBIP_URL('2026-11')]);
  assert.equal(g.month, '2026-11');
  assert.equal(g.country('2.3.4.5'), 'FR');
  assert.ok(!fs.readFileSync(file, 'utf8').includes(':'), 'only IPv4 rows are kept');
  // A second tower on the same file reads it and fetches nothing: it is fresh.
  const g2 = new GeoIP({ file, fetchImpl, now: () => now, log: quiet });
  await g2.ensure();
  assert.equal(asked.length, 2);
  assert.equal(g2.country('41.94.0.9'), 'MZ');
  // No table anywhere: no countries, and no throw.
  const g3 = new GeoIP({ file: null, fetchImpl: async () => ({ ok: false }), now: () => now, log: quiet });
  await g3.ensure();
  assert.equal(g3.country('8.8.8.8'), null);
});

test('audience: a run of playing polls is one session; it closes after the silence, with its country, device and stream — never the address', () => {
  let t = Date.parse('2026-12-15T19:00:00Z');
  const geo = { country: (ip) => ({ '2.1.1.1': 'FR', '41.94.1.1': 'MZ' })[ip] ?? null };
  const a = new Audience({ geo, ttlMs: 45_000, now: () => t });
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  a.seen({ device: 'dev-1', ip: '2.1.1.1', ua: iphone, playing: true, stream: 'chill' });
  a.seen({ device: 'dev-2', ip: '41.94.1.1', ua: 'Mozilla/5.0 (Windows NT 10.0)', playing: false });
  assert.equal(a.open.size, 1, 'a poll that is not playing opens nothing');
  for (let i = 0; i < 40; i++) { t += 15_000; a.seen({ device: 'dev-1', ip: '9.9.9.9', ua: iphone, playing: true }); }
  assert.equal(a.live().listening, 1);
  assert.deepEqual(a.live().countries, [{ code: 'FR', name: 'France', n: 1 }]);
  t += 60_000;
  a.sweep();
  assert.equal(a.open.size, 0);
  assert.equal(a.closed.length, 1);
  const r = a.closed[0];
  assert.equal(r.country, 'FR', 'the country of the first poll');
  assert.equal(r.device, 'iPhone');
  assert.equal(r.stream, 'chill');
  assert.equal(r.minutes, 10);
  assert.match(r.who, /^[0-9a-f]{10}$/);
  assert.ok(!JSON.stringify(r).includes('2.1.1.1') && !JSON.stringify(r).includes('dev-1'), 'no address, no browser id');
  assert.equal(kindOf('Mozilla/5.0 (Linux; Android 14; Pixel) Mobile'), 'Android phone');
});

test('audience: the log on disk survives a restart (flush), the salt is kept, and the same browser counts once', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rt-aud-'));
  const file = path.join(dir, 'audience.jsonl');
  const saltFile = path.join(dir, 'audience-salt');
  let t = Date.parse('2026-12-15T08:00:00Z');
  const a = new Audience({ file, saltFile, ttlMs: 10 * 60_000, now: () => t });
  a.seen({ device: 'same', playing: true });
  t += 5 * 60_000;
  a.seen({ device: 'same', playing: true });
  a.flush();
  const b = new Audience({ file, saltFile, ttlMs: 10 * 60_000, now: () => t });
  assert.equal(b.salt, a.salt, 'the salt is made once and kept');
  t += 3600_000;
  b.seen({ device: 'same', playing: true, own: true });
  t += 60_000;
  b.seen({ device: 'same', playing: true });
  const rows = b.sessions();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].who, rows[1].who, 'one browser, one `who`');
  assert.equal(rows[1].open, true);
  assert.equal(rows[1].own, true, 'once seen as the station\'s own, the session is');
  const s = b.stats({ days: 1 });
  assert.equal(s.totals.sessions, 1, 'the station\'s own session is left out');
  assert.equal(s.totals.ownSessions, 1);
  assert.equal(b.stats({ days: 1, includeOwn: true }).totals.listeners, 1);
  assert.match(toCsv(rows).split('\n')[0], /^start,end,minutes,country,device,stream,who,own$/);
});

test('audience: the figures — hours of the day in Paris, the peak, countries, days', () => {
  const from = Date.parse('2026-12-14T00:00:00Z');
  const to = Date.parse('2026-12-16T00:00:00Z');
  const row = (start, minutes, country, who, extra = {}) => ({
    start: new Date(Date.parse(start)).toISOString(), end: new Date(Date.parse(start) + minutes * 60_000).toISOString(),
    minutes, country, device: 'iPhone', stream: 'all', who, own: false, ...extra,
  });
  const rows = [
    row('2026-12-14T20:00:00Z', 60, 'FR', 'a'), // 21:00–22:00 Paris
    row('2026-12-14T20:30:00Z', 20, 'MZ', 'b'), // overlaps a: 2 at once
    row('2026-12-15T20:10:00Z', 30, 'FR', 'a'), // a again the next evening
    row('2026-12-15T06:00:00Z', 10, null, 'c'),
    row('2026-12-15T09:00:00Z', 30, 'FR', 'z', { own: true }),
    row('2026-12-10T09:00:00Z', 30, 'BR', 'old'), // before the period
  ];
  const s = summarize(rows, { from, to, timeZone: 'Europe/Paris' });
  assert.equal(s.totals.sessions, 4);
  assert.equal(s.totals.listeners, 3);
  assert.equal(s.totals.hours, 2);
  assert.equal(s.totals.ownSessions, 1);
  assert.equal(s.peak.listeners, 2);
  assert.ok(Date.parse(s.peak.at) >= Date.parse('2026-12-14T20:30:00Z') && Date.parse(s.peak.at) <= Date.parse('2026-12-14T20:50:00Z'));
  assert.equal(s.busiestHour, 21, '21:00 Paris holds the most listening');
  assert.equal(s.hours[21].peak, 2);
  assert.equal(s.hours[21].sessions, 3);
  assert.equal(s.hours[21].average, 0.92, '110 minutes of listening at 21:00 over 2 days');
  assert.equal(s.hours[7].sessions, 1, '06:00 UTC is 07:00 in Paris in December');
  assert.deepEqual(s.countries.map((c) => [c.code, c.listeners]), [['FR', 1], ['MZ', 1], [null, 1]]);
  assert.equal(s.countries[0].name, 'France');
  assert.equal(s.countries[2].name, 'Unknown');
  assert.deepEqual(s.days.map((d) => [d.date, d.sessions, d.peak]), [['2026-12-14', 2, 2], ['2026-12-15', 2, 1]]);
  assert.equal(s.weekdays.find((w) => w.day === 'Mon').hours, 1.3, 'Monday 14/12: 60 + 20 minutes, minute by minute');
});

test('« someone tuned in » says where from, when the tower knows', () => {
  assert.deepEqual(listenSummary([{ kind: 'A Mac', country: 'FR', playing: 2 }]), { title: 'A Mac just connected from France', body: '2 listening now' });
  assert.equal(listenSummary([{ kind: 'An iPhone', country: null, playing: 1 }]).title, 'An iPhone just connected');
  assert.deepEqual(listenSummary([{ kind: 'An iPhone', country: 'FR', playing: 1 }, { kind: 'A Mac', country: 'MZ', playing: 2 }]), { title: '2 devices just connected from France, Mozambique', body: 'iPhone (France)\nMac (Mozambique)\n2 listening now' });
  const sent = [];
  const alert = new ListenAlert({ ntfyUrl: 'https://ntfy.sh/x', gapMs: 0, setTimer: (fn) => fn(), fetchImpl: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; } });
  alert.seen('d', { playing: true, ua: 'iPhone', country: 'BR' });
  assert.ok(sent.length === 0 || /from Brazil/.test(sent[0].title));
});

test('the Booth\'s « Listeners » side and `npm run audience` read the same rows and 24 bars', async () => {
  const { audienceRows, hourBars, hoursText, whenText } = await import('../site/js/ui/audience-panel.js');
  const { sparkline, parseArgs } = await import('../scripts/audience.mjs');
  const row = (start, minutes, country, who) => ({ start, end: new Date(Date.parse(start) + minutes * 60_000).toISOString(), country, device: 'iPhone', stream: 'all', who, own: false });
  const s = {
    ...summarize([row('2026-12-15T20:00:00Z', 40, 'FR', 'a'), row('2026-12-15T20:10:00Z', 10, 'MZ', 'b')], { from: Date.parse('2026-12-14T21:00:00Z'), to: Date.parse('2026-12-15T21:00:00Z') }),
    live: { listening: 1, countries: [{ code: 'FR', name: 'France', n: 1 }] },
  };
  const rows = Object.fromEntries(audienceRows(s));
  assert.equal(rows.Now, '1 listener — France 1');
  assert.equal(rows.Listened, '2 listeners · 2 sessions · 50 min in all · half stay 40 min or longer');
  assert.equal(rows['Most at once'], '2 — Tue 15/12 21:10');
  assert.equal(rows['Peak hours'], '21:00–22:00 (Paris time)');
  assert.equal(rows.Countries, 'France 1 · Mozambique 1');
  assert.equal(rows.Streams, 'Everything 2');
  const bars = hourBars(s);
  assert.equal(bars.length, 24);
  assert.equal(bars[21].share, 1);
  assert.match(bars[21].text, /^21:00–22:00: 0\.83 listening on average, 2 at most, 2 sessions started$/);
  assert.equal(sparkline(s).length, 24);
  assert.equal(hoursText(1.5), '1 h 30');
  assert.equal(hoursText(0.25), '15 min');
  assert.equal(whenText('2026-07-01T10:05:00Z'), 'Wed 01/07 12:05', 'summer time in Paris');
  assert.deepEqual(parseArgs(['--days', 'all']), { days: 'all', csv: null, json: false });
  assert.equal(Object.fromEntries(audienceRows({ live: { listening: 0, countries: [] }, totals: { sessions: 0 } })).Listened, 'no one yet in this period');
});
