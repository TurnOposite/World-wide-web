/**
 * The painted boat's plan (docs/BACKLOG.md F1, boat v2): the four places you stand on, what is at each, and which page
 * each thing opens. Pure data and pure functions, so tests/site-boat2.test.js can hold them without a browser.
 *
 * The boat is option B of 2026-11-30, « Deck and Cabin » (Claude outputs\boat-layouts-2026-11-30): a 14 m houseboat,
 * the Zone half on the front deck under an awning, the Echo half in the cabin. Each place is a 360° painting made in
 * Magnific from the blockout's own 360° at that spot, once in each style Ortis kept (vaporwave, retro-futurist). The
 * camera never leaves the spot a painting was made from, only turns, so the painting is exact from there.
 *
 * Coordinates are the blockout's: metres, x across (port < 0), y up from the deck, z along (bow < 0). A painting's
 * pixel (x, y) is on its 1408 × 704 equirectangular image, the stop's heading in the middle column.
 *
 * Things are found in the paintings, not in the blockout: Magnific keeps the layout but moves a telephone here, makes a
 * drawer taller there, and the two styles do not agree. So every hotspot is a quadrilateral of painting pixels, per
 * style, and every moving part is cut out of the painting by its pixel corners laid on a known plane.
 */

export const LOOKS = ['vaporwave', 'retro'];
export const LOOK_NAMES = { vaporwave: 'Vaporwave', retro: 'Retro-futurist' };
export const PANO_W = 1408, PANO_H = 704;

export const STOPS = {
  deck: { name: 'Front deck', short: 'Deck', x: -0.45, y: 1.5, z: -2.9, yaw: 0, half: 'zone' },
  door: { name: 'Cabin door', short: 'Door', x: 0, y: 1.55, z: -0.25, yaw: Math.PI, half: 'echo' },
  study: { name: 'The study', short: 'Study', x: 0.35, y: 1.55, z: 4.05, yaw: 0, half: 'echo' },
  helm: { name: 'The helm', short: 'Helm', x: 0, y: 1.6, z: 6.6, yaw: 0, half: 'both' },
};
export const STOP_ORDER = ['deck', 'door', 'study', 'helm'];
/** Who you can walk to from where: along the boat, bow to stern. */
export const WALK = { deck: ['door'], door: ['deck', 'study'], study: ['door', 'helm'], helm: ['study'] };

/** The stop's eye and its frame: forward is the painting's middle column, right is to its right. */
export function frameOf(s) {
  return { eye: [s.x, s.y, s.z], f: [-Math.sin(s.yaw), 0, -Math.cos(s.yaw)], r: [Math.cos(s.yaw), 0, -Math.sin(s.yaw)] };
}

/** A painting pixel → the unit direction it shows, from its stop. */
export function dirOfPixel(s, px, py) {
  const { f, r } = frameOf(s);
  const lon = (px / PANO_W - 0.5) * 2 * Math.PI, el = (0.5 - py / PANO_H) * Math.PI;
  const c = Math.cos(el);
  return [f[0] * c * Math.cos(lon) + r[0] * c * Math.sin(lon), Math.sin(el), f[2] * c * Math.cos(lon) + r[2] * c * Math.sin(lon)];
}

/** A direction from the stop → the painting pixel it lands on. */
export function pixelOfDir(s, d) {
  const { f, r } = frameOf(s);
  const a = d[0] * r[0] + d[2] * r[2], b = d[0] * f[0] + d[2] * f[2];
  const lon = Math.atan2(a, b), el = Math.atan2(d[1], Math.hypot(a, b));
  return [(0.5 + lon / (2 * Math.PI)) * PANO_W, (0.5 - el / Math.PI) * PANO_H];
}

/** Yaw and pitch that look at a painting pixel (the camera's own convention: yaw 0 faces the bow). */
export function aimAt(s, px, py) {
  const d = dirOfPixel(s, px, py);
  return { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.asin(Math.max(-1, Math.min(1, d[1]))) };
}

/** A point on a plane seen at a painting pixel. */
export function pixelOnPlane(s, px, py, plane) {
  const d = dirOfPixel(s, px, py), e = [s.x, s.y, s.z];
  const den = d[0] * plane.n[0] + d[1] * plane.n[1] + d[2] * plane.n[2];
  if (Math.abs(den) < 1e-6) return null;
  const t = ((plane.p[0] - e[0]) * plane.n[0] + (plane.p[1] - e[1]) * plane.n[1] + (plane.p[2] - e[2]) * plane.n[2]) / den;
  return t > 0 ? [e[0] + d[0] * t, e[1] + d[1] * t, e[2] + d[2] * t] : null;
}

