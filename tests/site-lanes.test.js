/**
 * The lane select (site/js/ui/channels.js, the mood board's MB-02): the streams as a cast, each with its emblem and its
 * accent, cycled with ▲ ▼.
 *
 * What must hold: ▲ ▼ go round the lanes on air and skip those still waiting for music, both ways; every lane gets an
 * accent and a shape of its own up to five, and its emblem carries its initial, escaped, in any script.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cycleLane, emblem, LANE_ACCENTS } from '../site/js/ui/channels.js';

test('▲ ▼ go round the lanes on air, both ways, skipping the ones waiting for music', () => {
  const lanes = [{ slug: 'mashup' }, { slug: 'long' }, { slug: 'soon', empty: true }, { slug: 'crate-upbeat' }];
  assert.equal(cycleLane(lanes, 'mashup', 1), 'long');
  assert.equal(cycleLane(lanes, 'long', 1), 'crate-upbeat', 'over the one still waiting');
  assert.equal(cycleLane(lanes, 'crate-upbeat', 1), 'mashup', 'round again');
  assert.equal(cycleLane(lanes, 'mashup', -1), 'crate-upbeat', 'and back the other way');
  assert.equal(cycleLane(lanes, 'unknown', 1), 'mashup', 'from nowhere, the first');
  assert.equal(cycleLane([{ slug: 'a', empty: true }], 'a', 1), null, 'nothing on air, nowhere to go');
});

test('each lane its own accent and shape, its emblem its initial', () => {
  assert.equal(new Set(LANE_ACCENTS).size, LANE_ACCENTS.length, 'five accents, all different');
  const shapes = new Set(Array.from({ length: 5 }, (_, i) => emblem('X', i).match(/d="([^"]+)"/)[1]));
  assert.equal(shapes.size, 5, 'five shapes');
  assert.match(emblem('Everything', 0), />E<\/text>/);
  assert.match(emblem('chill', 1), />C<\/text>/, 'the initial in capitals');
  assert.match(emblem('ゾーン', 2), />ゾ<\/text>/, 'in any script');
  assert.match(emblem('<x>', 3), />X<\/text>/, 'never markup');
  assert.match(emblem('Everything', 0), new RegExp(`fill="${LANE_ACCENTS[0]}"`));
  assert.match(emblem('Sixth', 5), new RegExp(`fill="${LANE_ACCENTS[0]}"`), 'the sixth lane starts the colours again');
});

// The Antenna as a radio set (2026-12-06): the needle, the knob and the mast all say which stream you hear.
import { bandAt, knobAngle, nearestLane, knobSvg } from '../site/js/ui/channels.js';
import { mastSvg, mastHeight, mastLayout, ringRadii, MAST } from '../site/js/ui/mast.js';

test('the needle stands over its stream, the knob turns to it, and letting go finds the nearest one on air', () => {
  assert.deepEqual([0, 1, 2].map((i) => bandAt(i, 3)), [1 / 6, 0.5, 5 / 6], 'three stations, evenly on the scale');
  assert.equal(bandAt(-1, 3), 0.5, 'none of them: the middle');
  assert.equal(bandAt(0, 1), 0.5, 'one alone: the middle');
  assert.deepEqual([0, 1, 2].map((i) => knobAngle(i, 3)), [-60, 0, 60]);
  assert.equal(knobAngle(0, 1), 0);
  const lanes = [{ slug: 'a' }, { slug: 'b', empty: true }, { slug: 'c' }];
  assert.equal(nearestLane(lanes, -50), 'a');
  assert.equal(nearestLane(lanes, -5), 'a', 'over the one still waiting, to the nearer of the others');
  assert.equal(nearestLane(lanes, 40), 'c');
  assert.equal(nearestLane([{ slug: 'x', empty: true }], 0), null, 'nothing on air: nowhere to land');
  const knob = knobSvg(lanes);
  assert.equal((knob.match(/scale\(\.3\)/g) || []).length, 3, 'an emblem round the knob for each stream');
  assert.match(knob, /opacity="\.35"/, 'the waiting one dimmed');
  assert.match(knob, /class="rx-rot"/, 'and a cap that turns');
});

test('the mast: a ring for each stream on air, the one you hear lit, each ring tuning its own', () => {
  const lanes = [{ slug: 'mashup', label: 'Mashup' }, { slug: 'soon', label: 'Soon', empty: true }, { slug: 'all', label: '<b>All</b>' }];
  const svg = mastSvg(lanes, 'all');
  const rings = [...svg.matchAll(/<g class="mast-ring( on)?" data-tune="([^"]+)"/g)];
  assert.deepEqual(rings.map((m) => m[2]), ['mashup', 'all'], 'none for the stream still waiting');
  assert.deepEqual(rings.filter((m) => m[1]).map((m) => m[2]), ['all'], 'exactly one lit: yours');
  assert.doesNotMatch(svg, /<b>/, 'a name never becomes markup');
  assert.equal(mastSvg(lanes, 'nowhere').includes('mast-ring on'), false, 'none lit when yours is not on air');
  const r = ringRadii(3);
  assert.equal(r.length, 3);
  assert.ok(r[0] < r[1] && r[1] < r[2], 'each ring wider than the last');
  assert.ok(MAST.cx + r[2] <= MAST.w, 'the widest still inside the picture');
});

test('the mast is drawn for its column: a short one shortens the tower, never crops the rings', () => {
  assert.equal(mastHeight(0, 400), MAST.h, 'not laid out yet: the usual picture');
  assert.equal(mastHeight(160, 600), 600);
  assert.equal(mastHeight(176, 300), MAST.minH, 'squat: no shorter than the least it is drawn at');
  assert.equal(mastHeight(76, 2000), MAST.maxH, 'very tall: no taller than the most');
  for (const h of [MAST.minH, 420, 600, MAST.maxH]) {
    const { G, T, cy } = mastLayout(h);
    assert.ok(cy - Math.max(...ringRadii(5)) * Math.sin((40 * Math.PI) / 180) > 0, `the rings inside the top at ${h}`);
    assert.ok(T > cy && G > T && G < h, `rod over lattice over ground at ${h}`);
    assert.ok(G - T <= 370, `the tower stops growing at ${h}`);
    assert.match(mastSvg([{ slug: 'a', label: 'A' }], 'a', h), new RegExp(`viewBox="0 0 ${MAST.w} ${h}"`));
  }
  assert.deepEqual(mastLayout(600), { G: 560, T: 190, cy: 166 }, 'the picture as first drawn');
});
