/**
 * The Atlas' arithmetic (2026-12-04): where the camera stands for the world
 * and for one country, where Europe's magnified copy sits, and which city
 * names fit. Pure data, no DOM: tests/atlas.test.js checks it.
 *
 * Two spaces. The GLOBE is x = lon + 180, y = 90 − lat, in degrees. The PAPER
 * is the drawing, W × H. A camera {x, y, kx, ky} puts a globe point on paper at
 * ((X − x)·kx, (Y − y)·ky). kx and ky differ up north: a degree of longitude is
 * shorter there, and a country drawn at kx = ky looks flattened.
 */
export const W = 324;
export const H = 136;
/** lon −168…156, lat 80…−56: Vancouver Island to Sydney, with the empty Pacific at the bottom left for Europe. */
export const WORLD = Object.freeze({ x: 12, y: 10, kx: 1, ky: 1 });

/** Europe on the globe: Lisbon to Istanbul, Athens to Stockholm. */
export const EU = Object.freeze({ x: 168.6, y: 29.4, w: 42.4, h: 25.4 });
/** …and its magnified copy on the paper, over the South Pacific: no land under it, none of his places either. */
export const EU_BOX = Object.freeze({ x: 1.5, y: 71, w: 78.5, h: 63.5 });
export const EU_CAM = Object.freeze({ x: EU.x - EU_BOX.x / (EU_BOX.w / EU.w), y: EU.y - EU_BOX.y / (EU_BOX.h / EU.h), kx: EU_BOX.w / EU.w, ky: EU_BOX.h / EU.h });

export const globe = (p) => ({ x: p.lon + 180, y: 90 - p.lat });
export const onPaper = (g, cam) => ({ x: (g.x - cam.x) * cam.kx, y: (g.y - cam.y) * cam.ky });
export const inEu = (g) => g.x >= EU.x && g.x <= EU.x + EU.w && g.y >= EU.y && g.y <= EU.y + EU.h;

/** A place on the world view: in Europe's copy when it is in Europe. */
export const worldPoint = (p) => { const g = globe(p); return onPaper(g, inEu(g) ? EU_CAM : WORLD); };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Never closer than this: past it the frontiers are visibly made of straight lines. */
export const MAX_K = 34;

/**
 * The camera for one country. A small one is shown whole. A bigger one is shown
 * around the places, or its towns would sit on one another: at least two
 * thirds of an Italy, four tenths of a Canada, so its shape still says which
 * country it is.
 */
export function countryCam(box, places) {
  const pts = places.map(globe);
  const [x0, y0, x1, y1] = box;
  let x = [x0, x1];
  let y = [y0, y1];
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (pts.length && Math.max(bw, bh) > 6) {
    const least = Math.max(bw, bh) > 20 ? 0.4 : 0.66;
    const frame = (vals, lo, hi, size) => {
      const a = Math.min(...vals);
      const b = Math.max(...vals);
      const span = Math.min(size, Math.max((b - a) * 1.35, size * least));
      const mid = (a + b) / 2;
      const s = clamp(mid - span / 2, lo, Math.max(lo, hi - span));
      return [s, s + span];
    };
    x = frame(pts.map((p) => p.x), x0, x1, bw);
    y = frame(pts.map((p) => p.y), y0, y1, bh);
  }
  // A place just off the country's home box (an island) is still on the picture.
  if (pts.length) {
    x = [Math.min(x[0], ...pts.map((p) => p.x)), Math.max(x[1], ...pts.map((p) => p.x))];
    y = [Math.min(y[0], ...pts.map((p) => p.y)), Math.max(y[1], ...pts.map((p) => p.y))];
  }
  const cx = (x[0] + x[1]) / 2;
  const cy = (y[0] + y[1]) / 2;
  const stretch = clamp(1 / Math.cos(((90 - cy) * Math.PI) / 180), 1, 2);
  const kx = Math.min(MAX_K / stretch, (W * 0.86) / Math.max(0.5, x[1] - x[0]), (H * 0.84) / Math.max(0.5, (y[1] - y[0]) * stretch));
  const ky = kx * stretch;
  return { x: cx - W / 2 / kx, y: cy - H / 2 / ky, kx, ky };
}

/** Between two cameras, t 0…1: the scale by ratio, the centre so the flight goes straight at its target. */
export function between(a, b, t) {
  if (t <= 0) return { ...a };
  if (t >= 1) return { ...b };
  const axis = (p, k, size) => {
    const z = a[k] * (b[k] / a[k]) ** t;
    const ca = a[p] + size / 2 / a[k];
    const cb = b[p] + size / 2 / b[k];
    const u = Math.abs(b[k] - a[k]) < 1e-6 ? t : (1 / a[k] - 1 / z) / (1 / a[k] - 1 / b[k]);
    return [ca + (cb - ca) * u - size / 2 / z, z];
  };
  const [x, kx] = axis('x', 'kx', W);
  const [y, ky] = axis('y', 'ky', H);
  return { x, y, kx, ky };
}

/**
 * Which places the world shows as pins (Ortis, 2026-12-09: « name them in countries that I not only lived in but also
 * traveled to… if there's space on the map, you can log different cities of the same country. But don't crowd »).
 * `pts`: one {x, y} in pixels per place. The places lived and worked in, always; then each country with no pin yet gets
 * its trip with the most photos, where its dot does not sit on another; then any other trip, most photos first, where it
 * stands `gap` pixels clear of every pin already there. The others stay dots, and wait inside their country.
 * Returns indices, the most important first.
 */
export function worldPicks(places, pts, { gap = 34, touch = 9 } = {}) {
  const out = [];
  const clear = (i, g) => out.every((j) => Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) >= g);
  places.forEach((p, i) => { if (p.kind !== 'trip') out.push(i); });
  const shots = (i) => (places[i].photos || []).length;
  const trips = places.map((_, i) => i).filter((i) => places[i].kind === 'trip').sort((a, b) => shots(b) - shots(a) || a - b);
  const has = new Set(out.map((i) => places[i].cc));
  for (const i of trips) if (!has.has(places[i].cc) && clear(i, touch)) { out.push(i); has.add(places[i].cc); }
  for (const i of trips) if (!out.includes(i) && clear(i, gap)) out.push(i);
  return out;
}

/**
 * Which names fit. `pins`: [{x, y, text}] in pixels, most important first; a
 * name goes right of its pin, else left, above, below, else it is left out
 * (hovering the pin still shows it). Returns [{dx, dy, anchor} | null].
 */
export function placeLabels(pins, { w, h, size = 12, gap = 8 } = {}) {
  const taken = pins.map((p) => [p.x - 5, p.y - 5, p.x + 5, p.y + 5]);
  const hits = (r, own) => taken.some((t, i) => i !== own && r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
  return pins.map((p, i) => {
    const tw = p.text.length * size * 0.56;
    for (const [dx, dy, anchor] of [[gap, size * 0.36, 'start'], [-gap, size * 0.36, 'end'], [0, -gap, 'middle'], [0, gap + size * 0.8, 'middle']]) {
      const left = p.x + dx - (anchor === 'end' ? tw : anchor === 'middle' ? tw / 2 : 0);
      const r = [left - 2, p.y + dy - size * 0.85, left + tw + 2, p.y + dy + size * 0.25];
      if (r[0] < 0 || r[1] < 0 || r[2] > w || r[3] > h || hits(r, i)) continue;
      taken.push(r);
      return { dx, dy, anchor };
    }
    return null;
  });
}
