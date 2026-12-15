/**
 * Ported from public/crates.js (2026-09-26): mounted into the site's <main> instead
 * of owning a page, listeners removed on navigation, data through the station
 * client so it works on the Pi and on the static site alike.
 *
 * Crates: the station's library as record sleeves, sorted into the same
 * content categories the player shows (server/lib/genre.js), grouped by album.
 *
 * Deliberately NOT a jukebox (BRIEF.md: "synced station, not a jukebox —
 * nobody picks tracks"). There is no play button here. What a crate offers
 * instead is the one thing a radio can promise: when each track is next on
 * air, read from the same pure-function-of-time schedule the player uses.
 *
 * Data: /api/library (what exists — every page of it, see loadLibrary), /api/schedule
 * over the next 48h (when it plays), /api/collections (hand-picked covers and notes
 * for some crates).
 */
import { esc } from '../../ui/util.js';

const TEMPLATE = `<div class="room-head">
    <h2 id="roomTitle">Crates</h2>
    <p id="roomIntro">Loading…</p>
    <div class="chips" id="catChips" role="group" aria-label="Categories"></div>
  </div>

  <div class="crate-drawer">
    <div id="categories"><p class="empty-room">…</p></div>
    <div class="drawer-front" aria-hidden="true"><i></i><span>唱片 · crates</span></div>
  </div>

  <p class="hint">Times are in your own timezone and come from the same clock the player uses. Adding or removing music re-deals the programme, so treat anything more than a few hours out as approximate.</p>
<dialog class="desk crate-desk" id="crateDesk" aria-labelledby="crateTitle">
  <div class="desk-inner">
    <button class="close-x" type="button" data-close aria-label="Close">✕</button>
    <img class="desk-cover" id="crateCover" alt="">
    <div>
      <h3 id="crateTitle"></h3>
      <p class="meta" id="crateMeta"></p>
      <p class="blurb" id="crateNote"></p>
      <ol class="tracklist" id="crateTracks"></ol>
      <div class="actions"><a class="btn" href="radio" data-link data-close>Listen live</a> <a class="btn" id="crateOndes" href="ondes" data-link data-close title="Each song of this crate, and when it is on air over the next week">Its week on Ondes →</a>
        <a class="btn crate-dl" id="crateDl" href="#" download hidden>Download the album <span aria-hidden="true">↓</span></a>
        <a class="btn crate-get" id="crateGet" href="https://bandcamp.com" target="_blank" rel="noopener" data-external title="The album where its artist sells it">Find it on Bandcamp ↗</a></div>
    </div>
  </div>
</dialog>
<p class="hint" id="statusLine"></p>
`;

/**
 * The whole library, page by page. /api/library gives at most 500 tracks a
 * request (the tower and the in-browser station alike), and the Crates asked
 * for one page: on 2026-11-07 the tower held 3,174 tracks and the Archive
 * showed 59 of its 287 albums, none of the evening's Bandcamp albums. The
 * first page says the total; the rest are asked for together. Two pages read
 * either side of a rescan can overlap, so a track is kept once.
 *
 * @param {(path: string) => Promise<{total?: number, items?: Array}>} get
 */
export async function loadLibrary(get, { page = 500, maxPages = 40 } = {}) {
  const first = await get(`/api/library?limit=${page}&offset=0`);
  const items = [...(first?.items || [])];
  const total = Number(first?.total) || 0;
  const step = items.length;
  const offsets = [];
  for (let off = step; step && off < total && offsets.length < maxPages; off += step) offsets.push(off);
  const rest = await Promise.all(offsets.map((off) => get(`/api/library?limit=${page}&offset=${off}`)));
  for (const r of rest) items.push(...(r?.items || []));
  const seen = new Set();
  return items.filter((t) => !seen.has(t.id) && seen.add(t.id));
}

/**
 * A cover the room names itself (`/api/track/<id>/art`, or a crate's picked
 * cover under `/collections/`) is a path on the tower. On the site (Vercel,
 * tuned to the cloud tower) a bare path asked the website, which answered 404:
 * every sleeve showed a broken image. The tower client makes the API's own
 * `…Url` fields absolute (towerUrls in engine/transport.js); these two it
 * never sees. No origin (the in-browser station, or the tower serving its own
 * pages) leaves the path as it is.
 */
export function onTower(url, origin) {
  if (!url || !origin || !url.startsWith('/') || url.startsWith('//')) return url;
  return String(origin).replace(/\/$/, '') + url;
}

