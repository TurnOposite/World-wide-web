// /api/audience and /api/audience/log on a real tower: the station's key only; a listener's poll from an address
// becomes a session with that address's country, and the address is nowhere in what is kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startTower } from './helpers/tower.js';

const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rt-aud-route-'));
const KEY = 'audience-key-0123456789';
const geoFile = path.join(dir, 'state', 'geo.csv');
fs.mkdirSync(path.dirname(geoFile), { recursive: true });
fs.writeFileSync(geoFile, '2.0.0.0,2.15.255.255,FR\n41.94.0.0,41.94.255.255,MZ\n');
const log = path.join(dir, 'state', 'audience.jsonl');
const tower = await startTower({
  music: dir,
  env: { STATION_KEY: KEY, AUDIENCE_LOG: log, GEOIP_FILE: geoFile, TELEGRAPH_LOG: path.join(dir, 'line', 'telegraph.jsonl') },
});
await tower.mod.geo.ensure({ download: false });

test('a playing poll from France is a listener from France; the figures are the station\'s alone', async (t) => {
  t.after(() => tower.close());
  const poll = (device, ip, playing = true) => tower.get(`/api/station?listener=l-${device}&device=${device}${playing ? '&playing=1' : ''}&channel=all`, { headers: { 'X-Forwarded-For': ip, 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' } });
  await poll('dev-fr', '2.3.4.5');
  await poll('dev-mz', '41.94.2.2');
  await poll('dev-quiet', '2.3.4.6', false);

  assert.equal((await tower.get('/api/audience')).status, 401, 'no key, no figures');
  assert.equal((await tower.get('/api/audience', { headers: { 'x-station-key': 'wrong' } })).status, 401);
  const res = await tower.get('/api/audience?days=1', { headers: { 'x-station-key': KEY } });
  assert.equal(res.status, 200);
  const s = await res.json();
  assert.equal(s.live.listening, 2);
  assert.deepEqual(s.live.countries.map((c) => c.name).sort(), ['France', 'Mozambique']);
  assert.equal(s.totals.listeners, 2);
  assert.deepEqual(s.countriesFrom, { text: 'IP Geolocation by DB-IP', url: 'https://db-ip.com', ready: true, month: 'kept' });

  tower.mod.audience.flush();
  const csv = await (await tower.get('/api/audience/log?format=csv', { headers: { 'x-station-key': KEY } })).text();
  assert.match(csv, /^start,end,minutes,country,device,stream,who,own\n/);
  assert.match(csv, /,FR,iPhone,all,[0-9a-f]{10},false/);
  const kept = fs.readFileSync(log, 'utf8');
  assert.equal(kept.trim().split('\n').length, 2);
  assert.ok(!/2\.3\.4\.5|41\.94|dev-fr|dev-mz/.test(kept), 'neither the address nor the browser\'s id is kept');
});
