/**
 * The search in Ondes, as a sonar (Ortis, 2026-12-15: « go for the sonar, with a F1 fishing animation only if the
 * player has selected an avatar, so otherwise have a transition without, and at the end both cases will end up on the
 * crate individual album look »).
 *
 * The word typed is a ping. What the library holds comes back as echoes — albums, artists, songs — each at a depth:
 * the nearer the surface, the closer the match. Pick one and it is reeled up: a listener who has a character on the
 * telegraph line fishes it out from a pier at night (their own sprite, a rod, a float, « ! », the catch); anyone else
 * sees the echo surface. Either way the Archive's Crates opens on that album (`portfolio/crates?track=<id>`).
 *
 * Data: /api/repertoire (every song, its album and artist, how often it airs this week): one request, on the first
 * ping. The top of this file is pure (no DOM) so node:test can check it.
 */
import { esc } from './util.js';
import { castUrl, parseCast } from './cast.js';
import { identity } from './telegraph.js';

/** Folded for comparing: lower case, accents off, width-folded (ｓｎｏｗ = snow), spaces squeezed. Pure. */
export function fold(s) {
  return String(s ?? '').normalize('NFKC').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[​-‍⁠]/g, '').replace(/\s+/g, ' ').trim();
}

/** How close a name is to the word: 1 the same, 0.85 it starts with it, 0.7 it holds it, 0.55 every word of it, else 0. */
export function closeness(name, q) {
  const n = fold(name);
  const w = fold(q);
  if (!n || !w) return 0;
  if (n === w) return 1;
  if (n.startsWith(w)) return 0.85;
  if (n.includes(w)) return 0.7;
  const words = w.split(' ').filter(Boolean);
  return words.length > 1 && words.every((x) => n.includes(x)) ? 0.55 : 0;
}

/**
 * The echoes for a word: albums (by their name), artists, songs — at most `max`, each pointing at one song to open
 * its crate by, the nearest first. `depth` is in metres, 12 at the surface (an exact match), deeper as the match
 * loosens and down the list. Pure.
 */
export function echoes(tracks = [], q, { max = 8 } = {}) {
  if (!fold(q)) return [];
  const albums = new Map(); // folded album + artist -> { album, artist, tracks }
  const artists = new Map();
  for (const t of tracks) {
    const key = t.album ? `${fold(t.album)}\u0001${fold(t.artist)}` : `\u0000${t.id}`;
    if (!albums.has(key)) albums.set(key, { key, album: t.album || null, artist: t.artist || '', tracks: [] });
    albums.get(key).tracks.push(t);
    const ak = fold(t.artist);
    if (ak) {
      if (!artists.has(ak)) artists.set(ak, { artist: t.artist, albums: new Map() });
      artists.get(ak).albums.set(key, (artists.get(ak).albums.get(key) || 0) + 1);
    }
  }
  // One echo per thing found: an album, an artist, a song (two songs of one album are two echoes, both leading to it).
  const out = new Map();
  const offer = (e) => { const k = `${e.kind}\u0001${fold(e.name)}\u0001${e.crate}`; const had = out.get(k); if (!had || e.score > had.score) out.set(k, e); };
  const plays = (list) => list.reduce((s, t) => s + (t.plays || 0), 0);
  const soonest = (list) => Math.min(...list.flatMap((t) => (t.airs?.length ? [t.airs[0]] : [Infinity])));
  for (const a of albums.values()) {
    if (!a.album) continue;
    const s = closeness(a.album, q);
    if (s) offer({ kind: 'album', name: a.album, artist: a.artist, score: s, crate: a.key, track: a.tracks[0], count: a.tracks.length, plays: plays(a.tracks), next: soonest(a.tracks) });
  }
  for (const ar of artists.values()) {
    const s = closeness(ar.artist, q) * 0.92;
    if (!s) continue;
    const [key] = [...ar.albums].sort((x, y) => y[1] - x[1])[0];
    const a = albums.get(key);
    offer({ kind: 'artist', name: ar.artist, artist: ar.artist, album: a.album, score: s, crate: key, track: a.tracks[0], count: a.tracks.length, plays: plays(a.tracks), next: soonest(a.tracks) });
  }
  for (const t of tracks) {
    const s = closeness(t.title, q) * 0.88;
    if (!s) continue;
    const key = t.album ? `${fold(t.album)}\u0001${fold(t.artist)}` : `\u0000${t.id}`;
    offer({ kind: 'song', name: t.title, artist: t.artist, album: t.album || null, score: s, crate: key, track: t, count: 1, plays: t.plays || 0, next: t.airs?.[0] ?? Infinity });
  }
  return [...out.values()]
    .sort((a, b) => b.score - a.score || b.plays - a.plays || a.name.localeCompare(b.name))
    .slice(0, max)
    .map((e, i) => ({ ...e, depth: Math.round(12 + (1 - e.score) * 380 + i * 6), angle: angleOf(`${e.kind}:${e.name}`) }));
}

/** A steady bearing for an echo (the same album is always found the same way), in degrees. */
export function angleOf(key) {
  let h = 7;
  for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}

