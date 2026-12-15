// Downloads from the Crates (server/lib/downloads.js): the allow list, the file names, the zip, and the two routes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fold, parseRules, ruleMatches, downloadable, fileNameFor, uniqueNames, crc32, writeZip } from '../server/lib/downloads.js';
import { silentMp3 } from './helpers/audio.js';
import { startTower } from './helpers/tower.js';

/** An ID3v2.3 tag (Latin-1 text frames) in front of silent frames: a tagged track without ffmpeg. */
async function taggedMp3(file, seconds, tags) {
  await silentMp3(file, seconds);
  const frames = Object.entries(tags).map(([id, v]) => {
    const body = Buffer.concat([Buffer.from([0]), Buffer.from(v, 'latin1')]);
    const head = Buffer.alloc(10);
    head.write(id, 0, 'latin1');
    head.writeUInt32BE(body.length, 4);
    return Buffer.concat([head, body]);
  });
  const all = Buffer.concat(frames);
  const n = all.length;
  const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
  fs.writeFileSync(file, Buffer.concat([head, all, fs.readFileSync(file)]));
}

/** Read a zip back the way an unzip tool does: from the end record, through the central directory, to each file. */
function readZip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'an end record');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  assert.equal(at + buf.readUInt32LE(end + 12), end, 'the central directory ends where the end record starts');
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    assert.equal(buf.readUInt32LE(local + 14), crc, 'the local header carries the checksum');
    const data = buf.subarray(local + 30 + buf.readUInt16LE(local + 26), local + 30 + buf.readUInt16LE(local + 26) + size);
    assert.equal(crc32(data), crc, `${name}: the bytes match their checksum`);
    out.push({ name, data });
    at += 46 + nameLen;
  }
  return out;
}

test('the allow list: an artist, or an artist and one album, compared as the Crates compare', () => {
  assert.equal(fold('  Snöwpoint   LOUNGE '), 'snowpoint lounge');
  const rules = parseRules({ downloads: { allow: [{ artist: 'Zoneko' }, { artist: 'undersaken', album: 'By Thy Doors of Ash' }, { album: 'no artist' }, null] } });
  assert.deepEqual(rules, [{ artist: 'Zoneko' }, { artist: 'undersaken', album: 'By Thy Doors of Ash' }], 'a rule without an artist is dropped');
  assert.ok(ruleMatches(rules[0], { artist: 'zoneko', album: 'anything' }));
  assert.ok(ruleMatches(rules[1], { artist: 'Undersaken', album: 'by thy doors  of ash' }));
  assert.ok(!ruleMatches(rules[1], { artist: 'undersaken', album: 'Music Has the Right to Barber' }), 'another album of the same artist is not on the list');
  assert.ok(!downloadable(rules, { artist: 'Blank Banshee', album: 'Blank Banshee 0' }));
  assert.ok(!downloadable([], { artist: 'Zoneko' }), 'nothing is downloadable by default');
  assert.deepEqual(parseRules({}), []);
  assert.deepEqual(parseRules({ downloads: { allow: 'everything' } }), []);
});

test('file names a disk will take, and distinct inside one zip', () => {
  assert.equal(fileNameFor({ artist: 'AC/DC', title: 'What? "Now"' }), 'AC DC - What Now.mp3');
  assert.equal(fileNameFor({ id: 'x', title: 'Intro...' }), 'Intro.mp3');
  assert.equal(fileNameFor({ id: 'abc' }), 'abc.mp3');
  assert.deepEqual(uniqueNames(['Intro.mp3', 'intro.mp3', 'Outro.mp3', 'Intro.mp3']), ['Intro.mp3', 'intro (2).mp3', 'Outro.mp3', 'Intro (3).mp3']);
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926, 'the standard CRC-32 check value');
});

test('the zip: stored, every checksum right, and exactly as long as it said', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rt-zip-'));
  const a = path.join(dir, 'a.mp3');
  const b = path.join(dir, 'b.mp3');
  const e = path.join(dir, 'empty.mp3');
  fs.writeFileSync(a, Buffer.alloc(300_000, 3));
  fs.writeFileSync(b, Buffer.from('ID3 not really an mp3 — élan'));
  fs.writeFileSync(e, '');
  const out = new PassThrough();
  const chunks = [];
  out.on('data', (c) => chunks.push(c));
  let said = null;
  await writeZip(out, [{ abs: a, name: 'Ärtist - One.mp3' }, { abs: b, name: 'Two.mp3' }, { abs: e, name: 'Two.mp3' }], { onLength: (n) => { said = n; } });
  const buf = Buffer.concat(chunks);
  assert.equal(buf.length, said, 'Content-Length is exact');
  const files = readZip(buf);
  assert.deepEqual(files.map((f) => f.name), ['Ärtist - One.mp3', 'Two.mp3', 'Two (2).mp3']);
  assert.ok(files[0].data.equals(fs.readFileSync(a)));
  assert.equal(files[2].data.length, 0);
});

