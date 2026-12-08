/**
 * Walking the painted boat (Ortis, 2026-12-07: « make the person use WASD and the mouse to look around on the boat
 * freely … we should still keep the 4 stops. But we should be able to move away from them with WASD »; « shaders first,
 * Blender afterwards »; then « go for the blender texture with the two looks we have live on the boat, make sure all
 * objects make sense in 3D and that the cursor can pan the camera in any direction rather dynamically »).
 * docs/plans/FREE-ROAM-BOAT-2026-12-07.md.
 *
 * The four stops stay as they are: a 360° painting, exact from its spot. W A S D (or the arrows) at a stop and the
 * painting gives way to the boat in 3D — the « Deck and Cabin » plan the paintings were made from, in metres, its 17
 * things named, textured in Blender in the look on air (site/assets/boat3/boat-vaporwave.glb: marble, chrome,
 * pink-white; boat-retro.glb: walnut planks, cream, dark wood), each with its light baked in (scripts/boat3d/). You walk
 * where you like on the decks; walls, furniture and the railing stop you. Stop near one of the four spots and the
 * camera settles onto it and its painting comes back. A thing clicked while walking is used as at its stop.
 *
 * Looking: the cursor pushed to an edge of the view turns it that way (any way, corners too), faster the nearer the
 * edge, unless it rests on a thing; a drag grabs the view and, let go, it coasts; a click on nothing gives the mouse to the view (pointer lock: the
 * mouse looks, a click uses what the cross is on, Esc gives the cursor back). The view follows all of these a little
 * behind, as a head would.
 *
 * three.js (vendored in site/vendor/three/, r170, MIT) draws it — the first library the site carries for its pictures
 * (docs/DECISIONS.md 2026-12-07). Nothing of this file, of three.js or of the models is fetched until the first step.
 *
 * The top of this file is pure (no DOM, no three.js) so node:test can hold it.
 */

/** The blockout's things (its node names start with their number) → the painted boat's things (world.js THINGS). */
export const THING_OF_NODE = {
  '01': 'laptop', '02': 'drawer', '03': 'board', '04': 'lever', '05': 'stand', '06': 'phone', '07': 'lantern', '08': 'cabinet',
  '09': 'rack', '10': 'typewriter', '11': 'lectern', '12': 'shelves', '13': 'crates', '14': 'chart', '15': 'frames', '17': 'wheel',
};
/** The number at the start of a blockout node's name, if it is one of the things. */
// (three.js's loader turns the spaces of a node's name into underscores: « 01_Radio_-_laptop… »)
export const thingOfName = (name) => THING_OF_NODE[/^(\d\d)[ _]/.exec(String(name || ''))?.[1]] || null;

/** The model of each look, in site/assets/boat3/ (made by scripts/boat3d/build.py). */
export const MODEL = { vaporwave: 'boat-vaporwave.glb', retro: 'boat-retro.glb' };
/** The two faces the boat's painters draw on while walking: their materials' names in the models. */
export const LIVE_FACES = { screen: 'LIVE_screen', board: 'LIVE_board' };

/** Walking speed, metres a second; Shift runs. A person's step on a boat. */
export const SPEED = 1.5;
export const RUN = 2.6;
/** How close (metres, on the deck's plane) to a stop's spot the walk settles onto it, once you stand still. */
export const SETTLE_RADIUS = 0.4;
/** How long you stand still before it settles. */
export const SETTLE_MS = 800;
/** The body: its radius against walls, and the eye above the floor. */
export const RADIUS = 0.26;
/** How far up and down the view goes, radians: nearly straight up, nearly straight down. */
export const PITCH = 1.45;
/** The band along each edge of the view, as a share of its width or height, where the cursor turns the view. */
export const EDGE = 0.14;
/** How fast the cursor at the very edge turns the view, radians a second: across, and up and down. */
export const EDGE_TURN = [2.4, 1.4];
/** Mouse-look's turn per pixel the mouse moves, radians. */
export const MOUSE = 0.0024;

/** The stop whose spot is nearest `p` ([x, y, z]) on the deck's plane, with its distance. Pure. */
export function nearestStop(stops, p) {
  let best = null;
  for (const [id, s] of Object.entries(stops)) {
    const d = Math.hypot(s.x - p[0], s.z - p[2]);
    if (!best || d < best.d) best = { id, d };
  }
  return best;
}

/**
 * The step a key held asks for, in the world's plane: forward is where the camera looks (yaw 0 faces the bow, −z),
 * right is to its right. `keys` is a set of KeyboardEvent.code. Pure.
 */
export function stepOf(keys, yaw, dt, run = false) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  if (!f && !r) return [0, 0];
  const n = Math.hypot(f, r), v = (run ? RUN : SPEED) * dt / n;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  return [(fx * f + rx * r) * v, (fz * f + rz * r) * v];
}

/**
 * How hard the cursor pushes the view at `t` (its place across the view, 0 at the left or top, 1 at the right or
 * bottom): nothing away from the edges, then growing to ±1 at the edge itself — eased, so it starts gently. Pure.
 */
export function edgePush(t, band = EDGE) {
  if (t < band) return -Math.pow(1 - Math.max(0, t) / band, 2);
  if (t > 1 - band) return Math.pow((Math.min(1, t) - (1 - band)) / band, 2);
  return 0;
}

/** The keys that walk (the arrows left and right turn instead). */
export const WALK_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown']);