/** Where an echo sits on the scope, in % from its centre: depth 12 m near the middle, 200 m at the rim. */
export function polar(e, rim = 44) {
  const r = Math.min(rim, 6 + (Math.min(e.depth, 200) / 200) * (rim - 6));
  const a = (e.angle - 90) * (Math.PI / 180);
  return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
}

/** How rare a catch is: how seldom its songs air this week. */
export function rarity(plays) {
  if (plays <= 0) return { stars: 3, word: 'rare — not on air this week' };
  if (plays <= 3) return { stars: 2, word: 'uncommon' };
  return { stars: 1, word: 'often on air' };
}

/** The Crates' address for an echo: the crate that holds its song. */
export const crateHref = (e) => `portfolio/crates?track=${encodeURIComponent(e.track.id)}`;

/* ------------------------------------------------------------------ DOM -- */
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const still = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export class Sonar {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root
   * @param {object} o.client   engine/transport.js client
   * @param {object} o.router   the site's router (go)
   */
  constructor({ root, client, router }) {
    this.root = root;
    this.client = client;
    this.router = router;
    this.tracks = null;
    this.list = [];
    this._alive = true;
    root.classList.add('sonar');
    root.innerHTML = `
      <div class="panel-head"><h2 id="snH">Sonar</h2><span class="pill">type, ping, reel one up</span></div>
      <div class="sn-body">
        <div class="sn-scope" id="snScope" aria-hidden="true">
          <i class="sn-rings"></i><i class="sn-cross"></i><i class="sn-sweep"></i><i class="sn-ping" id="snPing"></i>
          <div class="sn-blips" id="snBlips"></div>
        </div>
        <div class="sn-side">
          <form class="sn-form" id="snForm" role="search" autocomplete="off">
            <label for="snQ">Ping the library</label>
            <div class="sn-row"><input type="search" id="snQ" placeholder="an album, an artist, a song…" spellcheck="false" enterkeyhint="search"><button class="btn primary" type="submit">Ping</button></div>
          </form>
          <p class="sn-say" id="snSay" aria-live="polite">Nearer the surface is closer to your word.</p>
          <ol class="sn-list" id="snList" aria-labelledby="snH"></ol>
        </div>
      </div>`;
    this.$ = (id) => root.querySelector(`#${id}`);
    let typing;
    this.$('snQ').addEventListener('input', (e) => {
      clearTimeout(typing);
      const q = e.target.value;
      typing = setTimeout(() => this.ping(q, { quiet: true }), 260);
    });
    this.$('snForm').addEventListener('submit', (e) => { e.preventDefault(); this.ping(this.$('snQ').value); });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-echo]');
      if (b) this.reel(this.list[Number(b.dataset.echo)], b);
    });
  }

  async ping(q, { quiet = false } = {}) {
    if (!this._alive) return;
    if (!fold(q)) { this.list = []; this.paint(); this.$('snSay').textContent = 'Nearer the surface is closer to your word.'; return; }
    if (!this.tracks) {
      this.$('snSay').textContent = 'Listening…';
      try { this.tracks = (await this.client.get('/api/repertoire?days=7')).tracks || []; } catch {
        this.$('snSay').textContent = 'The sonar cannot reach the library right now.';
        return;
      }
      if (!this._alive) return;
    }
    this.list = echoes(this.tracks, q);
    if (!quiet || !this._pinged) this._pinged = true;
    // The ring goes out from the boat each ping (restarted by a reflow).
    const ring = this.$('snPing');
    ring.classList.remove('go');
    void ring.offsetWidth;
    ring.classList.add('go');
    this.paint();
    this.$('snSay').textContent = this.list.length
      ? `${this.list.length} echo${this.list.length === 1 ? '' : 'es'} for « ${q.trim()} » — pick one to reel it up.`
      : `Nothing answers « ${q.trim()} » down there.`;
  }

  paint() {
    const blips = this.$('snBlips');
    const list = this.$('snList');
    blips.replaceChildren();
    list.replaceChildren();
    this.list.forEach((e, i) => {
      const p = polar(e);
      // On the scope: a button, its name shown for the three nearest (the list beside names them all).
      const b = h('button', `sn-blip sn-${e.kind}${i < 3 ? ' named' : ''}`);
      b.type = 'button';
      b.dataset.echo = String(i);
      b.tabIndex = -1;
      b.style.left = `${p.x}%`;
      b.style.top = `${p.y}%`;
      b.style.setProperty('--d', `${i * 90}ms`);
      b.title = `${e.name} — ${e.depth} m`;
      b.append(h('i'), h('span', '', e.name));
      blips.append(b);
      const li = h('li');
      const go = h('button', `sn-item sn-${e.kind}`);
      go.type = 'button';
      go.dataset.echo = String(i);
      go.append(h('span', 'sn-depth', `${e.depth} m`), h('span', 'sn-name', e.name),
        h('span', 'sn-meta', `${e.kind === 'album' ? `album · ${e.artist}` : e.kind === 'artist' ? `artist · ${e.album || 'loose tracks'}` : `song · ${e.album || e.artist}`}`));
      li.append(go);
      list.append(li);
    });
  }

  /** The catch: fished from the pier when the listener has a character, surfaced otherwise; then its crate. */
  async reel(e, from) {
    if (!e || this._reeling) return;
    this._reeling = true;
    const go = () => { this._reeling = false; this.router.go(crateHref(e)); };
    const me = identity.get();
    const sprite = me && parseCast(me.icon) ? castUrl(me.icon) : null;
    if (still()) { go(); return; }
    if (sprite) {
      // « Throw it back » keeps them here, the sonar as it was.
      try { await fishFor(e, { sprite, cover: this.coverOf(e), name: me.name }); go(); } catch { this._reeling = false; }
      return;
    }
    // No character: the echo rises to the surface and the scope gives way.
    const blip = this.root.querySelector(`.sn-blip[data-echo="${this.list.indexOf(e)}"]`);
    this.root.classList.add('surfacing');
    blip?.classList.add('rising');
    from?.classList.add('picked');
    setTimeout(() => { this.root.classList.remove('surfacing'); go(); }, 900);
  }

  /** The album's cover, from the tower; none in the in-browser station. */
  coverOf(e) {
    if (this.client.mode !== 'tower' || !this.client.origin || !e.track?.hasArt) return null;
    return `${String(this.client.origin).replace(/\/$/, '')}/api/track/${encodeURIComponent(e.track.id)}/art`;
  }

  destroy() { this._alive = false; }
}