/** Is a painting pixel inside a convex quad of pixels (any winding)? A quad given as [x0, y0, x1, y1] is a rectangle. */
export function inQuad(q, px, py) {
  const Q = quadOf(q);
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = Q[i], [bx, by] = Q[(i + 1) % 4];
    const c = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
  }
  return true;
}
export const quadOf = (q) => (q.length === 4 && typeof q[0] === 'number' ? [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]] : q);
export const quadCentre = (q) => { const Q = quadOf(q); return [Q.reduce((s, p) => s + p[0], 0) / 4, Q.reduce((s, p) => s + p[1], 0) / 4]; };

/* ------------------------------------------------------------------------------------------------------- things */
/**
 * Every thing: where it stands (stop), its hotspot per style (`hot`), what it is and what it opens. `route` is a page
 * (the router's address); `act` is something done on the boat itself (the lever, Stop time, stepping off). `rig` names
 * how it moves, in rigs.js. `face` is where the camera turns when its page opens (default: the hotspot's centre).
 */
const L = (vaporwave, retro) => ({ vaporwave, retro: retro ?? vaporwave });

export const THINGS = [
  // ---- the front deck: the Zone half
  { id: 'laptop', stop: 'deck', name: 'Radio', obj: 'the laptop on the bow desk', route: 'radio', glyph: '電台', rig: 'screen',
    hot: L([700, 394, 773, 452], [702, 404, 772, 456]) },
  { id: 'drawer', stop: 'deck', name: 'Playlists', obj: 'the cassette drawer under the desk', route: 'playlists', glyph: '歌單', rig: 'drawer',
    hot: L([[803, 489], [902, 457], [901, 504], [805, 515]], [[838, 480], [902, 459], [902, 504], [840, 512]]) },
  { id: 'phone', stop: 'deck', name: 'Antenna', obj: 'the telephone on its stand', route: 'antenna', glyph: '天線', rig: 'handset',
    hot: L([1062, 336, 1116, 382], [975, 372, 1050, 446]) },
  { id: 'lever', stop: 'deck', name: 'The streams', obj: 'the brass lever: three streams, pull for the next', act: 'lever', glyph: '桿', rig: 'arm',
    hot: L([[1110, 378], [1176, 358], [1186, 372], [1114, 398]], [[1200, 382], [1272, 380], [1274, 404], [1202, 410]]) },
  { id: 'stand', stop: 'deck', name: 'Telegraph', obj: 'the telegraph stand', route: 'antenna', glyph: '電報',
    hot: L([1096, 398, 1192, 492], [1095, 412, 1194, 496]) },
  { id: 'board', stop: 'deck', name: 'Ondes', obj: 'the split-flap board on the cabin wall', route: 'ondes', glyph: '電波', rig: 'board',
    hot: L([[1229, 318], [1305, 313], [1306, 380], [1229, 380]], [[1228, 313], [1309, 306], [1310, 380], [1228, 379]]) },
  { id: 'cabinet', stop: 'deck', name: 'Booth', obj: 'the lacquer cabinet with the turntables', route: 'booth', glyph: '燈', rig: 'doors',
    hot: L([24, 398, 162, 532], [24, 396, 162, 533]) },
  { id: 'lantern', stop: 'deck', name: 'Booth lights', obj: 'the lantern over the cabinet', route: 'booth', glyph: '燈籠',
    hot: L([78, 318, 138, 394], [78, 318, 140, 396]) },
  // ---- the cabin door: the Echo half begins
  { id: 'rack', stop: 'door', name: 'La Une', obj: 'the newspaper rack, a real article on each paper', route: 'echo', glyph: '報', rig: 'papers',
    hot: L([1026, 388, 1114, 552], [1032, 390, 1202, 576]) },
  { id: 'typewriter', stop: 'door', name: 'Articles', obj: 'the typewriter at the window desk', route: 'echo/articles', glyph: '打字',
    hot: L([438, 396, 562, 456], [[280, 436], [560, 398], [562, 460], [282, 556]]) },
  { id: 'chart', stop: 'door', name: 'Atlas', obj: 'the chart table with the world map', route: 'atlas', glyph: '圖',
    hot: L([614, 402, 832, 560], [618, 416, 842, 590]) },
  { id: 'shelves', stop: 'door', name: 'The Archive', obj: 'the bookcase', route: 'portfolio', glyph: '書',
    hot: L([800, 298, 912, 492], [800, 302, 882, 490]) },
  // ---- the study
  { id: 'lectern', stop: 'study', name: 'Lectures', obj: 'the mirror book on its lectern, the bowl of six stones', route: 'echo/lectures', glyph: '讀',
    hot: L([284, 394, 382, 556], [288, 398, 366, 560]) },
  { id: 'books', stop: 'study', name: 'The Archive', obj: 'the bookcase', route: 'portfolio', glyph: '書',
    hot: L([430, 294, 582, 496], [428, 292, 578, 500]) },
  { id: 'map', stop: 'study', name: 'Atlas', obj: 'the chart table', route: 'atlas', glyph: '圖',
    hot: L([560, 414, 756, 552], [568, 418, 756, 556]) },
  { id: 'crates', stop: 'study', name: 'Crates', obj: 'the record crates under the window seat', route: 'portfolio/crates', glyph: '唱片',
    hot: L([[1034, 462], [1196, 450], [1196, 570], [1034, 576]], [[1062, 455], [1266, 432], [1266, 584], [1062, 590]]), rig: 'sleeves' },
  { id: 'frames', stop: 'study', name: 'Past versions', obj: 'the framed pictures of the sites before this one', route: 'versions/v1', glyph: '舊',
    hot: L([1194, 244, 1382, 396], [1212, 268, 1372, 466]) },
  { id: 'clock', stop: 'study', name: 'Stop time', obj: 'the ship\'s clock on station time', act: 'stop', glyph: '時', rig: 'clock',
    hot: L([[193, 300], [232, 300], [232, 354], [193, 354]], [[191, 296], [235, 296], [235, 360], [191, 360]]) },
  // ---- the helm
  { id: 'wheel', stop: 'helm', name: 'The lake', obj: 'the helm: step off and see the boat from the water', act: 'outside', glyph: '舵', rig: 'wheel',
    hot: L([570, 372, 880, 560], [580, 378, 880, 566]) },
  { id: 'mast', stop: 'helm', name: 'Antenna', obj: 'the mast and its antenna', route: 'antenna', glyph: '天線',
    hot: L([688, 30, 758, 228], [728, 176, 766, 246]) },
];

