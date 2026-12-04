#!/usr/bin/env node
/**
 * The frontiers of the Atlas: Natural Earth's 1:50m countries (public domain,
 * as world-atlas@2 `countries-50m.json`) → site/data/countries.json.
 *
 *   node scripts/atlas-countries.mjs <countries-50m.json>
 *
 * Run it again only when a country is added to places.json or trips.json. The
 * download is not in the repo (740 KB); the result is. The arcs are simplified,
 * not the countries: two neighbours share the arc between them, so a frontier
 * stays one line however coarse it gets. Arcs of a country Ortis has been to
 * keep more detail, because the map zooms into those.
 *
 * Coordinates are hundredths of a degree on the Atlas' projection
 * (x = lon + 180, y = 90 − lat), written as relative integers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

/** ISO alpha-2 (places.json, trips.json) → ISO numeric (the source's ids). Add a line with a new country. */
const NUM = { AT: '040', AU: '036', BR: '076', CA: '124', CH: '756', CL: '152', CZ: '203', DE: '276', DK: '208', ES: '724', FR: '250', GB: '826',
  GR: '300', HR: '191', HU: '348', IT: '380', KH: '116', MY: '458', MZ: '508', NL: '528', PT: '620', SE: '752', SG: '702', TH: '764', TR: '792', US: '840', ZA: '710' };

/** Douglas–Peucker, on a line whose two ends stay. */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax, dy = pts[b][1] - ay;
    const len = Math.hypot(dx, dy);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax, py = pts[i][1] - ay;
      const d = len ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py);
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A ring over the date line (Chukotka, Wrangel, Fiji) steps from one edge of the map to the other: keep it whole, on the side where its middle is. */
function unwrap(ring, turn) {
  let off = 0;
  const out = ring.map(([x, y], i) => {
    const step = i ? x - ring[i - 1][0] : 0;
    if (Math.abs(step) > turn / 2) off -= Math.sign(step) * turn;
    return [x + off, y];
  });
  const mid = (Math.min(...out.map((p) => p[0])) + Math.max(...out.map((p) => p[0]))) / 2;
  const back = Math.floor(mid / turn) * turn;
  return back ? out.map(([x, y]) => [x - back, y]) : out;
}

const area = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0) / 2);
const box = (r) => r.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [1e9, 1e9, -1e9, -1e9]);

export function build(topo, ccs) {
  const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
  const raw = topo.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx + 180, 90 - (y * sy + ty)]; }); });
  const byNum = new Map(ccs.map((cc) => { if (!NUM[cc]) throw new Error(`no ISO number for ${cc}: add it to NUM`); return [NUM[cc], cc]; }));
  const polysOf = (g) => (g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : []);
  const flat = (p) => p.flat().map((i) => (i < 0 ? ~i : i));
  const full = (ring) => unwrap(ring.flatMap((i, k) => { const a = i < 0 ? [...raw[~i]].reverse() : raw[i]; return k ? a.slice(1) : a; }), 360);

  // The finest tolerance any visited country asks of an arc: a thousandth of the country, within reason.
  const tol = new Array(raw.length).fill(0.22);
  const geoms = topo.objects.countries.geometries.filter((g) => g.id !== '010'); // Antarctica is off the map
  const meta = new Map();
  for (const g of geoms) {
    const cc = byNum.get(g.id);
    if (!cc) continue;
    // Natural Earth gives a dependency its country's number (Australia's reefs are 036 too): the country is the biggest.
    const polys = polysOf(g).map((p) => { const o = full(p[0]); return { p, a: area(o), b: box(o) }; }).sort((a, b) => b.a - a.a);
    const [main] = polys;
    const mid = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    const [mx, my] = mid(main.b);
    // The country as one thinks of it: without the islands and territories an ocean away.
    const home = polys.filter((q) => q.a >= main.a * 0.03 && Math.hypot(mid(q.b)[0] - mx, mid(q.b)[1] - my) < 20);
    const b = home.reduce((s, q) => [Math.min(s[0], q.b[0]), Math.min(s[1], q.b[1]), Math.max(s[2], q.b[2]), Math.max(s[3], q.b[3])], [1e9, 1e9, -1e9, -1e9]);
    const t = Math.min(0.09, Math.max(0.012, Math.max(b[2] - b[0], b[3] - b[1]) / 700));
    for (const q of polys) for (const i of flat(q.p)) tol[i] = Math.min(tol[i], t);
    if (meta.has(cc) && meta.get(cc).a > main.a) continue;
    meta.set(cc, { a: main.a, name: g.properties.name, b: b.map((v) => Math.round(v * 100) / 100), min: t * t * 12 });
  }
  const arcs = raw.map((a, i) => simplify(a, tol[i]).map(([x, y]) => [Math.round(x * 100), Math.round(y * 100)]));
  const ringPath = (ring) => {
    const pts = unwrap(ring.flatMap((i, k) => { const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i]; return k ? a.slice(1) : a; }), 36000);
    let [x, y] = pts[0];
    let d = `M${x} ${y}l`;
    let n = 0;
    for (const [u, v] of pts.slice(1, -1)) { if (u === x && v === y) continue; d += `${n && u - x >= 0 ? ' ' : ''}${u - x}${v - y >= 0 ? ' ' : ''}${v - y}`; x = u; y = v; n++; }
    return n > 1 ? `${d}z` : '';
  };
  const countries = {};
  let land = '';
  for (const g of geoms) {
    const cc = byNum.get(g.id);
    const min = cc ? meta.get(cc).min : 0.25;
    const polys = polysOf(g).filter((p, i, all) => all.length === 1 || area(full(p[0])) >= min);
    const d = polys.flatMap((p) => p.map(ringPath)).join('');
    if (cc) countries[cc] = { name: meta.get(cc).name, box: meta.get(cc).b, d: (countries[cc]?.d || '') + d };
    else land += d;
  }
  return { _source: 'Natural Earth 1:50m countries (public domain, world-atlas@2), simplified by scripts/atlas-countries.mjs. Hundredths of a degree: x = lon + 180, y = 90 - lat.', land, countries };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node scripts/atlas-countries.mjs <countries-50m.json>  (world-atlas@2 on npm)'); process.exit(1); }
  const ccs = [...new Set([...read(path.join(ROOT, 'site/data/places.json')).places, ...read(path.join(ROOT, 'site/data/trips.json')).places].map((p) => p.cc))].sort();
  const out = build(read(src), ccs);
  const file = path.join(ROOT, 'site/data/countries.json');
  fs.writeFileSync(file, `${JSON.stringify(out, null, 0).replace(/("[A-Z]{2}":\{)/g, '\n$1')}\n`);
  console.log(`${path.relative(ROOT, file)}: ${Object.keys(out.countries).length} countries lit, ${Math.round(fs.statSync(file).size / 1024)} KB`);
}