/**
 * The pier at night: the listener's own character stands at the end of a jetty with a rod; the line goes out, the
 * float bobs, « ! », the catch comes up out of the water and a box says what it is. Everything is placed from one
 * frame (site.css .pier-*): the planks lie on the waterline, the posts go into the water under them, the rod starts
 * at the character's hand and the line hangs from the rod's tip to the float. Resolves when the listener goes on, or
 * by itself after a moment; Esc or « Throw it back » stays here.
 */
export function fishFor(e, { sprite, cover = null, name = '' } = {}) {
  return new Promise((resolve) => {
    const dlg = h('dialog', 'pier');
    dlg.setAttribute('aria-label', `Reeling up ${e.album || e.name}`);
    const r = rarity(e.plays);
    const title = e.kind === 'album' ? e.name : e.album || e.name;
    dlg.innerHTML = `
      <div class="pier-scene" aria-hidden="true">
        <i class="pier-stars"></i><i class="pier-moon"></i><i class="pier-hills"></i><i class="pier-water"></i><i class="pier-glint"></i>
        <div class="pier-frame">
          <div class="pier-jetty"><i class="pier-planks"></i><i class="pier-post"></i><i class="pier-post"></i><i class="pier-post"></i><i class="pier-post"></i></div>
          <i class="pier-ripple"></i><i class="pier-float"></i>
          <div class="pier-catch">${cover ? `<img src="${esc(cover)}" alt="" onerror="this.remove()">` : ''}<b>${esc(title.slice(0, 2).toUpperCase())}</b></div>
          <div class="pier-angler">
            <svg class="pier-rod" viewBox="0 0 400 270"><g class="pier-gear"><path class="pier-pole" d="M8 200 L190 34"/><path class="pier-line" d="M190 34 Q 272 96 318 258"/></g></svg>
            <img class="pier-me" src="${esc(sprite)}" alt="" width="96" height="120">
            <span class="pier-bang">!</span>
          </div>
        </div>
      </div>
      <div class="pier-box" role="status">
        <p class="pier-got">${esc(name ? `${name} caught an album!` : 'You caught an album!')}</p>
        <div class="pier-row">
          <span class="pier-cover">${cover ? `<img src="${esc(cover)}" alt="" onerror="this.remove()">` : ''}<b>${esc(title.slice(0, 2).toUpperCase())}</b></span>
          <span><b class="pier-title">${esc(title)}</b><span class="pier-artist">${esc(e.artist || '')}</span>
            <span class="pier-rare">${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)} ${esc(r.word)}</span></span>
        </div>
        <div class="pier-keys"><button type="button" class="btn" data-act="back">Throw it back</button><button type="button" class="btn primary" data-act="open">Open its crate ›</button></div>
        <i class="pier-wait"></i>
      </div>`;
    document.body.append(dlg);
    let timer = 0;
    const end = (open) => {
      clearTimeout(timer);
      dlg.close();
      dlg.remove();
      resolve(open);
    };
    dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (b) end(b.dataset.act === 'open');
    });
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); end(false); });
    dlg.showModal();
    // The cast, the bite, the reel (site.css times them); the box, then the crate unless they stay.
    requestAnimationFrame(() => dlg.classList.add('go'));
    timer = setTimeout(() => {
      dlg.classList.add('caught');
      dlg.querySelector('[data-act="open"]').focus();
      timer = setTimeout(() => end(true), 3200);
    }, 2900);
  }).then((open) => { if (!open) throw Object.assign(new Error('thrown back'), { thrownBack: true }); });
}

export default Sonar;
