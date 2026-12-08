/**
 * Walking the painted boat (site/js/boat2/walk.js, 2026-12-07): the pure part.
 *
 * What must hold: the blockout's 17 numbered things map onto the painted boat's things (none to a thing that does not
 * exist; the ship's clock, taken off the site, to none); W walks where the camera looks, D to its right, at walking
 * pace, and two keys together no faster than one; the nearest stop is the nearest on the deck's plane; the vendored
 * three.js is the one file the walk loads, by a path relative to it, and nothing of it is loaded before a first step.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { THING_OF_NODE, thingOfName, stepOf, nearestStop, edgePush, SPEED, RUN, WALK_KEYS, MODEL, LIVE_FACES, EDGE, NOT_PAINTED } from '../site/js/boat2/walk.js';
import { THINGS, STOPS } from '../site/js/boat2/world.js';

test('the blockout\'s things are the painted boat\'s things', () => {
  const ids = new Set(THINGS.map((t) => t.id));
  for (const [n, id] of Object.entries(THING_OF_NODE)) assert.ok(ids.has(id), `${n} → ${id}`);
  assert.equal(thingOfName('01 Radio - laptop on the bow desk'), 'laptop');
  assert.equal(thingOfName('13 Archive: Crates - record crates under the window seat'), 'crates');
  assert.equal(thingOfName("16 Stop time - the ship's clock"), null, 'the clock is only painted now');
  assert.equal(thingOfName('Hull'), null);
  assert.equal(thingOfName('02_Playlists_-_cassette_drawer'), 'drawer', 'as the loader names it');
  assert.equal(thingOfName(undefined), null);
});

test('W walks where the camera looks, D to its right; two keys no faster than one', () => {
  const dt = 0.1;
  const close = (a, b) => assert.ok(Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9, `${a} vs ${b}`);
  close(stepOf(new Set(['KeyW']), 0, dt), [0, -SPEED * dt]); // yaw 0 faces the bow, −z
  close(stepOf(new Set(['KeyD']), 0, dt), [SPEED * dt, 0]);
  close(stepOf(new Set(['KeyS']), Math.PI / 2, dt), [SPEED * dt, 0]); // facing −x, back is +x
  close(stepOf(new Set(['ArrowUp']), 0, dt, true), [0, -RUN * dt]);
  const diag = stepOf(new Set(['KeyW', 'KeyD']), 0, dt);
  assert.ok(Math.abs(Math.hypot(...diag) - SPEED * dt) < 1e-9, 'diagonal at the same pace');
  close(stepOf(new Set(['KeyW', 'KeyS']), 0, dt), [0, 0]);
  close(stepOf(new Set(), 0, dt), [0, 0]);
  assert.ok(!WALK_KEYS.has('ArrowLeft') && !WALK_KEYS.has('ArrowRight'), 'the arrows left and right turn, they do not walk');
});

test('the nearest stop is the nearest on the deck\'s plane', () => {
  assert.equal(nearestStop(STOPS, [STOPS.study.x + 0.2, 0, STOPS.study.z - 0.1]).id, 'study');
  const n = nearestStop(STOPS, [STOPS.helm.x, 9, STOPS.helm.z]);
  assert.equal(n.id, 'helm');
  assert.equal(n.d, 0, 'height does not count');
});

test('three.js is vendored whole, loaded by a relative path, and only when a first step is taken', () => {
  const walk = fs.readFileSync(new URL('../site/js/boat2/walk.js', import.meta.url), 'utf8');
  assert.doesNotMatch(walk, /^import /m, 'no static import: nothing of the walk is fetched before a step');
  assert.match(walk, /import\('\.\.\/\.\.\/vendor\/three\/three\.module\.min\.js'\)/);
  for (const f of ['three.module.min.js', 'GLTFLoader.js', 'BufferGeometryUtils.js', 'LICENSE']) {
    assert.ok(fs.existsSync(new URL(`../site/vendor/three/${f}`, import.meta.url)), f);
  }
  for (const f of ['GLTFLoader.js', 'BufferGeometryUtils.js']) {
    const src = fs.readFileSync(new URL(`../site/vendor/three/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from 'three'/, `${f}: no bare specifier (there is no import map and no bundler)`);
  }
});

/** The JSON of a .glb (its first chunk). */
function glbJson(url) {
  const b = fs.readFileSync(url);
  assert.equal(b.readUInt32LE(0), 0x46546c67, 'a glb');
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8'));
}