/**
 * What the desk offers to download (Ortis, 2026-12-15: « since I have the MP3 file playing on there already, can
 * people download it directly from there? »): the crate's tracks the tower says `dl` of — the ones on the manifest's
 * allow list (server/lib/downloads.js). Several: one zip; one: the file itself; none: nothing. Pure.
 */
export function downloadOffer(tracks, origin = null) {
  const dl = (tracks || []).filter((t) => t.dl);
  if (!dl.length) return null;
  const all = dl.length === tracks.length;
  const href = dl.length === 1 ? `/api/track/${encodeURIComponent(dl[0].id)}/download` : `/api/album/download?ids=${dl.map((t) => encodeURIComponent(t.id)).join(',')}`;
  const label = dl.length === 1 ? (all ? 'Download the track' : 'Download its one free track') : all ? 'Download the album' : `Download its ${dl.length} free tracks`;
  return { href: onTower(href, origin), label, count: dl.length, all };
}

/** Bandcamp's own search for an album (« title artist ») — where it can be bought and downloaded. Pure. */
export function bandcampSearch(words) {
  const q = String(words ?? '').replace(/\s+/g, ' ').trim();
  return q ? `https://bandcamp.com/search?q=${encodeURIComponent(q)}&item_type=a` : '';
}

/** A small steady number from a string: the same sleeve leans the same way on every visit. */
const hashOf = (s) => [...String(s)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

export async function mount(root, ctx) {
  root.insertAdjacentHTML('beforeend', TEMPLATE);
  const $ = (id) => root.querySelector('#' + id);
  const cleanups = [];
  const on = (target, ...args) => { target.addEventListener(...args); cleanups.push(() => target.removeEventListener(...args)); };
  const fold = (s) => String(s ?? '').normalize('NFKC').toLowerCase().trim();

  const el = {
    title: $('roomTitle'), intro: $('roomIntro'), chips: $('catChips'), cats: $('categories'), status: $('statusLine'),
    desk: $('crateDesk'), cover: $('crateCover'), dTitle: $('crateTitle'), meta: $('crateMeta'), note: $('crateNote'), tracks: $('crateTracks'),
  };

  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const LOOSE = '\u0000loose';

  let crates = [];
  let nextById = new Map();

  function fmtDuration(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }

  /** "now", "21:40", "Thu 09:15" — relative to the viewer's own clock. */
  function fmtNext(slot) {
    if (!slot) return null;
    const now = ctx.client.now();
    if (slot.startsAt <= now && now < slot.endsAt) return { text: 'on air now', now: true };
    const d = new Date(slot.startsAt);
    const sameDay = new Date().toDateString() === d.toDateString();
    return { text: `next ${sameDay ? '' : dayFmt.format(d) + ' '}${timeFmt.format(d)}`, now: false };
  }

  function buildCrates(tracks, picks) {
    const byKey = new Map();
    for (const t of tracks) {
      const cat = t.genreLabel || 'Unsorted';
      const album = t.album && t.album.trim() ? t.album.trim() : LOOSE;
      const key = `${cat}\u0001${album === LOOSE ? LOOSE : fold(album)}`;
      if (!byKey.has(key)) byKey.set(key, { key, category: cat, accent: t.genreAccent ?? 210, album, tracks: [] });
      byKey.get(key).tracks.push(t);
    }
    const out = [];
    for (const c of byKey.values()) {
      const artists = new Map();
      for (const t of c.tracks) artists.set(t.artist, (artists.get(t.artist) || 0) + 1);
      c.artist = c.album === LOOSE ? `${artists.size} artist${artists.size === 1 ? '' : 's'}` : [...artists.entries()].sort((a, b) => b[1] - a[1])[0][0];
      c.title = c.album === LOOSE ? `Loose tracks` : c.album;
      c.tracks.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
      const pick = picks.find((p) => p.match?.album && c.album !== LOOSE && fold(c.album).includes(fold(p.match.album)));
      c.note = pick?.note || '';
      const withArt = c.tracks.find((t) => t.hasArt);
      c.cover = onTower(pick?.cover || c.tracks.find((t) => t.artUrl)?.artUrl || (withArt ? `/api/track/${withArt.id}/art` : null), ctx.client.origin);
      c.id = pick?.id || c.key.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      out.push(c);
    }
    // Categories by size, albums before loose tracks, then by title.
    const catSize = new Map();
    for (const c of out) catSize.set(c.category, (catSize.get(c.category) || 0) + c.tracks.length);
    out.sort(
      (a, b) =>
        catSize.get(b.category) - catSize.get(a.category) ||
        a.category.localeCompare(b.category) ||
        (a.album === LOOSE) - (b.album === LOOSE) ||
        a.title.localeCompare(b.title),
    );
    return out;
  }

  function crateNext(c) {
    let best = null;
    for (const t of c.tracks) {
      const s = nextById.get(t.id);
      if (s && (!best || s.startsAt < best.startsAt)) best = s;
    }
    return best;
  }

  function sleeveHtml(c) {
    const initials = c.title.split(/\s+/).slice(0, 3).map((w) => w[0]).join('').toUpperCase();
    const cover = c.cover
      ? `<img src="${esc(c.cover)}" alt="" loading="lazy" decoding="async">`
      : `<span class="gen" style="background:linear-gradient(145deg,hsl(${c.accent} 45% 32%),hsl(${(c.accent + 40) % 360} 50% 16%))">${esc(c.album === LOOSE ? c.category : initials)}</span>`;
    const next = fmtNext(crateNext(c));
    // Records in a rack (Ortis, 2026-11-24): each sleeve stands a little askew against the one behind it, and is picked
    // up when the pointer or the keyboard comes to it; its card (title, artist, when it plays) shows only then.
    const tilt = ((hashOf(c.id) % 7) - 3) * 0.45;
    return (
      `<button type="button" class="sleeve" data-id="${esc(c.id)}" data-cat="${esc(c.category)}" style="--label:hsl(${c.accent} 70% 58%);--tilt:${tilt.toFixed(2)}deg">` +
      `<span class="sleeve-art"><span class="disc" aria-hidden="true"></span><span class="cover">${cover}</span></span>` +
      `<span class="s-cap"><span class="s-title">${esc(c.title)}</span><span class="s-artist">${esc(c.artist)} · ${c.tracks.length} track${c.tracks.length === 1 ? '' : 's'}</span>` +
      (next ? `<span class="s-next${next.now ? ' now' : ''}">${esc(next.text)}</span>` : '<span class="s-next later">later this cycle</span>') +
      `</span></button>`
    );
  }

  function render(music) {
    el.title.textContent = music.title;
    el.intro.textContent = music.intro;
    if (!crates.length) {
      el.cats.innerHTML = '<p class="empty-room">The library is empty, or still being scanned.</p>';
      return;
    }
    const cats = [...new Set(crates.map((c) => c.category))];
    el.cats.innerHTML = cats
      .map((cat) => {
        const list = crates.filter((c) => c.category === cat);
        const n = list.reduce((s, c) => s + c.tracks.length, 0);
        return (
          `<section class="category" data-cat="${esc(cat)}" aria-label="${esc(cat)}">` +
          `<div class="category-head"><h3>${esc(cat)}</h3><span class="count">${list.length} record${list.length === 1 ? '' : 's'} · ${n} tracks</span></div>` +
          `<div class="crate-row">${list.map(sleeveHtml).join('')}</div></section>`
        );
      })
      .join('');
    el.chips.innerHTML =
      `<button type="button" class="chip" data-cat="" aria-pressed="true">All</button>` +
      cats.map((c) => `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('');
    const total = crates.reduce((s, c) => s + c.tracks.length, 0);
    el.status.textContent = `${total} tracks in ${crates.filter((c) => c.album !== LOOSE).length} albums across ${cats.length} categories`;
  }

  function openCrate(id) {
    const c = crates.find((x) => x.id === id);
    if (!c) return;
    el.dTitle.textContent = c.title;
    el.meta.textContent = `${c.artist} · ${c.category} · ${c.tracks.length} tracks · ${fmtDuration(c.tracks.reduce((s, t) => s + t.duration, 0))}`;
    el.note.textContent = c.note;
    el.cover.hidden = !c.cover;
    if (c.cover) el.cover.src = c.cover;
    el.tracks.innerHTML = c.tracks
      .map((t) => {
        const n = fmtNext(nextById.get(t.id));
        const when = n ? (n.now ? '<span class="onair-tag">now</span>' : esc(n.text.replace('next ', ''))) : '—';
        const get = t.dl ? `<a class="t-dl" href="${esc(onTower(`/api/track/${encodeURIComponent(t.id)}/download`, ctx.client.origin))}" download title="Download « ${esc(t.title)} »" aria-label="Download « ${esc(t.title)} »">↓</a>` : '';
        return `<li class="${n?.now ? 'now' : ''}"><span class="idx">${when}</span><span class="t">${esc(t.title)}</span><span class="d">${fmtDuration(t.duration)}</span>${get}</li>`;
      })
      .join('');
    // Ondes' repertoire looks a week ahead where this desk looks two days (2026-12-07): the crate, searched there.
    // A crate of loose tracks has no one name to search by: no link.
    const toOndes = el.desk.querySelector('#crateOndes');
    toOndes.hidden = c.album === LOOSE;
    toOndes.href = `ondes?q=${encodeURIComponent(c.title)}`;
    // The download, straight from the tower (Ortis, 2026-12-15): for what the allow list names (downloadOffer). The
    // rest of the library is other artists' albums, which the radio plays but does not hand out: Bandcamp's own
    // search finds where the artist sells it; a crate of loose tracks searches its artist.
    const offer = downloadOffer(c.tracks, ctx.client.origin);
    const dl = el.desk.querySelector('#crateDl');
    dl.hidden = !offer;
    if (offer) {
      dl.href = offer.href;
      dl.firstChild.textContent = `${offer.label} `;
    }
    el.tracks.classList.toggle('has-dl', Boolean(offer));
    const get = el.desk.querySelector('#crateGet');
    get.href = bandcampSearch(c.album === LOOSE ? c.tracks[0]?.artist : `${c.title} ${c.artist}`);
    get.hidden = !get.href || Boolean(offer?.all);
    if (!el.desk.open) el.desk.showModal();
  }

  /** Opened from the sonar (ui/sonar.js): `?track=<id>` opens the crate that holds that song, and shows its sleeve. */
  function openFromAddress() {
    const id = new URLSearchParams(location.search).get('track');
    if (!id) return;
    const c = crates.find((x) => x.tracks.some((t) => t.id === id));
    if (!c) return;
    const sleeve = el.cats.querySelector(`.sleeve[data-id="${CSS.escape(c.id)}"]`);
    sleeve?.classList.add('found');
    sleeve?.scrollIntoView?.({ block: 'center', inline: 'center' });
    openCrate(c.id);
  }

  async function loadSchedule() {
    const from = new Date(ctx.client.now() - 2 * 3600_000).toISOString();
    const to = new Date(ctx.client.now() + 46 * 3600_000).toISOString();
    const data = await ctx.client.get(`/api/schedule?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    const now = ctx.client.now();
    nextById = new Map();
    for (const it of data.items || []) {
      if (it.endsAt <= now) continue; // already played
      if (!nextById.has(it.id)) nextById.set(it.id, { startsAt: it.startsAt, endsAt: it.endsAt });
    }
  }

  function wire() {
    el.chips.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      el.chips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
      el.cats.querySelectorAll('.category').forEach((s) => { s.hidden = Boolean(chip.dataset.cat) && s.dataset.cat !== chip.dataset.cat; });
    });
    el.cats.addEventListener('click', (e) => {
      const s = e.target.closest('.sleeve');
      if (s) openCrate(s.dataset.id);
    });
    el.desk.addEventListener('click', (e) => {
      if (e.target === el.desk || e.target.closest('[data-close]')) el.desk.close();
    });
    // Closing the desk opened by the sonar leaves the address of the room, not of that crate.
    el.desk.addEventListener('close', () => {
      if (new URLSearchParams(location.search).has('track')) history.replaceState(history.state, '', location.pathname + location.hash);
    });
  }

  await (async function boot() {
    wire();
    try {
      const [col, lib] = await Promise.all([
        ctx.client.get('/api/collections'),
        loadLibrary((p) => ctx.client.get(p)),
        loadSchedule().catch(() => {}),
      ]);
      crates = buildCrates(lib, col.music?.crates || []);
      render(col.music);
      openFromAddress();
      // The programme moves; keep the "next" times honest without a reload.
      const timer = setInterval(async () => {
        try {
          await loadSchedule();
          el.cats.querySelectorAll('.sleeve').forEach((node) => {
            const c = crates.find((x) => x.id === node.dataset.id);
            if (c) node.outerHTML = sleeveHtml(c);
          });
        } catch { /* keep the last good times */ }
      }, 60_000);
      cleanups.push(() => clearInterval(timer));
    } catch {
      el.cats.innerHTML = '<p class="empty-room">Could not load the crates.</p>';
      el.status.textContent = 'lost the tower — try again in a moment';
    }
  })();

  return () => cleanups.forEach((f) => f());
}
