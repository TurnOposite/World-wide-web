/**
 * What the painted boat's live surfaces show, drawn on canvases that boat2.js lays onto the paintings: the laptop's
 * screen (what is on air), the split-flap board (what comes next), the ship's clock (station time), the newspapers'
 * front pages (real articles and real clippings), the cassettes in the drawer (the real playlists), the inside of the
 * booth's cabinet, and the records in the crates. Each in both styles: the same object, drawn the way its world is.
 */

export const INK = {
  vaporwave: { bg: '#1c0f3a', bg2: '#3a1450', hi: '#7ff6ea', hi2: '#ff7ad9', text: '#f6eaff', dim: '#b9a3e6', paper: '#fbeef7', paperInk: '#2b1740', accent: '#ff5fb7', shells: ['#ffb3de', '#9ff3ea', '#c9b6ff', '#ffe08a', '#a8d8ff', '#ff9fb8', '#b8ffcf', '#f3c1ff'] },
  retro: { bg: '#0d1a14', bg2: '#13261c', hi: '#ffb347', hi2: '#7fe0b6', text: '#ffe7c2', dim: '#c79a62', paper: '#f3ead6', paperInk: '#1f1a14', accent: '#d9482b', shells: ['#d9482b', '#e9e2cf', '#2f8f87', '#f0a02b', '#1d3b52', '#c7c9c8', '#8c3b2e', '#e6c35c'] },
};

const SANS = '"Source Sans 3","Segoe UI",system-ui,sans-serif';
const SERIF = 'Georgia,"Times New Roman",serif';
const MONO = '"Courier New",Courier,monospace';

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** Text cut to fit a width, with an ellipsis. */
function fit(g, s, w) {
  s = String(s || '');
  if (g.measureText(s).width <= w) return s;
  // the longest start that fits, found by halves: one letter at a time measured a long headline a hundred times over
  // (the Une's papers spent 0.4 s in measureText, 2026-12-01)
  let lo = 1, hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.measureText(s.slice(0, mid) + '…').width <= w) lo = mid; else hi = mid - 1;
  }
  return s.slice(0, lo) + '…';
}
/** Words wrapped into at most `max` lines of width `w`. */
function wrap(g, s, w, max) {
  const out = [];
  let line = '';
  for (const word of String(s || '').split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width <= w || !line) line = t;
    else { out.push(line); line = word; if (out.length === max) break; }
  }
  if (line && out.length < max) out.push(line);
  if (out.length === max) out[max - 1] = fit(g, out[max - 1], w);
  return out;
}
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const clock = (ms) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

