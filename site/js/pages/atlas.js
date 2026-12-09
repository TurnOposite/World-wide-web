/**
 * /atlas — the countries I have been to, the cities I lived in, the trips.
 *
 * Since 2026-12-04 (Ortis: « every country that I've been to when hovered on
 * kind of lights up its limits, its frontiers… when you click within that, it
 * becomes bigger, you can see the cities in which I've lived or been »):
 *   the world   — every visited country is tinted; pointing at one lights its
 *                 frontier, a click flies into it. The cities lived in are pins.
 *   a country   — its cities and its trips, as pins and as the chips under the
 *                 map. « World », Esc or a click on the sea flies back out.
 * A pin opens a postcard (site/js/ui/postcards.js, or the place's own photos),
 * which unfolds into the story of that time and its work — for Novo Hamburgo,
 * the newspaper columns themselves. On a phone the card is a block under the map.
 *
 * No map library, no tiles, no third-party call: the frontiers are Natural
 * Earth's (data/countries.json, made by scripts/atlas-countries.mjs). Europe is
 * drawn a second time, magnified, over the empty South Pacific, where it hides
 * nothing (it used to sit on Siberia and ran into Asia). ui/atlas-view.js holds
 * the arithmetic. Places lived in: data/places.json; trips: data/trips.json.
 *
 * No listener point: a static site has no server-side geo-IP, and the brief
 * forbids guessing ("never guess a location").
 *
 * mapSvg, pinPoint, towerSvg and wirePins are the older one-shape map: the
 * classic front page and the share card (scripts/site-card.mjs) still draw it.
 */
import { esc } from '../ui/util.js';
import { postcardSvg } from '../ui/postcards.js';
import { coords } from './zone.js';
import { W, H, WORLD as WORLD_CAM, EU, EU_BOX, EU_CAM, globe, onPaper, worldPoint, countryCam, between, placeLabels, worldPicks } from '../ui/atlas-view.js';

export const title = 'Atlas';

let DATA = null;

async function load() {
  if (DATA) return DATA;
  const get = async (f) => { const r = await fetch(new URL(`data/${f}.json`, document.baseURI)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); };
  const [map, lived, trips] = await Promise.all([get('countries'), get('places'), get('trips').catch(() => null)]);
  const data = { map, places: [...(lived.places || []), ...(trips?.places || [])] };
  if (trips) DATA = data; // without them the page still works, and the next visit asks again
  return data;
}

export const project = (lat, lon) => ({ x: lon + 180, y: 90 - lat });

/** The Atlas page's window on the world: lon −130…150, lat 76…−50. */
export const VIEW = [50, 14, 280, 126];
/** Europe, in projected units, and where its magnified copy sits. */
export const EUROPE = { x: 173, y: 28, w: 29, h: 21 };
export const INSET = { x: 236, y: 18, s: 2 };

export const inEurope = (p) => {
  const { x, y } = project(p.lat, p.lon);
  return x >= EUROPE.x && x <= EUROPE.x + EUROPE.w && y >= EUROPE.y && y <= EUROPE.y + EUROPE.h;
};

/** Where a place is drawn: on the world, or inside the Europe inset. */
export function pinPoint(p) {
  const { x, y } = project(p.lat, p.lon);
  if (!inEurope(p)) return { x, y, inset: false };
  return { x: INSET.x + (x - EUROPE.x) * INSET.s, y: INSET.y + (y - EUROPE.y) * INSET.s, inset: true };
}

let mapSeq = 0;

