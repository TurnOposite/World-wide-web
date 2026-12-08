/**
 * The painted boat (docs/BACKLOG.md F1, v2 — docs/DECISIONS.md 2026-11-30): the site as option B of the houseboat,
 * « Deck and Cabin », in the two styles Ortis kept (vaporwave, retro-futurist). Behind ?boat=2; the CSS boat of
 * 2026-11-18 stays at ?boat=1.
 *
 * Each place you stand on is a 360° painting (Magnific, from the blockout's own 360° at that spot). The camera turns
 * but never leaves the spot, so the painting is exact. What moves is cut out of the painting: a part's pixels are laid
 * on its plane in the blockout, and it carries them as it moves (the drawer slides out with its own lacquered front,
 * the cabinet's doors swing with their own painted leaves, the lever's arm turns, the handset lifts, the helm's wheel
 * turns); what a moving part uncovers is drawn (the drawer's cassettes, the cabinet's turntables). What is live is
 * drawn over the painted surfaces it belongs to: the laptop's screen is what is on air, the split-flap board is the
 * programme, the clock is the station's time, the newspapers in the rack are the real articles and clippings, the
 * cassettes are the real playlists.
 *
 * The two styles move differently (Ortis, 2026-11-30): vaporwave drifts — slow, floating, a VHS glitch between places
 * — and retro-futurist snaps — a spring that overshoots, an iris between places.
 *
 * Kept from the first boat, at Ortis's word: smooth camera moves, the light on the station's clock, the music's bass
 * on the water and the lights, the three-position stream lever, things lifting under the pointer. Not Stop time (the
 * scene frozen, every thing labelled): kept at first, taken out 2026-12-01 at his word (« idk what that is tbh »).
 *
 * The router does not know: it asks show(match) for a box, as it asks the map (world.js) and the first boat.
 */
import { v3, m4, programAsync, texture, upload, loadBitmap, mesh, boxGeo, hitBox } from './gl.js';
import {
  LOOKS, LOOK_NAMES, PANO_W, PANO_H, STOPS, STOP_ORDER, WALK, THINGS, RIGS, OUTSIDE, MOTION, PAGES, VIEWS,
  pageOf, thing, thingsAt, thingOfRoute, frameOf, dirOfPixel, pixelOfDir, pixelOnPlane, inQuad, quadOf, quadCentre, lookWanted,
} from './world.js';
import { quadMatrix, skyAt, skyMinutes, leverIndex } from '../boat/scene.js';
import { onDial } from '../ui/channels.js';
import { WALK_KEYS, nearestStop } from './walk.js';
import * as paint from './paint.js';

const D2R = Math.PI / 180;
const SEEN = 'gt.boat2.seen';
const SCALE = 0.82;
const asset = (n) => new URL(`../../assets/boat/${n}`, import.meta.url).href;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
/** How the springs of each style are tuned: vaporwave critically damped and slow, retro under-damped and quick. */
const SPRING = { vaporwave: [36, 12], retro: [320, 17], reduced: [900, 60] };
const EASES = {
  sine: (t) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2,
  quart: (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2; },
};

/* ----------------------------------------------------------------------------------------------------- shaders */
const FULL_VS = 'attribute vec2 aP; void main(){ gl_Position = vec4(aP, 0.0, 1.0); }';

const COMMON = `
precision highp float;
uniform float uTime, uBass, uDark, uLook;
uniform vec3 uTint;
const vec2 PANO = vec2(${PANO_W}.0, ${PANO_H}.0);
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 pxOf(vec3 d, vec4 fr){
  float a = d.x * fr.z + d.z * fr.w, b = d.x * fr.x + d.z * fr.y;
  return vec2((0.5 + atan(a, b) / 6.2831853) * PANO.x, (0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.1415927) * PANO.y);
}
// WebGL 1 cannot repeat a 1408-wide texture: the panorama wraps here, by hand.
vec3 tap(sampler2D t, vec2 p){ return texture2D(t, vec2(fract(p.x / PANO.x), clamp(p.y, 0.5, PANO.y - 0.5) / PANO.y)).rgb; }
// The hour's light (the station's clock) and the music on the lights.
vec3 grade(vec3 c, vec2 sc){
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float em = smoothstep(0.8, 0.97, mx) * smoothstep(0.3, 0.55, mx - mn);
  c += c * em * uBass * 0.28;
  c = mix(c, c * vec3(0.30, 0.36, 0.52) + c * em * 0.9, uDark);
  c *= uTint;
  return c;
}
`;

const PANO_FS = COMMON + `
uniform vec3 uCF, uCR, uCU; uniform vec2 uTan, uRes;
uniform sampler2D uTexA, uTexB, uWatA, uWatB;
uniform vec4 uFrA, uFrB, uFlA, uFlB;
uniform float uMix, uTrans, uBlur, uSharp, uHov, uHovB;
uniform vec4 uHq[2];
uniform vec3 uGlow;
uniform vec4 uSp[9];
uniform vec4 uSq[6];
float cr(vec2 a, vec2 b){ return a.x * b.y - a.y * b.x; }
bool inQ(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d){
  float s1 = cr(b - a, p - a), s2 = cr(c - b, p - b), s3 = cr(d - c, p - c), s4 = cr(a - d, p - d);
  return (s1 >= 0.0 && s2 >= 0.0 && s3 >= 0.0 && s4 >= 0.0) || (s1 <= 0.0 && s2 <= 0.0 && s3 <= 0.0 && s4 <= 0.0);
}
float eD(vec2 p, vec2 a, vec2 b, float o){ vec2 e = b - a; return o * cr(e, p - a) / max(length(e), 0.001); }
float qD(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d){
  float o = sign(cr(b - a, c - a));
  return min(min(eD(p, a, b, o), eD(p, b, c, o)), min(eD(p, c, d, o), eD(p, d, a, o)));
}
// The parts of the painting that move in the painting's own plane: an arm turning on its pivot (the place it leaves
// is filled from just beside it), a handset lifting, the helm's wheel turning in its ellipse.
vec2 sprite(vec2 p){
  for (int i = 0; i < 3; i++) {
    vec4 A = uSp[i * 3], B = uSp[i * 3 + 1], C = uSp[i * 3 + 2];
    if (A.x > 0.5 && A.x < 1.5) {
      vec2 a = uSq[i * 2].xy, b = uSq[i * 2].zw, c = uSq[i * 2 + 1].xy, d = uSq[i * 2 + 1].zw;
      vec2 q = p - A.zw - B.xy;
      float cs = cos(-A.y), sn = sin(-A.y);
      vec2 s = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y) + A.zw;
      if (inQ(s, a, b, c, d)) return s;
      if (inQ(p, a, b, c, d)) return p + B.zw;
    } else if (A.x > 1.5) {
      vec2 e = (p - A.zw) / vec2(1.0, C.y);
      float rho = length(e) / C.x;
      if (rho < C.z) {
        float ang = -A.y * (1.0 - smoothstep(C.z - 0.2, C.z, rho));
        vec2 ctr = mix(B.xy, A.zw, clamp(rho, 0.0, 1.0));
        vec2 q = (p - ctr) / vec2(1.0, C.y);
        float cs = cos(ang), sn = sin(ang);
        return ctr + vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y) * vec2(1.0, C.y);
      }
    }
  }
  return p;
}
vec3 layer(sampler2D tex, sampler2D wat, vec4 fr, vec4 fl, vec3 d, vec2 sc, float isA){
  vec2 p;
  float w = 0.0;
  vec3 c;
  if (fl.z > 0.0) {
    p = vec2(fl.x + (sc.x / uRes.x - 0.5) * fl.z, fl.y + (0.5 - sc.y / uRes.y) * fl.w) * PANO;
    c = texture2D(tex, p / PANO).rgb;
  } else {
    p = pxOf(d, fr);
    if (isA > 0.5) p = sprite(p);
    w = texture2D(wat, vec2(fract(p.x / PANO.x), clamp(p.y / PANO.y, 0.0, 1.0))).r;
    if (w > 0.02) p += vec2(sin(p.y * 0.45 + uTime * 1.7) * 0.7, sin(p.x * 0.11 + uTime * 1.2) * 0.45) * w * (1.0 + uBass * 1.6);
    c = tap(tex, p);
    vec3 n4 = tap(tex, p + vec2(1.0, 0.0)) + tap(tex, p - vec2(1.0, 0.0)) + tap(tex, p + vec2(0.0, 1.0)) + tap(tex, p - vec2(0.0, 1.0));
    c += (c - n4 * 0.25) * uSharp;
    if (uBlur > 0.01) {
      vec3 b = vec3(0.0);
      for (int k = 0; k < 8; k++) { float a = float(k) * 0.785398; b += tap(tex, p + vec2(cos(a), sin(a)) * 2.8 * uBlur); }
      c = mix(c, (b / 8.0 + n4 * 0.25) * 0.5, min(1.0, uBlur * 1.4));
    }
    if (w > 0.02) {
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      if (uLook < 0.5) c += uGlow * smoothstep(0.7, 0.92, l) * w * (0.12 + uBass * 0.7);
      else c += vec3(1.0, 0.94, 0.8) * step(0.993, hash(floor(p * vec2(0.8, 1.6)) + floor(uTime * 6.0))) * w * (0.3 + uBass);
    }
  }
  float hv = isA > 0.5 ? uHov : uHovB;
  if (hv > 0.001) {
    float dd = qD(p, uHq[0].xy, uHq[0].zw, uHq[1].xy, uHq[1].zw);
    c = mix(c, c * 1.13 + uGlow * 0.07, smoothstep(-2.0, 2.5, dd) * hv);
    c += uGlow * exp(-abs(dd) * 0.55) * 0.22 * hv;
  }
  return c;
}
void main(){
  vec2 sc = gl_FragCoord.xy;
  float m = clamp(uMix, 0.0, 1.0);
  float glitch = uTrans < 0.5 ? sin(m * 3.1415927) : 0.0;
  if (glitch > 0.0) {
    float row = floor(sc.y / 7.0);
    sc.x += (hash(vec2(row, floor(uTime * 30.0))) - 0.5) * 70.0 * glitch * step(0.6, hash(vec2(row * 1.3, floor(uTime * 12.0))));
  }
  vec2 ndc = sc / uRes * 2.0 - 1.0;
  vec3 d = normalize(uCF + uCR * ndc.x * uTan.x + uCU * ndc.y * uTan.y);
  vec3 col = layer(uTexA, uWatA, uFrA, uFlA, d, sc, 1.0);
  if (m > 0.001) {
    vec3 cB = layer(uTexB, uWatB, uFrB, uFlB, d, sc, 0.0);
    float t;
    if (uTrans < 0.5) {
      float row = floor(gl_FragCoord.y / 5.0);
      float n = hash(vec2(row, 3.0));
      t = smoothstep(n * 0.8, n * 0.8 + 0.2, m);
      col = mix(col, cB, t);
      col += vec3(0.3, -0.06, 0.34) * glitch * 0.3 * (hash(vec2(row, floor(uTime * 20.0))) - 0.35);
    } else if (uTrans < 1.5) {
      float asp = uRes.x / uRes.y;
      float r = length((gl_FragCoord.xy / uRes - 0.5) * vec2(asp, 1.0));
      float R = m * length(vec2(asp, 1.0)) * 0.56;
      t = 1.0 - smoothstep(R - 0.01, R + 0.01, r);
      col = mix(col, cB, t);
      col += vec3(1.0, 0.72, 0.32) * exp(-abs(r - R) * 80.0) * sin(m * 3.1415927) * 0.9;
    } else {
      col = mix(col, cB, m);
    }
  }
  col = grade(col, gl_FragCoord.xy);
  vec2 v = gl_FragCoord.xy / uRes - 0.5;
  col *= 1.0 - dot(v, v) * 0.35;
  gl_FragColor = vec4(col, 1.0);
}
`;

const RIG_VS = `
attribute vec3 aPos; attribute vec3 aUv; attribute vec3 aNrm;
uniform mat4 uVP, uM;
varying vec3 vRest, vW, vN, vUv;
void main(){ vRest = aPos; vec4 w = uM * vec4(aPos, 1.0); vW = w.xyz; vN = (uM * vec4(aNrm, 0.0)).xyz; vUv = aUv; gl_Position = uVP * w; }
`;
const RIG_FS = COMMON + `
uniform float uMode, uAlpha, uEmis, uClipOn, uShade;
uniform sampler2D uPano, uTex;
uniform vec3 uEye; uniform vec4 uFr, uColor, uClip;
varying vec3 vRest, vW, vN, vUv;
void main(){
  if (uClipOn > 0.5 && dot(vW, uClip.xyz) + uClip.w < 0.0) discard;
  vec3 c; float a = uAlpha;
  if (uMode < 0.5) c = tap(uPano, pxOf(normalize(vRest - uEye), uFr));
  else if (uMode < 1.5) { vec4 t = texture2D(uTex, vUv.xy / vUv.z); c = t.rgb; a *= t.a; }
  else c = uColor.rgb * (0.6 + 0.4 * abs(dot(normalize(vN), normalize(vec3(0.35, 0.85, 0.4)))));
  c *= uShade;
  c = mix(grade(c, gl_FragCoord.xy), c * (0.92 + uBass * 0.12), uEmis);
  if (a < 0.004) discard;
  gl_FragColor = vec4(c, a);
}
`;

/* ------------------------------------------------------------------------------------------------ small pieces */
class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; this.to = x; }
  step(dt, [k, c]) {
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (k * (this.to - this.x) - c * this.v) * h; this.x += this.v * h; }
    return this.x;
  }
  set(x) { this.x = this.to = x; this.v = 0; }
}