export const thing = (id) => THINGS.find((t) => t.id === id) || null;
export const thingsAt = (stop) => THINGS.filter((t) => t.stop === stop);

/**
 * The thing that holds a route; a route nobody names opens on the laptop. The newspapers hold the Une and each article
 * (the paper picked); the drawer of records at the study holds the Archive's Crates; the frames hold the past versions.
 */
export function thingOfRoute(name, params = {}, here = null) {
  if (name === 'portfolio' && params.room === 'crates') return thing('crates');
  if (name === 'echo' || name === 'presse') return thing('rack');
  if (name === 'version') return thing('frames');
  const byRoute = { home: 'laptop', radio: 'laptop', playlists: 'drawer', antenna: 'phone', ondes: 'board', booth: 'cabinet',
    articles: 'typewriter', atlas: 'chart', archives: 'shelves', portfolio: 'shelves', lectures: 'lectern', ecrits: 'lectern' };
  const t = thing(byRoute[name] || 'laptop');
  // A page more than one thing holds — the Archive (the door's bookcase, the study's), the Atlas (the chart table, the
  // map), the Antenna (the phone, the mast) — opens on the one where you stand (2026-12-01): the study's bookcase used to
  // walk you back to the door's, and the lectern's Lectures, which lead to the Archive, did the same.
  const near = here && t.stop !== here ? THINGS.find((x) => x.stop === here && x.route === t.route) : null;
  return near || t;
}

/* --------------------------------------------------------------------------------------------- moving parts, per style */
/**
 * Planes the moving parts lie on (blockout metres) and their corners in each painting. A part cut from the painting
 * carries those pixels when it moves; the places it uncovers are drawn (a drawer's dark slot, the cabinet's insides).
 */