export function mapSvg(world, places, origin, { compact = false, view = null } = {}) {
  const id = `wm${++mapSeq}`;
  const [vx, vy, vw, vh] = view || (compact ? world.viewBox : VIEW);
  const grid = [];
  for (let x = 60; x < 360; x += 30) grid.push(`<line x1="${x}" y1="${vy}" x2="${x}" y2="${vy + vh}"/>`);
  for (const lat of [66.5, 23.5, 0, -23.5]) { const y = 90 - lat; grid.push(`<line x1="${vx}" y1="${y}" x2="${vx + vw}" y2="${y}"${lat === 0 ? ' class="eq"' : ''}/>`); }

  const iw = EUROPE.w * INSET.s;
  const ih = EUROPE.h * INSET.s;
  // The leader lines join the facing edges, whichever side of Europe the inset sits on.
  const right = INSET.x > EUROPE.x;
  const ix = right ? INSET.x : INSET.x + iw;
  const ex = right ? EUROPE.x + EUROPE.w : EUROPE.x;
  const lead = `M${ix} ${INSET.y} L${ex} ${EUROPE.y} M${ix} ${INSET.y + ih} L${ex} ${EUROPE.y + EUROPE.h}`;
  const inset = `<g class="eu-lead" aria-hidden="true">
      <rect x="${EUROPE.x}" y="${EUROPE.y}" width="${EUROPE.w}" height="${EUROPE.h}" rx=".6"/>
      <path d="${lead}"/></g>
    <g class="inset" aria-hidden="true">
      <rect class="inset-bg" x="${INSET.x}" y="${INSET.y}" width="${iw}" height="${ih}" rx="1.2"/>
      <svg x="${INSET.x}" y="${INSET.y}" width="${iw}" height="${ih}" viewBox="${EUROPE.x} ${EUROPE.y} ${EUROPE.w} ${EUROPE.h}">
        <use href="#${id}-land" class="map-land" style="stroke-width:.12"/></svg>
      <rect class="inset-edge" x="${INSET.x}" y="${INSET.y}" width="${iw}" height="${ih}" rx="1.2"/>
      ${compact ? '' : `<text class="inset-label" x="${INSET.x + 1.6}" y="${INSET.y + ih - 1.6}">Europe ×${INSET.s}</text>`}</g>`;

  const pins = places.map((p, i) => {
    const { x, y } = pinPoint(p);
    const [nx, ny] = p.nudge || [2.6, 1];
    const anchor = p.anchor === 'end' ? ' text-anchor="end"' : '';
    return `<g class="pin k-${esc(p.kind || 'lived')}" data-i="${i}" data-slug="${esc(p.slug || '')}" tabindex="0" role="button" aria-label="${esc(p.city)}, ${esc(p.country)}">
      <circle class="halo" cx="${x}" cy="${y}" r="2.1"/><circle class="dot" cx="${x}" cy="${y}" r=".95"/>
      ${compact ? '' : `<text x="${x + nx}" y="${y + ny}"${anchor}>${esc(p.city)}</text>`}
      <circle class="hit" cx="${x}" cy="${y}" r="3.4"/></g>`;
  }).join('');

  return `<svg class="world-map" viewBox="${vx} ${vy} ${vw} ${vh}" role="group" aria-label="World map of the places where life and work happened">
    <defs><g id="${id}-land">${world.paths.map((d) => `<path d="${d}"/>`).join('')}</g></defs>
    <g class="atlas-grat">${grid.join('')}</g>
    <use href="#${id}-land" class="map-land"/>
    ${inset}${towerSvg(origin)}${pins}</svg>`;
}

/** The tower's point, pulsing with the logo's waves — in the Europe inset when it is in Europe, like any pin. */
export function towerSvg(origin) {
  if (!origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lon)) return '';
  const { x, y } = pinPoint(origin);
  return `<g class="tower-pin" data-lat="${origin.lat}" data-lon="${origin.lon}" role="img" aria-label="Radio Tower broadcasts from ${esc(origin.place || coords(origin))}">
      <circle class="wave" cx="${x}" cy="${y}" r="3"/><circle class="wave" cx="${x}" cy="${y}" r="3"/><circle class="wave" cx="${x}" cy="${y}" r="3"/>
      <circle class="core" cx="${x}" cy="${y}" r=".8"/></g>`;
}