test('the routes: only the listed artist downloads, one track or the album as a zip; the library says which', async (t) => {
  const music = await fsp.mkdtemp(path.join(os.tmpdir(), 'rt-dl-'));
  await taggedMp3(path.join(music, 'Crate', 'a.mp3'), 6, { TPE1: 'Shared Act', TIT2: 'First Light', TALB: 'Open Album' });
  await taggedMp3(path.join(music, 'Crate', 'b.mp3'), 5, { TPE1: 'Shared Act', TIT2: 'Second Wind', TALB: 'Open Album' });
  await taggedMp3(path.join(music, 'Crate', 'c.mp3'), 5, { TPE1: 'Other Act', TIT2: 'Third Rail', TALB: 'Closed Album' });
  const coll = await fsp.mkdtemp(path.join(os.tmpdir(), 'rt-dl-coll-'));
  fs.writeFileSync(path.join(coll, 'collection.json'), JSON.stringify({ version: 1, music: { crates: [], downloads: { allow: [{ artist: 'Shared Act' }] } } }));
  const tower = await startTower({ music, env: { COLLECTIONS_DIR: coll } });
  t.after(() => tower.close());

  const items = (await (await tower.get('/api/library?limit=50')).json()).items;
  const byArtist = (a) => items.filter((i) => i.artist === a);
  assert.equal(byArtist('Shared Act').length, 2);
  assert.ok(byArtist('Shared Act').every((i) => i.dl === true), 'the listed artist\'s tracks say dl');
  assert.ok(byArtist('Other Act').every((i) => !('dl' in i)), 'the others say nothing');

  const one = byArtist('Shared Act')[0];
  const got = await tower.get(`/api/track/${one.id}/download`);
  assert.equal(got.status, 200);
  assert.match(got.headers.get('content-disposition') || '', /^attachment; filename="Shared Act - (First Light|Second Wind)\.mp3"/);
  assert.ok((await got.arrayBuffer()).byteLength > 1000);

  const other = byArtist('Other Act')[0];
  const no = await tower.get(`/api/track/${other.id}/download`);
  assert.equal(no.status, 403);
  assert.equal((await no.json()).error, 'not_downloadable');
  assert.equal((await tower.get('/api/track/nope/download')).status, 404);

  const ids = byArtist('Shared Act').map((i) => i.id);
  const zip = await tower.get(`/api/album/download?ids=${ids.join(',')}`);
  assert.equal(zip.status, 200);
  assert.equal(zip.headers.get('content-type'), 'application/zip');
  assert.match(zip.headers.get('content-disposition') || '', /filename="Shared Act - Open Album\.zip"/);
  const buf = Buffer.from(await zip.arrayBuffer());
  assert.equal(Number(zip.headers.get('content-length')), buf.length);
  assert.deepEqual(readZip(buf).map((f) => f.name).sort(), ['Shared Act - First Light.mp3', 'Shared Act - Second Wind.mp3']);
  assert.equal((await tower.get(`/api/album/download?ids=${ids[0]},${other.id}`)).status, 403, 'one track off the list refuses the whole zip');
  assert.equal((await tower.get('/api/album/download')).status, 404);
});

test('the crate desk\'s offer: a zip for several, the file for one, nothing for none — on the tower when there is one', async () => {
  const { downloadOffer } = await import('../site/js/pages/rooms/crates.js');
  const t = (id, dl) => ({ id, ...(dl ? { dl: true } : {}) });
  assert.equal(downloadOffer([t('a'), t('b')]), null, 'nothing listed: no button (the Bandcamp link stays)');
  assert.deepEqual(downloadOffer([t('a', 1), t('b', 1)], 'https://tower.example/'), { href: 'https://tower.example/api/album/download?ids=a,b', label: 'Download the album', count: 2, all: true });
  assert.deepEqual(downloadOffer([t('a', 1)]), { href: '/api/track/a/download', label: 'Download the track', count: 1, all: true });
  assert.equal(downloadOffer([t('a', 1), t('b'), t('c', 1)]).label, 'Download its 2 free tracks');
  assert.equal(downloadOffer([t('a', 1), t('b')]).label, 'Download its one free track');
});