const PLANE = {
  laptop: { p: [-0.2, 0.888, -4.507], n: [0, 0.247, 0.969] },
  drawer: { p: [0.45, 0.6, -4.009], n: [0, 0, 1] },
  board: { p: [1.12, 1.55, -0.892], n: [0, 0, -1] },
  doors: { p: [-1.2, 0.5, -1.43], n: [0, 0, -1] },
  rack: { p: [-1.66, 0.6, -0.3], n: [1, 0, 0] },
  clock: { p: [-0.85, 1.7, 4.9], n: [0, 0, -1] },
};

export const RIGS = {
  screen: { plane: PLANE.laptop, px: L([[707, 402], [762, 400.5], [765.5, 441], [710, 443]], [[711.5, 412.8], [762.4, 410.2], [766, 447.8], [713.6, 449.8]]) },
  board: { plane: PLANE.board, px: L([[1231, 320], [1304, 315], [1305, 377], [1231, 378]], [[1230, 315], [1308, 308], [1309, 378], [1230, 377]]) },
  // The drawer slides out toward you, 0.42 m, square to the desk.
  drawer: { plane: PLANE.drawer, slide: [0, 0, 0.42], depth: 0.4, px: L([[804, 490], [901, 458], [900, 503], [805, 515]], [[840, 481], [900, 460], [900, 503], [841, 511]]) },
  // Two leaves, hinged at their outer edges (painting left is the cabinet's starboard side: the camera looks aft).
  doors: { plane: PLANE.doors, leaves: L([
    { px: [[44, 431], [101, 425.2], [101, 515.4], [44.5, 521.5]], hinge: 'left' },
    { px: [[109, 424.4], [152, 420], [150.5, 510], [109, 514.6]], hinge: 'right' },
  ], [
    { px: [[44.3, 429.7], [102, 424.5], [102, 515.5], [45, 521.3]], hinge: 'left' },
    { px: [[110, 423.7], [151.7, 420.3], [151, 509.7], [110, 514]], hinge: 'right' },
  ]) },
  // The lever: the painted arm itself turns about its pivot, in the picture's plane. Three positions, one per stream.
  arm: { px: L([[1112, 380], [1180, 360], [1184, 371], [1116, 394]], [[1203, 395], [1272, 382], [1274, 397], [1205, 409]]),
    pivot: L([1118, 386], [1228, 401]), turn: L([0, 0.32, 0.64], [0, -0.26, -0.52]), patch: L([0, -16], [0, -18]) },
  handset: { px: L([[1067, 341], [1113, 341], [1113, 361], [1067, 361]], [[989, 375], [1043, 375], [1043, 394], [989, 394]]), patch: L([0, 9], [0, 10]) },
  // The papers stand in the rack's tiers; one real article on each.
  papers: { plane: PLANE.rack, slots: L([
    [[1042, 394], [1099, 398.5], [1098, 431], [1043, 431]],
    [[1041, 470], [1099, 468], [1099, 492], [1041, 492]],
  ], [
    [[1041, 395], [1102, 394], [1101, 430], [1042, 430]],
    [[1053, 445], [1110, 444], [1110, 465], [1053, 465]],
    [[1053, 471], [1112, 470], [1111, 530], [1054, 530]],
  ]) },
  clock: { plane: PLANE.clock, centre: L([212.5, 328.5], [213.3, 328]), top: L([212.5, 303], [213.3, 299]) },
  // The helm's wheel turns in its own plane (seen from above, it is an ellipse); the spokes meet at the hub, nearer
  // the eye than the rim, so the turn's centre slides from the hub to the rim's centre along each spoke.
  wheel: { ring: L([713, 466], [710, 467]), hub: L([711.5, 496], [710, 496]), rx: L(107, 110), squash: L(0.76, 0.68), reach: 1.45 },
  // A record lifts out of each crate, from behind the front records (the line their tops make hides what is below).
  sleeves: { dist: 1.4, crates: L([
    { at: [1080, 476], w: 58, edge: [[1040, 478], [1120, 474]] },
    { at: [1153, 470], w: 56, edge: [[1118, 471], [1190, 466]] },
  ], [
    { at: [1104, 468], w: 60, edge: [[1068, 470], [1140, 466]] },
    { at: [1200, 448], w: 78, edge: [[1142, 450], [1262, 446]] },
  ]) },
};

/**
 * Where each page opens. On a surface: laid onto the thing itself (the laptop's screen, the board, the cabinet's
 * inside, the wall of frames), the camera leaning in until it is large, the rest of the boat out of focus (Ortis,
 * 2026-11-24: « angle the windows to make it seem the object they emanate from are really in this world »). Held:
 * the thing picked up and held before you — a newspaper, the cassette's J-card, a book, a record sleeve, a chart —
 * never a window floating in the air (Ortis, 2026-11-18). `grow` is how much larger than the painted surface the
 * page may be; `aspect` the page's width over its height there.
 */