/** A dossier link is a path on this site or an https URL — never javascript: or data:. */
export const safeLink = (href) => (typeof href === 'string' && (/^https:\/\//.test(href) || /^[\w\-./#]+$/.test(href)) ? href : null);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };

function projectsHtml(p) {
  const list = (p.projects || []).filter((pr) => pr.name && pr.name !== '—');
  if (!list.length) return '';
  return `<ul class="pc-work">${list.map((pr) => {
    const link = safeLink(pr.link);
    const place = link && /^atlas#([\w-]+)$/.exec(link);
    const name = place ? `<button type="button" class="pc-jump" data-place="${esc(place[1])}">${esc(pr.name)}</button>`
      : link ? `<a href="${esc(link)}"${/^https:/.test(link) ? ' target="_blank" rel="noopener"' : ' data-link'}>${esc(pr.name)}</a>` : esc(pr.name);
    return `<li><b>${name}${pr.status && pr.status !== 'verified' ? `<i>${esc(pr.status)}</i>` : ''}</b><span>${esc(pr.what)}</span></li>`;
  }).join('')}</ul>`;
}

/** The sights inside a city: names only, each backed by at least one of Ortis's own photos. */
function spotsHtml(p) {
  const list = p.spots || [];
  if (!list.length) return '';
  return `<section class="pc-spots"><h3>In and around ${esc(p.city)}</h3><ul>${list.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></section>`;
}

function pressHtml(press) {
  if (!press) return '';
  const col = press.column;
  const ser = press.series;
  const first = col?.items?.[0]?.date;
  const last = col?.items?.[col.items.length - 1]?.date;
  return `<section class="pc-press" aria-label="Articles, ${esc(press.outlet)}">
    ${col ? `<h3>${esc(col.title)}</h3>
      <p class="pc-sub">${col.items.length} columns · ${esc(press.outlet)} · ${day(first)} to ${day(last)} 2024 · in Portuguese</p>
      <div class="clips" tabindex="0" aria-label="The columns, scroll sideways">${col.items.map((c) => `<a class="clip" href="${esc(c.pages[0])}" target="_blank" rel="noopener" title="${esc(c.title)}">
        <img src="${esc(c.thumb)}" alt="" loading="lazy" decoding="async" width="120" height="165"><span class="d">${day(c.date)}</span><span class="t">${esc(c.title)}</span></a>`).join('')}</div>` : ''}
    ${ser ? `<h3>${esc(ser.title)}</h3><p class="pc-sub">a series in ${ser.items.length} RER B stops</p>
      <ol class="rer">${ser.items.map((s) => `<li><a href="${esc(s.pages[0])}" target="_blank" rel="noopener"><span class="stn" aria-hidden="true"></span><b>${esc(s.stop.split(',')[0])}</b><span>${esc(s.title)} · ${day(s.date)}</span></a>${s.pages[1] ? `<a class="p2" href="${esc(s.pages[1])}" target="_blank" rel="noopener" aria-label="${esc(s.title)}, continued">continued</a>` : ''}</li>`).join('')}</ol>` : ''}
  </section>`;
}

/** Cancellation lines and the years, as a postmark over the corner of the picture. */
function stampSvg(p) {
  const yrs = (p.years || '').replace(/\s+/g, ' ').trim();
  const big = (yrs.match(/\d{4}/g) || []).slice(-1)[0] || '·';
  const ring = `${p.city} · ${p.country} ·`.toUpperCase();
  return `<svg class="pc-stamp" viewBox="0 0 64 64" aria-hidden="true">
    <defs><path id="pcs-${esc(p.slug)}" d="M32 32 m-23 0 a23 23 0 1 1 46 0 a23 23 0 1 1 -46 0"/></defs>
    <circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="32" cy="32" r="18" fill="none" stroke="currentColor" stroke-width=".8"/>
    <text font-size="5.6" letter-spacing=".9"><textPath href="#pcs-${esc(p.slug)}">${esc(ring)}</textPath></text>
    <text x="32" y="35.5" text-anchor="middle" font-size="10.5" font-weight="700">${esc(big)}</text></svg>`;
}

/**
 * The card's picture: the place's own (`photo`), else its first photo's small copy (22 KB, there at once) with the
 * large one beside it (`big`), which sharpen() swaps in once loaded where the screen has the pixels for it.
 */
export function faceOf(p) {
  if (p?.photo && safeLink(p.photo)) return { src: p.photo };
  const f = (p?.photos || []).find((x) => safeLink(x.src));
  if (!f) return null;
  const small = safeLink(f.thumb);
  return small && small !== f.src ? { src: small, big: f.src } : { src: f.src };
}

/** Is the small copy too few pixels for where it is drawn? A quarter of slack: a slightly soft picture beats 200 KB. */
export const wantsBig = (cssWidth, naturalWidth, dpr = 1) => naturalWidth > 0 && cssWidth * dpr > naturalWidth * 1.25;

/** The card's full contents for one place. */
export function dossierHtml(p) {
  if (!p) return '';
  const shots = (p.photos || []).filter((f) => safeLink(f.src));
  const face = faceOf(p);
  const pic = face ? `<img src="${esc(face.src)}"${face.big ? ` data-big="${esc(face.big)}"` : ''} alt="${esc(shots[0]?.alt || p.city)}" decoding="async">` : postcardSvg(p.slug);
  const story = (p.story || []).map((s) => `<p>${esc(s)}</p>`).join('');
  return `<div class="pc-img"><div class="pc-pic">${pic}</div><div class="pc-name"><h2 class="place">${esc(p.city)}</h2><span>${esc(p.region ? `${p.region}, ${p.country}` : p.country)}</span></div>${stampSvg(p)}</div>
    <div class="pc-head"><span class="pc-badge k-${esc(p.kind || 'lived')}">${esc(p.badge || '')}</span>${p.years ? `<span class="years">${esc(p.years)}</span>` : ''}</div>
    <div class="pc-more"><div class="pc-more-in">
      ${story ? `<div class="pc-story">${story}</div>` : ''}
      ${shots.length > 1 ? `<div class="clips shots" tabindex="0" aria-label="Photos, ${esc(p.city)}, scroll sideways">${shots.map((f) => `<a class="clip shot" href="${esc(f.src)}" target="_blank" rel="noopener">
        <img src="${esc(safeLink(f.thumb) || f.src)}" alt="${esc(f.alt || '')}" loading="lazy" decoding="async" width="150" height="112"></a>`).join('')}</div>` : ''}
      ${spotsHtml(p)}
      ${projectsHtml(p)}
      ${pressHtml(p.press)}
    </div></div>`;
}

/**
 * Wire every pin of a map. `on` is either one function (called with the place
 * whenever a pin is hovered, focused or clicked — the home page's mini-map) or
 * an object of handlers { enter, leave, focus, blur, click }.
 */
export function wirePins(svgRoot, places, on) {
  const h = typeof on === 'function' ? { enter: on, focus: on, click: on } : on;
  svgRoot.querySelectorAll('.pin').forEach((g) => {
    const i = Number(g.dataset.i);
    const mark = () => svgRoot.querySelectorAll('.pin').forEach((x) => x.classList.toggle('on', x === g));
    const call = (k, e) => { if (h[k]) { if (k !== 'leave' && k !== 'blur') mark(); h[k](places[i], i, g, e); } };
    g.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' || e.pointerType === 'pen') call('enter', e); });
    g.addEventListener('pointerleave', (e) => call('leave', e));
    g.addEventListener('focus', (e) => call('focus', e));
    g.addEventListener('blur', (e) => call('blur', e));
    g.addEventListener('click', (e) => call('click', e));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); call('click', e); } });
  });
}