test('each look has its model: small, its things named, its live faces, its light baked', () => {
  assert.deepEqual(Object.keys(MODEL).sort(), ['retro', 'vaporwave']);
  for (const [look, file] of Object.entries(MODEL)) {
    const url = new URL(`../site/assets/boat3/${file}`, import.meta.url);
    assert.ok(fs.statSync(url).size < 6_000_000, `${look}: the model stays under 6 MB`);
    const js = glbJson(url);
    const things = new Set(js.nodes.map((n) => thingOfName(n.name)).filter(Boolean));
    for (const id of Object.values(THING_OF_NODE)) assert.ok(things.has(id), `${look}: ${id} is still named`);
    const names = js.materials.map((m) => m.name);
    for (const face of Object.values(LIVE_FACES)) assert.ok(names.includes(face), `${look}: ${face}`);
    for (const m of js.materials) {
      assert.equal(m.occlusionTexture?.texCoord, 1, `${look}: ${m.name} has the baked light on the second UV set`);
    }
    const prims = js.meshes.flatMap((m) => m.primitives);
    assert.ok(prims.every((p) => p.attributes.TEXCOORD_0 !== undefined && p.attributes.TEXCOORD_1 !== undefined), `${look}: two UV sets everywhere`);
  }
  assert.ok(!fs.existsSync(new URL('../site/assets/boat3/boat.glb', import.meta.url)), 'the untextured blockout is not served any more');
});

test('the cursor turns the view only near an edge, harder the nearer, each way', () => {
  assert.equal(edgePush(0.5), 0);
  assert.equal(edgePush(EDGE + 0.01), 0);
  assert.equal(edgePush(1 - EDGE - 0.01), 0);
  assert.equal(edgePush(0), -1);
  assert.equal(edgePush(1), 1);
  assert.ok(edgePush(0.02) < edgePush(0.08) && edgePush(0.08) < 0, 'left: harder nearer the edge');
  assert.ok(edgePush(0.98) > edgePush(0.92) && edgePush(0.92) > 0, 'right: harder nearer the edge');
  assert.equal(edgePush(-0.3), -1, 'past the edge is the edge');
  assert.equal(edgePush(1.4), 1);
});

/** A JPEG's width and height, from its frame header. */
function jpegSize(url) {
  const b = fs.readFileSync(url);
  for (let i = 2; i < b.length - 9;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  return null;
}

test('the walk is painted from the stops\' paintings, over the scenery with no boat', () => {
  for (const look of Object.keys(MODEL)) {
    for (const id of Object.keys(STOPS)) {
      assert.ok(fs.existsSync(new URL(`../site/assets/boat/${id}-${look}.jpg`, import.meta.url)), `${id}-${look}.jpg`);
      assert.ok(fs.existsSync(new URL(`../site/assets/boat/${id}-water.png`, import.meta.url)), `${id}-water.png`);
    }
    const [w, h] = jpegSize(new URL(`../site/assets/boat3/sky-${look}.jpg`, import.meta.url));
    assert.equal(w, 2 * h, `sky-${look}.jpg is a whole panorama (2:1)`);
    const roles = new Set(glbJson(new URL(`../site/assets/boat3/${MODEL[look]}`, import.meta.url)).materials.map((m) => m.extras?.role));
    for (const r of NOT_PAINTED) assert.ok(roles.has(r), `${look}: the ${r} is a role of its own`);
  }
});
