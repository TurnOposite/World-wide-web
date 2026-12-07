/**
 * The painted boat (site/js/boat2/, ?boat=2, 2026-11-30) and the start of a song (site/js/player.js, 2026-12-01).
 *
 * What must hold, for the boat: the address chooses it and the tab remembers it, never on a phone; every route finds
 * its thing, and a page more than one thing holds opens on the one where you stand; the GL canvas is never drawn at
 * more pixels than the CSS ones nor past its budget (the boarding freeze of 2026-12-01).
 *
 * For the player: the next file is fetched ahead into the cache, the switch is armed for the boundary itself, a song
 * switched to on time plays from its first note, one switched to late still seeks to the clock, and an answer about
 * the track just left (asked before the boundary, back after) never takes the audio back.
 */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { boatVersion } from '../site/js/boat/flag.js';
import { THINGS, thing, thingOfRoute } from '../site/js/boat2/world.js';
import { glScale } from '../site/js/boat2/boat2.js';

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('the painted boat by the address: ?boat=2, remembered for the tab, ?boat=0 the map, never on a phone', () => {
  const s = store();
  assert.equal(boatVersion({ search: '', storage: s }), 0, 'the map stays the front');
  assert.equal(boatVersion({ search: '?boat=2', storage: s }), 2);
  assert.equal(boatVersion({ search: '', storage: s }), 2, 'remembered while the tab lives (main.js switches in the page by this)');
  assert.equal(boatVersion({ search: '?boat=0', storage: s }), 0);
  assert.equal(boatVersion({ search: '', storage: s }), 0);
  assert.equal(boatVersion({ search: '?boat=2', storage: store(), phone: true }), 0);
  // The first boat was archived on 2026-12-07: its address, and a tab that remembered it, board the painted boat.
  const t = store();
  assert.equal(boatVersion({ search: '?boat=1', storage: t }), 2, 'a ?boat=1 link boards the painted boat');
  assert.equal(t.getItem('gt.boat'), '2', 'and the tab remembers the painted one');
  const old = store();
  old.setItem('gt.boat', '1');
  assert.equal(boatVersion({ search: '', storage: old }), 2, 'a tab that chose the first boat before is on the painted one');
});

test('every route finds its thing on the painted boat', () => {
  const cases = { home: 'laptop', radio: 'laptop', playlists: 'drawer', antenna: 'phone', ondes: 'board', booth: 'cabinet', echo: 'rack', presse: 'rack',
    articles: 'typewriter', atlas: 'chart', portfolio: 'shelves', archives: 'shelves', lectures: 'lectern', ecrits: 'lectern', version: 'frames', missing: 'laptop' };
  for (const [name, id] of Object.entries(cases)) assert.equal(thingOfRoute(name, {}).id, id, name);
  assert.equal(thingOfRoute('portfolio', { room: 'crates' }).id, 'crates');
  for (const t of THINGS.filter((x) => x.route)) assert.ok(thing(t.id), t.id);
});

test('a page more than one thing holds opens where you stand (2026-12-01): no walk across the boat to its twin', () => {
  // the Archive: the door's bookcase, the study's — and the lectern's Lectures, which lead to the Archive
  assert.equal(thingOfRoute('portfolio', {}, 'study').id, 'books');
  assert.equal(thingOfRoute('portfolio', {}, 'door').id, 'shelves');
  assert.equal(thingOfRoute('portfolio', {}, 'deck').id, 'shelves', 'no bookcase on the deck: the door\'s');
  assert.equal(thingOfRoute('atlas', {}, 'study').id, 'map');
  assert.equal(thingOfRoute('atlas', {}, 'door').id, 'chart');
  assert.equal(thingOfRoute('antenna', {}, 'helm').id, 'mast');
  assert.equal(thingOfRoute('antenna', {}, 'deck').id, 'phone', 'the phone first, where it stands with the telegraph');
  assert.equal(thingOfRoute('portfolio', { room: 'crates' }, 'door').id, 'crates', 'the Crates have one place');
  assert.equal(thingOfRoute('lectures', { slug: 'x' }, 'deck').id, 'lectern');
});

test('the GL canvas: never more pixels than CSS pixels, never past 1.6 million, a low-density screen at its own', () => {
  for (const [w, h, dpr] of [[1920, 1080, 1.5], [1280, 800, 2], [2560, 1440, 1], [3840, 2160, 2], [800, 600, 0.75]]) {
    const k = glScale(w, h, dpr);
    assert.ok(k <= 1 && k <= dpr && k > 0, `${w}x${h}@${dpr}: ${k}`);
    assert.ok(w * h * k * k <= 1_600_000 + 1, `${w}x${h}@${dpr}: ${Math.round(w * h * k * k)} px`);
  }
  assert.equal(glScale(1280, 800, 2), 1, 'a laptop at 2x draws at 1x');
  assert.equal(glScale(800, 600, 0.75), 0.75);
});

/* ------------------------------------------------------------------------------------------- the start of a song */