/** The whole drawing: the land, the visited countries, Europe's copy, the pins (placed by mount's draw()). */
export function atlasSvg(map, places) {
  const path = (cc, c) => `<path class="co" data-cc="${cc}" d="${c.d}"/>`;
  const all = Object.entries(map.countries);
  const land = `<path class="map-land" d="${map.land}"/>${all.map(([cc, c]) => path(cc, c)).join('')}`;
  // The cities lived in are drawn last: where two pins touch, the tap is theirs.
  const order = places.map((p, i) => [p, i]).sort(([a], [b]) => (b.kind === 'trip') - (a.kind === 'trip'));
  // Every place sends out a wave (Ortis, 2026-12-09: « something emitting from the zones where I've been »): one for a
  // trip, two for a city lived in, each on its own beat so that the map shimmers rather than blinks.
  const beat = (i, k) => `style="--d:-${(((i * 0.618) % 1) * 4 + k * 2).toFixed(2)}s"`;
  const pins = order.map(([p, i]) => `<g class="pin k-${esc(p.kind || 'lived')}" data-i="${i}" data-slug="${esc(p.slug || '')}" data-cc="${esc(p.cc || '')}" tabindex="0" role="button" aria-label="${esc(p.city)}, ${esc(p.country)}">
      <circle class="emit" r="6" ${beat(i, 0)}/>${p.kind === 'trip' ? '' : `<circle class="emit" r="6" ${beat(i, 1)}/>`}<circle class="glow" r="8"/>
      <circle class="halo" r="7.5"/><circle class="dot" r="${p.kind === 'trip' ? 3.4 : 4}"/><text>${esc(p.city)}</text><circle class="hit" r="11"/></g>`).join('');
  // Every trip is a dot on the world, so that a country says how much there is in it; the pins wait inside.
  const at = places.filter((p) => p.kind === 'trip').map(worldPoint);
  const dots = at.map((q) => `<circle cx="${q.x.toFixed(2)}" cy="${q.y.toFixed(2)}" r=".5"/>`).join('');
  const glows = at.map((q) => `<circle cx="${q.x.toFixed(2)}" cy="${q.y.toFixed(2)}" r="1"/>`).join('');
  return `<svg class="world-map at-map" viewBox="0 0 ${W} ${H}" role="group" aria-label="Map of the countries visited and the places lived in">
    <defs><clipPath id="at-eu"><rect x="${EU_BOX.x}" y="${EU_BOX.y}" width="${EU_BOX.w}" height="${EU_BOX.h}" rx="1.2"/></clipPath></defs>
    <rect class="at-sea" width="${W}" height="${H}"/>
    <g class="at-globe" aria-hidden="true">${land}</g>
    <g class="at-eu" aria-hidden="true">
      <rect class="eu-from" x="${(EU.x - WORLD_CAM.x).toFixed(1)}" y="${(EU.y - WORLD_CAM.y).toFixed(1)}" width="${EU.w}" height="${EU.h}" rx=".6"/>
      <path class="eu-from" d="M${EU_BOX.x + EU_BOX.w} ${EU_BOX.y} L${(EU.x - WORLD_CAM.x).toFixed(1)} ${(EU.y + EU.h - WORLD_CAM.y).toFixed(1)}"/>
      <rect class="inset-bg" x="${EU_BOX.x}" y="${EU_BOX.y}" width="${EU_BOX.w}" height="${EU_BOX.h}" rx="1.2"/>
      <g clip-path="url(#at-eu)"><g transform="${matrix(EU_CAM)}">${land}</g></g>
      <rect class="inset-edge" x="${EU_BOX.x}" y="${EU_BOX.y}" width="${EU_BOX.w}" height="${EU_BOX.h}" rx="1.2"/></g>
    <g class="at-glows" aria-hidden="true">${glows}</g><g class="at-dots" aria-hidden="true">${dots}</g>
    <g class="at-pins">${pins}</g></svg>`;
}