/* ================================================================================================= the shaders */
const VS = `
#ifndef USE_UV1
attribute vec2 uv1;
#endif
varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying vec2 vUv1;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; vUv1 = uv1;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/**
 * The paintings, put back on the boat (Ortis, 2026-12-08: « recreating the same look when you're standing than when
 * you're walking »). Each stop's painting is an exact 360° view from its spot. Every point of the boat, the lake and
 * the sky that a spot can see takes its colour from that spot's painting, projected from where it was painted; a
 * depth cube per spot, rendered once from the model, says what each spot can see. Where several spots see a point,
 * the one nearest the walker counts most (uW, from the walker's distance to each spot), so at a spot the view is its
 * painting exactly, and walking away it changes as little as it can. The painting's grade (the hour, the bass, the
 * sunset's tint) is the painted boat's own (boat2.js `grade`). What no spot can see keeps the Blender material.
 */
const PROJ = `
uniform sampler2D uP0; uniform sampler2D uP1; uniform sampler2D uP2; uniform sampler2D uP3;
uniform samplerCube uD0; uniform samplerCube uD1; uniform samplerCube uD2; uniform samplerCube uD3;
uniform vec3 uS0; uniform vec3 uS1; uniform vec3 uS2; uniform vec3 uS3;
uniform vec4 uF0; uniform vec4 uF1; uniform vec4 uF2; uniform vec4 uF3;
uniform vec4 uW; uniform float uHasProj; uniform vec3 uTint;
uniform sampler2D uBg; uniform float uHasBg; uniform float uNear;
vec2 panoUv(vec3 d, vec4 fr){
  float a = d.x * fr.z + d.z * fr.w, b = d.x * fr.x + d.z * fr.y;
  return vec2(0.5 + atan(a, b) / 6.2831853, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.1415927);
}
// across the panorama's seam the derivatives jump (a line of the smallest mip): there they come from the coordinate
// turned half a turn
vec3 panoTap(sampler2D t, vec2 uv){
  vec2 alt = vec2(fract(uv.x + 0.5), uv.y);
  vec2 dx = dFdx(uv), dy = dFdy(uv), dxa = dFdx(alt), dya = dFdy(alt);
  bool useAlt = abs(dxa.x) + abs(dya.x) < abs(dx.x) + abs(dy.x);
  return textureGrad(t, vec2(fract(uv.x), uv.y), useAlt ? dxa : dx, useAlt ? dya : dy).rgb;
}
// what spot D sees in direction d at distance dist: 1 if this point, 0 if something nearer. For the sky (far), only
// where the spot sees past the boat — a little narrower than that, so no painted edge of the boat lands in the sky.
float seen(samplerCube D, vec3 d, float dist, float far){
  if (far > 0.5) {
    vec3 t1 = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(d, t1);
    float m = texture(D, d).r + texture(D, d + t1 * 0.035).r + texture(D, d - t1 * 0.035).r
            + texture(D, d + t2 * 0.035).r + texture(D, d - t2 * 0.035).r;
    return 1.0 - step(1e-4, m);
  }
  // five taps a cube texel apart, so an edge of what a spot sees is soft, not a staircase
  vec3 t1 = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(d, t1);
  float k = 0.0025, v = 0.0;
  vec3 dd[5];
  dd[0] = d; dd[1] = d + t1 * k; dd[2] = d - t1 * k; dd[3] = d + t2 * k; dd[4] = d - t2 * k;
  for (int i = 0; i < 5; i++) {
    float cd = 1.0 / max(texture(D, dd[i]).r, 1e-5);
    v += 1.0 - smoothstep(0.0, 0.05, dist - cd * 1.015 - 0.025);
  }
  return v / 5.0;
}
void addStop(sampler2D P, samplerCube D, vec3 S, vec4 F, float w, vec3 pos, vec3 n, float far,
             inout vec3 acc, inout float wsum, inout float cover){
  // a spot far behind the walker is not looked at (w is a uniform: the same for every pixel, so this is no branch
  // inside the frame)
  if (w < 1e-5) return;
  vec3 d = pos - S;
  float dist = max(length(d), 1e-3);
  vec3 dn = d / dist;
  vec3 c = panoTap(P, panoUv(dn, F));
  float e = seen(D, dn, dist, far) * (far > 0.5 ? 1.0 : smoothstep(0.02, 0.22, dot(n, -dn)));
  acc += c * e * w; wsum += e * w; cover = max(cover, e);
}
vec4 painted(vec3 pos, vec3 n, float far){
  vec3 acc = vec3(0.0); float wsum = 0.0, cover = 0.0;
  addStop(uP0, uD0, uS0, uF0, uW.x, pos, n, far, acc, wsum, cover);
  addStop(uP1, uD1, uS1, uF1, uW.y, pos, n, far, acc, wsum, cover);
  addStop(uP2, uD2, uS2, uF2, uW.z, pos, n, far, acc, wsum, cover);
  addStop(uP3, uD3, uS3, uF3, uW.w, pos, n, far, acc, wsum, cover);
  return vec4(acc / max(wsum, 1e-9), cover * uHasProj);
}
// the lake's scenery with no boat in it, all round (the look's « lake » painting, the boat taken out): the sun ahead
// of the bow, as in every painting
vec3 bgTap(vec3 d){ return panoTap(uBg, panoUv(normalize(d), vec4(0.0, -1.0, 1.0, 0.0))); }
// the painted boat's grade: the music on the lights, the night, the sunset's tint
vec3 grade(vec3 c){
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float em = smoothstep(0.8, 0.97, mx) * smoothstep(0.3, 0.55, mx - mn);
  c += c * em * uBass * 0.28;
  c = mix(c, c * vec3(0.30, 0.36, 0.52) + c * em * 0.9, uDark * 0.92);
  return c * uTint;
}
`;

/**
 * One fragment shader for both looks. Each surface is its look's material — a tile (marble, walnut, chrome's brushing,
 * the hammock's weave …) times its colour — lit by the light baked for that look in Blender (the lightmap, on the
 * second UV set: stored as (light / 2) ^ (1 / 2.2)). Metals and glass take the look's sky in reflection. Then the look:
 *   vaporwave (uLook 0): a violet lift, a cyan rim, the deck's neon grid breathing with the bass, fog into the pink.
 *   retro (uLook 1): a warm cast, inked edges where the surface turns, a printed grain, fog into a pale sky.
 */
const FS = `
precision highp float;
varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying vec2 vUv1;
uniform vec3 uColor; uniform float uOpacity; uniform float uHasMap; uniform sampler2D uMap; uniform float uScreen;
uniform float uHasLight; uniform sampler2D uLight; uniform float uMetal; uniform float uGlow; uniform float uFloor; uniform float uGlass; uniform float uNoProj;
uniform float uLook; uniform float uTime; uniform float uBass; uniform float uDark; uniform float uHi;
uniform vec3 uEye; uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar;
${PROJ}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gridLine(vec2 p, float w){ vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p); return 1.0 - min(min(g.x, g.y) / w, 1.0); }
vec3 toLin(vec3 c){ return pow(c, vec3(2.2)); }
// the look's sky and water, seen in a direction: what chrome and glass reflect
vec3 envOf(vec3 d){
  vec3 sky, sea;
  if (uLook < 0.5) { sky = mix(vec3(1.0, 0.7, 0.86), vec3(0.55, 0.42, 0.82), smoothstep(0.0, 0.8, d.y));
                     sea = mix(vec3(0.5, 0.78, 0.82), vec3(0.2, 0.1, 0.32), smoothstep(0.0, -0.6, d.y)); }
  else { sky = mix(vec3(1.0, 0.9, 0.76), vec3(0.62, 0.82, 0.84), smoothstep(0.0, 0.7, d.y));
         sea = mix(vec3(0.58, 0.74, 0.72), vec3(0.24, 0.38, 0.42), smoothstep(0.0, -0.6, d.y)); }
  // the horizon blurred, and a silver under it all: polished, not a mirror
  vec3 c = mix(sea, sky, smoothstep(-0.2, 0.2, d.y));
  if (uHasBg > 0.5) c = mix(c, bgTap(vec3(d.x, abs(d.y), d.z)), 0.75);
  c = mix(vec3(0.78, 0.78, 0.8), c, 0.6);
  return toLin(c) * mix(1.0, 0.3, uDark);
}
void main(){
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(uEye - vW);
  vec3 albedo = uColor;
  if (uHasMap > 0.5) albedo *= texture2D(uMap, vUv).rgb;
  vec3 light;
  if (uHasLight > 0.5) light = pow(texture2D(uLight, vUv1).rgb, vec3(2.2)) * 2.0;
  else { vec3 L = normalize(uLook < 0.5 ? vec3(-0.55, 0.45, 0.7) : vec3(0.5, 0.8, 0.35)); light = vec3(0.35 + 0.75 * max(dot(n, L), 0.0)); }
  vec3 col = albedo * light;
  float fres = pow(1.0 - max(dot(n, v), 0.0), 5.0);
  if (uMetal > 0.5) {
    // chrome and brass take the sky, darker where the bake says it is shaded
    float lum = min(dot(light, vec3(0.3, 0.59, 0.11)), 1.3);
    col = albedo * (light * 0.3 + envOf(reflect(-v, n)) * (0.35 + 0.65 * lum));
  }
  if (uGlass > 0.5) col = envOf(reflect(-v, n)) * albedo * mix(0.35, 1.0, fres);
  if (uGlow > 0.5) col = albedo * 1.7;
  if (uLook < 0.5) {
    col *= vec3(1.03, 0.97, 1.07);
    if (uFloor > 0.5) col += vec3(0.25, 0.9, 1.0) * gridLine(vW.xz * 1.0, 1.0) * (0.02 + 0.2 * uBass) * (1.0 - 0.6 * uDark);
    col += vec3(0.25, 0.85, 1.0) * fres * 0.12 * (1.0 - uGlow);
  } else {
    col *= vec3(1.04, 1.0, 0.92);
  }
  col = col / (1.0 + 0.1 * col);
  vec3 s = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  if (uLook > 0.5) {
    s *= 1.0 - smoothstep(0.5, 1.0, length(fwidth(n)) * 2.2) * 0.4;
    s += (hash(floor(gl_FragCoord.xy / 2.0)) - 0.5) * 0.03;
  }
  s = mix(s, uFog, smoothstep(uFogNear, uFogFar, length(uEye - vW)));
  // where a spot saw it, the painting; the glass shows what is behind it; what the paintings do not have (the railing,
  // the hammock's ropes) keeps its own
  vec4 pr = painted(vW, n, 0.0);
  // (near a spot it fades into the painting, so arriving on the spot is still seamless)
  s = grade(mix(s, pr.rgb, pr.a * (1.0 - uGlass) * (1.0 - uNoProj * (1.0 - uNear))));
  // a live screen (the laptop, the board) gives its own light: drawn as painted, dimmed a little at night
  if (uScreen > 0.5) s = pow(texture2D(uMap, vUv).rgb, vec3(1.0 / 2.2)) / 1.07 * mix(1.0, 0.8, uDark);
  s += vec3(1.0, 0.85, 0.4) * uHi * (0.2 + 0.08 * sin(uTime * 5.0));
  gl_FragColor = vec4(s, uGlass > 0.5 ? mix(uOpacity, 0.8, fres) : uOpacity);
}`;

const SKY_FS = `
precision highp float;
varying vec3 vW; uniform float uLook; uniform float uDark; uniform vec3 uEye; uniform float uTime; uniform float uBass;
${PROJ}
void main(){
  vec3 d = normalize(vW - uEye);
  float h = d.y;
  vec3 col;
  if (uLook < 0.5) {
    col = mix(vec3(1.0, 0.45, 0.72), vec3(0.16, 0.05, 0.35), smoothstep(-0.05, 0.55, h));
    float sun = smoothstep(0.12, 0.10, length(vec2(atan(d.x, -d.z) * 0.5, h - 0.08)));
    float bands = step(0.5, fract(h * 60.0)) + step(h, 0.04);
    col = mix(col, vec3(1.0, 0.78, 0.3), sun * min(bands, 1.0));
    col = mix(col, vec3(0.04, 0.02, 0.1), uDark * 0.85);
  } else {
    col = mix(vec3(0.95, 0.86, 0.68), vec3(0.42, 0.66, 0.7), smoothstep(-0.05, 0.5, h));
    col = mix(col, vec3(0.06, 0.1, 0.14), uDark * 0.85);
  }
  if (h < 0.0) col = uLook < 0.5 ? mix(vec3(0.12, 0.04, 0.24), vec3(0.03, 0.01, 0.08), uDark) : mix(vec3(0.2, 0.38, 0.42), vec3(0.04, 0.07, 0.1), uDark);
  // the scenery all round; at a spot, the spot's own painting of it (where it sees past the boat)
  vec3 bg = bgTap(d);
  vec4 pr = painted(uEye + d * 1000.0, -d, 1.0);
  col = mix(mix(col, grade(bg), uHasBg), grade(pr.rgb), pr.a * uNear);
  gl_FragColor = vec4(col, 1.0);
}`;

const WATER_FS = `
precision highp float;
varying vec3 vW; uniform float uLook; uniform float uDark; uniform float uTime; uniform float uBass; uniform vec3 uEye;
uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar;
${PROJ}
uniform sampler2D uM0; uniform sampler2D uM1; uniform sampler2D uM2; uniform sampler2D uM3; uniform float uHasMask;
float gridLine(vec2 p, float w){ vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p); return 1.0 - min(min(g.x, g.y) / w, 1.0); }
// a spot's painting of the lake: only where its water mask says it painted water there
void addLake(sampler2D P, samplerCube D, sampler2D M, vec3 S, vec4 F, float w, vec3 pos,
             inout vec3 acc, inout float wsum, inout float cover){
  if (w < 1e-3 || uNear < 1e-3) return;
  vec3 d = pos - S;
  float dist = max(length(d), 1e-3);
  vec3 dn = d / dist;
  vec2 uv = panoUv(dn, F);
  vec3 c = panoTap(P, uv);
  float m = mix(1.0, texture(M, vec2(fract(uv.x), uv.y)).r, uHasMask);
  float e = seen(D, dn, dist, 0.0) * smoothstep(0.3, 0.7, m);
  acc += c * e * w; wsum += e * w; cover = max(cover, e);
}
void main(){
  vec2 p = vW.xz;
  vec3 v = normalize(uEye - vW);
  float far = length(uEye - vW);
  // ripples: the normal stirred a little, more with the bass
  vec2 rip = vec2(sin(p.y * 1.7 + uTime * 1.3) + 0.5 * sin(p.x * 3.1 - uTime * 1.7),
                  sin(p.x * 1.3 + uTime * 0.9) + 0.5 * sin(p.y * 2.7 + uTime * 1.1)) * (uLook < 0.5 ? 0.03 : 0.009) * (1.0 + uBass * 1.5);
  vec3 n = normalize(vec3(rip.x, 1.0, rip.y));
  vec3 r = reflect(-v, n); r.y = abs(r.y);
  float fres = 0.08 + 0.92 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
  vec3 col;
  if (uLook < 0.5) {
    // the paintings' lake: mint, a white-cyan grid on it, the pink sky in it further off
    col = mix(vec3(0.55, 0.71, 0.71), vec3(0.74, 0.86, 0.86), smoothstep(4.0, 60.0, far));
    float g = gridLine(p * 0.5 + rip * 0.4, 1.2) * (1.0 - smoothstep(40.0, 140.0, far));
    col = mix(col, vec3(0.88, 1.0, 0.97), g * (0.55 + 0.45 * min(uBass * 1.5, 1.0)));
    col = mix(col, bgTap(r), fres * 0.35 * uHasBg);
  } else {
    // the paintings' lake: still teal water, the peaks and the sky mirrored in it
    col = mix(vec3(0.45, 0.55, 0.5), bgTap(r), (0.25 + 0.65 * fres) * uHasBg);
    col += vec3(1.0, 0.94, 0.82) * smoothstep(0.97, 1.0, sin(p.x * 2.3 + uTime * 0.6) * sin(p.y * 1.9 - uTime * 0.4)) * 0.12;
  }
  // far off, the lake becomes the horizon of the scenery behind it
  vec3 hz = uHasBg > 0.5 ? bgTap(normalize(vec3(-v.x, 0.02, -v.z))) : uFog;
  col = mix(col, hz, smoothstep(30.0, 160.0, far));
  col = grade(col);
  // at a spot, the spot's own painting of the lake
  vec3 acc = vec3(0.0); float wsum = 0.0, cover = 0.0;
  vec3 pp = vW + vec3(rip.x, 0.0, rip.y) * 0.5;
  addLake(uP0, uD0, uM0, uS0, uF0, uW.x, pp, acc, wsum, cover);
  addLake(uP1, uD1, uM1, uS1, uF1, uW.y, pp, acc, wsum, cover);
  addLake(uP2, uD2, uM2, uS2, uF2, uW.z, pp, acc, wsum, cover);
  addLake(uP3, uD3, uM3, uS3, uF3, uW.w, pp, acc, wsum, cover);
  col = mix(col, grade(acc / max(wsum, 1e-9)), cover * uHasProj * uNear);
  gl_FragColor = vec4(col, 1.0);
}`;

const FOG = { vaporwave: [0.62, 0.3, 0.62], retro: [0.86, 0.82, 0.7] };
/** The model's roles the paintings do not have where the model has them: drawn as modelled, and seen through. */
export const NOT_PAINTED = new Set(['rail', 'rope']);
const lookOf = (l) => (l === 'retro' ? 'retro' : 'vaporwave');

/* ================================================================================================= the walk */
/**
 * @param {object} o
 * @param {HTMLElement} o.root        the painted boat's root; the walk's canvas goes in it, over the painting
 * @param {object} o.stops            world.js STOPS
 * @param {() => object} o.host       what the boat tells the walk each frame: { look, bass, dark, reduced, panelOpen, owns }
 * @param {(stop: string, view: object) => void} o.onSettle   settled onto a stop: the painting takes over
 * @param {(thing: string) => void} o.onUse                    a thing clicked while walking
 * @param {(thing: string|null, x: number, y: number) => void} o.onHover
 * @param {() => void} [o.onStep]   a step taken: the boat puts down an open page
 * @param {() => void} [o.onEscape] Esc with a page open: the boat puts it down (without a page, Esc settles)
 * @param {{ screen?: (c: HTMLCanvasElement) => void, board?: (c: HTMLCanvasElement) => void }} [o.live]
 *   the boat's own painters (paint.js) for the laptop's screen and the departures board, drawn onto the models' two
 *   live faces while walking
 */
export async function createWalk({ root, stops, host, onSettle, onUse, onHover, onStep, onEscape, live = {} }) {
  const THREE = await import('../../vendor/three/three.module.min.js');
  const { GLTFLoader } = await import('../../vendor/three/GLTFLoader.js');
  const { mergeGeometries } = await import('../../vendor/three/BufferGeometryUtils.js');

  const cv = document.createElement('canvas');
  cv.className = 'b2-walk';
  cv.hidden = true;
  cv.setAttribute('aria-label', 'The boat, walking: W A S D to walk, the cursor at an edge or a drag to look, click a thing to use it');
  root.querySelector('.b2-gl').after(cv);
  const cross = document.createElement('div');
  cross.className = 'b2-cross';
  cross.hidden = true;
  cv.after(cross);
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(1.5, globalThis.devicePixelRatio || 1));
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 400);
  camera.rotation.order = 'YXZ';

  const shared = {
    uLook: { value: 0 }, uTime: { value: 0 }, uBass: { value: 0 }, uDark: { value: 0 }, uEye: { value: new THREE.Vector3() },
    uFog: { value: new THREE.Color() }, uFogNear: { value: 12 }, uFogFar: { value: 90 },
    uW: { value: new THREE.Vector4(1, 0, 0, 0) }, uHasProj: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) },
    uBg: { value: null }, uHasBg: { value: 0 }, uNear: { value: 1 }, uHasMask: { value: 0 },
  };
  // the four spots, in a fixed order: their places, their paintings' frames (boat2's pxOf), their paintings, their cubes
  const SPOTS = Object.keys(stops).slice(0, 4);
  SPOTS.forEach((id, i) => {
    const st = stops[id], f = [-Math.sin(st.yaw), -Math.cos(st.yaw)], r = [Math.cos(st.yaw), -Math.sin(st.yaw)];
    shared[`uS${i}`] = { value: new THREE.Vector3(st.x, st.y, st.z) };
    shared[`uF${i}`] = { value: new THREE.Vector4(f[0], f[1], r[0], r[1]) };
    shared[`uP${i}`] = { value: null };
    shared[`uD${i}`] = { value: null };
    shared[`uM${i}`] = { value: null };
  });
  const matOf = (src) => {
    const c = src?.color || new THREE.Color(0.6, 0.6, 0.6);
    const role = src?.userData?.role || '';
    const op = src?.opacity ?? 1;
    for (const t of [src?.map, src?.aoMap]) if (t) t.anisotropy = aniso;
    const m = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS,
      uniforms: {
        ...shared, uColor: { value: c.clone() }, uOpacity: { value: op },
        uHasMap: { value: src?.map ? 1 : 0 }, uMap: { value: src?.map || null },
        uHasLight: { value: src?.aoMap ? 1 : 0 }, uLight: { value: src?.aoMap || null },
        uMetal: { value: (src?.metalness ?? 0) > 0.5 ? 1 : 0 }, uGlass: { value: role === 'glass' ? 1 : 0 },
        uGlow: { value: src?.emissive && src.emissive.r + src.emissive.g + src.emissive.b > 0.5 ? 1 : 0 },
        uFloor: { value: role === 'floor' ? 1 : 0 }, uHi: { value: 0 }, uScreen: { value: 0 },
        uNoProj: { value: NOT_PAINTED.has(role) ? 1 : 0 },
      },
      transparent: op < 0.99, side: THREE.DoubleSide, depthWrite: op >= 0.99,
    });
    m.userData.name = src?.name || '';
    m.userData.notPainted = NOT_PAINTED.has(role);
    return m;
  };

  /* ---- the models: one per look, built once each, swapped when the look changes */
  const loader = new GLTFLoader();
  const loads = {};
  const loadModel = (lk) => (loads[lk] ||= loader.loadAsync(new URL(`../../assets/boat3/${MODEL[lk]}`, import.meta.url).href));
  const KEEP = ['position', 'normal', 'uv', 'uv1'];
  function build(gltf, lk) {
    const model = gltf.scene;
    const drop = [];
    model.traverse((o) => { if (o.isLight || o.isCamera) drop.push(o); });
    drop.forEach((o) => o.parent?.remove(o));
    model.updateMatrixWorld(true);
    // Each thing keeps its meshes, with materials of its own (they light up under the pointer); everything else is
    // merged by material into a few draws. The originals are kept, out of the scene, to walk against.
    const thingMeshes = new Map();
    const solids = [], floors = [], byMat = new Map();
    const thingOfMesh = (mesh) => { for (let p = mesh; p; p = p.parent) { const t = thingOfName(p.name); if (t) return t; } return null; };
    const box = new THREE.Box3(), dims = new THREE.Vector3();
    model.traverse((o) => {
      if (!o.isMesh) return;
      box.setFromObject(o); box.getSize(dims);
      const t = thingOfMesh(o);
      // what stands up between the knee and the head is a wall to the walk; what lies wide and low is a floor
      // (a floor is low: under 0.7 m — the decks and the cabin's floor, never a desk or a bench top)
      if (dims.y < 0.45 && dims.x * dims.z > 0.6 && box.max.y < 0.7) floors.push(o);
      else if (box.max.y > 0.25 && box.min.y < 1.75 && (o.material?.opacity ?? 1) > 0.5) solids.push(o);
      if (t) { thingMeshes.set(o, t); return; }
      const key = o.material?.uuid || 'none';
      if (!byMat.has(key)) byMat.set(key, { src: o.material, geos: [] });
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const name of Object.keys(g.attributes)) if (!KEEP.includes(name)) g.deleteAttribute(name);
      for (const name of ['uv', 'uv1']) if (!g.attributes[name]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.attributes.normal) g.computeVertexNormals();
      byMat.get(key).geos.push(g.index ? g.toNonIndexed() : g);
    });
    const world = new THREE.Group();
    for (const { src, geos } of byMat.values()) {
      const merged = mergeGeometries(geos, false);
      if (merged) world.add(new THREE.Mesh(merged, matOf(src)));
    }
    const hiMats = new Map(); // thing id → its materials
    for (const [mesh, t] of thingMeshes) {
      const m = matOf(mesh.material);
      if (!hiMats.has(t)) hiMats.set(t, []);
      hiMats.get(t).push(m);
      const copy = new THREE.Mesh(mesh.geometry, m);
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(mesh.matrixWorld);
      copy.userData.thing = t;
      world.add(copy);
    }
    // glass last, so what is behind a window is drawn before it
    world.children.forEach((o) => { if (o.material.transparent) o.renderOrder = 2; });
    return { look: lk, world, solids, floors, hiMats, bounds: new THREE.Box3().setFromObject(model) };
  }
  const built = {};
  let boat = built[lookOf(host().look)] = build(await loadModel(lookOf(host().look)), lookOf(host().look));

  /* ---- what each spot sees: a cube of 1 / distance from it to the boat (0 where it sees past the boat), rendered
     once — the two looks are the same boat. The glass is left out (the spots see through the windows), and what the
     paintings do not have (the railing, the ropes: the spots painted what is behind them). */
  const cubes = (() => {
    const ext = renderer.extensions;
    if (!ext.has('EXT_color_buffer_float') && !ext.has('EXT_color_buffer_half_float')) return null;
    const distMat = new THREE.ShaderMaterial({
      vertexShader: VS, side: THREE.DoubleSide, uniforms: { uStop: { value: new THREE.Vector3() } },
      fragmentShader: 'precision highp float; varying vec3 vW; uniform vec3 uStop; void main(){ gl_FragColor = vec4(1.0 / max(length(vW - uStop), 0.01), 0.0, 0.0, 1.0); }',
    });
    const ds = new THREE.Scene();
    ds.overrideMaterial = distMat;
    const glass = boat.world.children.filter((o) => o.material?.transparent || o.material?.userData?.notPainted);
    glass.forEach((o) => { o.visible = false; });
    ds.add(boat.world);
    const clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    const out = SPOTS.map((id) => {
      const st = stops[id];
      const rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, format: THREE.RedFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      const cam = new THREE.CubeCamera(0.02, 500, rt);
      cam.position.set(st.x, st.y, st.z);
      distMat.uniforms.uStop.value.set(st.x, st.y, st.z);
      cam.update(renderer, ds);
      return rt.texture;
    });
    renderer.setClearColor(clear, alpha);
    glass.forEach((o) => { o.visible = true; });
    distMat.dispose();
    return out;
  })();
  scene.add(boat.world);
  if (cubes) cubes.forEach((t, i) => { shared[`uD${i}`].value = t; });

  /* ---- the look's four paintings (the painted boat's own files, so already in the browser's cache) */
  const paintings = {};
  const texLoader = new THREE.TextureLoader();
  const loadPaintings = (lk) => (paintings[lk] ||= Promise.all(SPOTS.map((id) =>
    texLoader.loadAsync(new URL(`../../assets/boat/${id}-${lk}.jpg`, import.meta.url).href).then((t) => {
      t.colorSpace = THREE.NoColorSpace; // the painted boat grades the painting's own values: so does the walk
      t.wrapS = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      return t;
    }))));
  // the lake's scenery with no boat (scripts/boat3d/README.md: made from the « lake » painting), and the paintings'
  // water masks (the painted boat's own, one per spot for both looks)
  const backgrounds = {};
  const loadBg = (lk) => (backgrounds[lk] ||= texLoader.loadAsync(new URL(`../../assets/boat3/sky-${lk}.jpg`, import.meta.url).href).then((t) => {
    t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = aniso;
    return t;
  }));
  Promise.all(SPOTS.map((id) => texLoader.loadAsync(new URL(`../../assets/boat/${id}-water.png`, import.meta.url).href))).then((ts) => {
    ts.forEach((t, i) => { t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping; shared[`uM${i}`].value = t; });
    shared.uHasMask.value = 1;
  }).catch(() => { /* the lake is painted near a spot without a mask then */ });
  let paintedLook = null, wantedLook = null;
  function usePaintings(lk) {
    if (!cubes || wantedLook === lk) return;
    wantedLook = lk;
    loadPaintings(lk).then((ts) => {
      if (lookOf(host().look) !== lk) return;
      ts.forEach((t, i) => { shared[`uP${i}`].value = t; });
      shared.uHasProj.value = 1;
      paintedLook = lk;
    }).catch(() => { wantedLook = null; /* without the paintings, the models' own materials */ });
    shared.uHasBg.value = 0;
    loadBg(lk).then((t) => {
      if (lookOf(host().look) !== lk) return;
      shared.uBg.value = t; shared.uHasBg.value = 1;
    }).catch(() => { /* the drawn sky then */ });
  }
  usePaintings(boat.look);
  let swapping = null;

  // The live faces: the laptop's screen and the departures board carry a picture of a screen in the models; the
  // boat's painters draw on a canvas of the same proportions in its place, so the UVs fit.
  const lives = [];
  for (const [kind, w, h] of [['screen', 512, 302], ['board', 640, 415]]) {
    if (typeof live[kind] !== 'function') continue;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const tex = new THREE.CanvasTexture(c);
    // (the screen faces take a canvas the right way up flipped as WebGL flips by default — seen upside down with the
    // loader's own setting, 2026-12-07)
    tex.flipY = true;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    lives.push({ kind, c, tex, every: kind === 'screen' ? 80 : 400, last: 0, frames: 0 });
  }
  function wireLives(b) {
    for (const l of lives) {
      for (const ms of b.hiMats.values()) {
        for (const m of ms) if (m.userData.name === LIVE_FACES[l.kind]) { m.uniforms.uMap.value = l.tex; m.uniforms.uScreen.value = 1; }
      }
    }
  }
  wireLives(boat);

  // the sky, and the lake where the model has none
  const skyMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: SKY_FS, uniforms: shared, side: THREE.BackSide, depthWrite: false });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), skyMat);
  skyMesh.renderOrder = -1;
  scene.add(skyMesh);
  const waterY = boat.floors.length ? Math.min(...boat.floors.map((f) => new THREE.Box3().setFromObject(f).min.y)) - 0.6 : -0.6;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: WATER_FS, uniforms: shared }));
  water.position.y = waterY;
  scene.add(water);

  /* ---- where you are */
  const pos = new THREE.Vector3();
  const view = { yaw: 0, pitch: 0, fov: 62 };
  const aim = { yaw: 0, pitch: 0 };     // where the look is headed; the view follows it
  const coast = { yaw: 0, pitch: 0 };   // what a thrown drag keeps turning, radians a second
  const edge = { yaw: 0, pitch: 0 };    // what the cursor at an edge turns, eased in and out
  let eyeH = 1.55;
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  function floorAt(x, z, fromY) {
    ray.set(new THREE.Vector3(x, fromY + 0.6, z), down);
    ray.far = 3;
    const hit = ray.intersectObjects(boat.floors, false)[0];
    return hit ? hit.point.y : null;
  }
  const blocked = (from, dx, dz) => {
    const len = Math.hypot(dx, dz);
    if (!len) return false;
    const dir = new THREE.Vector3(dx / len, 0, dz / len);
    for (const h of [0.45, 1.1]) {
      ray.set(new THREE.Vector3(from.x, from.y - eyeH + h, from.z), dir);
      ray.far = len + RADIUS;
      if (ray.intersectObjects(boat.solids, false).length) return true;
    }
    return false;
  };
  const clampPitch = (p) => Math.max(-PITCH, Math.min(PITCH, p));

  /* ---- the input */
  const keys = new Set();
  let still = 0, settling = null, active = false, drag = null, hovered = null, cursor = null;
  let locked = false, unlockedAt = 0, lastLockPick = 0;
  const typing = (t) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const onKey = (e) => {
    if (!active || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.type === 'keydown') {
      // keys typed into an open page are the page's (its scroll, its links); a key from anywhere else walks
      if (typing(e.target) || host().owns?.(e.target)) return;
      if (WALK_KEYS.has(e.code) || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        if (WALK_KEYS.has(e.code) && host().panelOpen) onStep?.();
        keys.add(e.code); settling = null;
      }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.add('Shift');
      if (e.key === 'Escape') {
        e.preventDefault();
        // Esc with the mouse looking gives the cursor back, and only that
        if (locked) { document.exitPointerLock?.(); return; }
        if (performance.now() - unlockedAt < 300) return;
        if (host().panelOpen) onEscape?.(); else settleNearest();
      }
    } else {
      keys.delete(e.code);
      if (e.key === 'Shift') keys.delete('Shift');
    }
  };
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKey);
  addEventListener('blur', () => keys.clear());
  const pickAt = (nx, ny) => {
    ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
    ray.far = 6;
    const hit = ray.intersectObjects(boat.world.children, false)[0];
    return hit?.object?.userData?.thing || null;
  };
  const pick = (e) => {
    const r = cv.getBoundingClientRect();
    return pickAt(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const fovs = () => {
    const vf = view.fov * Math.PI / 180;
    return [2 * Math.atan(Math.tan(vf / 2) * cv.clientWidth / Math.max(1, cv.clientHeight)), vf];
  };
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    coast.yaw = coast.pitch = 0;
    drag = { x: e.clientX, y: e.clientY, yaw: aim.yaw, pitch: aim.pitch, moved: false, trail: [[performance.now(), e.clientX, e.clientY]] };
    if (!locked) try { cv.setPointerCapture?.(e.pointerId); } catch { /* a pointer the page did not see go down */ }
  });
  cv.addEventListener('pointermove', (e) => {
    if (locked) {
      aim.yaw -= (e.movementX || 0) * MOUSE;
      aim.pitch = clampPitch(aim.pitch - (e.movementY || 0) * MOUSE);
      settling = null;
      return;
    }
    const r = cv.getBoundingClientRect();
    cursor = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 5) drag.moved = true;
      if (drag.moved) {
        const [hf, vf] = fovs();
        aim.yaw = drag.yaw + dx / cv.clientWidth * hf;
        aim.pitch = clampPitch(drag.pitch + dy / cv.clientHeight * vf);
        settling = null;
        const now = performance.now();
        drag.trail.push([now, e.clientX, e.clientY]);
        while (drag.trail.length > 2 && now - drag.trail[0][0] > 90) drag.trail.shift();
      }
      return;
    }
    const t = pick(e);
    if (t !== hovered) setHover(t);
    onHover?.(t, cursor.x, cursor.y);
  });
  cv.addEventListener('pointerup', (e) => {
    const was = drag;
    drag = null;
    if (!was) return;
    if (was.moved) {
      // let go mid-swing and the view keeps turning, slowing (not when motion is to be reduced)
      const [t0, x0, y0] = was.trail[0], dt = (performance.now() - t0) / 1000;
      if (!host().reduced && dt > 0.01 && performance.now() - was.trail[was.trail.length - 1][0] < 60) {
        const [hf, vf] = fovs();
        const cap = (v) => Math.max(-4, Math.min(4, v));
        coast.yaw = cap((e.clientX - x0) / dt / cv.clientWidth * hf);
        coast.pitch = cap((e.clientY - y0) / dt / cv.clientHeight * vf);
      }
      return;
    }
    const t = locked ? pickAt(0, 0) : pick(e);
    if (t) { onUse?.(t); return; }
    // a click on nothing gives the mouse to the view (not beside an open page: that click is for the page's sake)
    if (!locked && !host().panelOpen) {
      try { const p = cv.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* no pointer lock here: drag and the edges still look */ }
    }
  });
  cv.addEventListener('pointerleave', () => { cursor = null; if (!drag && !locked) { setHover(null); onHover?.(null, 0, 0); } });
  document.addEventListener('pointerlockchange', () => {
    const was = locked;
    locked = document.pointerLockElement === cv;
    if (was && !locked) unlockedAt = performance.now();
    cross.hidden = !locked;
    root.classList.toggle('b2-locked', locked);
    cursor = null;
    if (!locked) { setHover(null); onHover?.(null, 0, 0); }
  });
  function setHover(t) {
    if (hovered) boat.hiMats.get(hovered)?.forEach((m) => { m.uniforms.uHi.value = 0; });
    hovered = t;
    if (t) boat.hiMats.get(t)?.forEach((m) => { m.uniforms.uHi.value = 1; });
    cv.style.cursor = t ? 'pointer' : 'grab';
  }

  /* ---- settling onto a stop */
  function settleOnto(id, ms = 450) {
    const s = stops[id];
    settling = { id, from: pos.clone(), to: new THREE.Vector3(s.x, s.y, s.z), t0: performance.now(), ms };
  }
  function settleNearest() {
    const n = nearestStop(stops, [pos.x, pos.y, pos.z]);
    if (n) settleOnto(n.id, Math.min(1800, 400 + n.d * 380));
  }

  /* ---- the look on air: its model, swapped in when it changes */
  function swapTo(lk) {
    if (swapping === lk) return;
    swapping = lk;
    (built[lk] ? Promise.resolve(built[lk]) : loadModel(lk).then((g) => (built[lk] = build(g, lk)))).then((b) => {
      if (swapping !== lk) return;
      swapping = null;
      setHover(null);
      scene.remove(boat.world);
      boat = b;
      wireLives(boat);
      scene.add(boat.world);
    }).catch(() => { swapping = null; });
  }

  /* ---- the frame */
  let last = performance.now(), raf = 0;
  function size() {
    const w = cv.clientWidth || root.clientWidth, h = cv.clientHeight || root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', () => { if (active) size(); });
  function frame(now) {
    if (!active) { raf = 0; return; }
    raf = requestAnimationFrame(frame);
    // a slow frame still walks its time (to 10 frames a second); past that, a pause (a hidden tab) is not a leap
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const h = host();
    const lk = lookOf(h.look);
    if (lk !== boat.look) swapTo(lk);
    if (lk !== paintedLook) { shared.uHasProj.value = 0; usePaintings(lk); }
    if (Array.isArray(h.tint)) shared.uTint.value.set(h.tint[0], h.tint[1], h.tint[2]);
    // each spot counts by the walker's nearness to it (to the sixth power: near a spot, its painting all but alone)
    {
      const w = SPOTS.map((id) => { const st = stops[id]; return 1 / (((st.x - pos.x) ** 2 + (st.z - pos.z) ** 2) ** 3 + 1e-6); });
      const m = Math.max(...w);
      shared.uW.value.set(w[0] / m, w[1] / m, w[2] / m, w[3] / m);
      // the sky and the lake are the spot's own painting only at the spot, and the scenery's a step away from it
      const d = Math.min(...SPOTS.map((id) => Math.hypot(stops[id].x - pos.x, stops[id].z - pos.z)));
      shared.uNear.value = 1 - Math.min(1, Math.max(0, (d - 0.05) / 0.75));
    }
    shared.uLook.value = lk === 'retro' ? 1 : 0;
    shared.uTime.value += h.reduced ? 0 : dt;
    shared.uBass.value = h.bass || 0;
    shared.uDark.value = h.dark || 0;
    shared.uFog.value.setRGB(...FOG[lk]).multiplyScalar(1 - 0.8 * (h.dark || 0));

    /* looking: the arrows, the cursor at an edge, a thrown drag; the view follows its aim a little behind */
    if (keys.has('ArrowLeft')) aim.yaw += 1.6 * dt;
    if (keys.has('ArrowRight')) aim.yaw -= 1.6 * dt;
    let ty = 0, tp = 0;
    // (not while the cursor rests on a thing: brought onto one near an edge, it is there to be clicked)
    if (cursor && !drag && !locked && !h.panelOpen && !hovered && cv.clientWidth) {
      ty = -edgePush(cursor.x / cv.clientWidth) * EDGE_TURN[0];
      tp = -edgePush(cursor.y / cv.clientHeight) * EDGE_TURN[1];
      if (h.reduced) { ty *= 0.5; tp *= 0.5; }
    }
    const ke = Math.min(1, dt * 5);
    edge.yaw += (ty - edge.yaw) * ke; edge.pitch += (tp - edge.pitch) * ke;
    aim.yaw += (edge.yaw + coast.yaw) * dt;
    aim.pitch = clampPitch(aim.pitch + (edge.pitch + coast.pitch) * dt);
    if (aim.pitch === PITCH || aim.pitch === -PITCH) coast.pitch = 0;
    const decay = Math.exp(-dt * 3.2);
    coast.yaw *= decay; coast.pitch *= decay;
    if (Math.abs(coast.yaw) < 0.01) coast.yaw = 0;
    if (Math.abs(coast.pitch) < 0.01) coast.pitch = 0;
    const kf = h.reduced ? 1 : 1 - Math.exp(-dt * 16);
    view.yaw += (aim.yaw - view.yaw) * kf;
    view.pitch += (aim.pitch - view.pitch) * kf;
    const turning = Math.abs(edge.yaw) + Math.abs(edge.pitch) + Math.abs(coast.yaw) + Math.abs(coast.pitch) > 0.05
      || Math.abs(aim.yaw - view.yaw) + Math.abs(aim.pitch - view.pitch) > 0.01;

    const [dx, dz] = stepOf(keys, view.yaw, dt, keys.has('Shift'));
    if (settling) {
      const k = Math.min(1, (now - settling.t0) / settling.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      pos.lerpVectors(settling.from, settling.to, e);
      if (k >= 1) {
        const id = settling.id;
        settling = null;
        if (locked) document.exitPointerLock?.();
        onSettle?.(id, { ...view });
        return;
      }
    } else if (dx || dz) {
      still = 0;
      // slide along what stops you: each axis on its own
      if (!blocked(pos, dx, dz)) { pos.x += dx; pos.z += dz; }
      else if (!blocked(pos, dx, 0)) pos.x += dx;
      else if (!blocked(pos, 0, dz)) pos.z += dz;
      // up a step or down one, never onto furniture: a floor more than 0.3 m above where you stand is ignored
      const f = floorAt(pos.x, pos.z, pos.y - eyeH);
      if (f !== null && f - (pos.y - eyeH) < 0.3) pos.y += (f + eyeH - pos.y) * Math.min(1, dt * 10);
    } else if (keys.has('ArrowLeft') || keys.has('ArrowRight') || turning) {
      still = 0; // turning on the spot is looking around, not standing still to settle
    } else if (!drag && !h.panelOpen) {
      // (reading a page near a stop is not standing still to settle)
      still += dt * 1000;
      const n = nearestStop(stops, [pos.x, pos.y, pos.z]);
      if (still > SETTLE_MS && n && n.d < SETTLE_RADIUS && n.d > 0.001) settleOnto(n.id);
    }
    for (const l of lives) {
      if (now - l.last < l.every) continue;
      l.last = now;
      try { live[l.kind](l.c); l.tex.needsUpdate = true; l.frames++; } catch { /* a painter's slip costs one frame */ }
    }
    camera.position.copy(pos);
    camera.rotation.set(view.pitch, view.yaw, 0);
    if (Math.abs(camera.fov - view.fov) > 0.01) { camera.fov = view.fov; camera.updateProjectionMatrix(); }
    // with the mouse looking, what the cross is on is what a click uses
    if (locked && now - lastLockPick > 100) {
      lastLockPick = now;
      camera.updateMatrixWorld();
      const t = pickAt(0, 0);
      if (t !== hovered) setHover(t);
      onHover?.(t, cv.clientWidth / 2, cv.clientHeight / 2);
    }
    shared.uEye.value.copy(pos);
    skyMesh.position.copy(pos);
    renderer.render(scene, camera);
  }

  return {
    /** Step off a stop: from its spot, looking where the painting looked. */
    begin(stopId, cam) {
      const s = stops[stopId];
      pos.set(s.x, s.y, s.z);
      const f = floorAt(s.x, s.z, s.y - 1.5);
      eyeH = f !== null ? Math.max(1.0, Math.min(1.8, s.y - f)) : 1.2;
      Object.assign(view, { yaw: cam.yaw, pitch: cam.pitch, fov: cam.fov });
      Object.assign(aim, { yaw: cam.yaw, pitch: cam.pitch });
      coast.yaw = coast.pitch = edge.yaw = edge.pitch = 0;
      keys.clear(); still = 0; settling = null; cursor = null;
      cv.hidden = false;
      size();
      active = true;
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(frame);
    },
    /** A key the boat saw first (the one that started the walk) counts as held. */
    press(code) { if (WALK_KEYS.has(code)) keys.add(code); },
    /** Back to the painting: stop drawing. */
    end() {
      active = false; keys.clear(); setHover(null); cv.hidden = true; cursor = null;
      if (locked) document.exitPointerLock?.();
    },
    settleNearest,
    /** Stand at `p` ([x, y, z], the eye) looking `v` ({ yaw, pitch }) at once — for the self-test and screenshots. */
    put(p, v = {}) {
      pos.set(p[0], p[1], p[2]);
      Object.assign(view, v);
      Object.assign(aim, { yaw: view.yaw, pitch: view.pitch });
      coast.yaw = coast.pitch = edge.yaw = edge.pitch = 0;
      settling = null; still = 0;
    },
    get active() { return active; },
    get position() { return [pos.x, pos.y, pos.z]; },
    get view() { return { ...view }; },
    get canvas() { return cv; },
    get draws() { return renderer.info.render.calls; },
    get things() { return [...boat.hiMats.keys()]; },
    get bounds() { return [boat.bounds.min.toArray(), boat.bounds.max.toArray()]; },
    /** The look whose model is drawn. */
    get look() { return boat.look; },
    /** Whether the mouse is the view's (pointer lock). */
    get locked() { return locked; },
    /** How many times each live face has been drawn. */
    get live() { return Object.fromEntries(lives.map((l) => [l.kind, l.frames])); },
    /**
     * Where thing `id` can be clicked now, in the page's pixels: its middle projected, then the nearest point around
     * it that a click there would pick (picking as the pointer does). null when it is out of sight.
     */
    spotOf(id) {
      const meshes = boat.world.children.filter((o) => o.userData.thing === id);
      if (!meshes.length) return null;
      const b = new THREE.Box3();
      meshes.forEach((o) => b.expandByObject(o));
      const c = b.getCenter(new THREE.Vector3()).project(camera);
      const r = cv.getBoundingClientRect();
      const cx = (c.x + 1) / 2 * r.width, cy = (1 - c.y) / 2 * r.height;
      for (let ring = 0; ring <= 60; ring += 6) {
        for (let a = 0; a < (ring ? 12 : 1); a++) {
          const x = cx + ring * Math.cos(a * Math.PI / 6), y = cy + ring * Math.sin(a * Math.PI / 6);
          if (x < 0 || y < 0 || x > r.width || y > r.height) continue;
          if (pick({ clientX: r.left + x, clientY: r.top + y }) === id) return { x: r.left + x, y: r.top + y };
        }
      }
      return null;
    },
    get floors() { return boat.floors.length; },
    get solids() { return boat.solids.length; },
  };
}