export const PAGES = {
  laptop: { on: 'surface', rig: 'screen', grow: 1.6, aspect: 1.5 },
  board: { on: 'surface', rig: 'board', grow: 1.35, aspect: 1.3 },
  cabinet: { on: 'surface', rig: 'doors', grow: 1.05, aspect: 1.25 },
  frames: { on: 'surface', quad: L([[1196, 248], [1380, 254], [1378, 392], [1196, 394]], [[1214, 272], [1370, 276], [1368, 460], [1214, 462]]), plane: { p: [0.95, 1.48, 4.92], n: [0, 0, -1] }, grow: 1.1, aspect: 1.45 },
  lantern: { on: 'held', skin: 'card' },
  drawer: { on: 'held', skin: 'jcard' },
  phone: { on: 'held', skin: 'card' },
  stand: { on: 'held', skin: 'card' },
  mast: { on: 'held', skin: 'card' },
  rack: { on: 'held', skin: 'paper' },
  typewriter: { on: 'held', skin: 'typed' },
  chart: { on: 'held', skin: 'chart' },
  map: { on: 'held', skin: 'chart' },
  shelves: { on: 'held', skin: 'book' },
  books: { on: 'held', skin: 'book' },
  lectern: { on: 'held', skin: 'book' },
  crates: { on: 'held', skin: 'sleeve' },
};
export const pageOf = (id) => PAGES[id] || { on: 'held', skin: 'card' };

/** Where the camera rests at each place when nothing is open: a painting pixel to look at, and how wide. */
export const VIEWS = {
  deck: { at: L([900, 405]), fov: 62 },
  door: { at: L([720, 430]), fov: 64 },
  study: { at: L([700, 410]), fov: 64 },
  helm: { at: L([712, 400]), fov: 60 },
};

/** The outside view: a picture, not a 360. Where on it each stop is (the camera flies into that spot). */
export const OUTSIDE = {
  vaporwave: { deck: [370, 270, 640, 520], door: [640, 300, 735, 470], study: [735, 280, 920, 420], helm: [920, 330, 982, 492] },
  retro: { deck: [370, 275, 640, 520], door: [640, 300, 750, 480], study: [750, 285, 975, 420], helm: [975, 330, 1046, 492] },
};

/* ------------------------------------------------------------------------------------------------- the two styles */
/**
 * How each style moves (Ortis, 2026-11-30: « since the objects are kind of different in retrofuturist and vaporwave,
 * they also have to each be animated differently »). Vaporwave drifts: slow sine easing, things float up and turn,
 * neon glow, a VHS glitch between places. Retro-futurist snaps: a spring that overshoots, a chrome glint, an iris
 * between places, a warm lamp.
 */
export const MOTION = {
  vaporwave: { ease: 'sine', speed: 0.8, lift: 0.05, bob: 0.012, spin: 0.35, glow: [0.45, 1, 0.92], glow2: [1, 0.42, 0.82], trans: 0, transMs: 1100 },
  retro: { ease: 'spring', speed: 1.25, lift: 0.035, bob: 0, spin: 0, glow: [1, 0.78, 0.42], glow2: [1, 0.96, 0.86], trans: 1, transMs: 850 },
};

export const EASE = {
  sine: (t) => -(Math.cos(Math.PI * Math.min(1, Math.max(0, t))) - 1) / 2,
  // easeOutBack: arrives past the mark and settles back
  spring: (t) => { const c1 = 1.70158, c3 = c1 + 1, x = Math.min(1, Math.max(0, t)) - 1; return 1 + c3 * x * x * x + c1 * x * x; },
  linear: (t) => Math.min(1, Math.max(0, t)),
};

/** Whether this tab wants the painted boat's style: ?look=vaporwave|retro, kept for the tab. */
export function lookWanted({ search = '', storage = null } = {}) {
  const v = new URLSearchParams(search).get('look');
  const ok = (x) => (LOOKS.includes(x) ? x : null);
  if (ok(v)) { try { storage?.setItem('gt.boat.look', v); } catch { /* this page only */ } return v; }
  try { return ok(storage?.getItem('gt.boat.look')) || 'vaporwave'; } catch { return 'vaporwave'; }
}