/* ------------------------------------------------------------------------------------------ the laptop's screen */
/** What is on air, its progress, and the music's level. `on` 0–1 is the screen coming alive under the pointer. */
export function screen(c, look, { title = '', artist = '', stream = '', progress = 0, bass = 0, t = 0, on = 0, frozen = false } = {}) {
  const g = c.getContext('2d'), W = c.width, H = c.height, k = INK[look];
  g.clearRect(0, 0, W, H);
  if (look === 'vaporwave') {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#2a0f4f'); gr.addColorStop(0.62, '#7a1d6e'); gr.addColorStop(1, '#ff7ab8');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // the sun and its bands, the vaporwave sign
    const cx = W * 0.76, cy = H * 0.62, r = H * 0.26;
    g.save(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.clip();
    const sg = g.createLinearGradient(0, cy - r, 0, cy + r); sg.addColorStop(0, '#ffe38a'); sg.addColorStop(1, '#ff4fa3');
    g.fillStyle = sg; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    g.fillStyle = '#5a1660';
    for (let i = 0; i < 5; i++) g.fillRect(cx - r, cy + r * (0.1 + i * 0.19), 2 * r, 1.5 + i * 1.1);
    g.restore();
    // grid floor
    g.strokeStyle = 'rgba(127,246,234,.55)'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) { const y = H * 0.8 + (i * i) * 1.8; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    for (let i = -6; i <= 6; i++) { g.beginPath(); g.moveTo(W / 2 + i * 6, H * 0.8); g.lineTo(W / 2 + i * 46, H); g.stroke(); }
  } else {
    g.fillStyle = '#0c1a12'; g.fillRect(0, 0, W, H);
    const rg = g.createRadialGradient(W / 2, H / 2, H * 0.1, W / 2, H / 2, W * 0.7);
    rg.addColorStop(0, 'rgba(255,179,71,.10)'); rg.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
  }
  const pad = W * 0.07;
  g.textBaseline = 'top';
  g.fillStyle = look === 'vaporwave' ? k.hi : k.hi;
  g.font = `700 ${Math.round(H * 0.075)}px ${look === 'vaporwave' ? SANS : MONO}`;
  g.fillText(look === 'vaporwave' ? 'ＲＡＤＩＯ  ＴＯＷＥＲ' : 'RADIO TOWER ▸ ON AIR', pad, pad * 0.8);
  g.fillStyle = k.text;
  g.font = `800 ${Math.round(H * 0.13)}px ${look === 'vaporwave' ? SANS : MONO}`;
  const lines = wrap(g, title || 'Tuning in…', W - 2 * pad, 2);
  lines.forEach((l, i) => g.fillText(l, pad, H * 0.22 + i * H * 0.14));
  g.fillStyle = look === 'vaporwave' ? k.hi2 : k.dim;
  g.font = `600 ${Math.round(H * 0.085)}px ${look === 'vaporwave' ? SANS : MONO}`;
  g.fillText(fit(g, artist, W - 2 * pad), pad, H * 0.22 + lines.length * H * 0.14 + 4);
  if (stream) { g.font = `600 ${Math.round(H * 0.065)}px ${SANS}`; g.fillStyle = k.dim; g.fillText(fit(g, `on ${stream}`, W * 0.5), pad, H * 0.62); }
  // level bars, on the music
  const bars = 14, bw = (W * 0.42) / bars;
  for (let i = 0; i < bars; i++) {
    const lvl = frozen ? 0.35 : 0.2 + 0.8 * Math.abs(Math.sin(t * (2.1 + i * 0.37) + i)) * (0.35 + bass * 0.9);
    const h = H * 0.14 * Math.min(1, lvl);
    g.fillStyle = look === 'vaporwave' ? (i % 2 ? k.hi : k.hi2) : k.hi2;
    g.fillRect(pad + i * bw, H * 0.86 - h, bw * 0.6, h);
  }
  // progress
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(pad, H * 0.9, W - 2 * pad, 3);
  g.fillStyle = look === 'vaporwave' ? k.hi : k.hi;
  g.fillRect(pad, H * 0.9, (W - 2 * pad) * Math.max(0, Math.min(1, progress)), 3);
  if (look === 'retro') {
    g.fillStyle = 'rgba(0,0,0,.28)';
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
  } else {
    g.fillStyle = 'rgba(255,255,255,.05)';
    for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
  }
  if (on > 0) { g.fillStyle = `rgba(255,255,255,${0.12 * on})`; g.fillRect(0, 0, W, H); }
}

/* ------------------------------------------------------------------------------------------ the split-flap board */
/**
 * The programme: the next tracks, their start time. `flip` 0–1 runs a row's letters over as they change; rows arrive
 * already flipped once they have.
 */
export function board(c, look, rows, flip = 1) {
  const g = c.getContext('2d'), W = c.width, H = c.height, k = INK[look];
  g.fillStyle = look === 'vaporwave' ? '#120a24' : '#141210'; g.fillRect(0, 0, W, H);
  const pad = W * 0.05;
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(H * 0.09)}px ${look === 'vaporwave' ? SANS : MONO}`;
  g.fillStyle = look === 'vaporwave' ? k.hi2 : k.hi;
  g.fillText(look === 'vaporwave' ? 'ＯＮＤＥＳ · NEXT' : 'ONDES · DEPARTURES', pad, H * 0.09);
  const n = 5, top = H * 0.2, rh = (H - top - pad) / n;
  const cells = 15, cw = (W - 2 * pad - W * 0.2) / cells;
  for (let r = 0; r < n; r++) {
    const row = rows[r] || { time: '--:--', title: '' };
    const y = top + r * rh;
    const phase = Math.max(0, Math.min(1, flip * 1.6 - r * 0.15));
    // the time
    g.font = `700 ${Math.round(rh * 0.5)}px ${MONO}`;
    drawFlaps(g, row.time, pad, y, W * 0.17, rh * 0.86, 5, look, phase);
    // the title, cell by cell, uppercase as a real board
    drawFlaps(g, String(row.title || '').toUpperCase(), pad + W * 0.2, y, cw * cells, rh * 0.86, cells, look, phase);
  }
}
function drawFlaps(g, text, x, y, w, h, cells, look, phase) {
  const cw = w / cells;
  const s = String(text || '').padEnd(cells, ' ').slice(0, cells);
  for (let i = 0; i < cells; i++) {
    const cx = x + i * cw;
    g.fillStyle = look === 'vaporwave' ? '#24163f' : '#23201c';
    g.fillRect(cx + 0.5, y, cw - 1, h);
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(cx + 0.5, y + h / 2 - 0.5, cw - 1, 1);
    const turning = phase < 1 && (i / cells) > phase;
    const ch = turning ? String.fromCharCode(65 + ((i * 7 + Math.floor(phase * 40)) % 26)) : s[i];
    g.fillStyle = look === 'vaporwave' ? (turning ? '#ff7ad9' : '#9ff3ea') : (turning ? '#ffb347' : '#efe4cc');
    g.font = `700 ${Math.round(h * 0.72)}px ${MONO}`;
    g.textAlign = 'center';
    g.fillText(ch, cx + cw / 2, y + h * 0.54);
    g.textAlign = 'left';
  }
}

/* ------------------------------------------------------------------------------------------------ the ship's clock */
/** A dial with its hands at the station's time. `face` is the painted dial's own colour, so the disc sits in it. */
export function dial(c, look, { h = 0, m = 0, s = 0, face = '#f2ead8', glow = 0 } = {}) {
  const g = c.getContext('2d'), W = c.width, R = W / 2;
  g.clearRect(0, 0, W, W);
  g.save(); g.translate(R, R);
  const rg = g.createRadialGradient(0, -R * 0.2, R * 0.1, 0, 0, R);
  rg.addColorStop(0, shade(face, 1.08)); rg.addColorStop(1, shade(face, 0.86));
  g.fillStyle = rg; g.beginPath(); g.arc(0, 0, R * 0.98, 0, Math.PI * 2); g.fill();
  if (glow > 0) { g.strokeStyle = look === 'vaporwave' ? `rgba(127,246,234,${glow})` : `rgba(255,179,71,${glow})`; g.lineWidth = R * 0.07; g.beginPath(); g.arc(0, 0, R * 0.93, 0, Math.PI * 2); g.stroke(); }
  const ink = look === 'vaporwave' ? '#3a1e63' : '#1d1a16';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, big = i % 5 === 0;
    g.strokeStyle = ink; g.lineWidth = big ? R * 0.05 : R * 0.018;
    g.beginPath(); g.moveTo(Math.sin(a) * R * (big ? 0.72 : 0.8), -Math.cos(a) * R * (big ? 0.72 : 0.8)); g.lineTo(Math.sin(a) * R * 0.88, -Math.cos(a) * R * 0.88); g.stroke();
  }
  const hand = (a, len, wdt, col) => { g.save(); g.rotate(a); g.strokeStyle = col; g.lineWidth = wdt; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, R * 0.12); g.lineTo(0, -len); g.stroke(); g.restore(); };
  hand(((h % 12) + m / 60) / 12 * Math.PI * 2, R * 0.48, R * 0.09, look === 'vaporwave' ? '#ff5fb7' : ink);
  hand((m + s / 60) / 60 * Math.PI * 2, R * 0.7, R * 0.06, look === 'vaporwave' ? '#7a3fd0' : ink);
  hand(s / 60 * Math.PI * 2, R * 0.78, R * 0.025, look === 'vaporwave' ? '#21c7b8' : '#c2432d');
  g.fillStyle = look === 'vaporwave' ? '#ff5fb7' : '#b8892f'; g.beginPath(); g.arc(0, 0, R * 0.07, 0, Math.PI * 2); g.fill();
  g.restore();
}
function shade(hex, f) {
  const n = hex.replace('#', ''), v = [0, 2, 4].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(n.slice(i, i + 2), 16) * f))));
  return `rgb(${v.join(',')})`;
}

/* ------------------------------------------------------------------------------------------- the newspapers' fronts */
/**
 * One paper in the rack. A clipping is the real page, its scan (the thumbnail), under the paper's own name; an Echo
 * article is a front of the house journal: masthead, headline, standfirst, its photograph.
 */
export function front(c, look, item, img) {
  const g = c.getContext('2d'), W = c.width, H = c.height, k = INK[look];
  g.fillStyle = look === 'vaporwave' ? '#fdf2fa' : '#f1e8d2'; g.fillRect(0, 0, W, H);
  const pad = W * 0.05;
  g.textBaseline = 'top';
  if (!item) { g.fillStyle = k.paperInk; g.font = `900 ${H * 0.16}px ${SERIF}`; g.fillText('ECHO', pad, pad); return; }
  if (item.kind === 'press') {
    if (img?.naturalWidth) {
      // the scan from its top: the masthead and the headline are where a folded paper shows them
      const s = Math.max(W / img.naturalWidth, (H * 0.86) / img.naturalHeight);
      g.drawImage(img, 0, 0, img.naturalWidth, (H * 0.86) / s, 0, H * 0.14, W, H * 0.86);
    }
    g.fillStyle = look === 'vaporwave' ? '#2b1740' : '#1f1a14'; g.fillRect(0, 0, W, H * 0.14);
    g.fillStyle = look === 'vaporwave' ? '#9ff3ea' : '#f3ead6';
    g.font = `700 ${Math.round(H * 0.08)}px ${SERIF}`;
    g.fillText(fit(g, item.outlet || 'Presse', W - 2 * pad), pad, H * 0.03);
  } else {
    g.fillStyle = k.paperInk;
    g.font = `900 ${Math.round(H * 0.15)}px ${SERIF}`;
    g.fillText('ECHO', pad, pad * 0.6);
    g.font = `600 ${Math.round(H * 0.05)}px ${SANS}`;
    g.fillText(fit(g, `${item.date || ''} · ${item.author || ''}`, W * 0.5), W * 0.48, pad);
    g.fillRect(pad, H * 0.21, W - 2 * pad, 2);
    g.font = `800 ${Math.round(H * 0.1)}px ${SERIF}`;
    const tl = wrap(g, item.title, W - 2 * pad, 2);
    tl.forEach((l, i) => g.fillText(l, pad, H * 0.25 + i * H * 0.11));
    const y0 = H * 0.27 + tl.length * H * 0.11;
    if (img?.naturalWidth) {
      const iw = W * 0.46, ih = H - y0 - pad;
      const s = Math.max(iw / img.naturalWidth, ih / img.naturalHeight);
      const sw = iw / s, sh = ih / s;
      g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * 0.55, sw, sh, pad, y0, iw, ih);
    }
    g.font = `400 ${Math.round(H * 0.052)}px ${SERIF}`;
    g.fillStyle = '#3c342a';
    wrap(g, item.standfirst || '', W * 0.42, 7).forEach((l, i) => g.fillText(l, W * 0.53, y0 + i * H * 0.065));
  }
  // ink and fold
  g.fillStyle = look === 'vaporwave' ? 'rgba(255,122,217,.07)' : 'rgba(80,60,30,.08)'; g.fillRect(0, 0, W, H);
  const fold = g.createLinearGradient(0, H * 0.94, 0, H); fold.addColorStop(0, 'rgba(0,0,0,0)'); fold.addColorStop(1, 'rgba(0,0,0,.18)');
  g.fillStyle = fold; g.fillRect(0, H * 0.94, W, H * 0.06);
}

/* ----------------------------------------------------------------------------------------- the cassettes' labels */
/** One cell per playlist: the cassette's face (label, reels) above, its spine below. 8 × 8 cells of 128 × 96. */
export const CELL = { w: 128, h: 96, face: 80, cols: 8, rows: 8 };
export function cassettes(c, look, lists) {
  const g = c.getContext('2d'), k = INK[look];
  g.clearRect(0, 0, c.width, c.height);
  lists.forEach((p, i) => {
    const x = (i % CELL.cols) * CELL.w, y = Math.floor(i / CELL.cols) * CELL.h;
    const shell = k.shells[hash(p.title) % k.shells.length];
    g.fillStyle = shell; g.fillRect(x, y, CELL.w, CELL.h);
    // the label
    g.fillStyle = look === 'vaporwave' ? '#fff6fc' : '#f5efdf';
    g.fillRect(x + 7, y + 6, CELL.w - 14, CELL.face - 30);
    g.fillStyle = look === 'vaporwave' ? '#ff7ad9' : '#d9482b'; g.fillRect(x + 7, y + 6, CELL.w - 14, 5);
    g.fillStyle = look === 'vaporwave' ? '#2b1740' : '#1f1a14';
    g.font = `700 10px ${look === 'vaporwave' ? SANS : MONO}`; g.textBaseline = 'top';
    wrap(g, p.title, CELL.w - 20, 2).forEach((l, j) => g.fillText(l, x + 10, y + 14 + j * 11));
    g.font = `400 8px ${SANS}`;
    g.fillText(`${p.saves || 0} saves · Spotify`, x + 10, y + 38);
    // the window and its two reels
    g.fillStyle = 'rgba(20,14,30,.85)'; g.fillRect(x + 30, y + CELL.face - 22, CELL.w - 60, 14);
    for (const rx of [x + 44, x + CELL.w - 44]) {
      g.fillStyle = '#e9e4da'; g.beginPath(); g.arc(rx, y + CELL.face - 15, 5.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#2a2230'; g.beginPath(); g.arc(rx, y + CELL.face - 15, 2.2, 0, Math.PI * 2); g.fill();
    }
    // the spine: shell and a strip of the title
    g.fillStyle = shell; g.fillRect(x, y + CELL.face, CELL.w, CELL.h - CELL.face);
    g.fillStyle = look === 'vaporwave' ? '#fff6fc' : '#f5efdf'; g.fillRect(x + 6, y + CELL.face + 3, CELL.w - 12, CELL.h - CELL.face - 6);
    g.fillStyle = '#2b1f2f'; g.font = `700 8px ${SANS}`;
    g.fillText(fit(g, p.title, CELL.w - 16), x + 8, y + CELL.face + 4);
  });
}

/* ------------------------------------------------------------------------------------ the booth inside the cabinet */
/** Back wall of the open cabinet: two turntables, their records turning with the music, a little lamp. */
export function booth(c, look, { t = 0, bass = 0, frozen = false } = {}) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  const bg = g.createLinearGradient(0, 0, 0, H);
  if (look === 'vaporwave') { bg.addColorStop(0, '#2a0f45'); bg.addColorStop(1, '#0d0620'); } else { bg.addColorStop(0, '#3a160f'); bg.addColorStop(1, '#130806'); }
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // the lamp's light from above
  const lg = g.createRadialGradient(W / 2, 0, 4, W / 2, 0, H * 0.9);
  lg.addColorStop(0, look === 'vaporwave' ? `rgba(255,122,217,${0.45 + bass * 0.3})` : `rgba(255,179,107,${0.5 + bass * 0.3})`); lg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = lg; g.fillRect(0, 0, W, H);
  // the shelf
  g.fillStyle = look === 'vaporwave' ? '#5b2a7a' : '#5a2b1a'; g.fillRect(0, H * 0.58, W, H * 0.06);
  for (const [cx, dir] of [[W * 0.29, 1], [W * 0.71, -1]]) {
    const cy = H * 0.47, R = W * 0.17;
    g.fillStyle = look === 'vaporwave' ? '#cfc2ff' : '#c7c9c8'; g.fillRect(cx - R * 1.25, cy - R * 0.5, R * 2.5, R * 1.05);
    g.save(); g.translate(cx, cy); g.scale(1, 0.42); g.rotate(frozen ? 0 : dir * t * 3.5);
    g.fillStyle = '#111'; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.08)';
    for (let r = R * 0.45; r < R; r += R * 0.09) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = look === 'vaporwave' ? '#ff7ad9' : '#d9482b'; g.beginPath(); g.arc(0, 0, R * 0.32, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.fillRect(R * 0.05, -R * 0.03, R * 0.22, R * 0.06);
    g.restore();
  }
  // records leaning on the shelf below
  const k = INK[look];
  for (let i = 0; i < 9; i++) { g.fillStyle = k.shells[i % k.shells.length]; g.fillRect(W * 0.08 + i * W * 0.095, H * 0.68, W * 0.08, H * 0.28); }
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, H * 0.64, W, H * 0.04);
}

/* --------------------------------------------------------------------------------------- the records in the crates */
export function sleeve(c, look, i) {
  const g = c.getContext('2d'), W = c.width, H = c.height, k = INK[look];
  const a = k.shells[(i * 3) % k.shells.length], b = k.shells[(i * 3 + 2) % k.shells.length];
  g.fillStyle = a; g.fillRect(0, 0, W, H);
  g.fillStyle = b;
  if (i % 3 === 0) for (let s = 0; s < 6; s++) g.fillRect(0, H * (0.1 + s * 0.15), W, H * 0.06);
  else if (i % 3 === 1) { g.beginPath(); g.arc(W * 0.5, H * 0.45, W * 0.3, 0, Math.PI * 2); g.fill(); }
  else { g.beginPath(); g.moveTo(0, H); g.lineTo(W, 0); g.lineTo(W, H); g.fill(); }
  g.fillStyle = look === 'vaporwave' ? '#2b1740' : '#1f1a14';
  g.font = `800 ${Math.round(H * 0.1)}px ${look === 'vaporwave' ? SANS : SERIF}`;
  g.textBaseline = 'bottom';
  g.fillText(['CRATES', 'DIGGING', 'B-SIDES'][i % 3], W * 0.07, H * 0.94);
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2);
}

/** The board's rows from the station: the next tracks and the time each starts, Paris time. */
export function programme(station) {
  const up = Array.isArray(station?.upcoming) ? station.upcoming : [];
  return up.slice(0, 5).map((t) => ({ time: Number.isFinite(t.startsAt) ? clock(t.startsAt) : '--:--', title: [t.title, t.artist].filter(Boolean).join(' · ') }));
}
