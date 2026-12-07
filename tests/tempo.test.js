/**
 * The tempo slider (BACKLOG W2, 2026-12-07): the measure (library/tempo.mjs), the tower's bands
 * (server/lib/channels.js TEMPO_BANDS, `minBpm` / `maxBpm`), the tempo file on the tracks (library.js), and the
 * slider's own arithmetic (site/js/ui/tempo.js).
 *
 * What must hold:
 *   - a steady beat is read at its tempo, across the range the library has (70 to 140), from samples alone;
 *     silence and noise have none;
 *   - a band holds only songs measured inside it — never a long mix, never a song with no tempo;
 *   - the bands join any spec, stay off it with `tempo: false`, and an empty band is not listed (no slider);
 *   - the slider's positions follow the bands, slowest first, « Any » at 0.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { tempoOfSamples, RATE, trackId as tempoId } from '../library/tempo.mjs';
import { TEMPO_BANDS, withTempo, matches, ChannelSet, DEFAULT_CHANNEL_SPEC } from '../server/lib/channels.js';
import { applyTempo, trackId } from '../server/lib/library.js';
import { tempoBands, positionOf, rangeText } from '../site/js/ui/tempo.js';

/** A drum loop: a kick on every beat, a hat between, a little noise — `secs` seconds at `bpm`. */
function loop(bpm, secs = 30) {
  const n = RATE * secs;
  const s = new Float32Array(n);
  const per = 60 / bpm;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let t = 0, k = 0; t < secs; t += per / 2, k++) {
    const i = Math.floor(t * RATE);
    const kick = k % 2 === 0;
    for (let j = 0; j < 2000 && i + j < n; j++) {
      const e = Math.exp(-j / (kick ? 400 : 120));
      s[i + j] += kick ? Math.sin((2 * Math.PI * 60 * j) / RATE) * e : rnd() * 0.5 * e;
    }
  }
  for (let i = 0; i < n; i++) s[i] += rnd() * 0.02;
  return s;
}

test('a steady beat is read at its tempo, from samples alone', () => {
  for (const bpm of [72, 85, 95, 110, 128, 140]) {
    const got = tempoOfSamples(loop(bpm));
    assert.ok(Math.abs(got - bpm) <= 1.5, `${bpm} read as ${got}`);
  }
});

test('silence has no tempo, and too little sound is no answer', () => {
  assert.equal(tempoOfSamples(new Float32Array(RATE * 20)), null);
  assert.equal(tempoOfSamples(new Float32Array(RATE * 3)), null, 'three seconds are not enough to say');
});

test('the measure names songs by the tower\'s own id', () => {
  for (const p of ['BarberBeats/Mabisyo - Grove.mp3', 'Crates/Bandcamp/x/01 é.mp3']) assert.equal(tempoId(p), trackId(p));
});

test('a band holds only songs measured inside it: never a long mix, never a song with no tempo', () => {
  const [slow, mid, fast] = TEMPO_BANDS;
  const song = (bpm, minutes = 4) => ({ id: `t${bpm}-${minutes}`, duration: minutes * 60, ...(bpm == null ? {} : { bpm }) });
  assert.equal(matches(song(80), slow), true);
  assert.equal(matches(song(80), mid), false);
  assert.equal(matches(song(slow.maxBpm), slow), false, 'an edge belongs to the band above');
  assert.equal(matches(song(slow.maxBpm), mid), true);
  assert.equal(matches(song(mid.maxBpm), fast), true);
  assert.equal(matches(song(null), slow) || matches(song(null), mid) || matches(song(null), fast), false, 'no tempo, no band');
  assert.equal(matches(song(100, 60), mid), false, 'an hour-long mix has no one tempo');
  assert.ok(TEMPO_BANDS.every((b) => b.kind === 'tempo'), 'they say what they are, so the dial leaves them to the slider');
});

test('the bands join any spec, `tempo: false` keeps them off, and one the spec defines itself wins', () => {
  const spec = withTempo(DEFAULT_CHANNEL_SPEC);
  assert.deepEqual(spec.channels.slice(-3).map((c) => c.slug), ['tempo-slow', 'tempo-mid', 'tempo-fast']);
  assert.equal(withTempo({ channels: [], tempo: false }).channels.length, 0);
  const own = withTempo({ channels: [{ slug: 'tempo-fast', label: 'Very fast', minBpm: 150 }] });
  assert.deepEqual(own.channels.map((c) => c.label), ['Very fast', 'Slow', 'Mid']);
});

test('on the tower: the tempo file puts `bpm` on the tracks, a band with songs is listed with its range, an empty one is not', () => {
  const tracks = [
    { id: 'a', relPath: 'a.mp3', title: 'A', duration: 200 },
    { id: 'b', relPath: 'b.mp3', title: 'B', duration: 200 },
    { id: 'c', relPath: 'c.mp3', title: 'C', duration: 200 },
    { id: 'd', relPath: 'd.mp3', title: 'D', duration: 200, bpm: 99 },
  ];
  assert.equal(applyTempo(tracks, { a: 76, b: 81.5, c: 0 }), 2);
  assert.deepEqual(tracks.map((t) => t.bpm ?? null), [76, 81.5, null, null], 'a zero is no tempo, and a song the file does not name loses an old one');
  const set = new ChannelSet({ spec: withTempo({ channels: [{ slug: 'all', label: 'Everything', order: 'shuffle' }] }), station: { epoch: 0 } }).setTracks(tracks, { now: 1_800_000_000_000 });
  const list = set.list({ now: 1_800_000_000_000 });
  assert.deepEqual(list.map((c) => c.slug), ['all', 'tempo-slow'], 'Mid and Fast hold nothing here: not listed');
  const slow = list.find((c) => c.slug === 'tempo-slow');
  assert.deepEqual([slow.kind, slow.minBpm, slow.maxBpm, slow.trackCount], ['tempo', null, TEMPO_BANDS[0].maxBpm, 2]);
});

test('the slider: positions follow the bands, slowest first, « Any » at 0; each range said in words', () => {
  const list = [
    { slug: 'all', kind: 'all' },
    { slug: 'tempo-fast', kind: 'tempo', minBpm: 120, maxBpm: null },
    { slug: 'tempo-slow', kind: 'tempo', minBpm: null, maxBpm: 90 },
    { slug: 'tempo-mid', kind: 'tempo', minBpm: 90, maxBpm: 120, empty: true },
  ];
  const bands = tempoBands(list);
  assert.deepEqual(bands.map((b) => b.slug), ['tempo-slow', 'tempo-fast'], 'an empty band is no position');
  assert.equal(positionOf(bands, 'all'), 0);
  assert.equal(positionOf(bands, 'tempo-fast'), 2);
  assert.deepEqual(bands.map(rangeText), ['under 90 bpm', '120 bpm and up']);
  assert.equal(rangeText({ minBpm: 90, maxBpm: 120 }), '90–120 bpm');
});
