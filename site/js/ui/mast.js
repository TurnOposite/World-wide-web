/**
 * The Antenna's mast (Ortis, 2026-12-06: « a tall and thin space on the side of it all of the antenna »): a lattice
 * tower under the night, one ring of waves per stream on air, each in its lane's accent with its emblem at the tip.
 * The ring of the stream you hear is lit and sends a wave out; a press on a ring tunes to it (pages/antenna.js).
 *
 * Pure (no DOM), so node:test can draw it. The picture is drawn for the column it goes in: always 160 wide, as tall as
 * the column's shape asks (pages/antenna.js measures it). A short column gets a shorter tower, never cropped rings; a
 * tall one gets more sky above a tower that has stopped growing.
 */
import { LANE_ACCENTS, SHAPES } from './channels.js';
import { esc } from './util.js';

/** The picture's width, where the rod stands, and the heights it is drawn between. */
export const MAST = Object.freeze({ w: 160, cx: 80, h: 600, minH: 330, maxH: 1000 });

/** The radius of each stream's ring: the first close to the rod, the last as wide as the picture allows. */
export const ringRadii = (n) => (n <= 1 ? [44] : Array.from({ length: n }, (_, k) => 30 + (44 * k) / (n - 1)));

/** How tall to draw the picture for a column `width` × `height` (any unit): the column's own shape, within bounds. */
export function mastHeight(width, height) {
  if (!(width > 0) || !(height > 0)) return MAST.h;
  return Math.round(Math.min(MAST.maxH, Math.max(MAST.minH, (MAST.w * height) / width)));
}

/**
 * Where things stand in a picture `h` tall: the ground, the top of the lattice, and the top of the rod (where the
 * rings are centred). The rings need 92 units above the rod's top; the tower is at most 370 tall.
 */
export function mastLayout(h = MAST.h) {
  const G = h - 40;
  const cy = Math.max(92, G - 394);
  return { G, T: cy + 24, cy };
}

/** One wave's two arcs, either side of the rod, 40° up and down from level. */
function arcs(r, cy) {
  const { cx } = MAST;
  const one = (a1, a2) => {
    const p = (a) => `${(cx + r * Math.cos((a * Math.PI) / 180)).toFixed(1)} ${(cy + r * Math.sin((a * Math.PI) / 180)).toFixed(1)}`;
    return `M${p(a1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${p(a2)}`;
  };
  return one(-40, 40) + one(140, 220);
}

/** The lattice's cross-braces, from the ground up, closer together as it narrows (as a fraction of its height). */
const LEVELS = [0, 0.162, 0.308, 0.438, 0.557, 0.659, 0.751, 0.832, 0.903, 0.957, 1];

export function mastSvg(channels = [], on = null, h = MAST.h) {
  const { w, cx } = MAST;
  const { G, T, cy } = mastLayout(h);
  // The same sky every time: a fixed seed, not Math.random, so a repaint does not move the stars.
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const sky = G - 80;
  const stars = Array.from({ length: Math.round(34 * (sky / 470)) }, () => `<circle cx="${(rnd() * w).toFixed(1)}" cy="${(rnd() * sky).toFixed(1)}" r="${(rnd() * 1.1 + 0.3).toFixed(2)}" opacity="${(rnd() * 0.5 + 0.2).toFixed(2)}"/>`).join('');
  const xl = (y) => cx - 30 + (25 * (G - y)) / (G - T);
  const xr = (y) => cx + 30 - (25 * (G - y)) / (G - T);
  const lv = LEVELS.map((f) => Math.round(G - f * (G - T)));
  let braces = '';
  for (let k = 0; k < lv.length - 1; k++) {
    const a = lv[k]; const b = lv[k + 1];
    braces += `M${xl(a).toFixed(1)} ${a}L${xr(b).toFixed(1)} ${b}M${xr(a).toFixed(1)} ${a}L${xl(b).toFixed(1)} ${b}M${xl(b).toFixed(1)} ${b}H${xr(b).toFixed(1)}`;
  }
  const live = channels.map((c, i) => ({ c, i })).filter(({ c }) => !c.empty);
  const radii = ringRadii(live.length);
  const rings = live.map(({ c, i }, k) => {
    const r = radii[k];
    const d = arcs(r, cy);
    const acc = LANE_ACCENTS[i % LANE_ACCENTS.length];
    return `<g class="mast-ring${c.slug === on ? ' on' : ''}" data-tune="${esc(c.slug)}"><title>${esc(c.label)}</title>`
      + `<path class="mast-hit" d="${d}"/><path class="mast-arc" d="${d}" stroke="${acc}"/><path class="mast-wave" d="${d}" stroke="${acc}"/>`
      + `<g class="mast-em" transform="translate(${(cx + r - 6).toFixed(1)} ${cy - 6}) scale(.3)"><path d="${SHAPES[i % SHAPES.length]}" fill="${acc}"/></g></g>`;
  }).join('');
  const hill = G - 8;
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" focusable="false">`
    + `<g class="mast-stars" fill="#dce3ee">${stars}</g>`
    + `<path d="M0 ${hill} Q40 ${hill - 16} 80 ${hill - 6} T160 ${hill - 8} V${h} H0Z" fill="#0a0d1a"/><path d="M0 ${hill} Q40 ${hill - 16} 80 ${hill - 6} T160 ${hill - 8}" fill="none" stroke="#2e3858"/>`
    + `<g class="mast-tower" stroke="#7b88aa" fill="none"><path d="M${xl(G).toFixed(1)} ${G}L${xl(T).toFixed(1)} ${T}M${xr(G).toFixed(1)} ${G}L${xr(T).toFixed(1)} ${T}" stroke-width="2.6"/>`
    + `<path d="${braces}" stroke-width="1.2"/></g>`
    + `<line x1="${cx}" y1="${T}" x2="${cx}" y2="${cy - 4}" stroke="#9aa6c6" stroke-width="2.4"/><circle class="mast-beacon" cx="${cx}" cy="${cy - 8}" r="4" fill="#ff4d4d"/>`
    + `<g class="mast-rings" style="--cy:${cy}px">${rings}</g></svg>`;
}

export default mastSvg;
