/**
 * The Atlas by country (2026-12-04): the data the map stands on, and the
 * arithmetic of ui/atlas-view.js. What is drawn is checked in scripts/smoke/pages.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { W, H, WORLD, EU, EU_BOX, globe, onPaper, inEu, worldPoint, countryCam, between, placeLabels, worldPicks } from '../site/js/ui/atlas-view.js';
import { atlasSvg, dossierHtml, faceOf, wantsBig } from '../site/js/pages/atlas.js';

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../site/data/${f}.json`, import.meta.url), 'utf8'));
const map = read('countries');
const places = [...read('places').places, ...read('trips').places];
const within = (p, pad = 0) => p.x >= pad && p.x <= W - pad && p.y >= pad && p.y <= H - pad;

test('every place has its own slug, and a country whose frontier is on the map; no country is lit for nothing', () => {
  assert.equal(new Set(places.map((p) => p.slug)).size, places.length);
  for (const p of places) {
    assert.ok(map.countries[p.cc], `${p.slug}: ${p.cc} is not in countries.json (run scripts/atlas-countries.mjs)`);
    assert.ok(['lived', 'work', 'trip'].includes(p.kind), p.slug);
  }
  for (const cc of Object.keys(map.countries)) {
    const here = places.filter((p) => p.cc === cc);
    assert.ok(here.length, `${cc} has a place`);
    assert.equal(new Set(here.map((p) => p.country)).size, 1, `${cc} has one name`);
  }
  assert.ok(fs.statSync(new URL('../site/data/countries.json', import.meta.url)).size < 130_000, 'the frontiers stay a light file');
});

test('a place stands in its country', () => {
  for (const p of places) {
    const g = globe(p);
    const [x0, y0, x1, y1] = map.countries[p.cc].box;
    assert.ok(g.x > x0 - 0.5 && g.x < x1 + 0.5 && g.y > y0 - 0.5 && g.y < y1 + 0.5, `${p.slug} is outside ${p.cc}`);
  }
});

test('the world: every place on the paper, Europe in its copy, the copy over no place', () => {
  const inBox = (q) => q.x >= EU_BOX.x && q.x <= EU_BOX.x + EU_BOX.w && q.y >= EU_BOX.y && q.y <= EU_BOX.y + EU_BOX.h;
  for (const p of places) {
    const q = worldPoint(p);
    assert.ok(within(q, 1), `${p.slug} is off the map`);
    assert.equal(inBox(q), inEu(globe(p)), `${p.slug}: in Europe's copy if and only if it is in Europe`);
  }
  for (const s of ['lisbon', 'florence', 'athens', 'stockholm', 'istanbul']) assert.ok(inEu(globe(places.find((p) => p.slug === s))), `${s} is in Europe's copy`);
  assert.ok(EU_BOX.w / EU.w > 1.7, 'the copy is magnified');
});

test('a country: every place of it on the picture', () => {
  for (const [cc, c] of Object.entries(map.countries)) {
    const here = places.filter((p) => p.cc === cc);
    const cam = countryCam(c.box, here);
    assert.ok(cam.kx > 1.5 && cam.ky >= cam.kx, `${cc} is bigger than on the world`);
    for (const p of here) assert.ok(within(onPaper(globe(p), cam), 2), `${p.slug} is out of ${cc}'s picture`);
  }
});

test('a flight starts and lands where it says', () => {
  const to = countryCam(map.countries.IT.box, []);
  assert.deepEqual(between(WORLD, to, 0), { ...WORLD });
  assert.deepEqual(between(WORLD, to, 1), to);
  const near = between(WORLD, to, 0.9999);
  for (const k of ['x', 'y', 'kx', 'ky']) assert.ok(Math.abs(near[k] - to[k]) < 0.05, k);
  const still = between(to, to, 0.5);
  for (const k of ['x', 'y', 'kx', 'ky']) assert.ok(Math.abs(still[k] - to[k]) < 1e-6, 'no flight at all is no NaN');
});

test('names never cover one another; one with no room is left out', () => {
  const l = placeLabels([{ x: 50, y: 50, text: 'Florence' }, { x: 62, y: 50, text: 'Lucca' }, { x: 56, y: 52, text: 'Pisa' }], { w: 400, h: 200 });
  assert.equal(l.length, 3);
  assert.notEqual(l[0]?.anchor, 'start', 'the name does not run over the next pin');
  assert.deepEqual(placeLabels([{ x: 5, y: 5, text: 'A very long name' }], { w: 20, h: 12 }), [null]);
});

test('the drawing: one path a country on the world and in the copy of Europe; a card shows its photos, only safe ones', () => {
  const svg = atlasSvg(map, places);
  assert.equal((svg.match(/class="co"/g) || []).length, 2 * Object.keys(map.countries).length);
  assert.equal((svg.match(/class="hit"/g) || []).length, places.length);
  const kruger = places.find((p) => p.slug === 'kruger');
  // Twelve from the Archive's safari set (collections/), the others picked for the card (site/assets/atlas/).
  for (const f of kruger.photos) assert.ok(fs.existsSync(new URL(`../${f.src.startsWith('assets/') ? 'site/' : ''}${f.src}`, import.meta.url)), f.src);
  assert.equal((dossierHtml(kruger).match(/class="clip shot"/g) || []).length, kruger.photos.length);
  assert.doesNotMatch(dossierHtml({ slug: 'x', city: 'X', country: 'Y', photos: [{ src: 'javascript:alert(1)' }, { src: 'a.jpg' }] }), /javascript:/);
});

test('no frontier runs across the whole map: an outline over the date line stays whole on its side', () => {
  // Siberia and Wrangel Island drew two lines from Alaska to Asia on the live site (2026-12-04).
  for (const [name, d] of [['land', map.land], ...Object.entries(map.countries).map(([cc, c]) => [cc, c.d])]) {
    for (const ring of d.split('z').filter(Boolean)) {
      const n = ring.match(/-?[0-9]+/g).map(Number);
      let x = n[0];
      for (let i = 2; i < n.length; i += 2) { assert.ok(Math.abs(n[i]) < 18000, `${name}: a step of ${n[i] / 100} degrees`); x += n[i]; }
      assert.ok(Math.abs(x - n[0]) < 18000, `${name}: closes across the map`);
    }
  }
});

test('the world names the trips too, one country at least each, never two pins on one another', () => {
  // Ortis, 2026-12-09: « name them in countries that I not only lived in but also traveled to… don't crowd too much ».
  const px = 770 / W; // a laptop's Atlas window
  const pts = places.map((p) => { const q = worldPoint(p); return { x: q.x * px, y: q.y * px }; });
  const picks = worldPicks(places, pts, { gap: 30, touch: 5 });
  const slugs = picks.map((i) => places[i].slug);
  for (const p of places.filter((x) => x.kind !== 'trip')) assert.ok(slugs.includes(p.slug), `${p.slug}, lived in, is on the world`);
  for (const s of ['sydney', 'istanbul', 'athens', 'london', 'siem-reap']) assert.ok(slugs.includes(s), `${s} is named on the world`);
  assert.ok(picks.length < places.length * 0.6, 'the world is not every place');
  for (const [k, i] of picks.entries()) for (const j of picks.slice(0, k)) {
    assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) >= 5, `${places[i].slug} sits on ${places[j].slug}`);
  }
  const twice = picks.filter((i, k) => places[i].kind === 'trip' && picks.slice(0, k).some((j) => places[j].cc === places[i].cc));
  for (const i of twice) for (const j of picks) if (i !== j) assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) >= 30, `${places[i].slug} crowds ${places[j].slug}`);
});

test('the sights inside a city are names and nothing else; every trip is a dot on the world', () => {
  for (const p of places) {
    const s = p.spots || [];
    assert.equal(new Set(s).size, s.length, `${p.slug}: a sight twice`);
    for (const n of s) assert.ok(typeof n === 'string' && n.length > 2, `${p.slug}: a name, never a coordinate`);
  }
  for (const slug of ['paris', 'kuala-lumpur', 'rio-de-janeiro', 'lisbon', 'prague', 'sydney']) assert.ok(places.find((p) => p.slug === slug).spots.length >= 5, slug);
  const prague = places.find((p) => p.slug === 'prague');
  assert.match(dossierHtml(prague), /In and around Prague/);
  assert.match(dossierHtml({ ...prague, spots: ['<b>x</b>'] }), /&lt;b&gt;x/);
  const dots = atlasSvg(map, places).split('class="at-dots"')[1].split('</g>')[0];
  assert.equal((dots.match(/<circle/g) || []).length, places.filter((p) => p.kind === 'trip').length);
});

test('every photo on a card is there, small and large, says where it is, and carries nothing but its pixels', () => {
  const dir = new URL('../site/assets/atlas/', import.meta.url);
  const used = new Set();
  for (const p of places) for (const f of p.photos || []) {
    for (const x of [f.src, f.thumb].filter((y) => y?.startsWith('assets/'))) {
      assert.ok(fs.existsSync(new URL(`../site/${x}`, import.meta.url)), x);
      used.add(x.split('/').pop());
    }
    assert.ok(f.alt, `${p.slug}: ${f.src} says nothing`);
  }
  const files = fs.readdirSync(dir);
  assert.deepEqual(files.filter((f) => !used.has(f)), [], 'no photo is published that no card shows');
  // A photo of the phone's knows its street and its second: they are re-encoded from the pixels, so no metadata at all.
  for (const f of files) assert.doesNotMatch(fs.readFileSync(new URL(f, dir)).subarray(0, 65536).toString('latin1'), /Exif\0\0|http:\/\/ns\.adobe|GPSL/, f);
});

test('a card opens on its small picture and names the large one; the large one is fetched only where the screen needs it', () => {
  const paris = places.find((p) => p.slug === 'paris');
  const f = faceOf(paris);
  assert.equal(f.src, paris.photos[0].thumb);
  assert.equal(f.big, paris.photos[0].src);
  assert.match(dossierHtml(paris), new RegExp(`src="${f.src}" data-big="${f.big}"`));
  // A place's own picture, or a photo with no small copy: one file, nothing to swap.
  assert.deepEqual(faceOf({ photo: 'assets/places/x.jpg', photos: paris.photos }), { src: 'assets/places/x.jpg' });
  assert.deepEqual(faceOf({ photos: [{ src: 'a.jpg' }] }), { src: 'a.jpg' });
  assert.equal(faceOf({ photos: [{ src: 'javascript:alert(1)' }] }), null);
  assert.doesNotMatch(dossierHtml({ slug: 'x', city: 'X', country: 'Y', photos: [{ src: 'a.jpg', thumb: 'javascript:x' }] }), /data-big|javascript:/);
  // 427 px small copies: enough for a card on a plain screen, not on a phone's.
  assert.equal(wantsBig(340, 427, 1), false);
  assert.equal(wantsBig(336, 427, 3), true);
  assert.equal(wantsBig(340, 0, 2), false, 'not before the small one has loaded');
});