/** A quad with projective texture coordinates: a canvas laid on four corners of a plane stays straight. */
function quadQ(q) {
  const [p0, p1, p2, p3] = q;
  const d1 = v3.sub(p2, p0), d2 = v3.sub(p3, p1), x = v3.cross(d1, d2), xx = v3.dot(x, x) || 1e-9;
  const s = v3.dot(v3.cross(v3.sub(p1, p0), d2), x) / xx;
  const c = v3.add(p0, v3.scale(d1, s));
  const d = q.map((p) => v3.len(v3.sub(p, c)) || 1e-6);
  const qs = [(d[0] + d[2]) / d[2], (d[1] + d[3]) / d[3], (d[2] + d[0]) / d[0], (d[3] + d[1]) / d[1]];
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]].flatMap(([u, w], i) => [u * qs[i], w * qs[i], qs[i]]);
  const n = v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p3, p0)));
  return { pos: q.flat(), uv, nrm: [...n, ...n, ...n, ...n], idx: [0, 1, 2, 0, 2, 3] };
}
/** A box; `rect(face)` gives each face's part of a texture as [u, v, w, h] (faces: +z −z +x −x +y −y). */
function boxQ(b, rect = () => [0, 0, 1, 1], faces = [0, 1, 2, 3, 4, 5]) {
  const g = boxGeo(b), out = { pos: [], uv: [], nrm: [], idx: [] };
  for (const f of faces) {
    const o = out.pos.length / 3, [ru, rv, rw, rh] = rect(f);
    out.pos.push(...g.pos.slice(f * 12, f * 12 + 12));
    out.nrm.push(...g.nrm.slice(f * 12, f * 12 + 12));
    for (let k = 0; k < 4; k++) out.uv.push(ru + g.uv[f * 8 + k * 2] * rw, rv + g.uv[f * 8 + k * 2 + 1] * rh, 1);
    out.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  return out;
}
function mergeQ(list) {
  const out = { pos: [], uv: [], nrm: [], idx: [] };
  for (const g of list) { const o = out.pos.length / 3; out.pos.push(...g.pos); out.uv.push(...g.uv); out.nrm.push(...g.nrm); out.idx.push(...g.idx.map((i) => i + o)); }
  return out;
}
/** A model matrix from an orthonormal frame and a position (local x → r, y → u, z → n). */
const frameM = (r, u, n, p) => [r[0], r[1], r[2], 0, u[0], u[1], u[2], 0, n[0], n[1], n[2], 0, p[0], p[1], p[2], 1];
const centroid = (q) => v3.scale(q.reduce((s, p) => v3.add(s, p), [0, 0, 0]), 1 / q.length);

function loadImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => res(img);
    img.onerror = () => rej(new Error(`image ${url}`));
    img.src = url;
  });
}
const getJSON = (p) => fetch(new URL(p, document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
/**
 * Canvas pixels per CSS pixel (2026-12-01). The paintings are 1408 px around: at a 62° view one screen pixel already
 * shows a fifth of a painting's pixel, so drawing at the screen's device pixels (1.5 on Ortis's laptop, 2.25 times the
 * fill) bought nothing the eye could see. Capped at one, and at 1.6 million pixels on a very large window.
 */
export const glScale = (w, h, dpr = globalThis.devicePixelRatio || 1) => Math.min(1, dpr, Math.sqrt(1_600_000 / Math.max(1, w * h)));

/* ===================================================================================================== mount */
export function mountBoat2({ router, player = null }) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('../../css/boat2.css', import.meta.url).href;
  document.head.append(css);
  document.documentElement.classList.add('boat-on', 'boat2-on');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let session = null;
  try { session = sessionStorage; } catch { /* storage blocked */ }
  let look = lookWanted({ search: location.search, storage: session });

  const root = document.createElement('div');
  root.className = 'b2-root';
  root.dataset.look = look;
  root.innerHTML = `
    <canvas class="b2-gl"></canvas>
    <img class="b2-still" alt="" hidden>
    <div class="b2-tip" hidden aria-hidden="true"><span class="b2-tg"></span><span><b></b><small></small></span></div>
    <section class="b2-panel" hidden aria-label="Page">
      <button type="button" class="b2-close"><span aria-hidden="true">×</span><span class="b2-closeT">Put it down</span></button>
      <div class="b2-box" tabindex="-1"></div>
    </section>
    <aside class="b2-card" hidden aria-live="polite"></aside>
    <header class="b2-hud">
      <a class="b2-brand" href="?boat=0" data-external><span class="b2-seal">船</span><span>Radio Tower<small>Back to the map</small></span></a>
      <div class="b2-right">
        <div class="b2-looks" role="group" aria-label="Style of the boat">${LOOKS.map((k) => `<button type="button" data-look="${k}" aria-pressed="${k === look}">${LOOK_NAMES[k]}</button>`).join('')}</div>
        <div class="b2-pill" role="status"><i></i><span class="b2-clk"></span></div>
      </div>
    </header>
    <div class="b2-intro" hidden><span class="b2-seal">船台</span><h1>A radio on a houseboat</h1>
      <p>Everyone who tunes in hears the same second. On the front deck: the radio, the playlists, the streams. In the cabin: the journal, the archive, the atlas. Point at things; they move.</p>
      <div class="b2-row"><button type="button" class="b2-btn b2-aboard">Step aboard</button><button type="button" class="b2-btn ghost b2-skip">Skip the arrival</button></div></div>
    <nav class="b2-dock" aria-label="The boat">
      <div class="b2-stops" role="group" aria-label="Places on the boat"></div>
      <div class="b2-things" role="group" aria-label="Things here"></div>
    </nav>
    <p class="b2-walkhint" aria-hidden="true"><span class="b2-wh-stop"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk</span><span class="b2-wh-walk"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk · the cursor at an edge, or a drag, turns you · click on nothing and the mouse looks · stand still at a place, or <kbd>Esc</kbd></span><span class="b2-wh-lock"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk · the mouse looks · click what the cross is on · <kbd>Esc</kbd> gives the cursor back</span></p>
    <p class="b2-say" aria-live="polite"></p>`;
  document.getElementById('minibar').before(root);
  const $ = (s) => root.querySelector(s);
  const cv = $('.b2-gl'), panel = $('.b2-panel'), box = $('.b2-box'), tip = $('.b2-tip');
  const card = $('.b2-card'), intro = $('.b2-intro'), dockStops = $('.b2-stops'), dockThings = $('.b2-things'), say = $('.b2-say');
  const sayIt = (s) => { say.textContent = s; };

  /* ---------------------------------------------------------------------------------------------------- GL */
  // Sized before its context is made: a WebGL canvas resized afterwards reallocates its buffers (0.6 s of the start at
  // 1920 × 980, 2026-12-01). size() later only touches it if the size really changed.
  {
    const mb = document.getElementById('minibar');
    const w0 = innerWidth, h0 = innerHeight - (mb?.offsetHeight || 64), k0 = glScale(w0, h0);
    cv.width = Math.round(w0 * k0); cv.height = Math.round(h0 * k0);
  }
  let gl = null;
  try { gl = cv.getContext('webgl', { antialias: true, alpha: false, stencil: true, premultipliedAlpha: false }); } catch { gl = null; }
  let P = null, R = null, tri = null, black = null, lastError = null;
  // The two programs compile on the GPU's side while the page goes on (gl.js programAsync); nothing is drawn before.
  let glReady = Promise.resolve(false);
  if (gl) {
    tri = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tri);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    black = texture(gl, null);
    glReady = Promise.all([programAsync(gl, FULL_VS, PANO_FS), programAsync(gl, RIG_VS, RIG_FS)])
      .then(([p, r]) => { P = p; R = r; return true; })
      .catch((e) => { lastError = String(e?.message || e); gl = null; root.classList.add('b2-nogl'); return false; });
  }
  if (!gl) root.classList.add('b2-nogl');

  /* --------------------------------------------------------------------------------------------- textures */
  const texs = new Map();
  function tex(key, url) {
    let t = texs.get(key);
    if (t) return t;
    t = { tex: gl ? texture(gl, null) : null, ready: false, img: null, p: null };
    // decoded off the page's thread, then uploaded (gl.js loadBitmap): an <img> handed to texImage2D is decoded there
    t.p = loadBitmap(url).then((img) => {
      t.img = img;
      if (gl) upload(gl, t.tex, img);
      t.ready = true; dirty = true;
      return t;
    }).catch((e) => { lastError = String(e.message); return t; });
    texs.set(key, t);
    return t;
  }
  const panoTex = (stop, lk) => tex(`${stop}-${lk}`, asset(`${stop}-${lk}.jpg`));
  const flatTex = (lk) => tex(`outside-${lk}`, asset(`outside-${lk}.jpg`));
  const waterTex = (stop) => tex(`${stop}-water`, asset(`${stop}-water.png`));
  const canvasTex = (c) => { const t = texture(gl, c); return t; };

  /* ---------------------------------------------------------------------------------------------- the view */
  let W = 1, H = 1, dpr = 1;
  const cam = { yaw: 0, pitch: 0, fov: 62 };
  const basis = (c = cam) => {
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const f = [-sy * cp, sp, -cy * cp], r = [cy, 0, -sy];
    return { f, r, u: v3.cross(r, f) };
  };
  const eyeOf = (s) => [STOPS[s].x, STOPS[s].y, STOPS[s].z];
  const frameUni = (s) => { const { f, r } = frameOf(STOPS[s]); return [f[0], f[2], r[0], r[2]]; };
  function rayAt(sx, sy, c = cam) {
    const { f, r, u } = basis(c), ty = Math.tan(c.fov * D2R / 2), tx = ty * W / H;
    const x = (2 * sx / W - 1) * tx, y = (1 - 2 * sy / H) * ty;
    return v3.norm([f[0] + r[0] * x + u[0] * y, f[1] + r[1] * x + u[1] * y, f[2] + r[2] * x + u[2] * y]);
  }
  function toScreen(p, eye, c = cam) {
    const { f, r, u } = basis(c), v = v3.sub(p, eye), z = v3.dot(v, f);
    if (z < 0.02) return null;
    const ty = Math.tan(c.fov * D2R / 2), tx = ty * W / H;
    return { x: (v3.dot(v, r) / (z * tx) + 1) / 2 * W, y: (1 - v3.dot(v, u) / (z * ty)) / 2 * H, z };
  }
  const pxToScreen = (s, px, py, c = cam) => { const e = eyeOf(s); return toScreen(v3.add(e, dirOfPixel(STOPS[s], px, py)), e, c); };
  const aimPixel = (s, px, py, fov) => { const d = dirOfPixel(STOPS[s], px, py); return { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.asin(clamp(d[1], -1, 1)), fov }; };
  const viewOf = (s, lk = look) => { const v = VIEWS[s]; return aimPixel(s, v.at[lk][0], v.at[lk][1], v.fov); };

  /* -------------------------------------------------------------------------------------------- the state */
  let mode = 'stop', stop = 'deck';
  /** What is drawn: layer A, and layer B while a transition mixes into it. */
  let A = { kind: 'pano', stop: 'deck', look };
  let B = null, mix = 0, transKind = 0;
  let flatA = { cx: 0.5, cy: 0.5, z: 1.04 }, flatB = { cx: 0.5, cy: 0.5, z: 1.04 };
  let currentId = null, openId = null, hovered = null, hoverExtra = null, arriving = false, pending = null;
  let dirty = true, worldT = 0, frames = 0, flash = 0, blur = new Spring(0), hovGlow = new Spring(0);
  let goSeq = 0, walking = null, panelShown = false, lastFace = null;
  const st = Object.fromEntries(THINGS.map((t) => [t.id, { hov: new Spring(0), open: new Spring(0) }]));
  const lever = new Spring(0);
  const wheelTurn = new Spring(0);
  const sleeveS = [new Spring(0), new Spring(0)];
  const cassetteLift = new Map();
  let held = null; // { i, t: progress spring, from }
  let flying = null; // { slot, t0, dur, route }
  let paperLift = [];
  const springs = () => (reduced ? SPRING.reduced : SPRING[look]);
  const motion = () => MOTION[look];
  const easeCam = (t) => (look === 'vaporwave' ? EASES.sine(t) : EASES.quart(t));

  /* ----------------------------------------------------------------------------------------- data, once */
  let playlists = [], papers = [], versionRoute = 'versions/v1', streams = [], onAirSlug = null;
  const client = player?.client || null;
  const nameOf = (slug) => streams.find((c) => c.slug === slug)?.label || slug || '';
  const dataReady = Promise.all([
    getJSON('data/playlists.json').then((d) => {
      playlists = (d?.playlists || []).slice().sort((a, b) => (b.saves || 0) - (a.saves || 0));
      // The deck's rig may already be built (warmed while this was on its way) with an empty drawer: it was kept so
      // for good, and no cassette was ever drawn or could be picked (BACKLOG P5, 2026-12-07). Built again with them.
      for (const k of [...rigCache.keys()]) if (k.startsWith('deck-') && (rigCache.get(k).drawer?.n ?? 0) < Math.min(playlists.length, 1)) rigCache.delete(k);
    }),
    Promise.all([getJSON('data/echo.json'), getJSON('data/places.json'), import('../ui/press.js').catch(() => null)]).then(([echo, places, press]) => {
      const list = [];
      for (const a of echo?.articles || []) list.push({ kind: 'echo', title: a.title, date: a.date, author: a.author, standfirst: a.standfirst, img: a.hero?.src || null, route: `echo/${a.slug}` });
      const clips = [];
      try { for (const g of press?.pressGroups?.(places?.places || []) || []) for (const it of g.items || []) clips.push({ kind: 'press', title: it.title, date: it.date, outlet: g.outlet, img: it.thumb || null, route: `echo/presse/${it.id}` }); } catch { /* no clippings: the Echo only */ }
      clips.sort((a, b) => String(b.date).localeCompare(String(a.date)));
      // The rack: the latest Echo article in front, then clippings, newest first, spread across the outlets.
      papers = [...list.slice(0, 1), ...clips.filter((c, i, all) => all.findIndex((x) => x.outlet === c.outlet) === i), ...clips].slice(0, 6);
    }),
    getJSON('data/layout.json').then((d) => {
      const past = (d?.pages || []).filter((p) => p.era === 'past' && p.status !== 'offline');
      if (past.length) versionRoute = `versions/${past[past.length - 1].id}`;
    }),
  ]);

  /* ======================================================================================= the moving parts */
  /** Built per place and style, the first time they are seen. */
  const rigCache = new Map();
  function rigsFor(s, lk) {
    const key = `${s}-${lk}`;
    if (rigCache.has(key)) return rigCache.get(key);
    const S = STOPS[s], out = { s, lk, list: [] };
    const onPlane = (px, plane) => px.map(([x, y]) => pixelOnPlane(S, x, y, plane));
    if (!gl) { rigCache.set(key, out); return out; }
    if (s === 'deck') {
      // the laptop's screen and the board: live canvases on their painted surfaces
      for (const [id, rig, w, h] of [['laptop', RIGS.screen, 320, 224], ['board', RIGS.board, 320, 260]]) {
        const q = onPlane(rig.px[lk], rig.plane);
        const c = paint.canvas(w, h);
        out[id] = { q, m: mesh(gl, quadQ(q)), c, t: canvasTex(c), drawn: 0 };
      }
      // the drawer: its painted front, a body, the dark slot it leaves, and the cassettes
      const D = RIGS.drawer, fq = onPlane(D.px[lk], D.plane);
      const x0 = (fq[0][0] + fq[3][0]) / 2, x1 = (fq[1][0] + fq[2][0]) / 2, y1 = (fq[0][1] + fq[1][1]) / 2, y0 = (fq[3][1] + fq[2][1]) / 2;
      const zf = D.plane.p[2], zb = zf - D.depth;
      const body = mergeQ([
        boxQ([x0, y0, zb, x1, y1, zf - 0.002], undefined, [1, 2, 3, 5]), // back, sides, bottom (no front, no top)
      ]);
      const inner = boxQ([x0 + 0.012, y0 + 0.012, zb + 0.012, x1 - 0.012, y1, zf - 0.014], undefined, [1, 2, 3, 5]);
      const cavity = quadQ(fq.map((p) => [p[0], p[1], zf - 0.0015]));
      const cols = Math.max(1, Math.floor((x1 - x0 - 0.03) / 0.11)), cw = (x1 - x0 - 0.03) / cols;
      const rows = Math.max(1, Math.floor((zf - 0.03 - (zb + 0.015)) / 0.024));
      const n = Math.min(playlists.length, cols * rows, 64);
      const hgt = Math.min(0.068, (y1 - y0) * 0.75), wid = Math.min(0.105, cw - 0.008);
      const atlas = paint.canvas(paint.CELL.w * paint.CELL.cols, paint.CELL.h * paint.CELL.rows);
      paint.cassettes(atlas, lk, playlists.slice(0, n));
      const AW = atlas.width, AH = atlas.height;
      const cells = [], boxes = [];
      for (let i = 0; i < n; i++) {
        const col = i % cols, row = Math.floor(i / cols);
        const cx = x0 + 0.015 + cw * (col + 0.5), cz = zf - 0.038 - row * 0.024;
        const b = [cx - wid / 2, y0 + 0.012, cz - 0.008, cx + wid / 2, y0 + 0.012 + hgt, cz + 0.008];
        const ox = (i % paint.CELL.cols) * paint.CELL.w / AW, oy = Math.floor(i / paint.CELL.cols) * paint.CELL.h / AH;
        const cwN = paint.CELL.w / AW, faceN = paint.CELL.face / AH, spineN = (paint.CELL.h - paint.CELL.face) / AH;
        boxes.push(b);
        cells.push(boxQ(b, (f) => (f <= 1 ? [ox, oy, cwN, faceN] : f === 4 ? [ox, oy + faceN, cwN, spineN] : [ox + 2 / AW, oy + 2 / AH, 2 / AW, 2 / AH])));
      }
      const avg = avgColor(lk, s, D.px[lk]);
      out.drawer = {
        fq, front: mesh(gl, quadQ(fq)), body: mesh(gl, body), inner: mesh(gl, inner), cavity: mesh(gl, cavity),
        cass: cells.length ? mesh(gl, mergeQ(cells)) : null, atlas: canvasTex(atlas), boxes, n, perCass: 36,
        // How far it slides toward you, in metres (RIGS.drawer.slide is that move as a vector, [0, 0, 0.42]): every use
        // multiplies it by the opening, so a vector here made NaN of the drawer's move and of every cassette's box.
        box: [x0, y0, zb, x1, y1, zf], zf, slide: D.slide[2], color: avg,
      };
      // the cabinet's doors: two painted leaves on their hinges, and the booth inside
      const Dr = RIGS.doors, leaves = Dr.leaves[lk].map((lf) => {
        const q = onPlane(lf.px, Dr.plane);
        const hinge = lf.hinge === 'left' ? [q[0], q[3]] : [q[1], q[2]];
        const axis = v3.norm(v3.sub(hinge[0], hinge[1]));
        const free = lf.hinge === 'left' ? centroid([q[1], q[2]]) : centroid([q[0], q[3]]);
        // the side it opens to: toward the eye
        const e = eyeOf(s), test = m4.apply(m4.rotAt(hinge[0], axis, 0.3), free);
        const sign = v3.len(v3.sub(test, e)) < v3.len(v3.sub(free, e)) ? 1 : -1;
        return { q, m: mesh(gl, quadQ(q)), hinge: hinge[0], axis, sign };
      });
      const L0 = leaves[0].q, L1 = leaves[1].q;
      const opening = [L0[0], L1[1], L1[2], L0[3]];
      const nIn = v3.scale(Dr.plane.n, -1), depth = 0.34;
      const back = opening.map((p) => v3.add(p, v3.scale(nIn, depth)));
      const walls = mergeQ([
        quadQ([opening[0], opening[1], back[1], back[0]]), quadQ([back[3], back[2], opening[2], opening[3]]),
        quadQ([opening[0], back[0], back[3], opening[3]]), quadQ([back[1], opening[1], opening[2], back[2]]),
      ]);
      const bc = paint.canvas(256, 220);
      out.doors = { leaves, opening: mesh(gl, quadQ(opening)), back: mesh(gl, quadQ(back)), walls: mesh(gl, walls), bc, bt: canvasTex(bc), drawn: 0, color: avgColor(lk, s, Dr.leaves[lk][0].px) };
    }
    if (s === 'door') {
      const Pp = RIGS.papers;
      out.papers = Pp.slots[lk].map((px, i) => {
        const q = onPlane(px, Pp.plane);
        const w = (v3.len(v3.sub(q[1], q[0])) + v3.len(v3.sub(q[2], q[3]))) / 2, h = (v3.len(v3.sub(q[0], q[3])) + v3.len(v3.sub(q[1], q[2]))) / 2;
        const c = paint.canvas(320, Math.round(clamp(320 * h / w, 120, 420)));
        const r = v3.norm(v3.add(v3.sub(q[1], q[0]), v3.sub(q[2], q[3])));
        let u = v3.norm(v3.add(v3.sub(q[0], q[3]), v3.sub(q[1], q[2])));
        const n = v3.norm(v3.cross(r, u)); u = v3.cross(n, r);
        const local = quadQ([[-w / 2, h / 2, 0], [w / 2, h / 2, 0], [w / 2, -h / 2, 0], [-w / 2, -h / 2, 0]]);
        return { q, px, m: mesh(gl, quadQ(q)), local: mesh(gl, local), c, t: canvasTex(c), w, h, r, u, n, centre: centroid(q), item: null, img: null, lift: new Spring(0), i };
      });
      paintPapers(out);
    }
    if (s === 'study') {
      const C = RIGS.clock, ctr = pixelOnPlane(S, ...C.centre[lk], C.plane), top = pixelOnPlane(S, ...C.top[lk], C.plane);
      const right0 = pixelOnPlane(S, C.centre[lk][0] + 10, C.centre[lk][1], C.plane);
      const up = v3.norm(v3.sub(top, ctr)), rad = v3.len(v3.sub(top, ctr)) * 1.02;
      let rt = v3.norm(v3.sub(right0, ctr)); rt = v3.norm(v3.sub(rt, v3.scale(up, v3.dot(rt, up))));
      const off = v3.scale(C.plane.n, 0.002);
      const q = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => v3.add(v3.add(ctr, off), v3.add(v3.scale(rt, a * rad), v3.scale(up, b * rad))));
      const c = paint.canvas(160, 160);
      out.clock = { m: mesh(gl, quadQ(q)), c, t: canvasTex(c), face: faceColor(lk, s, C.centre[lk], C.top[lk]), drawn: -1 };
      // the records that lift out of the crates
      const Sv = RIGS.sleeves, e = eyeOf(s);
      out.sleeves = Sv.crates[lk].map((cr, i) => {
        const at = (x, y) => v3.add(e, v3.scale(dirOfPixel(S, x, y), Sv.dist));
        const w = cr.w, bx = cr.at[0], by = cr.at[1] + w * 0.12;
        const q = [at(bx - w / 2, by - w), at(bx + w / 2, by - w), at(bx + w / 2, by), at(bx - w / 2, by)];
        const down = v3.sub(at(bx, by + w * 0.95), at(bx, by));
        const dA = dirOfPixel(S, ...cr.edge[0]), dB = dirOfPixel(S, ...cr.edge[1]);
        let n = v3.norm(v3.cross(dA, dB));
        if (v3.dot(n, dirOfPixel(S, cr.at[0], cr.at[1] - 20)) < 0) n = v3.scale(n, -1);
        const clip = [...n, -v3.dot(n, e)];
        const c = paint.canvas(200, 200); paint.sleeve(c, lk, i);
        const vc = paint.canvas(200, 200); vinyl(vc, lk);
        const toEye = v3.norm(v3.sub(e, centroid(q)));
        const vq = q.map((p) => v3.add(v3.sub(p, v3.scale(toEye, 0.012)), v3.scale(v3.sub(q[1], q[0]), 0.06)));
        return { m: mesh(gl, quadQ(q)), vm: mesh(gl, quadQ(vq)), t: canvasTex(c), vt: canvasTex(vc), down, clip };
      });
    }
    rigCache.set(key, out);
    return out;
  }
  /** The painting's own colour under a quad of its pixels (so a drawer's sides are its lacquer). */
  function avgColor(lk, s, px) {
    const img = texs.get(`${s}-${lk}`)?.img;
    if (!img) return [0.45, 0.2, 0.2];
    const xs = px.map((p) => p[0]), ys = px.map((p) => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(4, Math.max(...xs) - x0), h = Math.max(4, Math.max(...ys) - y0);
    const c = paint.canvas(8, 8), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, x0, y0, w, h, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data;
    let r = 0, gg = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    const k = 255 * (d.length / 4);
    return [r / k, gg / k, b / k];
  }
  function faceColor(lk, s, ctr, top) {
    const rr = Math.abs(ctr[1] - top[1]) * 0.55;
    const c = avgColor(lk, s, [[ctr[0] - rr, ctr[1] - rr], [ctr[0] + rr, ctr[1] + rr]]);
    return '#' + c.map((v) => Math.round(clamp(v * 1.05, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  }
  function vinyl(c, lk) {
    const g = c.getContext('2d'), R0 = c.width / 2;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#0d0d10'; g.beginPath(); g.arc(R0, R0, R0 * 0.98, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.07)';
    for (let r = R0 * 0.4; r < R0 * 0.96; r += R0 * 0.05) { g.beginPath(); g.arc(R0, R0, r, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = lk === 'vaporwave' ? '#ff7ad9' : '#e6c35c'; g.beginPath(); g.arc(R0, R0, R0 * 0.3, 0, Math.PI * 2); g.fill();
  }
  function paintPapers(rs) {
    if (!rs?.papers) return;
    rs.papers.forEach((p, i) => {
      p.item = papers[i] || papers[i % Math.max(1, papers.length)] || null;
      paint.front(p.c, rs.lk, p.item, null);
      upload(gl, p.t, p.c);
      if (p.item?.img) loadImage(new URL(p.item.img, document.baseURI).href).then((img) => { p.img = img; paint.front(p.c, rs.lk, p.item, img); upload(gl, p.t, p.c); dirty = true; }).catch(() => {});
    });
  }

  /* ============================================================================================ drawing */
  const ID = m4.ident();
  function useRig(L, eye, VP) {
    gl.useProgram(R.p);
    gl.uniformMatrix4fv(R.u.uVP, false, VP);
    gl.uniform3fv(R.u.uEye, eye);
    gl.uniform4fv(R.u.uFr, frameUni(L.stop));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, panoTex(L.stop, L.look).tex);
    gl.uniform1i(R.u.uPano, 0);
    gl.uniform1i(R.u.uTex, 1);
    commonUni(R);
  }
  function drawMesh(M, o = {}) {
    if (!M) return;
    gl.uniformMatrix4fv(R.u.uM, false, o.model || ID);
    gl.uniform1f(R.u.uMode, o.mode ?? 0);
    gl.uniform1f(R.u.uAlpha, o.alpha ?? 1);
    gl.uniform1f(R.u.uEmis, o.emis ?? 0);
    gl.uniform1f(R.u.uShade, o.shade ?? 1);
    gl.uniform4fv(R.u.uColor, o.color ? [...o.color, 1] : [0.5, 0.5, 0.5, 1]);
    gl.uniform1f(R.u.uClipOn, o.clip ? 1 : 0);
    if (o.clip) gl.uniform4fv(R.u.uClip, o.clip);
    if (o.tex) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, o.tex); }
    const at = (name, buf) => { const a = R.a[name]; if (a === undefined || a < 0) return; gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0); };
    at('aPos', M.pos); at('aUv', M.uv); at('aNrm', M.nrm);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.idx);
    gl.drawElements(gl.TRIANGLES, o.count ?? M.n, gl.UNSIGNED_SHORT, (o.first || 0) * 2);
  }
  let bass = 0, hit = 0, sky = skyAt(skyMinutes(new Date(), location.search)), tint = [1, 1, 1];
  function commonUni(Pg) {
    gl.uniform1f(Pg.u.uTime, worldT);
    gl.uniform1f(Pg.u.uBass, clamp(bass + flash, 0, 1.5));
    gl.uniform1f(Pg.u.uDark, sky.dark * 0.92);
    gl.uniform1f(Pg.u.uLook, A.look === 'retro' ? 1 : 0);
    gl.uniform3fv(Pg.u.uTint, tint);
  }

  function flatUni(f) {
    const a = W / H;
    let w = 1, h = 1;
    if (a >= 2) h = 2 / a; else w = a / 2;
    w /= f.z; h /= f.z;
    return [clamp(f.cx, w / 2, 1 - w / 2), clamp(f.cy, h / 2, 1 - h / 2), w, h];
  }
  const flatToScreen = (f, px, py) => { const [cx, cy, w, h] = flatUni(f); return { x: ((px / PANO_W - cx) / w + 0.5) * W, y: ((py / PANO_H - cy) / h + 0.5) * H }; };
  const screenToFlat = (f, sx, sy) => { const [cx, cy, w, h] = flatUni(f); return [(cx + (sx / W - 0.5) * w) * PANO_W, (cy + (sy / H - 0.5) * h) * PANO_H]; };

  function layerUni(L, f, which) {
    const isA = which === 'A';
    const unit = isA ? 0 : 1, wunit = isA ? 2 : 3;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, L.kind === 'flat' ? flatTex(L.look).tex : panoTex(L.stop, L.look).tex);
    gl.activeTexture(gl.TEXTURE0 + wunit);
    gl.bindTexture(gl.TEXTURE_2D, L.kind === 'flat' ? black : waterTex(L.stop).tex);
    gl.uniform1i(P.u[isA ? 'uTexA' : 'uTexB'], unit);
    gl.uniform1i(P.u[isA ? 'uWatA' : 'uWatB'], wunit);
    gl.uniform4fv(P.u[isA ? 'uFrA' : 'uFrB'], L.kind === 'flat' ? [0, -1, 1, 0] : frameUni(L.stop));
    gl.uniform4fv(P.u[isA ? 'uFlA' : 'uFlB'], L.kind === 'flat' ? flatUni(f) : [0, 0, -1, 0]);
  }

  /** The sprites of the painting at a place: the lever, the handset, the wheel. */
  function spriteUni(L) {
    const sp = new Float32Array(36), sq = new Float32Array(24);
    let n = 0;
    const lk = L.look;
    if (L.kind === 'pano' && L.stop === 'deck') {
      const a = RIGS.arm, turn = a.turn[lk], x = clamp(lever.x, -0.3, 2.3);
      const i0 = clamp(Math.floor(x), 0, 1), f = x - i0;
      let ang = lerp(turn[i0], turn[i0 + 1], f);
      const hv = st.lever.hov.x;
      if (!reduced) ang += (lk === 'vaporwave' ? Math.sin(worldT * 1.6) * 0.035 : Math.sin(worldT * 9) * 0.01) * hv;
      sp.set([1, ang, ...a.pivot[lk], 0, 0, ...a.patch[lk], 0, 0, 0, 0], n * 12);
      sq.set(a.px[lk].flat(), n * 8); n++;
      const h = RIGS.handset, hp = h.px[lk], lift = Math.max(st.phone.hov.x * 0.4, st.phone.open.x);
      const bob = !reduced && lk === 'vaporwave' ? Math.sin(worldT * 2.2) * 1.5 * lift : 0;
      const ctr = quadCentre(hp);
      sp.set([1, (lk === 'vaporwave' ? -0.1 : 0.16) * lift, ...ctr, 0, -13 * lift + bob, ...h.patch[lk], 0, 0, 0, 0], n * 12);
      sq.set(hp.flat(), n * 8); n++;
    }
    if (L.kind === 'pano' && L.stop === 'helm') {
      const w = RIGS.wheel;
      let ang = wheelTurn.x;
      if (!reduced) ang += (lk === 'vaporwave' ? Math.sin(worldT * 0.9) * 0.16 : 0) * st.wheel.hov.x;
      sp.set([2, ang, ...w.ring[lk], ...w.hub[lk], 0, 0, w.rx[lk], w.squash[lk], w.reach, 0], n * 12);
      n++;
    }
    gl.uniform4fv(P.u.uSp, sp);
    gl.uniform4fv(P.u.uSq, sq);
  }

  function hoverQuad() {
    // the thing under the pointer, as a quad in the picture of layer A
    if (mode === 'outside' && hovered?.startsWith('stop:')) {
      const r = OUTSIDE[A.look][hovered.slice(5)];
      return r ? quadOf(r) : null;
    }
    const t = hovered && thing(hovered);
    if (!t || t.stop !== A.stop || A.kind !== 'pano') return null;
    return quadOf(t.hot[A.look]);
  }

  function draw() {
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(P.p);
    const { f, r, u } = basis();
    const ty = Math.tan(cam.fov * D2R / 2);
    gl.uniform3fv(P.u.uCF, f); gl.uniform3fv(P.u.uCR, r); gl.uniform3fv(P.u.uCU, u);
    gl.uniform2f(P.u.uTan, ty * W / H, ty);
    gl.uniform2f(P.u.uRes, cv.width, cv.height);
    layerUni(A, flatA, 'A');
    if (B) layerUni(B, flatB, 'B'); else { gl.uniform4fv(P.u.uFlB, [0, 0, -1, 0]); gl.uniform1i(P.u.uTexB, 0); gl.uniform1i(P.u.uWatB, 2); }
    gl.uniform1f(P.u.uMix, B ? mix : 0);
    gl.uniform1f(P.u.uTrans, transKind);
    gl.uniform1f(P.u.uBlur, blur.x);
    gl.uniform1f(P.u.uSharp, 0.32);
    const hq = hoverQuad();
    gl.uniform1f(P.u.uHov, hq ? hovGlow.x : 0);
    gl.uniform1f(P.u.uHovB, 0);
    gl.uniform4fv(P.u.uHq, hq ? hq.flat() : new Float32Array(8));
    gl.uniform3fv(P.u.uGlow, A.look === 'vaporwave' ? MOTION.vaporwave.glow : MOTION.retro.glow);
    spriteUni(A);
    commonUni(P);
    const a = P.a.aP;
    gl.bindBuffer(gl.ARRAY_BUFFER, tri);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(a);
    // the moving parts and the live surfaces of each place on screen
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (A.kind === 'pano') drawPlace(A, B ? 1 - mix : 1);
    if (B && B.kind === 'pano' && mix > 0.01) { gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); drawPlace(B, mix); }
    for (const n of ['aPos', 'aUv', 'aNrm']) if (R.a[n] >= 0) gl.disableVertexAttribArray(R.a[n]);
  }

  function drawPlace(L, alpha) {
    const rs = rigsFor(L.stop, L.look), eye = eyeOf(L.stop);
    const { f, r, u } = basis();
    const VP = m4.mul(m4.persp(cam.fov * D2R, W / H, 0.02, 60), m4.view(eye, r, u, f));
    useRig(L, eye, VP);
    const spr = springs();
    if (L.stop === 'deck') {
      // live surfaces: the screen, the board (no depth written: they lie on the painting)
      gl.depthMask(false);
      if (rs.laptop) drawMesh(rs.laptop.m, { mode: 1, tex: rs.laptop.t, alpha: alpha * 0.96, emis: 1 });
      if (rs.board) drawMesh(rs.board.m, { mode: 1, tex: rs.board.t, alpha: alpha * 0.95, emis: 0.85 });
      gl.depthMask(true);
      // the drawer
      const Dw = rs.drawer, sl = st.drawer.open.x;
      if (Dw && sl > 0.002) {
        const off = [0, 0, Dw.slide * sl], M = m4.trans(off), clip = [0, 0, 1, -(Dw.zf - 0.004)];
        const col = Dw.color;
        drawMesh(Dw.cavity, { mode: 2, color: col.map((c) => c * 0.12), alpha });
        drawMesh(Dw.body, { mode: 2, color: col.map((c) => c * 0.7), model: M, clip, alpha });
        drawMesh(Dw.inner, { mode: 2, color: col.map((c) => c * 0.42), model: M, clip, alpha });
        if (Dw.cass) {
          const skip = new Set([...cassetteLift.keys()].filter((i) => cassetteLift.get(i).x > 0.002));
          if (held) skip.add(held.i);
          const order = [...skip].sort((a, b) => a - b);
          let from = 0;
          for (const i of order) { if (i > from) drawMesh(Dw.cass, { mode: 1, tex: Dw.atlas, model: M, clip, alpha, first: from * Dw.perCass, count: (i - from) * Dw.perCass }); from = i + 1; }
          if (from < Dw.n) drawMesh(Dw.cass, { mode: 1, tex: Dw.atlas, model: M, clip, alpha, first: from * Dw.perCass, count: (Dw.n - from) * Dw.perCass });
          for (const [i, s] of cassetteLift) {
            if (held?.i === i || s.x <= 0.002) continue;
            const bob = look === 'vaporwave' && !reduced ? Math.sin(worldT * 3 + i) * 0.004 * s.x : 0;
            drawMesh(Dw.cass, { mode: 1, tex: Dw.atlas, model: m4.trans([0, 0.034 * s.x + bob, Dw.slide * sl]), alpha, first: i * Dw.perCass, count: Dw.perCass });
          }
        }
        drawMesh(Dw.front, { mode: 0, model: M, clip, alpha });
      }
      // the cabinet's doors and the booth behind them
      const Dr = rs.doors, op = Math.max(st.cabinet.open.x, st.cabinet.hov.x * 0.32, st.lantern.hov.x * 0.18);
      if (Dr && op > 0.002) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        gl.colorMask(false, false, false, false); gl.depthMask(false);
        drawMesh(Dr.opening, { mode: 2 });
        gl.colorMask(true, true, true, true); gl.depthMask(true);
        gl.stencilFunc(gl.EQUAL, 1, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        drawMesh(Dr.back, { mode: 1, tex: Dr.bt, alpha, emis: 0.6 });
        drawMesh(Dr.walls, { mode: 2, color: Dr.color.map((c) => c * 0.35), alpha });
        gl.disable(gl.STENCIL_TEST);
        const sway = look === 'vaporwave' && !reduced ? Math.sin(worldT * 1.3) * 0.03 * op : 0;
        for (const lf of Dr.leaves) {
          const ang = lf.sign * (op * 1.75 + sway);
          const M = m4.rotAt(lf.hinge, lf.axis, ang);
          drawMesh(lf.m, { mode: 0, model: M, alpha, shade: Math.abs(ang) > Math.PI / 2 ? 0.55 : 1 });
        }
      }
    }
    if (L.stop === 'door' && rs.papers) {
      gl.depthMask(false);
      for (const p of rs.papers) {
        if (flying && flying.slot === p.i) continue;
        const l = p.lift.x;
        const sway = look === 'vaporwave' && !reduced ? Math.sin(worldT * 2 + p.i) * 0.006 * l : 0;
        const off = v3.add(v3.scale(p.n, 0.05 * l), v3.scale(p.u, 0.022 * l + sway));
        drawMesh(p.m, { mode: 1, tex: p.t, model: m4.trans(off), alpha, emis: 0.12 });
      }
      gl.depthMask(true);
    }
    if (L.stop === 'study') {
      if (rs.clock) { gl.depthMask(false); drawMesh(rs.clock.m, { mode: 1, tex: rs.clock.t, alpha, emis: 0.25 }); gl.depthMask(true); }
      if (rs.sleeves) rs.sleeves.forEach((sv, i) => {
        const k = sleeveS[i].x;
        if (k <= 0.002) return;
        const float = look === 'vaporwave' && !reduced ? Math.sin(worldT * 1.8 + i * 1.3) * 0.08 * k : 0;
        const M = m4.trans(v3.scale(sv.down, 1 - Math.min(1.08, k * 0.85 + float * 0.1)));
        const Mv = m4.trans(v3.scale(sv.down, 1 - Math.min(1.3, k * 1.05 + float * 0.1)));
        drawMesh(sv.vm, { mode: 1, tex: sv.vt, model: Mv, clip: sv.clip, alpha });
        drawMesh(sv.m, { mode: 1, tex: sv.t, model: M, clip: sv.clip, alpha });
      });
    }
    // what is held before you: drawn last, over everything
    if (L.stop === stop && (held || flying)) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const e = eye, b = basis();
      if (held && rs.drawer) {
        const hp = heldPose(rs, held, e, b);
        if (hp) drawMesh(heldMesh(rs).m, { mode: 1, tex: heldMesh(rs).t, model: hp, alpha: alpha * held.fade, emis: 0.2 });
      }
      if (flying && rs.papers) {
        const p = rs.papers[flying.slot];
        if (p) { const fp = flightPose(p, e, b); if (fp) drawMesh(p.local, { mode: 1, tex: p.t, model: fp.M, alpha: alpha * fp.a, emis: 0.15 }); }
      }
    }
    void spr;
  }

  /* --------------------------------------------------------------------- a cassette, picked up and held */
  let heldGeo = null;
  function heldMesh(rs) {
    if (heldGeo && heldGeo.i === held.i && heldGeo.lk === rs.lk) return heldGeo;
    const p = playlists[held.i];
    const c = paint.canvas(512, 384), g = c.getContext('2d');
    const one = paint.canvas(paint.CELL.w, paint.CELL.h);
    paint.cassettes(one, rs.lk, [p]);
    g.imageSmoothingEnabled = true;
    g.drawImage(one, 0, 0, paint.CELL.w, paint.CELL.h, 0, 0, 512, 384);
    // the label again, crisp at this size
    const ink = paint.INK[rs.lk];
    g.fillStyle = rs.lk === 'vaporwave' ? '#fff6fc' : '#f5efdf'; g.fillRect(30, 26, 452, 170);
    g.fillStyle = rs.lk === 'vaporwave' ? '#ff7ad9' : '#d9482b'; g.fillRect(30, 26, 452, 16);
    g.fillStyle = ink.paperInk; g.font = '700 34px "Source Sans 3",system-ui,sans-serif'; g.textBaseline = 'top';
    const words = String(p.title).split(/\s+/); let line = '', y = 56;
    for (const w of words) { const t = line ? `${line} ${w}` : w; if (g.measureText(t).width > 420 && line) { g.fillText(line, 44, y); y += 40; line = w; if (y > 140) break; } else line = t; }
    if (line && y <= 140) g.fillText(line, 44, y);
    g.font = '400 22px "Source Sans 3",system-ui,sans-serif'; g.fillText(`${p.saves || 0} saves · Spotify`, 44, 164);
    const Dw = rs.drawer, b = Dw.boxes[held.i], w = b[3] - b[0], h = b[4] - b[1], d = b[5] - b[2];
    const geo = boxQ([-w / 2, -h / 2, -d / 2, w / 2, h / 2, d / 2], (f) => (f === 0 ? [0, 0, 1, 80 / 96] : [0.01, 0.01, 0.01, 0.01]));
    if (heldGeo) { gl.deleteTexture(heldGeo.t); }
    heldGeo = { i: held.i, lk: rs.lk, m: mesh(gl, geo), t: texture(gl, c), w };
    return heldGeo;
  }
  function heldPose(rs, h, e, b) {
    const Dw = rs.drawer, bx = Dw.boxes[h.i];
    const from = [(bx[0] + bx[3]) / 2, (bx[1] + bx[4]) / 2, (bx[2] + bx[5]) / 2 + Dw.slide * st.drawer.open.x];
    const hfov = 2 * Math.atan(Math.tan(cam.fov * D2R / 2) * W / H);
    const dist = ((bx[3] - bx[0]) / 2) / Math.tan(hfov * 0.17);
    const to = v3.add(v3.add(e, v3.scale(b.f, dist)), v3.add(v3.scale(b.r, -dist * 0.18), v3.scale(b.u, -dist * 0.05)));
    const k = h.t.x;
    const arc = Math.sin(clamp(k, 0, 1) * Math.PI) * 0.06;
    const pos = v3.add(v3.mix(from, to, clamp(k, -0.2, 1.2)), [0, arc, 0]);
    // its face turns from the room to you; vaporwave turns once more on the way, retro flips into place
    let r = v3.norm(v3.mix([1, 0, 0], b.r, clamp(k, 0, 1)));
    let n = v3.norm(v3.mix([0, 0, 1], v3.scale(b.f, -1), clamp(k, 0, 1)));
    const spin = rs.lk === 'vaporwave' ? (1 - clamp(k, 0, 1)) * Math.PI * 1.2 + (reduced ? 0 : Math.sin(worldT * 1.4) * 0.12 * k) : 0;
    let u = v3.norm(v3.cross(n, r)); r = v3.cross(u, n);
    if (spin) { const Rm = m4.rot(u, spin); r = m4.apply(Rm, r); n = m4.apply(Rm, n); }
    const bob = rs.lk === 'vaporwave' && !reduced ? Math.sin(worldT * 2.1) * 0.003 * k : 0;
    return frameM(r, u, n, v3.add(pos, v3.scale(b.u, bob)));
  }

  /* -------------------------------------------------------------------------- a newspaper, picked up */
  function flightPose(p, e, b) {
    const dur = flying.dur, t = clamp((performance.now() - flying.t0) / dur, 0, 1.6);
    const k = look === 'vaporwave' ? EASES.sine(t) : 1 + 2.70158 * Math.pow(Math.min(t, 1) - 1, 3) + 1.70158 * Math.pow(Math.min(t, 1) - 1, 2);
    const hfov = 2 * Math.atan(Math.tan(cam.fov * D2R / 2) * W / H);
    const dist = (p.w / 2) / Math.tan(hfov * 0.22);
    const to = v3.add(e, v3.add(v3.scale(b.f, dist), v3.scale(b.u, -dist * 0.06)));
    const pos = v3.add(v3.mix(p.centre, to, k), [0, Math.sin(clamp(t, 0, 1) * Math.PI) * 0.05, 0]);
    let r = v3.norm(v3.mix(p.r, b.r, clamp(k, 0, 1))), n = v3.norm(v3.mix(p.n, v3.scale(b.f, -1), clamp(k, 0, 1)));
    let u = v3.norm(v3.cross(n, r)); r = v3.cross(u, n);
    if (look === 'vaporwave') { const Rm = m4.rot(u, (1 - clamp(k, 0, 1)) * 0.9); r = m4.apply(Rm, r); n = m4.apply(Rm, n); }
    const a = t < 1 ? 1 : clamp(1 - (t - 1) / 0.6, 0, 1);
    return { M: frameM(r, u, n, pos), a };
  }

  /* ============================================================================================ live surfaces */
  let lastScreen = 0, boardRows = [], boardFlip = 1, boardT0 = 0;
  const parisHMS = () => {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const g = (t) => Number(p.find((x) => x.type === t)?.value || 0);
    return { h: g('hour'), m: g('minute'), s: g('second') };
  };
  function paintLive(now) {
    if (!gl) return;
    const L = A, rs = L.kind === 'pano' ? rigsFor(L.stop, L.look) : null;
    const sets = [rs, B && B.kind === 'pano' ? rigsFor(B.stop, B.look) : null].filter(Boolean);
    for (const r of sets) {
      if (r.laptop && now - lastScreen > 66) {
        const t = player?.onAir;
        const pos = player?.livePosition?.() ?? 0, dur = t ? (t.endsAt - t.startsAt) / 1000 : 0;
        paint.screen(r.laptop.c, r.lk, { title: t?.title || '', artist: t?.artist || '', stream: streams.length > 1 ? nameOf(client?.channel ?? onAirSlug) : '', progress: dur ? pos / dur : 0, bass, t: worldT, on: st.laptop.hov.x });
        upload(gl, r.laptop.t, r.laptop.c);
      }
      if (r.board && (r.board.drawn !== boardT0 || boardFlip < 1)) {
        paint.board(r.board.c, r.lk, boardRows, boardFlip);
        upload(gl, r.board.t, r.board.c);
        r.board.drawn = boardT0;
      }
      if (r.doors && Math.max(st.cabinet.open.x, st.cabinet.hov.x) > 0.01 && now - r.doors.drawn > 50) {
        paint.booth(r.doors.bc, r.lk, { t: worldT, bass });
        upload(gl, r.doors.bt, r.doors.bc);
        r.doors.drawn = now;
      }
      if (r.clock) {
        // the ship's clock on station time: painted on the wall, not a thing to choose since Stop time went
        const tm = parisHMS();
        const key = `${tm.h}:${tm.m}:${tm.s}`;
        if (r.clock.drawn !== key) { paint.dial(r.clock.c, r.lk, { ...tm, face: r.clock.face, glow: 0 }); upload(gl, r.clock.t, r.clock.c); r.clock.drawn = key; }
      }
    }
    if (now - lastScreen > 66) lastScreen = now;
  }
  function onStation(data) {
    const rows = paint.programme(data);
    const same = JSON.stringify(rows) === JSON.stringify(boardRows);
    boardRows = rows;
    if (!same) { boardFlip = reduced ? 1 : 0; boardT0 = performance.now(); }
  }
  player?.addEventListener?.('station', (e) => onStation(e.detail));
  if (player?.data) onStation(player.data);

  /* ============================================================================================ transitions */
  const anims = new Set();
  function tween(dur, step, tag = '') {
    return new Promise((res) => {
      const a = { t0: performance.now(), dur: Math.max(1, dur), step, res, tag };
      anims.add(a);
      if (dur <= 0) { step(1); anims.delete(a); res(); }
    });
  }
  function stepAnims(now) {
    for (const a of [...anims]) {
      // a device that cannot draw the move gets a cut instead of a stutter (as the first boat, 2026-11-18)
      const t = slow >= 3 ? 1 : clamp((now - a.t0) / a.dur, 0, 1);
      a.step(t);
      if (t >= 1) { anims.delete(a); a.res(); }
    }
  }
  let slow = 0, lastNow = 0;
  const lerpCam = (a, b, t) => ({ yaw: a.yaw + wrapPi(b.yaw - a.yaw) * t, pitch: lerp(a.pitch, b.pitch, t), fov: lerp(a.fov, b.fov, t) });
  function aim(to, dur) {
    const from = { ...cam };
    const ms = reduced ? 0 : dur ?? camMs(from, to);
    return tween(ms, (t) => { Object.assign(cam, lerpCam(from, to, easeCam(t))); }, 'cam');
  }
  const camMs = (a, b) => Math.round((500 + Math.abs(wrapPi(b.yaw - a.yaw)) * 320 + Math.abs(b.fov - a.fov) * 9) / motion().speed);
  const kindFor = (lk) => (reduced ? 2 : MOTION[lk].trans);

  /** Walking to another place: turn toward it, lean in, the next painting comes through, lean out. */
  async function walkTo(s, end) {
    if (walking) await walking;
    if (mode === 'stop' && stop === s) { if (end) await aim(end); return; }
    const run = (async () => {
      await Promise.all([panoTex(s, look).p, waterTex(s).p]);
      rigsFor(s, look);
      const toEnd = end || viewOf(s);
      if (mode === 'outside') return board(s, toEnd);
      const eA = eyeOf(stop), eB = eyeOf(s), d = v3.norm(v3.sub(eB, eA));
      const mid = { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.asin(clamp(d[1], -1, 1)) * 0.5, fov: 38 };
      const c0 = { ...cam };
      setHover(null); showTip(null);
      B = { kind: 'pano', stop: s, look }; transKind = kindFor(look); mix = 0;
      const dur = reduced ? 300 : MOTION[look].transMs * 1.5;
      await tween(dur, (t) => {
        Object.assign(cam, t < 0.5 ? lerpCam(c0, mid, easeCam(t / 0.5)) : lerpCam(mid, toEnd, easeCam((t - 0.5) / 0.5)));
        mix = clamp((t - 0.36) / 0.36, 0, 1);
      });
      A = B; B = null; mix = 0; stop = s; mode = 'stop';
      afterArrive();
    })();
    walking = run;
    try { await run; } finally { if (walking === run) walking = null; }
  }
  /** From the lake onto the boat: the picture leans in on the place, and its painting takes over. */
  async function board(s, end) {
    const r = OUTSIDE[A.look][s];
    const c0 = { ...flatA }, ctr = { cx: (r[0] + r[2]) / 2 / PANO_W, cy: (r[1] + r[3]) / 2 / PANO_H, z: 3.2 };
    const toEnd = end || viewOf(s);
    Object.assign(cam, { ...toEnd, fov: 32 });
    B = { kind: 'pano', stop: s, look }; transKind = kindFor(look); mix = 0;
    const dur = reduced ? 300 : MOTION[look].transMs * 1.8;
    await tween(dur, (t) => {
      const k = easeCam(clamp(t / 0.62, 0, 1));
      flatA = { cx: lerp(c0.cx, ctr.cx, k), cy: lerp(c0.cy, ctr.cy, k), z: lerp(c0.z, ctr.z, k * k) };
      mix = clamp((t - 0.42) / 0.33, 0, 1);
      cam.fov = lerp(32, toEnd.fov, easeCam(clamp((t - 0.45) / 0.55, 0, 1)));
    });
    A = B; B = null; mix = 0; stop = s; mode = 'stop';
    afterArrive();
  }
  async function goOutside() {
    if (mode === 'walk') exitWalk(nearestStop(STOPS, walk.position).id, walk.view);
    if (walking) await walking;
    closePanel(); putBack();
    await flatTex(look).p;
    const run = (async () => {
      const from = A, r = OUTSIDE[look][from.kind === 'pano' ? from.stop : 'deck'];
      const zoomed = { cx: (r[0] + r[2]) / 2 / PANO_W, cy: (r[1] + r[3]) / 2 / PANO_H, z: 3.2 }, rest = { cx: 0.5, cy: 0.5, z: 1.04 };
      if (from.kind === 'pano') {
        // the camera turns toward the water, the way the lake's own viewpoint lies
        const e = eyeOf(from.stop), d = v3.norm(v3.sub([-11.5, 4.2, -12.5], e));
        const out = { yaw: Math.atan2(-d[0], -d[2]), pitch: -0.05, fov: 34 }, c0 = { ...cam };
        flatB = { ...zoomed };
        B = { kind: 'flat', look }; transKind = kindFor(look); mix = 0;
        if (from.stop === 'helm') wheelTurn.to = wheelTurn.x + (look === 'vaporwave' ? 1.6 : 1.2);
        const dur = reduced ? 300 : MOTION[look].transMs * 1.8;
        await tween(dur, (t) => {
          Object.assign(cam, lerpCam(c0, out, easeCam(clamp(t / 0.5, 0, 1))));
          mix = clamp((t - 0.35) / 0.3, 0, 1);
          const k = easeCam(clamp((t - 0.45) / 0.55, 0, 1));
          flatB = { cx: lerp(zoomed.cx, rest.cx, k), cy: lerp(zoomed.cy, rest.cy, k), z: lerp(zoomed.z, rest.z, k) };
        });
        A = B; B = null; mix = 0; flatA = { ...rest };
      }
      mode = 'outside';
      wheelTurn.to = 0;
      paintDock();
      sayIt('The boat, from the lake. Choose where to step aboard.');
    })();
    walking = run;
    try { await run; } finally { if (walking === run) walking = null; }
  }
  /** The other style, at the same place, looking the same way: retro opens on an iris, vaporwave on a VHS glitch. */
  async function setLook(lk) {
    if (lk === look || !LOOKS.includes(lk)) return;
    if (walking) await walking;
    const old = A;
    await (old.kind === 'flat' ? flatTex(lk).p : Promise.all([panoTex(old.stop, lk).p]));
    look = lk;
    try { session?.setItem('gt.boat.look', lk); } catch { /* this page only */ }
    root.dataset.look = lk;
    $('.b2-looks').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.look === lk)));
    if (old.kind === 'pano') rigsFor(old.stop, lk);
    B = { ...old, look: lk }; flatB = { ...flatA }; transKind = kindFor(lk); mix = 0;
    const run = tween(reduced ? 200 : MOTION[lk].transMs, (t) => { mix = t; });
    walking = run;
    await run;
    if (walking === run) walking = null;
    A = B; B = null; mix = 0;
    if (openId) placeSurface();
    sayIt(`${LOOK_NAMES[lk]}.`);
    preload();
  }

  function afterArrive() {
    paintDock();
    sayIt(`${STOPS[stop].name}.`);
    preload();
  }
  let preloaded = false;
  function preload() {
    // the other places of this style after the first is shown; the other style once the boat is idle
    for (const s of STOP_ORDER) { panoTex(s, look); waterTex(s); }
    flatTex(look);
    if (!preloaded) { preloaded = true; setTimeout(() => { for (const lk of LOOKS) if (lk !== look) { flatTex(lk); for (const s of STOP_ORDER) panoTex(s, lk); } }, 6000); }
    warmUp();
  }
  /**
   * The other places' moving parts and live surfaces (the drawer's cassettes, the newspapers, the clock, the records),
   * built one at a time while nothing moves (2026-12-01). Built on arrival, as before, they stopped the walk there for
   * 100 to 600 ms. Each waits for its own painting: its colours are read from it.
   */
  let warmT = 0;
  function warmUp() {
    clearTimeout(warmT);
    if (!gl) return;
    const lk = look;
    const next = () => {
      if (lk !== look) return;
      const todo = STOP_ORDER.filter((s) => !rigCache.has(`${s}-${lk}`));
      if (!todo.length) return;
      if (walking || anims.size || held || flying) { warmT = setTimeout(next, 400); return; }
      const s = todo.find((x) => texs.get(`${x}-${lk}`)?.ready);
      if (s) rigsFor(s, lk);
      warmT = setTimeout(() => idle(next), s ? 300 : 600);
    };
    warmT = setTimeout(() => idle(next), 800);
  }
  const idle = (f) => (globalThis.requestIdleCallback ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 50));

  /* =============================================================================================== pages */
  function surfaceGeom(id, lk = look) {
    const pg = PAGES[id], S = STOPS[thing(id).stop];
    let px, plane;
    if (pg.rig === 'screen') { px = RIGS.screen.px[lk]; plane = RIGS.screen.plane; }
    else if (pg.rig === 'board') { px = RIGS.board.px[lk]; plane = RIGS.board.plane; }
    else if (pg.rig === 'doors') { const L = RIGS.doors.leaves[lk]; px = [L[0].px[0], L[1].px[1], L[1].px[2], L[0].px[3]]; plane = RIGS.doors.plane; }
    else { px = pg.quad[lk]; plane = pg.plane; }
    const q = px.map(([x, y]) => pixelOnPlane(S, x, y, plane));
    if (q.some((p) => !p)) return null;
    const c = centroid(q);
    const r = v3.norm(v3.add(v3.sub(q[1], q[0]), v3.sub(q[2], q[3])));
    let u = v3.norm(v3.add(v3.sub(q[0], q[3]), v3.sub(q[1], q[2])));
    u = v3.norm(v3.sub(u, v3.scale(r, v3.dot(u, r))));
    let w = (v3.len(v3.sub(q[1], q[0])) + v3.len(v3.sub(q[2], q[3]))) / 2 * pg.grow;
    let h = (v3.len(v3.sub(q[0], q[3])) + v3.len(v3.sub(q[1], q[2]))) / 2 * pg.grow;
    if (w / h < pg.aspect) w = h * pg.aspect; else h = w / pg.aspect;
    return { c, r, u, w, h };
  }
  const pageCorners = (g) => [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([a, b]) => v3.add(g.c, v3.add(v3.scale(g.r, a * g.w / 2), v3.scale(g.u, b * g.h / 2))));
  const reserve = () => ({ top: 64, bottom: (root.querySelector('.b2-dock')?.offsetHeight || 64) + 12 });
  function surfaceAim(id) {
    const g = surfaceGeom(id), e = eyeOf(thing(id).stop);
    if (!g) return null;
    const d = v3.norm(v3.sub(g.c, e));
    const c = { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.asin(clamp(d[1], -1, 1)), fov: 50 };
    const rv = reserve(), tw = W * 0.76, th = (H - rv.top - rv.bottom) * 0.86;
    for (let i = 0; i < 5; i++) {
      const pts = pageCorners(g).map((p) => toScreen(p, e, c));
      if (pts.some((p) => !p)) { c.fov = Math.min(80, c.fov * 1.3); continue; }
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const k = Math.max((Math.max(...xs) - Math.min(...xs)) / tw, (Math.max(...ys) - Math.min(...ys)) / th);
      c.fov = clamp(2 * Math.atan(Math.tan(c.fov * D2R / 2) * k) / D2R, 14, 80);
    }
    // the page sits between the header and the dock, not on the screen's middle line
    c.pitch -= ((rv.top - rv.bottom) / 2 / H) * c.fov * D2R;
    return c;
  }
  function heldAim(id) {
    const t = thing(id), [px, py] = quadCentre(t.hot[look]);
    const c = aimPixel(t.stop, px, py, 58);
    c.pitch -= 0.3 * c.fov * D2R;
    return c;
  }
  /** A surface page's corners on the screen and the CSS size it is laid out at, seen from camera `c`. */
  function surfaceQuad(id, c = cam) {
    const g = surfaceGeom(id), e = eyeOf(thing(id).stop);
    const q = g ? pageCorners(g).map((p) => toScreen(p, e, c)) : null;
    if (!q || q.some((p) => !p)) return null;
    const len = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const w = Math.round(Math.max(360, (len(q[0], q[1]) + len(q[2], q[3])) / 2 / SCALE)), h = Math.round(w * g.h / g.w);
    return { q, w, h };
  }
  function placeSurface() {
    if (!openId || !panel.classList.contains('surface') || panel.hidden) return;
    const sq = surfaceQuad(openId);
    if (!sq || mode !== 'stop' || thing(openId).stop !== stop) { panel.style.visibility = 'hidden'; return; }
    const { q, w, h } = sq;
    panel.style.visibility = '';
    Object.assign(panel.style, { left: '0px', top: '0px', width: `${w}px`, height: `${h}px`, transformOrigin: '0 0', transform: quadMatrix(w, h, q) });
  }
  /**
   * The page the router just mounted lays itself out now, unseen, at the size it will open at — before the camera moves
   * (2026-12-01). Left to the moment it opened, that first layout (0.3 to 0.7 s for Playlists, the Antenna, the Une on
   * Ortis's laptop) stopped the camera mid-flight and the page came in with a jump.
   */
  let panelGen = 0, focusWanted = false, queued = null;
  function prelayout(id) {
    const pg = gl ? pageOf(id) : { on: 'held', skin: 'card' };
    panelGen++;
    panel.classList.remove('in');
    panel.dataset.thing = id;
    panel.dataset.skin = pg.skin || 'surface';
    panel.classList.toggle('surface', pg.on === 'surface');
    panel.classList.toggle('held', pg.on !== 'surface');
    panel.removeAttribute('style');
    if (pg.on === 'surface') {
      const to = surfaceAim(id), sq = to && surfaceQuad(id, to);
      if (sq) Object.assign(panel.style, { left: '0px', top: '0px', width: `${sq.w}px`, height: `${sq.h}px` });
    }
    panel.style.visibility = 'hidden';
    panel.hidden = false;
    void box.offsetHeight;
  }
  async function openPanel(id) {
    // without WebGL there is no surface to lay a page on: every page is held; walking, neither (the painting's
    // surfaces are where the stops see them)
    const t = thing(id), pg = gl && mode !== 'walk' ? pageOf(id) : { on: 'held', skin: 'card' };
    openId = id;
    lastFace = id;
    st[id].open.to = 1;
    paintDock();
    panel.dataset.thing = id;
    panel.dataset.skin = pg.skin || 'surface';
    panel.classList.toggle('surface', pg.on === 'surface');
    panel.classList.toggle('held', pg.on !== 'surface');
    $('.b2-closeT').textContent = pg.on === 'surface' ? 'Step back' : 'Put it down';
    blur.to = 1;
    const seq = goSeq;
    panelGen++;
    if (pg.on === 'surface') {
      const to = surfaceAim(id);
      if (to) await aim(to);
      if (seq !== goSeq || openId !== id) return;
      panel.hidden = false; panelShown = true;
      panel.classList.remove('in'); void panel.offsetWidth;
      placeSurface();
      panel.classList.add('in');
    } else {
      if (mode !== 'walk') aim(heldAim(id));
      await new Promise((r) => setTimeout(r, reduced ? 0 : 160));
      if (seq !== goSeq || openId !== id) return;
      panel.removeAttribute('style');
      panel.hidden = false; panelShown = true;
      panel.classList.remove('in'); void panel.offsetWidth;
      panel.classList.add('in');
    }
    // the router's focus came while the page was still unseen (and an unseen page takes no focus): given now
    if (focusWanted) { focusWanted = false; box.focus({ preventScroll: true }); }
    sayIt(`${t.name}: ${t.obj}.`);
  }
  function closePanel({ settle = false } = {}) {
    if (openId) st[openId].open.to = 0;
    const was = openId;
    openId = null;
    blur.to = 0;
    panel.classList.remove('in');
    const gen = ++panelGen;
    if (panelShown) { panelShown = false; setTimeout(() => { if (!openId && gen === panelGen) panel.hidden = true; }, 260); }
    if (flying) flying = null;
    paintDock();
    if (settle && was && mode === 'stop') aim({ ...cam, fov: VIEWS[stop].fov, pitch: clamp(cam.pitch, -0.6, 0.4) });
  }
  $('.b2-close').addEventListener('click', () => { closePanel({ settle: true }); sayIt('Put down. Look around, or choose another thing.'); });

  /** A thing chosen: its page through the router (a real address), or what it does on the boat. */
  function activate(id, extra = null) {
    const t = thing(id);
    if (!t) return;
    if (t.act === 'lever') { pullLever(); return; }
    if (t.act === 'outside') { goOutside(); return; }
    if (id === 'drawer' && extra?.cassette != null) { pickCassette(extra.cassette); return; }
    if (id === 'rack' && extra?.paper != null) { pickPaper(extra.paper); return; }
    const route = id === 'frames' ? versionRoute : t.route;
    if (router.currentRoute() !== route) router.go(route);
    else goToThing(id, { panel: true });
  }
  async function goToThing(id, { panel: wantPanel = true } = {}) {
    const t = thing(id), seq = ++goSeq;
    // Walking, a page opens where you stand, held in front of you (2026-12-07): no jump back to its stop. What has no
    // page to hold (the lever, the helm, the bare deck) still takes you to its stop.
    if (mode === 'walk' && wantPanel && t.route && !t.act) {
      currentId = id;
      if (openId && openId !== id) closePanel();
      putBack();
      await openPanel(id);
      return;
    }
    if (mode === 'walk') exitWalk(t.stop, viewOf(t.stop));
    currentId = id;
    if (openId && openId !== id) closePanel();
    putBack();
    if (mode !== 'stop' || stop !== t.stop) await walkTo(t.stop, wantPanel ? null : viewOf(t.stop));
    if (seq !== goSeq) return;
    if (wantPanel) await openPanel(id);
    else if (!openId) { await aim(viewOf(stop)); }
  }

  /* ========================================================================================== the things */
  /* ---- the lever: three streams */
  async function readStreams() {
    if (typeof client?.channels !== 'function') return;
    try {
      const out = await client.channels();
      streams = (out.channels || []).filter((c) => !c.empty && onDial(c)).slice(0, 3);
      onAirSlug = out.current ?? null;
    } catch { /* no tower: the lever stays */ }
    const i = leverIndex(streams.map((c) => c.slug), client?.channel ?? onAirSlug ?? streams[0]?.slug);
    lever.to = Math.max(0, i);
  }
  async function pullLever() {
    const slugs = streams.map((c) => c.slug);
    if (slugs.length < 2) { sayIt('One stream on air: the lever has nowhere to go.'); st.lever.hov.v += 6; return; }
    const i = Math.max(0, leverIndex(slugs, client?.channel ?? onAirSlug ?? slugs[0]));
    const nxt = (i + 1) % Math.min(3, slugs.length);
    lever.to = nxt;
    flash = 0.9;
    try { await client.setChannel(slugs[nxt]); } catch { sayIt('The stream could not be changed.'); lever.to = i; }
  }
  client?.on?.('channel', ({ slug } = {}) => {
    onAirSlug = slug ?? onAirSlug;
    const i = leverIndex(streams.map((c) => c.slug), slug);
    if (i >= 0) lever.to = i;
    flash = Math.max(flash, 0.7);
    if (slug) sayIt(`Now on ${nameOf(slug)}.`);
  });
  readStreams();

  /* ---- the cassettes */
  function pickCassette(i) {
    if (!playlists[i]) return;
    held = { i, t: new Spring(0), fade: 1 };
    held.t.to = 1;
    const p = playlists[i];
    card.innerHTML = `${p.cover ? `<img src="${p.cover}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div><small>Cassette ${i + 1} of ${playlists.length}</small><h2></h2><p>${p.saves || 0} saves on Spotify</p>
      <div class="b2-row"><a class="b2-btn" target="_blank" rel="noopener" data-external>Listen on Spotify ↗</a>
      <button type="button" class="b2-btn ghost b2-all">All the playlists</button><button type="button" class="b2-btn ghost b2-back">Put it back</button></div></div>`;
    card.querySelector('h2').textContent = p.title;
    card.querySelector('a').href = p.url;
    card.hidden = false;
    card.classList.remove('in'); void card.offsetWidth; card.classList.add('in');
    card.querySelector('.b2-back').addEventListener('click', putBack);
    card.querySelector('.b2-all').addEventListener('click', () => { putBack(); if (router.currentRoute() !== 'playlists') router.go('playlists'); else goToThing('drawer'); });
    card.querySelector('a').focus({ preventScroll: true });
    sayIt(`Picked up: ${p.title}.`);
  }
  function putBack() {
    if (!held) return;
    held.t.to = 0;
    const h = held;
    card.classList.remove('in');
    setTimeout(() => { if (held === h) { held = null; card.hidden = true; } }, reduced ? 0 : 650);
  }

  /* ---- the newspapers */
  function pickPaper(slot) {
    const rs = rigsFor('door', look), p = rs.papers?.[slot];
    if (!p?.item) { activate('rack'); return; }
    flying = { slot, t0: performance.now(), dur: reduced ? 1 : look === 'vaporwave' ? 900 : 560 };
    const route = p.item.route;
    sayIt(`Picked up: ${p.item.title}.`);
    setTimeout(() => { if (router.currentRoute() !== route) router.go(route); else goToThing('rack'); }, reduced ? 0 : flying.dur * 0.75);
  }

  async function goStop(s) {
    if (mode === 'walk') exitWalk(s === 'lake' ? nearestStop(STOPS, walk.position).id : s, s === 'lake' ? walk.view : viewOf(s));
    if (s === 'lake') { goOutside(); return; }
    ++goSeq;
    closePanel(); putBack();
    await walkTo(s, viewOf(s));
  }

  /* ===================================================================================== walking (walk.js) */
  // W A S D at a stop: the painting gives way to the 3D boat, drawn in the look's style, and you walk (Ortis,
  // 2026-12-07). Standing still near a stop's spot settles back onto it, and its painting returns. Loaded at the first
  // step only: three.js and the model are not fetched by anyone who never walks.
  let walk = null, walkLoad = null, walkStarting = false;
  async function startWalk(code) {
    if (mode !== 'stop' || B || walking || walkStarting || !gl) return;
    walkStarting = true;
    // the key that started it counts as held only if it still is once the walk has loaded (its keyup may come first)
    let stillDown = true;
    const up = (e) => { if (e.code === code) stillDown = false; };
    addEventListener('keyup', up);
    closePanel(); putBack(); setHover(null); showTip(null);
    root.classList.add('b2-walk-loading');
    sayIt('Stepping off…');
    try {
      walk ||= await (walkLoad ||= import('./walk.js').then((m) => m.createWalk({
        root, stops: STOPS,
        host: () => ({
          look, bass: clamp(bass + flash, 0, 1.5), dark: sky.dark, tint, reduced,
          panelOpen: Boolean(openId),
          // keys typed into the open page are the page's
          owns: (el) => Boolean(openId) && el instanceof Node && panel.contains(el),
        }),
        onSettle: (s, v) => exitWalk(s, v),
        // a thing used while walking opens where you stand (goToThing); the lever pulls; the helm takes you out
        onUse: (id) => activate(id),
        onHover: (id, x, y) => showTip(id && thing(id) ? { id } : null, x, y),
        onStep: () => { if (openId) { closePanel(); sayIt('Put down. Walking on.'); } },
        onEscape: () => { closePanel(); sayIt('Put down.'); },
        // the laptop and the departures board, live on the 3D boat: the painters the stops use
        live: {
          screen: (c) => {
            const t = player?.onAir;
            const pos = player?.livePosition?.() ?? 0, dur = t ? (t.endsAt - t.startsAt) / 1000 : 0;
            paint.screen(c, look, { title: t?.title || '', artist: t?.artist || '', stream: streams.length > 1 ? nameOf(client?.channel ?? onAirSlug) : '', progress: dur ? pos / dur : 0, bass, t: worldT });
          },
          board: (c) => paint.board(c, look, boardRows, Math.min(1, boardFlip)),
        },
      })));
    } catch (e) {
      lastError = String(e?.stack || e); walkLoad = null;
      sayIt('Walking is not possible on this device: the places are still here.');
      return;
    } finally { walkStarting = false; root.classList.remove('b2-walk-loading'); removeEventListener('keyup', up); }
    if (mode !== 'stop' || B) return;
    walk.begin(stop, cam);
    if (stillDown) walk.press(code);
    mode = 'walk';
    paintDock();
    requestAnimationFrame(() => walk.canvas.classList.add('on'));
    sayIt('Walking: W A S D to move, the cursor at an edge or a drag to look, a click on nothing for mouse-look, Esc for the nearest place.');
  }
  /** Back onto stop `s`, looking `v`: its painting is drawn again under the walk, which fades out. */
  function exitWalk(s, v) {
    if (mode !== 'walk') return;
    panoTex(s, look); waterTex(s);
    A = { kind: 'pano', stop: s, look }; B = null; mix = 0; stop = s; mode = 'stop';
    Object.assign(cam, { yaw: v.yaw, pitch: clamp(v.pitch, -1.2, 1.1), fov: v.fov || VIEWS[s].fov });
    rigsFor(s, look);
    dirty = true;
    walk.canvas.classList.remove('on');
    setTimeout(() => { if (mode !== 'walk') walk.end(); }, reduced ? 0 : 480);
    afterArrive();
  }

  /* ========================================================================================= the dock */
  dockStops.innerHTML = [...STOP_ORDER, 'lake'].map((s, i) => `<button type="button" class="b2-dk" data-stop="${s}" aria-keyshortcuts="${i + 1}"><span class="g" aria-hidden="true">${{ deck: '甲板', door: '門', study: '書房', helm: '舵', lake: '湖' }[s]}</span><span class="t">${s === 'lake' ? 'The lake' : STOPS[s].short}</span></button>`).join('');
  dockStops.addEventListener('click', (e) => { const b = e.target.closest('[data-stop]'); if (b) goStop(b.dataset.stop); });
  dockThings.addEventListener('click', (e) => { const b = e.target.closest('[data-thing]'); if (b) activate(b.dataset.thing); });
  function paintDock() {
    const here = mode === 'outside' ? 'lake' : mode === 'walk' ? null : stop;
    dockStops.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.stop === here)));
    const list = mode === 'outside' || mode === 'walk' ? [] : thingsAt(stop);
    const sig = list.map((t) => t.id).join(',');
    if (dockThings.dataset.sig !== sig) {
      dockThings.dataset.sig = sig;
      dockThings.innerHTML = list.map((t) => `<button type="button" class="b2-th" data-thing="${t.id}" title="${t.obj.replace(/"/g, '&quot;')}"><span class="g" aria-hidden="true">${t.glyph}</span><span class="t">${t.name}</span></button>`).join('');
    }
    dockThings.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.thing === openId)));
    root.dataset.mode = mode;
    root.dataset.stop = mode === 'outside' ? '' : stop;
  }
  $('.b2-looks').addEventListener('click', (e) => { const b = e.target.closest('[data-look]'); if (b) setLook(b.dataset.look); });

  /* =============================================================================== pointing, dragging */
  let down = null, dragged = false;
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function thingAt(sx, sy) {
    if (mode === 'outside') {
      const [px, py] = screenToFlat(flatA, sx, sy);
      for (const s of STOP_ORDER) { const r = OUTSIDE[look][s]; if (px >= r[0] && px <= r[2] && py >= r[1] && py <= r[3]) return { id: `stop:${s}` }; }
      return null;
    }
    if (B) return null;
    const ray = rayAt(sx, sy), e = eyeOf(stop);
    if (stop === 'deck' && gl) {
      const rs = rigsFor('deck', look), Dw = rs.drawer, sl = st.drawer.open.x;
      if (Dw && sl > 0.25) {
        const off = Dw.slide * sl;
        if (sl > 0.6) {
          let best = Infinity, bi = -1;
          Dw.boxes.forEach((b, i) => { const t = hitBox(e, ray, [b[0], b[1], b[2] + off, b[3], b[4] + 0.03, b[5] + off]); if (t < best) { best = t; bi = i; } });
          if (bi >= 0) return { id: 'drawer', cassette: bi };
        }
        const bx = Dw.box;
        if (hitBox(e, ray, [bx[0], bx[1], bx[2] + off, bx[3], bx[4], bx[5] + off]) < Infinity) return { id: 'drawer' };
      }
    }
    const [px, py] = pixelOfDir(STOPS[stop], ray);
    if (stop === 'door' && gl) {
      const rs = rigsFor('door', look);
      const k = rs.papers?.findIndex((p) => inQuad(p.px, px, py)) ?? -1;
      if (k >= 0) return { id: 'rack', paper: k };
    }
    for (const t of thingsAt(stop)) { const q = t.hot[look]; if (inQuad(q, px, py) || inQuad(q, px + PANO_W, py) || inQuad(q, px - PANO_W, py)) return { id: t.id }; }
    return null;
  }
  function setHover(h) {
    const id = h?.id || null;
    hoverExtra = h;
    if (id !== hovered) {
      if (hovered && st[hovered]) st[hovered].hov.to = 0;
      hovered = id;
      if (id && st[id]) st[id].hov.to = 1;
      hovGlow.set(0); hovGlow.to = id ? 1 : 0;
    }
    // the drawer's cassettes, the rack's papers: one at a time lifts
    const ci = h?.cassette ?? -1;
    for (const [i, s] of cassetteLift) s.to = i === ci ? 1 : 0;
    if (ci >= 0 && !cassetteLift.has(ci)) { const s = new Spring(0); s.to = 1; cassetteLift.set(ci, s); }
    const pi = h?.paper ?? -1;
    if (stop === 'door' && gl) rigsFor('door', look).papers?.forEach((p, i) => { p.lift.to = i === pi ? 1 : (hovered === 'rack' ? 0.15 : 0); });
    cv.style.cursor = id ? 'pointer' : down ? 'grabbing' : 'grab';
  }
  function showTip(h, sx = 0, sy = 0) {
    if (!h) { tip.hidden = true; return; }
    let g = '', name = '', sub = '';
    if (h.id.startsWith('stop:')) { const s = h.id.slice(5); g = '船'; name = STOPS[s].name; sub = { deck: 'the radio, the playlists, the streams', door: 'the journal, the press, the atlas', study: 'the archive, the crates, the clock', helm: 'the wheel, the mast' }[s]; }
    else {
      const t = thing(h.id); g = t.glyph; name = t.name; sub = t.obj;
      if (h.cassette != null && playlists[h.cassette]) { name = playlists[h.cassette].title; sub = 'a cassette: pick it up'; }
      if (h.paper != null) { const p = rigsFor('door', look).papers?.[h.paper]?.item; if (p) { name = p.title; sub = p.kind === 'press' ? `${p.outlet || 'press'}, ${p.date || ''}: pick it up` : 'the Echo: pick it up'; } }
      if (t.id === 'lever' && streams.length) {
        const slugs = streams.map((c) => c.slug), i = Math.max(0, leverIndex(slugs, client?.channel ?? onAirSlug ?? slugs[0]));
        name = `Stream: ${nameOf(slugs[i])}`; sub = streams.length > 1 ? `pull for ${nameOf(slugs[(i + 1) % Math.min(3, slugs.length)])}` : 'one stream on air';
      }
    }
    tip.querySelector('.b2-tg').textContent = g;
    tip.querySelector('b').textContent = name;
    tip.querySelector('small').textContent = sub;
    tip.hidden = false;
    const w = tip.offsetWidth, hgt = tip.offsetHeight;
    tip.style.left = `${clamp(sx + 16, 8, W - w - 8)}px`;
    tip.style.top = `${clamp(sy + 18, 8, H - hgt - 8)}px`;
  }
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY, cam: { ...cam }, flat: { ...flatA } };
    dragged = false;
    cv.setPointerCapture?.(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    const [sx, sy] = local(e);
    if (down) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!dragged && Math.hypot(dx, dy) > 5) { dragged = true; setHover(null); showTip(null); }
      if (dragged) {
        if (mode === 'outside') {
          flatA = { ...down.flat, cx: down.flat.cx - dx / W * 0.08, cy: down.flat.cy - dy / H * 0.05 };
        } else if (!B) {
          const vf = cam.fov * D2R, hf = 2 * Math.atan(Math.tan(vf / 2) * W / H);
          cam.yaw = down.cam.yaw + dx / W * hf;
          cam.pitch = clamp(down.cam.pitch + dy / H * vf, -1.2, 1.1);
          // a hand on the view stops the camera's own move where it is
          for (const a of anims) if (a.tag === 'cam') { anims.delete(a); a.res(); }
        }
        dirty = true;
      }
      return;
    }
    const h = thingAt(sx, sy);
    setHover(h);
    showTip(h, sx, sy);
  });
  const endDrag = (e) => {
    if (!down) return;
    const was = dragged;
    down = null; dragged = false;
    if (was) return;
    const [sx, sy] = local(e);
    const h = thingAt(sx, sy);
    if (!h) { if (held) putBack(); return; }
    if (h.id.startsWith('stop:')) { boardFromLake(h.id.slice(5)); return; }
    activate(h.id, h);
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', () => { down = null; dragged = false; });
  cv.addEventListener('pointerleave', () => { if (!down) { setHover(null); showTip(null); } });
  cv.addEventListener('wheel', (e) => {
    if (mode !== 'stop' || B || openId) return;
    e.preventDefault();
    cam.fov = clamp(cam.fov * Math.exp(e.deltaY * 0.0012), 34, 84);
  }, { passive: false });

  const typing = (t) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  addEventListener('keydown', (e) => {
    if (paused || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { if (held) { e.preventDefault(); putBack(); } return; }
    // keys typed into the open page or the held J-card are theirs — not once they are put away (focus can stay behind
    // on a hidden button: the walk's W was lost after a cassette went back, 2026-12-07)
    if ((!panel.hidden && panel.contains(e.target)) || (!card.hidden && card.contains(e.target))) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= 5) { goStop([...STOP_ORDER, 'lake'][n - 1]); return; }
    // W A S D (and the arrows up and down) step off the stop; walk.js has the keys from then on
    if (mode === 'stop' && !B && WALK_KEYS.has(e.code) && (panel.hidden || !panel.contains(document.activeElement))) { e.preventDefault(); startWalk(e.code); return; }
    if (mode === 'stop' && !B && /^Arrow(Left|Right)$/.test(e.key) && !panel.contains(document.activeElement)) {
      e.preventDefault();
      const k = e.key === 'ArrowLeft' ? [-1, 0] : e.key === 'ArrowRight' ? [1, 0] : e.key === 'ArrowUp' ? [0, -1] : [0, 1];
      aim({ yaw: cam.yaw - k[0] * 0.25, pitch: clamp(cam.pitch - k[1] * 0.15, -1.2, 1.1), fov: cam.fov }, 260);
    }
  });

  /* ======================================================================================= the arrival */
  let seen = false;
  try { seen = session?.getItem(SEEN) === '1'; } catch { /* the arrival plays */ }
  function markSeen() { try { session?.setItem(SEEN, '1'); } catch { /* same */ } }
  async function boardFromLake(s) {
    if (walking) await walking;
    if (mode !== 'outside') { goStop(s); return; }
    intro.hidden = true; arriving = false; markSeen();
    await Promise.all([panoTex(s, look).p, waterTex(s).p]);
    rigsFor(s, look);
    const p = pending; pending = null;
    const target = p && thing(p.id)?.stop === s ? p : null;
    const run = board(s, target && !target.panel ? viewOf(s) : null);
    walking = run;
    await run;
    if (walking === run) walking = null;
    if (target?.panel) goToThing(target.id, { panel: true });
    else if (p && thing(p.id)?.stop !== s && p.panel) goToThing(p.id, { panel: true });
  }
  intro.querySelector('.b2-aboard').addEventListener('click', () => { const p = pending; boardFromLake(p ? thing(p.id).stop : 'deck'); });
  intro.querySelector('.b2-skip').addEventListener('click', async () => {
    intro.hidden = true; arriving = false; markSeen();
    const p = pending; pending = null;
    const s = p ? thing(p.id).stop : 'deck';
    await Promise.all([panoTex(s, look).p, waterTex(s).p]);
    A = { kind: 'pano', stop: s, look }; stop = s; mode = 'stop';
    Object.assign(cam, viewOf(s));
    rigsFor(s, look); afterArrive();
    if (p?.panel) goToThing(p.id, { panel: true });
  });

  /* ======================================================================================= sizes, frames */
  function size() {
    const mb = document.getElementById('minibar');
    if (mb?.offsetHeight) root.style.bottom = `${mb.offsetHeight}px`;
    W = root.clientWidth || innerWidth;
    H = root.clientHeight > 100 ? root.clientHeight : innerHeight - (mb?.offsetHeight || 64);
    dpr = glScale(W, H);
    const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    // assigning a canvas its own size again still throws its buffers away: only when it changed
    if (cv.width !== cw) cv.width = cw;
    if (cv.height !== ch) cv.height = ch;
    dirty = true;
  }
  let rz = 0;
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { size(); placeSurface(); }, 120); });
  css.addEventListener('load', () => { size(); placeSurface(); });

  function paintSky() {
    sky = skyAt(skyMinutes(new Date(), location.search));
    const warm = hexRgb(sky.sun), k = sky.sunEl < 0.06 ? 0.2 * sky.sunA * (1 - sky.dark) : 0;
    tint = [lerp(1, warm[0] * 1.05, k), lerp(1, warm[1], k), lerp(1, warm[2] * 0.95, k)];
    root.classList.toggle('night', sky.dark > 0.5);
  }
  setInterval(paintSky, 60_000);
  const fmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const tick = () => { $('.b2-clk').textContent = `${fmt.format(new Date())} Paris`; };
  setInterval(tick, 1000); tick();

  let visible = !document.hidden, last = performance.now();
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; });
  // Back on the map, the boat waits in the page, unseen and not drawing (api.pause / api.resume, main.js).
  let paused = false, looping = true;
  function frame(now) {
    if (paused) { looping = false; return; }
    frames++;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    slow = lastNow && now - lastNow > 150 ? slow + (now - lastNow > 250 ? 3 : 1) : 0;
    lastNow = now;
    try {
      if (!reduced) worldT += dt;
      const sound = visible ? player?.stage?.listen?.(now) || null : null;
      bass = lerp(bass, sound ? clamp(sound.low ?? sound.overall ?? 0, 0, 1) : 0, 0.25);
      hit = sound?.hit ? 1 : hit * 0.9;
      flash *= Math.pow(0.04, dt);
      stepAnims(now);
      if (anims.size === 0) slow = 0;
      const sp = springs();
      for (const t of THINGS) { st[t.id].hov.step(dt, sp); st[t.id].open.step(dt, sp); }
      // the drawer opens under the pointer, stays open while its page or a cassette is out
      st.drawer.open.to = hovered === 'drawer' || openId === 'drawer' || held ? 1 : 0;
      st.crates.open.to = hovered === 'crates' || openId === 'crates' ? 1 : 0;
      sleeveS[0].to = st.crates.open.to; sleeveS[1].to = st.crates.open.to;
      sleeveS[0].step(dt, sp);
      if (sleeveS[0].x > 0.25 || sleeveS[1].to === 0 || reduced) sleeveS[1].step(dt, sp);
      lever.step(dt, sp); wheelTurn.step(dt, sp); blur.step(dt, SPRING.vaporwave); hovGlow.step(dt, sp);
      for (const [i, s] of cassetteLift) { s.step(dt, sp); if (s.to === 0 && Math.abs(s.x) < 0.001) cassetteLift.delete(i); }
      if (held) held.t.step(dt, sp);
      if (stop === 'door' && gl) rigsFor('door', look).papers?.forEach((p) => p.lift.step(dt, sp));
      if (boardFlip < 1) boardFlip = Math.min(1, boardFlip + dt / 1.4);
      // While walking, the 3D boat covers the painting: it is not drawn (its last frame stays under the walk's fade).
      if (visible && gl && P && R && mode !== 'walk') {
        paintLive(now);
        draw();
        if (openId) placeSurface();
        // the boat comes in over whatever was there (the map, when boarding from it) once it has a picture to show
        if (ready && !shown) { shown = true; root.classList.remove('b2-warming'); markShown(); }
      }
      dirty = false;
    } catch (e) { lastError = String(e?.stack || e); }
    requestAnimationFrame(frame);
  }

  /* ======================================================================================= start */
  size();
  paintSky();
  async function start() {
    await Promise.all([dataReady, glReady]);
    if (!gl) {
      const img = $('.b2-still');
      img.src = asset(`outside-${look}.jpg`); img.hidden = false;
      mode = 'stop';
      paintDock();
      // Only the painting is missing: the pages still open, held (openPanel), from the dock. Until 2026-12-01 this path
      // never became ready, and a browser without WebGL had a picture and no page at all.
      const p = pending; pending = null; arriving = false; ready = true;
      shown = true; root.classList.remove('b2-warming'); markShown();
      if (p?.panel) goToThing(p.id, { panel: true });
      return;
    }
    if (seen) {
      const s = pending ? thing(pending.id).stop : 'deck';
      await Promise.all([panoTex(s, look).p, waterTex(s).p]);
      A = { kind: 'pano', stop: s, look }; stop = s; mode = 'stop';
      Object.assign(cam, viewOf(s));
      rigsFor(s, look);
      const p = pending; pending = null; arriving = false;
      afterArrive();
      if (p?.panel) goToThing(p.id, { panel: true });
    } else {
      await flatTex(look).p;
      A = { kind: 'flat', look }; mode = 'outside'; flatA = { cx: 0.5, cy: 0.5, z: 1.04 };
      intro.hidden = false;
      paintDock();
      intro.querySelector('.b2-aboard').focus({ preventScroll: true });
      preload();
    }
    ready = true;
  }
  let ready = false, shown = false, markShown = () => {};
  const whenShown = new Promise((res) => { markShown = res; });
  root.classList.add('b2-warming');
  arriving = true;
  requestAnimationFrame(frame);
  const started = start();

  const api = {
    root,
    version: 2,
    /** The thing whose page the address names (its id: laptop, drawer, rack…). */
    get current() { return currentId; },
    get open() { return openId; },
    get stop() { return mode === 'outside' ? null : stop; },
    get mode() { return mode; },
    get look() { return look; },
    get frames() { return frames; },
    get lastError() { return lastError; },
    get hovered() { return hovered; },
    get ready() { return ready; },
    /** A walk, a change of style or a camera move under way (the pointer picks nothing during one). */
    get moving() { return Boolean(B || walking || anims.size); },
    get gl() { return Boolean(gl); },
    get lever() { return lever.to; },
    get drawer() { return st.drawer.open.x; },
    /** The walk (walk.js), once a first step has loaded it: where you are, how many draws a frame, its things. */
    /** Where a thing can be clicked while walking (walk.js spotOf), for the smoke's real click. */
    walkSpot(id) { return walk?.active ? walk.spotOf(id) : null; },
    get walk() { return walk ? { active: walk.active, position: walk.position, view: walk.view, draws: walk.draws, things: walk.things, live: walk.live, floors: walk.floors, solids: walk.solids, look: walk.look, locked: walk.locked, loading: walkStarting } : (walkStarting ? { loading: true } : null); },
    /** While walking: stand at `p` looking `v` at once (the self-test's and the screenshots' way round the boat). */
    walkPut(p, v) { if (mode === 'walk') walk?.put(p, v); },
    get held() { return held ? held.i : null; },
    get papers() { return rigsFor('door', look).papers?.map((p) => p.item?.route || null) || []; },
    get sky() { return sky; },
    started,
    /** Where a thing's hotspot is on the screen now (null when out of view), for the smoke test's real clicks. */
    screenOf(id) {
      const t = thing(id);
      if (!t || mode !== 'stop' || t.stop !== stop) return null;
      const [px, py] = quadCentre(t.hot[look]);
      const p = pxToScreen(stop, px, py);
      return p && p.x > 0 && p.x < W && p.y > 0 && p.y < H ? { x: p.x, y: p.y } : null;
    },
    /**
     * The cassettes of the open drawer that can be clicked now, each with its spot on the screen: found the way a
     * click finds one (thingAt), on a grid of the canvas, only where nothing of the page lies over the painting (the
     * dock, a tip). Empty when the drawer is shut. For the smoke's real click (BACKLOG P5).
     */
    cassetteSpots() {
      if (mode !== 'stop' || stop !== 'deck' || !gl || B) return [];
      const r = cv.getBoundingClientRect();
      const acc = new Map();
      for (let y = 4; y < r.height; y += 6) for (let x = 4; x < r.width; x += 6) {
        const i = thingAt(x, y)?.cassette;
        if (i == null || document.elementFromPoint(r.left + x, r.top + y) !== cv) continue;
        const a = acc.get(i) || { i, x: 0, y: 0, n: 0, pts: [] };
        a.x += x; a.y += y; a.n++; a.pts.push([x, y]);
        acc.set(i, a);
      }
      // A point of its own nearest its middle (a cassette's middle can fall on its neighbour's lifted edge).
      return [...acc.values()].map((a) => {
        const mx = a.x / a.n, my = a.y / a.n;
        const [px, py] = a.pts.reduce((b, p) => (Math.hypot(p[0] - mx, p[1] - my) < Math.hypot(b[0] - mx, b[1] - my) ? p : b));
        return { i: a.i, x: r.left + px, y: r.top + py, n: a.n };
      }).sort((a, b) => b.n - a.n);
    },
    /** Turn to face a thing without opening it. */
    face(id) { const t = thing(id); if (t && t.stop === stop) { const [px, py] = quadCentre(t.hot[look]); return aim(aimPixel(stop, px, py, cam.fov), 0); } return Promise.resolve(); },
    setLook,
    goStop,
    /** One frame's centre pixel, read in the same task as the draw (the buffer is not kept). */
    probe() { if (!gl) return null; draw(); const px = new Uint8Array(4); gl.readPixels(cv.width >> 1, cv.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [...px]; },
    /** The router's question: where does this page go? Into the panel; the camera goes to its thing. */
    show(match) {
      const t = thingOfRoute(match.name, match.params, mode === 'stop' && ready ? stop : null);
      const wantPanel = match.name !== 'home';
      currentId = t.id;
      if (arriving || !ready) pending = { id: t.id, panel: wantPanel };
      else {
        // the camera waits for the page: mounted() below, once the router has put it in the box
        ++goSeq;
        if (openId && openId !== t.id) closePanel();
        queued = { id: t.id, panel: wantPanel };
      }
      return {
        box,
        focus: () => {
          if (openId === t.id && !panel.hidden && panel.style.visibility !== 'hidden') box.focus({ preventScroll: true });
          else focusWanted = true;
        },
      };
    },
    /** The router has mounted the page: it lays itself out unseen, then the camera goes to its thing. */
    mounted() {
      const q = queued;
      queued = null;
      if (!q) return;
      if (q.panel && openId !== q.id) prelayout(q.id);
      goToThing(q.id, { panel: q.panel });
    },
    /** Shown once its first picture is drawn: main.js puts the map away then, not before. */
    whenShown,
    /** Leaving for the map (main.js): put down what is open, stop drawing, step out of sight. */
    pause() {
      if (paused) return;
      paused = true;
      ++goSeq; queued = null; pending = null;
      putBack(); closePanel(); setHover(null); showTip(null);
      root.style.display = 'none';
      document.documentElement.classList.remove('boat-on', 'boat2-on');
    },
    /** Back aboard: the page that brought you is shown on its thing by the router's next show(). */
    resume() {
      if (!paused) return;
      paused = false;
      root.style.display = '';
      document.documentElement.classList.add('boat-on', 'boat2-on');
      size();
      if (!looping) { looping = true; last = performance.now(); requestAnimationFrame(frame); }
    },
  };
  // `arriving` ends when the boat is first shown (seen) or when the visitor steps aboard
  started.then(() => { if (seen) arriving = false; });
  return api;
}