// A browser as far as the player looks at it: one <audio>, a document, a silent Audio for the warm-up.
class FakeAudio extends EventTarget {
  constructor() { super(); this.src = ''; this.currentTime = 0; this.duration = NaN; this.readyState = 0; this.paused = true; this.volume = 1; this.crossOrigin = null; this.preload = 'auto'; this.muted = false; this.loads = 0; }
  load() { this.loads++; this.currentTime = 0; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  meta(duration = 200) { this.duration = duration; this.readyState = 4; this.dispatchEvent(new Event('loadedmetadata')); }
}
const warmers = [];
globalThis.document ??= { addEventListener() {}, hidden: false };
globalThis.Audio = class extends FakeAudio { constructor() { super(); warmers.push(this); } };
const { Player } = await import('../site/js/player.js');

function station({ answer }) {
  const clock = { t: 0 };
  const client = { mode: 'tower', origin: 'https://tower.example', now: () => clock.t, get: async () => answer(), on() {}, listening: false };
  const audio = new FakeAudio();
  audio.crossOrigin = 'anonymous';
  const player = new Player(client, audio);
  return { clock, client, audio, player };
}
const A = { id: 'aaa', title: 'A', duration: 180, startsAt: 0, endsAt: 180_000, streamUrl: '/api/track/aaa/stream' };
const B = { id: 'bbb', title: 'B', duration: 220, startsAt: 180_000, endsAt: 400_000 };
const C = { id: 'ccc', title: 'C', duration: 100, startsAt: 400_000, endsAt: 500_000 };

test('the next file is fetched ahead into the cache, by a silent element, in the real one\'s CORS mode', async () => {
  const { clock, player } = station({ answer: () => ({ onAir: A, upcoming: [B, C] }) });
  await player.refresh();
  player.playing = true;
  assert.equal(player._nextSlot()?.id, 'bbb');
  assert.equal(player._sourcesOf(B)[0], 'https://tower.example/api/track/bbb/stream', 'the tower\'s address, with the next id');
  clock.t = 150_000; // 30 s to go: not yet
  warmers.length = 0;
  player._armNext();
  assert.equal(warmers.length, 0);
  clock.t = 165_000; // 15 s to go
  player._armNext();
  assert.equal(warmers.length, 1);
  const w = warmers[0];
  assert.equal(w.src, 'https://tower.example/api/track/bbb/stream');
  assert.equal(w.preload, 'metadata');
  assert.equal(w.crossOrigin, 'anonymous');
  assert.equal(w.paused, true, 'never played');
  player._armNext();
  assert.equal(warmers.length, 1, 'once per slot');
  assert.equal(player._edge, 0, 'the switch is armed in the last seconds only');
  player.mute();
});

test('a slot that does not follow on (a gap, a missing time) is not switched to ahead: the tower is asked at the end', async () => {
  const { player } = station({ answer: () => ({ onAir: A, upcoming: [{ ...B, startsAt: 190_000 }] }) });
  await player.refresh();
  assert.equal(player._nextSlot(), null);
  const p2 = station({ answer: () => ({ onAir: A, upcoming: [{ id: 'bbb' }] }) });
  await p2.player.refresh();
  assert.equal(p2.player._nextSlot(), null);
});

test('at the boundary, on time: the switch fires on its timer, and the song plays from its first note', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer = { onAir: A, upcoming: [B, C] };
  const { clock, audio, player } = station({ answer: () => answer });
  await player.refresh();
  player.playing = true;
  clock.t = 177_000; // 3 s to go
  player._armNext();
  assert.ok(player._edge, 'armed');
  clock.t = 180_000;
  answer = { onAir: B, upcoming: [C] };
  t.mock.timers.tick(3000);
  assert.equal(player.onAir.id, 'bbb', 'switched on the timer, not on the next tick');
  assert.equal(audio.src, 'https://tower.example/api/track/bbb/stream');
  clock.t = 180_400; // the head came from the cache: 0.4 s
  audio.meta();
  assert.equal(audio.currentTime, 0, 'from the top, under TOP_GRACE late');
  assert.equal(audio.paused, false);
  player.mute();
});

test('a switch that comes in late still seeks to where the clock is', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { clock, audio, player } = station({ answer: () => ({ onAir: A, upcoming: [B, C] }) });
  await player.refresh();
  player.playing = true;
  clock.t = 178_000;
  player._armNext();
  clock.t = 180_000;
  t.mock.timers.tick(2000);
  clock.t = 183_000; // a cold, slow file: 3 s
  audio.meta();
  assert.ok(Math.abs(audio.currentTime - 3) < 0.01, `at the clock (${audio.currentTime})`);
  player.mute();
});

test('an answer about the track just left never takes the audio back; a programme that moved is followed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer = { onAir: A, upcoming: [B, C] };
  const { clock, audio, player } = station({ answer: () => answer });
  await player.refresh();
  player.playing = true;
  clock.t = 178_000;
  player._armNext();
  clock.t = 180_000;
  t.mock.timers.tick(2000); // switched to B; the refresh it sent hears A (asked a hair early)
  await player._refreshing;
  assert.equal(player.onAir.id, 'bbb', 'still on B');
  const loads = audio.loads;
  await player.refresh();
  assert.equal(player.onAir.id, 'bbb');
  assert.equal(audio.loads, loads, 'no reload of the old file');
  // a DJ moved C into B's slot meanwhile: the tower's word wins
  answer = { onAir: { ...C, startsAt: 180_000, endsAt: 280_000, streamUrl: '/api/track/ccc/stream' }, upcoming: [] };
  await player.refresh();
  assert.equal(player.onAir.id, 'ccc');
  assert.equal(audio.src, 'https://tower.example/api/track/ccc/stream');
  player.mute();
});

test('mute disarms the switch', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { clock, player } = station({ answer: () => ({ onAir: A, upcoming: [B] }) });
  await player.refresh();
  player.playing = true;
  clock.t = 178_000;
  player._armNext();
  assert.ok(player._edge);
  player.mute();
  assert.equal(player._edge, 0);
  t.mock.timers.tick(5000);
  assert.equal(player.onAir.id, 'aaa', 'nothing switched behind a muted radio (the tick follows the clock for the display)');
});

mock.reset();
