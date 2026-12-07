/**
 * The repertoire, on Ondes (Ortis, 2026-12-07 evening): every song the tower holds, searchable, filtered by tempo and
 * by label, with when each one is next on air over the coming days.
 *
 * What he asked: the Antenna's tempo slider was out of place there, and it tuned channels rather than changing the
 * song's speed. « We can have bpm categorization and depending on which range [is] chosen on the buttons … we
 * highlight in ondes which songs correspond: not necessarily playing them but just as info … a search bar with filter
 * systems … if the fast bpm electronic … song I want doesn't play often I want to be able to see it's live in 4 days ».
 * So: at least five tempo bands as buttons, the labels as buttons, a search box; the songs that fit listed with their
 * next airings; and the rows of Up next and the guide that fit lit up. Nothing here plays or tunes anything.
 *
 * The data is /api/repertoire (server/lib/payloads.js repertoirePayload): the whole library with `bpm` and `genre`,
 * and each song's first airings over the next days on the listener's channel. The filters live in the address
 * (?q=…&tempo=fast,very-fast&label=electronic), so a search can be kept or sent.
 *
 * The top of this file is pure so node:test can check it.
 */
import { esc, clock, artistOf } from './util.js';

/**
 * The tempo bands, slowest first. Edges from the library as measured on 2026-12-07 (3,233 songs: a fifth under 78, a
 * half under 91, a fifth from 120): every band holds a few hundred songs. A song at an edge belongs to the band above.
 */
export const BANDS = Object.freeze([
  Object.freeze({ slug: 'very-slow', label: 'Very slow', max: 75 }),
  Object.freeze({ slug: 'slow', label: 'Slow', min: 75, max: 90 }),
  Object.freeze({ slug: 'easy', label: 'Easy', min: 90, max: 105 }),
  Object.freeze({ slug: 'upbeat', label: 'Upbeat', min: 105, max: 120 }),
  Object.freeze({ slug: 'fast', label: 'Fast', min: 120, max: 140 }),
  Object.freeze({ slug: 'very-fast', label: 'Very fast', min: 140 }),
]);

/** The band a tempo falls in, or null for a song with none (a long mix, a drone, a file not measured yet). Pure. */
export function bandOf(bpm) {
  if (!Number.isFinite(bpm) || bpm <= 0) return null;
  return BANDS.find((b) => (b.min == null || bpm >= b.min) && (b.max == null || bpm < b.max)) || null;
}

/** A band's range in words: « under 75 bpm », « 75–90 bpm », « 140 bpm and up ». Pure. */
export function rangeText(b) {
  if (!b) return 'any tempo';
  if (b.min == null) return `under ${b.max} bpm`;
  if (b.max == null) return `${b.min} bpm and up`;
  return `${b.min}–${b.max} bpm`;
}

/** The filters read from an address's query (?q, ?tempo, ?label, ?soon). Unknown bands are dropped. Pure. */
export function readFilters(search = '') {
  const p = new URLSearchParams(search);
  const list = (k) => (p.get(k) || '').split(',').map((s) => s.trim()).filter(Boolean);
  const known = new Set(BANDS.map((b) => b.slug));
  return {
    q: (p.get('q') || '').trim(),
    tempo: new Set(list('tempo').filter((s) => known.has(s))),
    label: new Set(list('label')),
    soon: p.get('soon') === '1',
  };
}

