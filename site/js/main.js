/**
 * Boot. Connect to the station (in-browser or a real tower), start the one
 * player and the one visualiser that live for the whole visit, then let the
 * router swap pages around them.
 */
import { connect } from './engine/transport.js';
import { Player } from './player.js';
import { Stage } from './viz/stage.js';
import { VisualSettings } from './viz/settings.js';
import { Router } from './router.js';
import { mountMinibar } from './ui/minibar.js';
import { mountCaption } from './ui/caption.js';
import { VisualsPanel } from './ui/visuals.js';
import { toast, esc } from './ui/util.js';
import { initBanner, markHalf } from './ui/banner.js';
import { ONDES_LABEL } from './labels.js';
import { atelierWanted, pulseWanted } from './world/flag.js';
import { boatVersion } from './boat/flag.js';
import { DISTRICTS, PHONE_MEDIA } from './world/layout.js';
import { DRAFT_KEY, applyPages, mergeDraft, resolveLayout } from './world/model.js';
import { resolveRef } from './refs.js';
import { watchRefLinks } from './ui/reflinks.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

initBanner();
globalThis.__markHalf = markHalf;
const settings = new VisualSettings({ reducedMotion: reduced.matches });
let sceneFn = () => null;
const ambientScene = () => {
  const b = $('mbTune')?.getBoundingClientRect();
  return { mode: 'ambient', anchor: b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null, bottomInset: $('minibar')?.offsetHeight ?? 70 };
};

// The big screen from a page that has no scene of its own (the Booth's button, F anywhere): the figure hangs
// in the middle of the room, as it does on /radio, instead of on the mini-player's button.
const bigScreenScene = () => {
  const side = Math.min(innerWidth, innerHeight) * 0.34;
  const left = (innerWidth - side) / 2;
  const top = (innerHeight - side) / 2 - 30;
  return { mode: 'radio', cover: { left, top, width: side, height: side, right: left + side, bottom: top + side }, bottomInset: $('minibar')?.offsetHeight ?? 70 };
};

const stage = new Stage($('stage'), {
  settings: () => settings.effective,
  scene: () => sceneFn() || (document.body.classList.contains('theatre') ? bigScreenScene() : ambientScene()),
  reducedMotion: reduced.matches,
});
reduced.addEventListener?.('change', (e) => { stage.reducedMotion = e.matches; });

function theatre(on = !document.body.classList.contains('theatre')) {
  document.body.classList.toggle('theatre', on);
  let exit = document.querySelector('.theatre-exit');
  if (on && !exit) {
    exit = document.createElement('button');
    exit.className = 'btn small theatre-exit';
    exit.type = 'button';
    exit.textContent = 'Exit full screen';
    exit.onclick = () => theatre(false);
    document.body.append(exit);
  } else if (!on) exit?.remove();
  try {
    if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  } catch { /* optional everywhere */ }
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) theatre(false); });

// Canopy big behind the page: the panels turn to glass so the cube shows through (site.css).
const markCanopy = (s) => document.body.classList.toggle('canopy-back', Boolean(s.layers.callmap) && s.canopy !== 'front' && s.intensity > 0);
settings.subscribe(markCanopy);
markCanopy(settings.effective);

const visuals = new VisualsPanel({ root: $('visualsPanel'), settings, openers: [$('mbVisuals')], theatre: () => theatre() });

