// The Archive's « Projection » room (site/js/pages/rooms/projection.js) and the tower's /videos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { timecode, layout, seekTo, slatesOf, videoUrl } from '../site/js/pages/rooms/projection.js';
import { startTower } from './helpers/tower.js';

test('the editor\'s timecode, the clips end to end, and the playhead\'s clip', () => {
  assert.equal(timecode(0), '00:00:00:00');
  assert.equal(timecode(767.32), '00:12:47:08');
  assert.equal(timecode(3725.5), '01:02:05:12');
  const spots = layout([{ duration: 20 }, { duration: 30 }, { duration: null }, { duration: 50 }]);
  assert.deepEqual(spots.map((s) => [s.start, s.len]), [[0, 20], [20, 30], [50, 100 / 3], [50 + 100 / 3, 50]]);
  assert.ok(Math.abs(spots.reduce((a, s) => a + s.width, 0) - 100) < 1e-9, 'the widths fill the timeline');
  assert.deepEqual(seekTo(spots, 0.1), { i: 0, offset: spots[0].total * 0.1 });
  const mid = seekTo(spots, (20 + 30 + 5) / spots[0].total);
  assert.equal(mid.i, 2);
  assert.ok(Math.abs(mid.offset - 5) < 1e-9);
  assert.equal(seekTo(spots, 2).i, 3, 'past the end: the last clip');
  assert.equal(layout([{}, {}])[1].left, 50, 'nothing known yet: equal widths');
  assert.equal(seekTo([], 0.5), null);
});

test('one slate per film, on shelves of three (two on a phone); a film is on the tower under /videos/', () => {
  const data = JSON.parse(fs.readFileSync('site/data/projection.json', 'utf8'));
  const films = data.projects.reduce((n, p) => n + p.episodes.length, 0);
  const shelves = slatesOf(data.projects);
  assert.equal(shelves.flat().length, films);
  assert.ok(shelves.every((row) => row.length <= 3));
  assert.ok(slatesOf(data.projects, 2).every((row) => row.length <= 2));
  assert.equal(shelves[0][0].roll, 'A001');
  assert.ok(data.projects.find((p) => p.id === 'whos-in-my-food').episodes.length === 5);
  assert.equal(videoUrl('whos-in-my-food/e1 x.mp4', 'https://t.example/'), 'https://t.example/videos/whos-in-my-food/e1%20x.mp4');
  assert.equal(videoUrl(null, 'https://t.example'), null);
  assert.equal(videoUrl('a.mp4', null), null, 'no tower: offline');
});

test('the tower serves the films under /videos/, with ranges, and nothing else from that folder', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rt-videos-'));
  const videos = path.join(dir, 'videos');
  fs.mkdirSync(path.join(videos, 'series'), { recursive: true });
  fs.writeFileSync(path.join(videos, 'series', 'e1.mp4'), Buffer.alloc(4096, 7));
  fs.writeFileSync(path.join(videos, 'notes.txt'), 'private');
  const tower = await startTower({ music: path.join(dir, 'music'), env: { VIDEOS_DIR: videos }, scan: false }).catch(async () => {
    fs.mkdirSync(path.join(dir, 'music'), { recursive: true });
    return startTower({ music: path.join(dir, 'music'), env: { VIDEOS_DIR: videos }, scan: false });
  });
  t.after(() => tower.close());
  const whole = await tower.get('/videos/series/e1.mp4');
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.match(whole.headers.get('cache-control') || '', /max-age=604800/);
  const part = await tower.get('/videos/series/e1.mp4', { headers: { Range: 'bytes=100-199' } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  assert.equal((await tower.get('/videos/notes.txt')).status, 404, 'only video files and stills');
  const missing = await tower.get('/videos/series/e9.mp4');
  assert.equal(missing.status, 404, 'a film not on the server: 404, not a page');
  assert.match(missing.headers.get('content-type') || '', /json/);
  // Sent as written (fetch would tidy the dots away): no climbing out of the folder.
  const raw = (p) => new Promise((resolve) => http.get(`${tower.base}${p}`, (r) => { r.resume(); resolve(r.statusCode); }).on('error', () => resolve(0)));
  assert.equal(await raw('/videos/../package.json'), 404);
  assert.equal(await raw('/videos/series/../../notes.txt'), 404);
  assert.equal((await tower.get('/videos/series/missing.mp4')).status, 404);
});
