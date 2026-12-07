/**
 * Tempo (BACKLOG W2, 2026-12-07): the measure (library/tempo.mjs), the tower's bands (server/lib/channels.js
 * TEMPO_BANDS, `minBpm` / `maxBpm`, off unless asked for since that evening), the tempo file on the tracks
 * (library.js), and Ondes' repertoire, where the tempo went when the Antenna's slider was taken out
 * (server/lib/payloads.js repertoirePayload, site/js/ui/repertoire.js).
 *
 * What must hold:
 *   - a steady beat is read at its tempo, across the range the library has (70 to 140), from samples alone;
 *     silence and noise have none;
 *   - a band holds only songs measured inside it — never a long mix, never a song with no tempo;
 *   - the bands join a spec only with `tempo: true`, and an empty band is not listed;
 *   - drum and bass and breakcore heard at half speed are stated at their speed, nothing else is touched;
 *   - the repertoire lists every song with its next airings, from the same programme as the guide;
 *   - its filters widen within a kind, narrow across kinds, and live in the address.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { tempoOfSamples, RATE, trackId as tempoId } from '../library/tempo.mjs';
import { TEMPO_BANDS, withTempo, matches, ChannelSet, DEFAULT_CHANNEL_SPEC } from '../server/lib/channels.js';
import { applyTempo, statedBpm, trackId } from '../server/lib/library.js';
import { repertoirePayload, REPERTOIRE_MAX_DAYS } from '../server/lib/payloads.js';
import { Station } from '../server/lib/schedule.js';
import { BANDS, bandOf, rangeText, readFilters, writeFilters, isFiltering, fits, search, counts } from '../site/js/ui/repertoire.js';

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

test('the bands join a spec only when it says `tempo: true` (off since the slider left), and one it defines itself wins', () => {
  assert.equal(withTempo(DEFAULT_CHANNEL_SPEC), DEFAULT_CHANNEL_SPEC, 'nothing tunes them any more: a tower does not build them');
  assert.equal(withTempo({ channels: [], tempo: false }).channels.length, 0);
  const spec = withTempo({ ...DEFAULT_CHANNEL_SPEC, tempo: true });
  assert.deepEqual(spec.channels.slice(-3).map((c) => c.slug), ['tempo-slow', 'tempo-mid', 'tempo-fast']);
  const own = withTempo({ tempo: true, channels: [{ slug: 'tempo-fast', label: 'Very fast', minBpm: 150 }] });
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
  const set = new ChannelSet({ spec: withTempo({ tempo: true, channels: [{ slug: 'all', label: 'Everything', order: 'shuffle' }] }), station: { epoch: 0 } }).setTracks(tracks, { now: 1_800_000_000_000 });
  const list = set.list({ now: 1_800_000_000_000 });
  assert.deepEqual(list.map((c) => c.slug), ['all', 'tempo-slow'], 'Mid and Fast hold nothing here: not listed');
  const slow = list.find((c) => c.slug === 'tempo-slow');
  assert.deepEqual([slow.kind, slow.minBpm, slow.maxBpm, slow.trackCount], ['tempo', null, TEMPO_BANDS[0].maxBpm, 2]);
});

test('drum and bass and breakcore heard at half speed are stated at their speed; nothing else is touched', () => {
  assert.equal(statedBpm(85, 'dnb-jungle'), 170);
  assert.equal(statedBpm(87.3, 'breakcore'), 174.6);
  assert.equal(statedBpm(172, 'dnb-jungle'), 172, 'already heard at its speed: kept');
  assert.equal(statedBpm(85, 'lofi'), 85, 'a slow label is never doubled');
  assert.equal(statedBpm(85, undefined), 85);
  const tracks = [{ id: 'x', genreSlug: 'dnb-jungle' }, { id: 'y', genreSlug: 'jazz' }];
  applyTempo(tracks, { x: 86, y: 86 });
  assert.deepEqual(tracks.map((t) => t.bpm), [172, 86]);
});

test('the repertoire: every song, its tempo and label, and its next airings over the days asked — the guide\'s own programme', () => {
  const EPOCH = Date.parse('2026-12-01T00:00:00Z');
  const tracks = [
    { id: 'a', title: 'Alpha', artist: 'One', album: 'First', duration: 600, bpm: 128.4, genreSlug: 'electronic', genreLabel: 'Electronic' },
    { id: 'b', title: 'Beta', artist: 'Two', duration: 900, bpm: 80, genreSlug: 'lofi', genreLabel: 'Lo-fi' },
    { id: 'c', title: 'Gamma', artist: 'Three', duration: 1200 },
  ];
  const st = new Station(tracks, { epoch: EPOCH });
  const now = EPOCH + 3 * 86_400_000 + 1234;
  const body = repertoirePayload(st, { now, days: '2' });
  assert.equal(body.days, 2);
  assert.equal(body.to - body.from, 2 * 86_400_000);
  assert.deepEqual(body.genres, { electronic: 'Electronic', lofi: 'Lo-fi' });
  assert.deepEqual(body.tracks.map((t) => [t.id, t.bpm, t.genre]), [['a', 128, 'electronic'], ['b', 80, 'lofi'], ['c', null, null]]);
  const guide = st.schedule(now, body.to, { maxItems: 50_000 });
  for (const t of body.tracks) {
    const mine = guide.filter((x) => x.id === t.id).map((x) => x.startsAt);
    assert.equal(t.plays, mine.length, `${t.id}: as many airings as the guide has`);
    assert.deepEqual(t.airs, mine.slice(0, 3), `${t.id}: the first three, in order`);
  }
  const onAir = body.tracks.find((t) => t.id === guide[0].id);
  assert.ok(onAir.airs[0] <= now, 'the song on air at `now` counts as its first airing');
  assert.equal(repertoirePayload(st, { now, days: '400' }).days, REPERTOIRE_MAX_DAYS);
  assert.equal(repertoirePayload(st, { now, days: 'soon' }).days, 7);
  assert.equal(repertoirePayload(st, { now, tracks: [tracks[1]] }).tracks.length, 1, 'the songs listed can be the library\'s, the airings the channel\'s');
});

test('the repertoire\'s bands: at least five, slowest first, no gap and no overlap, an edge belonging to the band above', () => {
  assert.ok(BANDS.length >= 5);
  for (let i = 1; i < BANDS.length; i++) assert.equal(BANDS[i].min, BANDS[i - 1].max, `${BANDS[i].slug} starts where ${BANDS[i - 1].slug} ends`);
  assert.equal(BANDS[0].min, undefined);
  assert.equal(BANDS.at(-1).max, undefined);
  assert.equal(bandOf(60).slug, 'very-slow');
  assert.equal(bandOf(75).slug, 'slow');
  assert.equal(bandOf(119.9).slug, 'upbeat');
  assert.equal(bandOf(174).slug, 'very-fast');
  assert.equal(bandOf(null), null);
  assert.equal(bandOf(0), null);
  assert.deepEqual([BANDS[0], BANDS[2], BANDS.at(-1)].map(rangeText), ['under 75 bpm', '90–105 bpm', '140 bpm and up']);
});

test('the repertoire\'s filters: wider within a kind, narrower across kinds, every word searched, and all of it in the address', () => {
  const songs = [
    { id: '1', title: 'Night Drive', artist: 'Kavinsky', album: 'Outrun', bpm: 124, genre: 'electronic', airs: [5] },
    { id: '2', title: 'Rain', artist: 'Élodie', album: null, bpm: 172, genre: 'dnb-jungle', airs: [] },
    { id: '3', title: 'Slow Rain', artist: 'Mabisyo', album: 'Grove', bpm: 70, genre: 'barber-beats', airs: [9, 20] },
    { id: '4', title: 'Mix', artist: 'Someone', album: null, bpm: null, genre: 'electronic', airs: [1] },
  ];
  const f = readFilters('?tower=x&tempo=fast,very-fast,nope&label=electronic,dnb-jungle&q=');
  assert.deepEqual([...f.tempo], ['fast', 'very-fast'], 'an unknown band is dropped');
  assert.equal(isFiltering(readFilters('?tower=x')), false);
  assert.deepEqual(search(songs, f).map((t) => t.id), ['1', '2'], 'fast or very fast, electronic or DnB; soonest on air first; a song with no tempo is in no band');
  assert.deepEqual(search(songs, { ...f, label: new Set(['electronic']) }).map((t) => t.id), ['1'], 'across kinds: both must hold');
  assert.deepEqual(search(songs, readFilters('?q=rain')).map((t) => t.id), ['3', '2'], 'on air soonest first, the one not on air last');
  assert.deepEqual(search(songs, readFilters('?q=elodie')).map((t) => t.id), ['2'], 'accents do not matter');
  assert.deepEqual(search(songs, readFilters('?q=rain+grove')).map((t) => t.id), ['3'], 'every word, anywhere in title, artist or album');
  assert.deepEqual(search(songs, readFilters('?soon=1&label=dnb-jungle')).map((t) => t.id), [], 'on air this week only');
  assert.equal(fits(songs[0], readFilters('')), true);
  const c = counts(songs, readFilters('?label=electronic'));
  assert.deepEqual(c.tempo, { fast: 1 }, 'the tempo buttons count what the label leaves');
  assert.deepEqual(c.label, { electronic: 2, 'dnb-jungle': 1, 'barber-beats': 1 }, 'the label buttons count every label, the others\' choice set aside');
  assert.equal(writeFilters(f, '?tower=x&q=old'), '?tower=x&tempo=fast%2Cvery-fast&label=electronic%2Cdnb-jungle');
  assert.equal(writeFilters(readFilters(''), '?tower=x'), '?tower=x');
  assert.equal(writeFilters(readFilters('?q=a b&soon=1'), ''), '?q=a+b&soon=1');
});