async function boot() {
  const mapAsked = fetch(new URL('data/layout.json', document.baseURI), { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  let client;
  try {
    client = await connect({ base: document.baseURI });
  } catch (err) {
    view.innerHTML = `<div class="panel" style="margin-top:24px"><h3>The station did not start</h3>
      <p>${esc(err.message)}</p><p class="hint">The site could not read <code>station/library.json</code>. If you are opening the files directly from disk, serve the folder instead: <code>npm run site</code>.</p></div>`;
    return;
  }

  // Site identity from config.json
  const site = client.config.site || {};
  if (site.title) $('siteTitle').textContent = site.title;
  if (site.author) { $('siteAuthor').textContent = site.author; document.querySelector('.sitefoot .credit').textContent = site.author; }
  $('footMode').textContent = client.mode === 'cloud' ? 'no server — the schedule is the clock' : `tuned to ${client.origin}`;

  settings.setBroadcast(client.look);
  client.on?.('control', () => settings.setBroadcast(client.look));

  const player = new Player(client, $('audio'), { stage });
  player.start();
  stage.start();
  const minibar = mountMinibar({ player, stage });
  mountCaption(player);

  // Zone's visualiser belongs to Zone: on every Echo route it is hidden (CSS, body.on-echo)
  // and paused here, so it costs no CPU behind the paper.
  let onEcho = false;
  // On the boat the visualiser is behind the lake, never seen: it rests there too.
  const syncStage = () => (document.hidden || onEcho || document.documentElement.classList.contains('boat-on') ? stage.stop() : stage.start());
  globalThis.__echoStage = (on) => { onEcho = on; syncStage(); };
  document.addEventListener('visibilitychange', syncStage);

  // Titles of the texts, for "the score of …" links — loaded once, lazily.
  let textTitles = null;
  fetch(new URL('data/texts.json', document.baseURI)).then((r) => r.json()).then((j) => {
    textTitles = new Map((j.texts || []).map((t) => [t.slug, t.title]));
  }).catch(() => {});

  document.querySelectorAll('[data-ondes-label]').forEach((el) => { el.textContent = ONDES_LABEL; });

  // The world shell (docs/WORLD.md) is the site; only the boat stands instead of it. (Until 2026-11-25 a tab could ask
  // for the classic shell, ?classic=1.) With the boat, of world/ the site loads only the flag and the map's data
  // (layout.js, model.js), which the short links and the past versions need.
  let world = null;
  let session = null;
  try { session = sessionStorage; } catch { /* storage blocked: the flag lasts this page */ }
  // The boat (docs/BACKLOG.md F1): a parallel front, never the default, never on a phone (2026-11-22). ?boat=2 is the
  // painted boat (2026-11-30), ?boat=1 the first, CSS one. On, the map stays unloaded.
  const boatV = boatVersion({ search: location.search, storage: session, phone: matchMedia(PHONE_MEDIA).matches });
  const wantBoat = boatV > 0;
  const wantWorld = !wantBoat;

  // The map (docs/ATELIER.md): site/data/layout.json — where each window stands, and the versions
  // of the past, online or not. Without it the world keeps its designed map and there is no past.
  // Asked for at the start of boot(), alongside the station.
  const published = await mapAsked;
  const atelierOn = wantWorld && atelierWanted({ search: location.search, storage: session });
  let draft = null;
  if (atelierOn) { try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { draft = null; } }
  const shown = draft ? mergeDraft(published, draft) : published;
  // Every page, offline versions included, for the short links and the versions' own page.
  const sitePages = resolveLayout(shown, { all: true }).pages;
  // In the Atelier the offline versions are on the map too (greyed), so they can be put back online.
  // The versions of the past are a private view (Ortis, 2026-11-01): the public map has no window and
  // no tag for them; their copies stay at past/<id>/, unlisted, for the Atelier to frame.
  if (wantWorld) applyPages(resolveLayout(shown, { all: atelierOn }).pages.filter((d) => atelierOn || d.era !== 'past'));
  const pagesNow = () => (atelierOn ? DISTRICTS : sitePages);

  const ctx = {
    client, player, stage, settings, visuals, toast, theatre,
    get world() { return world; },
    config: client.config,
    setScene: (fn) => { sceneFn = fn; },
    textTitle: (slug) => textTitles?.get(slug) || null,
    get sitePages() { return pagesNow(); },
  };

  // Links written as refs (gt:Z-04) get today's address as they enter the page.
  watchRefLinks(document.body, pagesNow);

  let cleanup = null;
  const router = new Router({
    routes: [
      // In the world the home is the world itself, the camera on Radio (docs/WORLD.md, open question 2).
      { name: 'home', pattern: /^$/, load: () => (world ? import('./pages/radio.js') : import('./pages/home.js')) },
      { name: 'radio', pattern: /^radio$/, load: () => import('./pages/radio.js') },
      { name: 'ondes', pattern: /^(?:ondes|echoes)$/, load: () => import('./pages/ondes.js') },
      { name: 'playlists', pattern: /^playlists$/, load: () => import('./pages/playlists.js') },
      // The Antenna (2026-11-10): the streams and the telegraph line, in the window that was Zone's Atlas.
      // /zone, that window's address until then, still opens it. The one Atlas left is Echo's.
      { name: 'antenna', pattern: /^(?:antenna|zone)$/, load: () => import('./pages/antenna.js') },
      { name: 'atlas', pattern: /^atlas$/, load: () => import('./pages/atlas.js') },
      // A text keeps its address; the list that was here is the Livre miroir's first page since 2026-11-03,
      // and /echo/lectures alone leads to the Archive, where the book is (ecrits.js).
      { name: 'lectures', pattern: /^echo\/lectures(?:\/(?<slug>[\w-]+))?$/, load: () => import('./pages/ecrits.js') },
      // Old address of the reading section: kept alive, and moved to /echo/lectures by the page.
      { name: 'ecrits', pattern: /^ecrits(?:\/(?<slug>[\w-]+))?$/, load: () => import('./pages/ecrits.js') },
      // Before 'echo', whose /echo/<slug> would read these as articles (site-echo.mjs refuses the slugs).
      // Archives went into Articles and the Archive (2026-11-03): its address leads to the Archive.
      { name: 'archives', pattern: /^echo\/archives$/, load: () => import('./pages/portfolio.js') },
      { name: 'articles', pattern: /^echo\/articles$/, load: () => import('./pages/articles.js') },
      { name: 'presse', pattern: /^echo\/presse\/(?<id>[\w-]+)$/, load: () => import('./pages/articles.js') },
      { name: 'echo', pattern: /^echo(?:\/(?<slug>[\w-]+))?$/, load: () => import('./pages/echo.js') },
      { name: 'portfolio', pattern: /^portfolio(?:\/(?<room>[\w-]+))?$/, load: () => import('./pages/portfolio.js') },
      { name: 'booth', pattern: /^booth$/, load: () => import('./pages/booth.js') },
      // The versions of the past, each in its window (docs/ATELIER.md); the copy itself is at past/<id>/.
      { name: 'version', pattern: /^versions\/(?<id>[a-z][a-z0-9-]*)$/, load: () => import('./pages/version.js') },
      // Short links (refs.js): followed in render, before anything is drawn; the page only explains a dead one.
      { name: 'go', pattern: /^go\/(?<ref>[\w/-]+)$/, load: () => import('./pages/go.js') },
      { name: 'missing', pattern: /.*/, load: () => import('./pages/missing.js') },
    ],
    render: async (page, match, { fromPop, isCurrent = () => true }) => {
      if (match.name === 'go') {
        const hit = resolveRef(match.params.ref, pagesNow());
        if (hit?.kind === 'route') return router.go(hit.to, { replace: true });
        if (hit?.kind === 'load' || hit?.kind === 'external') { location.replace(new URL(hit.to, document.baseURI).href); return; }
      }
      try { cleanup?.(); } catch (e) { console.error(e); }
      cleanup = null;
      // In the world the map's Atlas stands on Echo's side (2026-11-01); the boat keeps it with Zone.
      const echoRoute = ['echo', 'articles', 'presse', 'lectures', 'ecrits'].includes(match.name) || (Boolean(world) && ['atlas', 'portfolio', 'archives'].includes(match.name));
      document.body.classList.toggle('on-echo', echoRoute);
      globalThis.__echoStage?.(echoRoute);
      // With the world on, the page opens in its district's window, not in <main>.
      const place = world?.show(match) || null;
      const host = place?.box || view;
      sceneFn = () => null;
      if (!place) {
        view.classList.remove('entering');
        void view.offsetWidth;
        view.classList.add('entering');
      }
      document.title = page.title ? `${page.title} — ${site.title || 'Globe Trotter'}` : (site.title || 'Globe Trotter');
      // Each page gets its own box inside <main> (or its district). A page
      // still loading when the reader moves on keeps working on its own box —
      // never on the page that replaced it — and is cleaned up the moment
      // it finishes.
      const root = document.createElement('div');
      root.className = 'page';
      host.replaceChildren(root);
      const done = (await page.mount(root, {
        ...ctx, router, params: match.params,
        setScene: (fn) => { if (isCurrent()) sceneFn = fn; },
      })) || null;
      if (!isCurrent()) { try { done?.(); } catch (e) { console.error(e); } return; }
      cleanup = done;
      // Each section has its own way in (the mood board's MB-07): site.css, by the route's name; none with less motion.
      root.dataset.enter = match.name;
      root.classList.add('page-enter');
      setTimeout(() => root.classList.remove('page-enter'), 480);
      // The window shows its page whole (world.js fitPage), and keeps it whole as it grows.
      if (place) world?.mounted(place.box);
      if (!fromPop) {
        if (place) place.focus();
        else {
          window.scrollTo({ top: 0 });
          view.focus({ preventScroll: true });
        }
      }
    },
  });
  ctx.router = router;
  if (boatV === 2) { world = (await import('./boat2/boat2.js')).mountBoat2({ router, player }); stage.stop(); }
  else if (wantBoat) { world = (await import('./boat/boat.js')).mountBoat({ router, player }); stage.stop(); }
  else if (wantWorld) world = await (await import('./world/world.js')).mountWorld({ router, site, private: atelierOn });
  // The map's editor, only for a tab that asked (?atelier=1); it never loads for anyone else.
  const atelier = world && atelierOn ? await (await import('./world/atelier.js')).mountAtelier({ world, published, draft, toast }) : null;

  /*
   * Between the map and the painted boat, in this same page (2026-12-01). Until then « Board the boat » was a new load:
   * the whole site started again — a page with no front for a second or two, the in-between screen Ortis saw — the
   * music stopped with the old page, and only then did the boat begin to build. Now the boat is built over the map,
   * comes in once it has a picture, and the map is put away (kept, not thrown out: going back is as quick). The music
   * never stops. The first boat (?boat=1) and the Atelier keep the old way, a new load.
   */
  let map = wantWorld ? world : null;
  let boat = boatV === 2 ? world : null;
  let switching = false;
  let mapBubbles = 0;
  let mapSize = '';
  const sizeNow = () => `${innerWidth}x${innerHeight}`;
  const setFront = (v) => {
    boatVersion({ search: `?boat=${v}`, storage: session });
    const u = new URL(location.href);
    if (v) u.searchParams.set('boat', String(v)); else u.searchParams.delete('boat');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  };
  const setWorld = (w) => { world = w; if (globalThis.radioTower) globalThis.radioTower.world = w; };
  function sleepMap() {
    if (!map) return;
    map.root.style.display = 'none';
    mapBubbles = map.bubbles.list.length;
    map.bubbles.setCount(0);
    mapSize = sizeNow();
    document.documentElement.classList.remove('world-on');
  }
  function wakeMap() {
    map.root.style.display = '';
    document.documentElement.classList.add('world-on');
    if (mapBubbles) map.bubbles.setCount(mapBubbles);
    // the window changed size while the map slept: it measures itself again, as on any resize
    if (mapSize && mapSize !== sizeNow()) dispatchEvent(new Event('resize'));
  }
  async function toBoat() {
    if (switching || (boat && world === boat)) return;
    if (atelier) { location.assign('?boat=2'); return; }
    switching = true;
    try {
      setFront(2);
      if (boat) boat.resume();
      else boat = (await import('./boat2/boat2.js')).mountBoat2({ router, player });
      setWorld(boat);
      stage.stop();
      // the page you were on opens on its thing aboard (or waits for « Step aboard », the first time)
      await router.resolve({ fromPop: true });
      wireBoat();
      await boat.whenShown;
      if (world === boat) sleepMap();
    } finally { switching = false; }
  }
  async function toMap() {
    if (switching || (map && world === map)) return;
    if (!boat?.pause) { location.assign('?boat=0'); return; }
    switching = true;
    try {
      setFront(0);
      if (map) wakeMap();
      else {
        applyPages(resolveLayout(shown, { all: false }).pages.filter((d) => d.era !== 'past'));
        map = await (await import('./world/world.js')).mountWorld({ router, site, private: false });
        wireMap();
      }
      boat.pause();
      setWorld(map);
      syncStage();
      await router.resolve({ fromPop: true });
    } finally { switching = false; }
  }
  const plainClick = (e) => !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
  function wireMap() {
    const a = map?.root.querySelector('.w-aboard');
    if (!a || a.dataset.wired) return;
    a.dataset.wired = '1';
    a.addEventListener('click', (e) => { if (!plainClick(e)) return; e.preventDefault(); toBoat(); });
  }
  function wireBoat() {
    const a = boat?.root.querySelector('.b2-brand');
    if (!a || a.dataset.wired) return;
    a.dataset.wired = '1';
    a.addEventListener('click', (e) => { if (!plainClick(e)) return; e.preventDefault(); toMap(); });
  }
  wireMap();
  wireBoat();

  await router.start();
  // The first page is up: now the mini-player may fetch the listener's face (Lighter step 4).
  minibar.showFace();
  // ?pulse=1 (Lighter step 5): one loop gives the page the sky of the hour and the bass (lib/pulse.js; the rules that
  // read them are html.pulse's in world.css). A proposal until Ortis says: nobody else loads the file.
  if (wantWorld && pulseWanted({ search: location.search, storage: session })) {
    document.documentElement.classList.add('pulse');
    const { createPulse } = await import('./lib/pulse.js');
    ctx.pulse = createPulse({ listen: (ts) => stage.listen(ts) }).start();
  }

  // Keys: V visuals, F full screen, M tune in / mute. Never while typing.
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, select, [contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (k === 'v') { visuals.toggle(); e.preventDefault(); }
    else if (k === 'f') { theatre(); e.preventDefault(); }
    else if (k === 'm') { player.toggle(); e.preventDefault(); }
  });

  // A tap on a notification (sw.js) while the site is open: go there with the router, so the music plays on.
  try {
    navigator.serviceWorker?.addEventListener('message', (e) => {
      if (e.data?.type === 'go' && typeof e.data.route === 'string') router.go(e.data.route.replace(/^\/+/, ''));
    });
  } catch { /* no service workers here (a private window, an old browser): nothing to listen to */ }

  // For the e2e tests and for curious listeners with a console open.
  globalThis.radioTower = { client, player, stage, settings, router, world, atelier, pulse: ctx.pulse || null, toBoat, toMap };
}

boot();
