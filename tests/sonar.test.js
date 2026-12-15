// The sonar's search (site/js/ui/sonar.js) and the Crates' way to buy an album (site/js/pages/rooms/crates.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fold, closeness, echoes, polar, rarity, crateHref, angleOf } from '../site/js/ui/sonar.js';
import { bandcampSearch } from '../site/js/pages/rooms/crates.js';

const T = (id, title, artist, album, plays = 1) => ({ id, title, artist, album, plays, airs: plays ? [1000 + Number(id.slice(1))] : [] });
const LIB = [
  T('t1', 'Glittering Snowpoint', 'snowpoint lounge', 'Lake Guardian Collection', 3),
  T('t2', 'Snowbound Lodge', 'snowpoint lounge', 'Lake Guardian Collection', 0),
  T('t3', 'Night Shift', 'Mabisyo', 'Recycling The Jazz', 5),
  T('t4', 'Heavy Smoke', 'Mabisyo', 'Recycling The Jazz', 2),
  T('t5', 'Ｓｕｎｓｅｔ　Ｂｅａｃｈ', 'ｄｅａｄｏｒａｌｉｖｅ', null, 0),
  T('t6', 'Café Noir', 'Les Étoiles', 'Après minuit', 1),
];

test('folded alike: case, accents, full-width letters, zero-width spaces', () => {
  assert.equal(fold('Ｓｕｎｓｅｔ　Ｂｅａｃｈ'), 'sunset beach');
  assert.equal(fold('Après  Minuit'), 'apres minuit');
  assert.equal(fold('予​想'), '予想');
  assert.equal(closeness('Lake Guardian Collection', 'lake guardian collection'), 1);
  assert.equal(closeness('Lake Guardian Collection', 'lake'), 0.85);
  assert.equal(closeness('Lake Guardian Collection', 'guardian'), 0.7);
  assert.equal(closeness('Lake Guardian Collection', 'collection lake'), 0.55);
  assert.equal(closeness('Lake Guardian Collection', 'ocean'), 0);
});

test('the echoes: the nearest first, an exact album at the surface; every echo points at a song to open its crate by', () => {
  const e = echoes(LIB, 'recycling the jazz');
  assert.equal(e[0].kind, 'album');
  assert.equal(e[0].depth, 12);
  assert.equal(e[0].track.album, 'Recycling The Jazz');
  assert.equal(crateHref(e[0]), `portfolio/crates?track=${e[0].track.id}`);
  const snow = echoes(LIB, 'snow');
  assert.deepEqual(snow.map((x) => [x.kind, x.name]), [['artist', 'snowpoint lounge'], ['song', 'Snowbound Lodge'], ['song', 'Glittering Snowpoint']]);
  assert.ok(snow.every((x, i) => i === 0 || x.depth > snow[i - 1].depth), 'deeper down the list');
  assert.ok(snow.every((x) => x.track.album === 'Lake Guardian Collection'), 'all three lead to the same album');
  assert.equal(echoes(LIB, 'sunset')[0].track.id, 't5', 'a full-width title is found by plain letters; a song with no album leads to itself');
  assert.equal(echoes(LIB, 'apres')[0].name, 'Après minuit');
  assert.deepEqual(echoes(LIB, '   '), []);
  assert.equal(echoes(LIB, 'a', { max: 3 }).length, 3);
});

test('where an echo sits, and how rare a catch is', () => {
  const near = polar({ depth: 12, angle: 0 });
  const far = polar({ depth: 400, angle: 180 });
  assert.ok(Math.abs(near.x - 50) < 0.01 && near.y < 50 && near.y > 40, 'the surface is near the middle, a bearing of 0 is up');
  assert.ok(Math.abs(far.x - 50) < 0.01 && Math.abs(far.y - 94) < 0.01, 'deeper than 200 m stays on the rim');
  assert.equal(angleOf('album:x'), angleOf('album:x'));
  assert.deepEqual(rarity(0).stars, 3);
  assert.deepEqual(rarity(2).stars, 2);
  assert.deepEqual(rarity(9).stars, 1);
});

test('the crate\'s download goes to Bandcamp\'s own search for the album, where its artist sells it', () => {
  assert.equal(bandcampSearch('Lake Guardian Collection  snowpoint lounge'), 'https://bandcamp.com/search?q=Lake%20Guardian%20Collection%20snowpoint%20lounge&item_type=a');
  assert.equal(bandcampSearch(''), '');
  assert.equal(bandcampSearch(undefined), '');
});