/** A camera as an SVG transform, on paths in hundredths of a degree. */
const matrix = (c) => `matrix(${(c.kx / 100).toFixed(6)} 0 0 ${(c.ky / 100).toFixed(6)} ${(-c.x * c.kx).toFixed(3)} ${(-c.y * c.ky).toFixed(3)})`;

export async function mount(root) {
  root.innerHTML = `<div class="page-head win-name"><h1>Atlas</h1></div>
    <div class="atlas">
      <div class="mapbox" id="aMap"><p class="empty">…</p>
        <div class="atl-head" id="aHead"><button type="button" class="at-back" id="aBack" hidden>← World</button><p class="at-name" id="aName" aria-live="polite"></p></div>
        <article class="postcard" id="aDossier" aria-live="polite" hidden></article></div>
      <nav class="atlas-index" id="aIndex" aria-label="Countries and places"></nav>
    </div>`;
  let data;
  try { data = await load(); } catch {
    const p = root.querySelector('.empty');
    if (p) p.textContent = 'The map did not load. Try again in a moment.';
    return () => {};
  }
  const { map, places } = data;
  const box = root.querySelector('#aMap');
  const card = root.querySelector('#aDossier');
  const index = root.querySelector('#aIndex');
  const back = root.querySelector('#aBack');
  const nameEl = root.querySelector('#aName');

  box.querySelector('.empty').remove();
  box.insertAdjacentHTML('afterbegin', atlasSvg(map, places));
  const svg = box.querySelector('svg');
  const globeG = svg.querySelector('.at-globe');
  const pinEls = places.map((_, i) => svg.querySelector(`.pin[data-i="${i}"]`)); // by place: the drawing has its own order

  /** Each visited country: its name as places.json writes it, its places (lived first), by name. */
  const nations = Object.keys(map.countries).map((cc) => {
    const at = places.map((p, i) => ({ p, i })).filter(({ p }) => p.cc === cc);
    return { cc, name: at[0]?.p.country || map.countries[cc].name, at, lived: at.some(({ p }) => p.kind === 'lived') };
  }).filter((n) => n.at.length).sort((a, b) => a.name.localeCompare(b.name));
  const nation = (cc) => nations.find((n) => n.cc === cc) || null;
  /** What is inside, before going in: « Portugal · Lisbon, Cascais ». */
  const cities = (n) => { const all = n.at.map(({ p }) => p.city); return all.length > 5 ? `${all.slice(0, 4).join(', ')} and ${all.length - 4} more` : all.join(', '); };
  const count = (n) => `${n.at.length} place${n.at.length === 1 ? '' : 's'}`;

  const cleanups = [];
  const on = (t, ...a) => { t.addEventListener(...a); cleanups.push(() => t.removeEventListener(...a)); };
  const narrow = window.matchMedia('(max-width: 759px)');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  let current = -1;
  let pinned = false;
  let hideT = 0;
  let openT = 0;

  const pinEl = (i) => svg.querySelector(`.pin[data-i="${i}"]`);

  /* ---- the camera: the world, or one country ---- */
  let cam = { ...WORLD_CAM };
  let here = null; // the country the camera is on, or null for the world
  let flight = 0;
  let labelled = [];

  /** Pixels per paper unit: the pins and their names keep their size on screen at any zoom, in any window. */
  const px = () => Math.max(0.2, Math.min((svg.clientWidth || W) / W, (svg.clientHeight || H) / H));
  /** The world's pins, most important first: worldPicks() on this window's pixels. A trip whose name finds no room stays a dot. */
  let worldOrder = [];
  let onWorld = new Set();
  function pickWorld(u) {
    const pts = places.map((p) => { const q = worldPoint(p); return { x: q.x / u, y: q.y / u }; });
    const picks = worldPicks(places, pts, { gap: 30, touch: 5 });
    // On a phone the world carries no names: the spacing alone decides.
    const fit = narrow.matches ? picks : placeLabels(picks.map((i) => ({ ...pts[i], text: places[i].city })), { w: W / u, h: H / u, size: 12 });
    const firstOf = new Set(places.map((p) => p.cc).map((cc) => picks.find((i) => places[i].cc === cc)));
    worldOrder = picks.filter((i, k) => fit[k] || places[i].kind !== 'trip' || firstOf.has(i));
    onWorld = new Set(worldOrder);
  }
  const shown = (i) => (here ? places[i].cc === here : onWorld.has(i));

  function draw({ names = true } = {}) {
    const u = 1 / px();
    if (names) pickWorld(u);
    globeG.setAttribute('transform', matrix(cam));
    if (!here) {
      svg.querySelector('.at-dots').style.setProperty('--r', `${(2.3 * u).toFixed(3)}px`);
      svg.querySelector('.at-glows').style.setProperty('--r', `${(6 * u).toFixed(3)}px`);
    }
    const small = narrow.matches && !here ? 0.65 : 1; // a phone's world is 340 px wide
    const flat = cam.kx === 1;
    const at = places.map((p) => (flat && !here ? worldPoint(p) : onPaper(globe(p), cam)));
    pinEls.forEach((g, i) => {
      const on = shown(i);
      g.style.display = on ? '' : 'none';
      if (on) g.setAttribute('transform', `translate(${at[i].x.toFixed(2)} ${at[i].y.toFixed(2)}) scale(${(u * small).toFixed(4)})`);
    });
    if (names) {
      const size = 12;
      const list = here ? places.map((p, i) => i).filter(shown).sort((a, b) => (places[a].kind === 'trip') - (places[b].kind === 'trip')) : worldOrder;
      // On a phone the world's names would cover it; a country's fit.
      const fit = narrow.matches && !here ? list.map(() => null)
        : placeLabels(list.map((i) => ({ x: at[i].x / u, y: at[i].y / u, text: places[i].city })), { w: W / u, h: H / u, size });
      labelled = list.map((i, k) => [i, fit[k]]);
      for (const [i, l] of labelled) {
        const t = pinEls[i].querySelector('text');
        t.setAttribute('x', l ? l.dx : 8);
        t.setAttribute('y', l ? l.dy : 4);
        t.setAttribute('text-anchor', l ? l.anchor : 'start');
        pinEls[i].classList.toggle('mute', !l);
      }
    }
  }

  function light(cc) {
    svg.querySelectorAll('.co').forEach((c) => c.classList.toggle('lit', c.dataset.cc === cc));
    index.querySelectorAll('[data-cc]').forEach((c) => c.classList.toggle('lit', c.dataset.cc === cc));
    const n = nation(here || cc);
    nameEl.textContent = !n ? '' : `${n.name} · ${here ? count(n) : cities(n)}`;
  }

  /* A flight (a click, or Esc) puts a new chip or a pin under a pointer that has not moved: that is not pointing at it. */
  let last = null;
  let parked = null; // set by go()
  for (const ev of ['pointermove', 'pointerdown']) on(root, ev, (e) => { last = [e.clientX, e.clientY]; });
  const atRest = (e) => {
    if (parked && Math.hypot(e.clientX - parked[0], e.clientY - parked[1]) >= 4) parked = null;
    return Boolean(parked);
  };

  function chips() {
    const n = nation(here);
    index.innerHTML = n
      ? n.at.map(({ p, i }) => `<button type="button" class="ai-chip k-${esc(p.kind || 'lived')}" data-i="${i}" aria-pressed="false"><b>${esc(p.city)}</b>${p.years ? `<span>${esc(p.years)}</span>` : ''}</button>`).join('')
      : nations.map((c) => `<button type="button" class="ai-chip ${c.lived ? 'k-lived' : 'k-trip'}" data-cc="${c.cc}"><b>${esc(c.name)}</b></button>`).join('');
  }

  /** Fly to a country (its ISO code), or back to the world (null). */
  function go(cc, { still = false } = {}) {
    const n = cc ? nation(cc) : null;
    if (cc && !n) return;
    hide();
    here = cc;
    parked = last;
    const from = cam;
    const to = n ? countryCam(map.countries[cc].box, n.at.map(({ p }) => p)) : { ...WORLD_CAM };
    svg.classList.toggle('near', Boolean(cc));
    svg.querySelectorAll('.co').forEach((c) => c.classList.toggle('here', c.dataset.cc === cc));
    back.hidden = !cc;
    chips();
    light(null);
    warm(n);
    cancelAnimationFrame(flight);
    if (still || reduce.matches) { cam = to; svg.classList.remove('flying'); draw(); return; }
    svg.classList.add('flying');
    draw({ names: false }); // the pins change now, not at the first frame: the keyboard may ask for one before it
    const t0 = performance.now();
    const ms = 620;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      cam = between(from, to, t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
      if (t >= 1) { svg.classList.remove('flying'); draw(); return; }
      draw({ names: false });
      flight = requestAnimationFrame(step);
    };
    flight = requestAnimationFrame(step);
  }
  cleanups.push(() => cancelAnimationFrame(flight));

  const mark = (i) => {
    svg.querySelectorAll('.pin').forEach((x) => x.classList.toggle('on', Number(x.dataset.i) === i));
    index.querySelectorAll('.ai-chip').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.i) === i)));
    box.classList.toggle('has-card', i >= 0);
  };

  /** Float the card beside its pin, inside the map where it can. */
  function place() {
    if (current < 0 || narrow.matches) { card.style.left = card.style.top = ''; return; }
    const pin = pinEl(current)?.querySelector('.dot');
    if (!pin) return;
    const b = box.getBoundingClientRect();
    const r = pin.getBoundingClientRect();
    const px = r.left + r.width / 2 - b.left;
    const py = r.top + r.height / 2 - b.top;
    // A long card scrolls inside: its last line stays above the window's lower edge.
    const floor = root.closest('.w-box')?.getBoundingClientRect().bottom;
    if (floor) card.style.setProperty('--pc-room', `${Math.max(150, Math.round(floor - b.top - 8 - 12 - 126 - (card.querySelector('.pc-head')?.offsetHeight || 40)))}px`);
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const gap = 22;
    let left = px + gap + cw <= b.width - 8 ? px + gap : px - gap - cw;
    left = Math.max(8, Math.min(left, b.width - cw - 8));
    let top = py - 70;
    top = Math.max(8, Math.min(top, b.height - ch - 8));
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    card.classList.toggle('flip', left < px);
  }

  function show(i, { open = false } = {}) {
    clearTimeout(hideT);
    if (!shown(i)) go(places[i].cc, { still: true });
    if (i !== current) {
      // glide from pin to pin while a card is up; appear in place otherwise
      card.classList.toggle('moving', current >= 0 && !narrow.matches);
      current = i;
      card.innerHTML = `<button type="button" class="pc-close" aria-label="Close the card">✕</button>${dossierHtml(places[i])}`;
      card.classList.remove('open');
      card.hidden = false;
      card.classList.remove('in');
      // next frame: let the card be measured closed, then fade it in where it belongs
      requestAnimationFrame(() => card.classList.add('in'));
    }
    mark(i);
    if (open || narrow.matches) expand();
    place();
  }

  /** An open card's picture, sharp: the large copy replaces the small one once it is loaded, never before (no blank). */
  function sharpen() {
    const img = card.querySelector('.pc-pic img[data-big]');
    if (!img || navigator.connection?.saveData) return;
    const swap = () => {
      if (!img.isConnected || !wantsBig(img.clientWidth, img.naturalWidth, window.devicePixelRatio || 1)) return;
      const big = new Image();
      big.decoding = 'async';
      big.src = img.dataset.big;
      big.decode().then(() => { if (img.isConnected) { img.src = big.src; img.removeAttribute('data-big'); } }, () => {});
    };
    if (img.complete && img.naturalWidth) swap(); else img.addEventListener('load', swap, { once: true });
  }

  /** Inside a country, its cards' pictures are fetched while nothing else happens, so each card opens with its picture. */
  const warmed = new Set();
  function warm(n) {
    if (!n || navigator.connection?.saveData) return;
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 400));
    idle(() => {
      if (here !== n.cc) return;
      for (const { p } of n.at.slice(0, 16)) {
        const u = faceOf(p)?.src;
        if (!u || warmed.has(u)) continue;
        warmed.add(u);
        const im = new Image();
        im.fetchPriority = 'low';
        im.src = u;
      }
    });
  }

  function expand() {
    clearTimeout(openT);
    if (card.classList.contains('open')) return;
    card.classList.add('open');
    sharpen();
    place();
    // the card grows; keep following its pin while it does
    if (!reduce.matches) { const t0 = performance.now(); const f = (t) => { place(); if (t - t0 < 520) requestAnimationFrame(f); }; requestAnimationFrame(f); }
  }

  function hide() {
    clearTimeout(openT);
    clearTimeout(hideT);
    if (current < 0) return;
    current = -1;
    pinned = false;
    card.hidden = true;
    card.classList.remove('open', 'in');
    mark(-1);
  }
  /* Closing a card that holds the focus gives it back to its pin, without opening the card again. */
  let quiet = false;
  function close() {
    const pin = card.contains(document.activeElement) ? pinEl(current) : null;
    hide();
    quiet = true;
    pin?.focus({ preventScroll: true });
    quiet = false;
  }
  const hideSoon = (ms = 280) => { if (pinned || narrow.matches) return; clearTimeout(hideT); hideT = setTimeout(hide, ms); };

  wirePins(svg, places, {
    enter: (p, i, g, e) => { if (narrow.matches || atRest(e)) return; show(i); clearTimeout(openT); openT = setTimeout(expand, 650); },
    leave: () => { clearTimeout(openT); hideSoon(); },
    focus: (p, i) => { if (!quiet) show(i, { open: true }); },
    blur: (p, i, g, e) => { if (!card.contains(e.relatedTarget)) hideSoon(400); },
    click: (p, i) => {
      pinned = true;
      show(i, { open: true });
      if (narrow.matches) card.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'nearest' });
    },
  });

  on(card, 'pointerenter', () => { clearTimeout(hideT); expand(); });
  on(card, 'pointerleave', () => hideSoon(360));
  on(card, 'focusout', (e) => { if (!card.contains(e.relatedTarget) && !e.relatedTarget?.closest?.('.pin')) hideSoon(400); });
  on(card, 'click', (e) => {
    if (e.target.closest('.pc-close')) { close(); return; }
    const jump = e.target.closest('[data-place]');
    if (jump) {
      const j = places.findIndex((p) => p.slug === jump.dataset.place);
      if (j >= 0) { show(j, { open: true }); pinned = true; } // in another country, show() flies there and unpins
    }
  });
  // A vertical wheel over the strip of clippings scrolls it sideways.
  on(card, 'wheel', (e) => {
    const strip = e.target.closest('.clips');
    if (!strip || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const max = strip.scrollWidth - strip.clientWidth;
    if ((e.deltaY < 0 && strip.scrollLeft <= 0) || (e.deltaY > 0 && strip.scrollLeft >= max)) return;
    e.preventDefault();
    strip.scrollLeft += e.deltaY;
  }, { passive: false });

  on(svg, 'pointerover', (e) => { if (e.pointerType !== 'touch') light(e.target.closest?.('.co, .pin')?.dataset.cc || null); });
  on(svg, 'pointerleave', () => light(null));
  on(svg, 'click', (e) => {
    if (e.target.closest('.pin')) return;
    const cc = e.target.closest('.co')?.dataset.cc || null;
    // Another country in view is a step sideways; the sea, or a land not visited, is the way out.
    if (cc && cc !== here) go(cc);
    else if (!cc && here) go(null);
  });
  const leave = () => { const was = here; go(null); index.querySelector(`[data-cc="${was}"]`)?.focus({ preventScroll: true }); };
  on(back, 'click', leave);

  on(index, 'pointerover', (e) => {
    const c = e.target.closest('.ai-chip');
    if (c?.dataset.cc) { light(c.dataset.cc); return; }
    if (!c || e.pointerType !== 'mouse' || narrow.matches || atRest(e)) return;
    show(Number(c.dataset.i));
  });
  on(index, 'pointerout', (e) => { if (e.target.closest('[data-cc]')) light(null); else if (e.target.closest('.ai-chip') && !e.relatedTarget?.closest?.('.ai-chip')) hideSoon(); });
  on(index, 'click', (e) => {
    const c = e.target.closest('.ai-chip');
    if (!c) return;
    if (c.dataset.cc) { go(c.dataset.cc); back.focus({ preventScroll: true }); return; }
    pinned = true;
    show(Number(c.dataset.i), { open: true });
    if (narrow.matches) card.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'nearest' });
  });

  on(document, 'pointerdown', (e) => {
    if (current < 0 || card.contains(e.target) || e.target.closest?.('.pin') || e.target.closest?.('.ai-chip')) return;
    hide();
  });
  on(document, 'keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !svg.isConnected) return; // another panel's Esc is not the map's
    if (current >= 0) close(); else if (here) leave();
  });
  const sized = new ResizeObserver(() => { draw(); place(); });
  sized.observe(svg);
  cleanups.push(() => sized.disconnect());
  chips();
  draw();

  // atlas#novo-hamburgo opens that card; atlas#it flies to Italy
  const deep = (location.hash || '').slice(1);
  if (nation(deep.toUpperCase())) go(deep.toUpperCase(), { still: true });
  const k = places.findIndex((p) => p.slug && p.slug === deep);
  if (k >= 0) { pinned = true; show(k, { open: true }); }

  return () => {
    cleanups.forEach((f) => f());
  };
}