/** The filters written into a query string (empty when none is set), other parameters kept. Pure. */
export function writeFilters(f, search = '') {
  const p = new URLSearchParams(search);
  for (const k of ['q', 'tempo', 'label', 'soon']) p.delete(k);
  if (f.q) p.set('q', f.q);
  if (f.tempo.size) p.set('tempo', [...f.tempo].join(','));
  if (f.label.size) p.set('label', [...f.label].join(','));
  if (f.soon) p.set('soon', '1');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Whether any filter is set — only then does Ondes light rows up. Pure. */
export const isFiltering = (f) => Boolean(f.q || f.tempo.size || f.label.size || f.soon);

/** Folded for searching: lower case, accents off. « Électro » finds « electro ». Pure. */
export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Does a song fit the filters? Within a kind the choices widen (Fast or Very fast); across kinds they narrow (fast
 * AND electronic). Every word of the search must be found in the title, artist or album. Pure.
 */
export function fits(t, f) {
  if (f.tempo.size && !f.tempo.has(bandOf(t.bpm)?.slug)) return false;
  if (f.label.size && !f.label.has(t.genre)) return false;
  if (f.soon && !(t.airs && t.airs.length)) return false;
  if (f.q) {
    const hay = fold(`${t.title} ${t.artist} ${t.album || ''}`);
    if (!fold(f.q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  return true;
}

/** The songs that fit, soonest on air first, then the ones not on air in the window by title. Pure. */
export function search(tracks = [], f) {
  return tracks.filter((t) => fits(t, f)).sort((a, b) => {
    const x = a.airs?.[0] ?? Infinity;
    const y = b.airs?.[0] ?? Infinity;
    return x - y || String(a.title).localeCompare(String(b.title));
  });
}

/** How many songs each tempo band and each label holds, the other filters applied — the counts on the buttons. Pure. */
export function counts(tracks = [], f) {
  const tempo = {};
  const label = {};
  for (const t of tracks) {
    if (fits(t, { ...f, tempo: new Set() })) { const b = bandOf(t.bpm)?.slug; if (b) tempo[b] = (tempo[b] || 0) + 1; }
    if (fits(t, { ...f, label: new Set() }) && t.genre) label[t.genre] = (label[t.genre] || 0) + 1;
  }
  return { tempo, label };
}

/**
 * When an airing is, in words, in the reader's own time zone: « on air now », « today 14:32 », « tomorrow 09:10 »,
 * « Thursday 14:32 · in 4 days ». Pure but for the locale's names.
 */
export function whenText(at, now, duration = 0) {
  if (!Number.isFinite(at)) return 'not this week';
  if (at <= now && now < at + duration * 1000) return 'on air now';
  const day = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const days = Math.round((day(at) - day(now)) / 86_400_000);
  if (days <= 0) return `today ${clock(at)}`;
  if (days === 1) return `tomorrow ${clock(at)}`;
  const name = new Date(at).toLocaleDateString([], { weekday: 'long' });
  return `${name} ${clock(at)} · in ${days} days`;
}

const PAGE = 40;

export class Repertoire {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root
   * @param {object} o.client     engine/transport.js client
   * @param {() => void} [o.onChange]  called when the filters change (Ondes lights its rows up again)
   */
  constructor({ root, client, onChange = () => {} }) {
    this.root = root;
    this.client = client;
    this.onChange = onChange;
    this.f = readFilters(location.search);
    this.data = null;
    this.shown = PAGE;
    this.days = 7;
    root.innerHTML = `
      <div class="panel-head"><h2 id="repT">The repertoire</h2><span class="pill" id="repSpan"></span></div>
      <div class="rep-search">
        <input type="search" class="rep-q" id="repQ" placeholder="A title, an artist, an album…" aria-label="Search the repertoire" autocomplete="off" spellcheck="false">
        <label class="rep-soon"><input type="checkbox" id="repSoon"> on air this week only</label>
      </div>
      <div class="rep-row-filters" role="group" aria-label="Tempo"><span class="rep-kind">Tempo</span><div class="rep-chips" id="repTempo"></div></div>
      <div class="rep-row-filters" role="group" aria-label="Label"><span class="rep-kind">Label</span><div class="rep-chips" id="repLabel"></div></div>
      <p class="rep-say" id="repSay" aria-live="polite">reading the repertoire…</p>
      <ol class="tracklist rep-list" id="repList"></ol>
      <p class="rep-more"><button type="button" class="btn small" id="repMore" hidden>Show more</button></p>
      <p class="hint">Tempo is measured by the tower, not tapped by hand: now and then a song is read at half or double its speed. Times are in your own time zone; new music or a DJ's reorder can move what is more than a few hours out.</p>`;
    this.$ = (id) => root.querySelector(`#${id}`);
    this.$('repQ').value = this.f.q;
    this.$('repSoon').checked = this.f.soon;

    let typing;
    this.$('repQ').addEventListener('input', (e) => {
      clearTimeout(typing);
      typing = setTimeout(() => { this.f.q = e.target.value.trim(); this._changed(); }, 160);
    });
    this.$('repSoon').addEventListener('change', (e) => { this.f.soon = e.target.checked; this._changed(); });
    root.addEventListener('click', (e) => {
      const chip = e.target.closest('button[data-kind]');
      if (chip) {
        const set = this.f[chip.dataset.kind];
        if (set.has(chip.dataset.v)) set.delete(chip.dataset.v); else set.add(chip.dataset.v);
        this._changed();
        return;
      }
      if (e.target.closest('#repMore')) { this.shown += PAGE; this.paintList(); }
    });
    this.load();
    this._timer = setInterval(() => this.load(), 5 * 60_000);
  }

  /** Does the song with this id fit the filters? False when no filter is set: then nothing is lit. */
  lights(id) {
    if (!this.data || !isFiltering(this.f)) return false;
    const t = this.byId?.get(id);
    return Boolean(t && fits(t, this.f));
  }

  async load() {
    try {
      this.data = await this.client.get(`/api/repertoire?days=${this.days}`);
      this.byId = new Map(this.data.tracks.map((t) => [t.id, t]));
    } catch {
      if (!this.data) this.$('repSay').textContent = 'the repertoire is not reachable right now';
      return;
    }
    this.$('repSpan').textContent = `${this.data.tracks.length.toLocaleString()} songs · next ${this.data.days} days`;
    this.paint();
    this.onChange();
  }

  _changed() {
    this.shown = PAGE;
    const qs = writeFilters(this.f, location.search);
    // The address only: the router would mount the page again.
    history.replaceState(history.state, '', `${location.pathname}${qs}${location.hash}`);
    this.paint();
    this.onChange();
  }

  paint() {
    if (!this.data) return;
    const c = counts(this.data.tracks, this.f);
    this.$('repTempo').innerHTML = BANDS.map((b) => this._chip('tempo', b.slug, b.label, c.tempo[b.slug] || 0, rangeText(b))).join('');
    const labels = Object.entries(this.data.genres || {})
      .map(([slug, label]) => ({ slug, label, n: c.label[slug] || 0 }))
      .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
    this.$('repLabel').innerHTML = labels.map((g) => this._chip('label', g.slug, g.label, g.n)).join('');
    this.paintList();
  }

  _chip(kind, v, label, n, title = '') {
    const on = this.f[kind].has(v);
    return `<button type="button" class="rep-chip" data-kind="${kind}" data-v="${esc(v)}" aria-pressed="${on}"${!n && !on ? ' data-none' : ''}${title ? ` title="${esc(title)}"` : ''}>${esc(label)} <span class="n">${n}</span></button>`;
  }

  paintList() {
    const list = this.$('repList');
    if (!isFiltering(this.f)) {
      this.$('repSay').textContent = 'Pick a tempo or a label, or search, to see which songs fit and when they are on air.';
      list.innerHTML = '';
      this.$('repMore').hidden = true;
      return;
    }
    const hits = search(this.data.tracks, this.f);
    const soon = hits.filter((t) => t.airs?.length).length;
    this.$('repSay').textContent = hits.length
      ? `${hits.length.toLocaleString()} song${hits.length === 1 ? '' : 's'} fit · ${soon.toLocaleString()} on air in the next ${this.data.days} days`
      : 'No song fits all of that.';
    const now = this.client.now();
    list.innerHTML = hits.slice(0, this.shown).map((t) => {
      const b = bandOf(t.bpm);
      const more = t.plays > 1 ? ` <span class="rep-x">×${t.plays}</span>` : '';
      const label = this.data.genres?.[t.genre];
      return `<li class="${t.airs?.length ? '' : 'rep-later'}">
        <span class="rep-when">${esc(whenText(t.airs?.[0], now, t.duration))}${more}</span>
        <span class="ta"><span class="t">${esc(t.title)}</span><span class="a">${esc([artistOf(t), t.album].filter(Boolean).join(' · '))}</span></span>
        <span class="rep-tags">${t.bpm ? `<span class="rep-bpm" data-band="${b?.slug || ''}">${t.bpm} bpm</span>` : ''}${label ? `<span class="rep-label">${esc(label)}</span>` : ''}</span>
      </li>`;
    }).join('');
    this.$('repMore').hidden = hits.length <= this.shown;
  }

  destroy() { clearInterval(this._timer); }
}

export default Repertoire;
