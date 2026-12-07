/**
 * Walking the painted boat (Ortis, 2026-12-07: « make the person use WASD and the mouse to look around on the boat
 * freely … we should still keep the 4 stops. But we should be able to move away from them with WASD »; « shaders first,
 * Blender afterwards »). docs/plans/FREE-ROAM-BOAT-2026-12-07.md, way 1.
 *
 * The four stops stay as they are: a 360° painting, exact from its spot. W A S D (or the arrows) at a stop and the
 * painting gives way to the boat's 3D blockout (site/assets/boat3/boat.glb, the « Deck and Cabin » plan the paintings
 * were made from, in metres, its 17 things named) drawn in the style of the look — vaporwave's dusk, its neon grid and
 * glow; retro-futurist's cream, teal and rust, drawn in flat steps with inked edges. You walk where you like on the
 * decks; walls and furniture stop you. Stop near one of the four spots and the camera settles onto it and its painting
 * comes back. A thing clicked while walking is used as at its stop: you are taken there and it opens.
 *
 * three.js (vendored in site/vendor/three/, r170, MIT) draws it — the first library the site carries for its pictures
 * (docs/DECISIONS.md 2026-12-07). Nothing of this file, of three.js or of the model is fetched until the first step.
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

/** Walking speed, metres a second; Shift runs. A person's step on a boat. */
export const SPEED = 1.5;
export const RUN = 2.6;
/** How close (metres, on the deck's plane) to a stop's spot the walk settles onto it, once you stand still. */
export const SETTLE_RADIUS = 0.4;
/** How long you stand still before it settles. */
export const SETTLE_MS = 800;
/** The body: its radius against walls, and the eye above the floor. */
export const RADIUS = 0.26;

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

/** The keys that walk (the arrows left and right turn instead). */
export const WALK_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown']);

/* ================================================================================================= the shaders */
const VS = `
varying vec3 vW; varying vec3 vN; varying vec2 vUv;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/**
 * One fragment shader for both looks. The blockout's flat colour (uColor), and its texture where it has one (the deck's
 * planks), are kept as the thing's identity; the look decides the light, the palette, the lines and the air.
 *   vaporwave (uLook 0): dusk from the side, colours pulled toward violet and magenta, a neon grid on every surface in
 *     world metres, a cyan rim, fog into the pink horizon; the grid breathes with the bass.
 *   retro (uLook 1): warm light in three flat steps, colours pulled toward cream, teal and rust, inked edges where the
 *     surface turns (the derivative of the normal), a printed grain, fog into a pale sky.
 */
const FS = `
precision highp float;
varying vec3 vW; varying vec3 vN; varying vec2 vUv;
uniform vec3 uColor; uniform float uOpacity; uniform float uUnlit; uniform float uHasMap; uniform sampler2D uMap; uniform float uScreen;
uniform float uLook; uniform float uTime; uniform float uBass; uniform float uDark; uniform float uHi;
uniform vec3 uEye; uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gridLine(vec2 p, float w){ vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p); return 1.0 - min(min(g.x, g.y) / w, 1.0); }
void main(){
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  // the loader gives colours in linear light; the looks are painted in the screen's (sRGB), so back to it first
  vec3 base = uColor;
  if (uHasMap > 0.5) base *= texture2D(uMap, vUv).rgb * 1.15;
  base = pow(max(base, vec3(0.0)), vec3(1.0 / 2.2));
  vec3 v = normalize(uEye - vW);
  float lum = dot(base, vec3(0.299, 0.587, 0.114));
  vec3 col;
  if (uLook < 0.5) {
    vec3 L = normalize(vec3(-0.55, 0.45, 0.7));
    float d = max(dot(n, L), 0.0);
    vec3 shadow = vec3(0.10, 0.05, 0.22), lit = vec3(1.0, 0.62, 0.86);
    vec3 tone = mix(base, vec3(0.55, 0.32, 0.78) * (0.4 + lum), 0.55);
    col = tone * mix(shadow * 3.0, lit, d * 0.85 + 0.15);
    vec3 wp = vW * 2.0;
    float g = abs(n.y) > 0.6 ? gridLine(wp.xz, 1.2) : (abs(n.x) > abs(n.z) ? gridLine(wp.zy, 1.2) : gridLine(wp.xy, 1.2));
    vec3 neon = mix(vec3(0.2, 0.95, 1.0), vec3(1.0, 0.3, 0.85), step(0.6, abs(n.y)));
    col += neon * g * (0.18 + 0.45 * uBass) * (1.0 - 0.5 * uDark);
    float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    col += vec3(0.3, 0.9, 1.0) * rim * 0.35;
    col *= mix(1.0, 0.55, uDark);
  } else {
    vec3 L = normalize(vec3(0.5, 0.8, 0.35));
    float d = max(dot(n, L), 0.0);
    float steps = d > 0.66 ? 1.0 : d > 0.25 ? 0.72 : 0.48;
    vec3 cream = vec3(0.96, 0.89, 0.74), teal = vec3(0.16, 0.48, 0.5), rust = vec3(0.78, 0.33, 0.18);
    vec3 pal = lum > 0.62 ? cream : (base.r > base.b + 0.08 ? mix(rust, cream, lum) : mix(teal, cream, lum * 0.8));
    col = mix(base, pal, 0.5) * steps;
    float edge = length(fwidth(n)) * 2.2;
    col *= 1.0 - smoothstep(0.35, 0.9, edge) * 0.75;
    col += (hash(floor(gl_FragCoord.xy / 2.0)) - 0.5) * 0.045;
    col *= mix(1.0, 0.6, uDark);
  }
  if (uUnlit > 0.5) col = mix(col, base * 1.25 + vec3(0.15), 0.75);
  // a live screen (the laptop, the board) gives its own light: drawn as painted, dimmed a little at night
  if (uScreen > 0.5) col = base / 1.07 * mix(1.0, 0.8, uDark);
  col += vec3(1.0, 0.85, 0.4) * uHi * (0.22 + 0.08 * sin(uTime * 5.0));
  float fz = smoothstep(uFogNear, uFogFar, length(uEye - vW));
  col = mix(col, uFog, fz);
  gl_FragColor = vec4(col, uOpacity);
}`;

const SKY_FS = `
precision highp float;
varying vec3 vW; uniform float uLook; uniform float uDark; uniform vec3 uEye; uniform float uTime;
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
  gl_FragColor = vec4(col, 1.0);
}`;

const WATER_FS = `
precision highp float;
varying vec3 vW; uniform float uLook; uniform float uDark; uniform float uTime; uniform float uBass; uniform vec3 uEye;
uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar;
float gridLine(vec2 p, float w){ vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p); return 1.0 - min(min(g.x, g.y) / w, 1.0); }
void main(){
  vec2 p = vW.xz;
  vec3 col;
  if (uLook < 0.5) {
    col = vec3(0.10, 0.03, 0.22);
    float g = gridLine(p * 0.5 + vec2(0.0, uTime * 0.08), 1.0);
    col += vec3(0.2, 0.9, 1.0) * g * (0.5 + 0.6 * uBass);
  } else {
    col = vec3(0.24, 0.46, 0.5);
    float rip = sin(p.x * 3.0 + uTime * 0.7) * sin(p.y * 2.3 - uTime * 0.5);
    col += vec3(0.96, 0.9, 0.75) * smoothstep(0.92, 1.0, rip) * 0.35;
  }
  col *= mix(1.0, 0.45, uDark);
  float fz = smoothstep(uFogNear, uFogFar, length(uEye - vW));
  gl_FragColor = vec4(mix(col, uFog, fz), 1.0);
}`;

const FOG = { vaporwave: [0.62, 0.3, 0.62], retro: [0.86, 0.82, 0.7] };

/* ================================================================================================= the walk */
/**
 * @param {object} o
 * @param {HTMLElement} o.root        the painted boat's root; the walk's canvas goes in it, over the painting
 * @param {object} o.stops            world.js STOPS
 * @param {() => object} o.host       what the boat tells the walk each frame: { look, bass, dark, reduced }
 * @param {(stop: string, view: object) => void} o.onSettle   settled onto a stop: the painting takes over
 * @param {(thing: string) => void} o.onUse                    a thing clicked while walking
 * @param {(thing: string|null, x: number, y: number) => void} o.onHover
 * @param {() => void} [o.onStep]   a step taken: the boat puts down an open page
 * @param {() => void} [o.onEscape] Esc with a page open: the boat puts it down (without a page, Esc settles)
 * @param {{ screen?: (c: HTMLCanvasElement) => void, board?: (c: HTMLCanvasElement) => void }} [o.live]
 *   the boat's own painters (paint.js) for the laptop's screen and the departures board, drawn onto the blockout's
 *   two textured faces while walking
 */
export async function createWalk({ root, stops, host, onSettle, onUse, onHover, onStep, onEscape, live = {} }) {
  const THREE = await import('../../vendor/three/three.module.min.js');
  const { GLTFLoader } = await import('../../vendor/three/GLTFLoader.js');
  const { mergeGeometries } = await import('../../vendor/three/BufferGeometryUtils.js');

  const cv = document.createElement('canvas');
  cv.className = 'b2-walk';
  cv.hidden = true;
  cv.setAttribute('aria-label', 'The boat, walking: W A S D to walk, drag to look, click a thing to use it');
  root.querySelector('.b2-gl').after(cv);
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(1, globalThis.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 400);
  camera.rotation.order = 'YXZ';

  /* ---- the model */
  const gltf = await new GLTFLoader().loadAsync(new URL('../../assets/boat3/boat.glb', import.meta.url).href);
  const model = gltf.scene;
  const drop = [];
  model.traverse((o) => { if (o.isLight || o.isCamera) drop.push(o); });
  drop.forEach((o) => o.parent?.remove(o));
  model.updateMatrixWorld(true);

  const shared = {
    uLook: { value: 0 }, uTime: { value: 0 }, uBass: { value: 0 }, uDark: { value: 0 }, uEye: { value: new THREE.Vector3() },
    uFog: { value: new THREE.Color() }, uFogNear: { value: 12 }, uFogFar: { value: 90 },
  };
  const matOf = (src, hi = false) => {
    const c = src?.color || new THREE.Color(0.6, 0.6, 0.6);
    const unlit = Boolean(src?.userData?.gltfExtensions?.KHR_materials_unlit) || src?.type === 'MeshBasicMaterial';
    const m = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS,
      uniforms: { ...shared, uColor: { value: c.clone() }, uOpacity: { value: src?.opacity ?? 1 }, uUnlit: { value: unlit ? 1 : 0 },
        uHasMap: { value: src?.map ? 1 : 0 }, uMap: { value: src?.map || null }, uHi: { value: 0 }, uScreen: { value: 0 } },
      transparent: (src?.opacity ?? 1) < 0.99, side: THREE.DoubleSide, depthWrite: (src?.opacity ?? 1) >= 0.99,
    });
    m.userData.hi = hi;
    return m;
  };

  // Each thing keeps its meshes, with materials of its own (they light up under the pointer); everything else is
  // merged by material into a few draws. The originals are kept, out of the scene, to walk against.
  const thingMeshes = new Map(); // mesh → thing id
  const solids = [];
  const floors = [];
  const byMat = new Map();
  const thingRoots = [];
  model.traverse((o) => { const t = thingOfName(o.name); if (t) thingRoots.push([o, t]); });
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
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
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
    const m = matOf(mesh.material, true);
    if (!hiMats.has(t)) hiMats.set(t, []);
    hiMats.get(t).push(m);
    const copy = new THREE.Mesh(mesh.geometry, m);
    copy.matrixAutoUpdate = false;
    copy.matrix.copy(mesh.matrixWorld);
    copy.userData.thing = t;
    world.add(copy);
  }
  scene.add(world);

  // The live faces: the blockout's laptop and board carry a picture of a screen (their only textures besides the deck
  // and the chart); the boat's painters draw on a canvas of the same proportions in its place, so the UVs fit.
  const lives = [];
  for (const [kind, thingId, w, h] of [['screen', 'laptop', 512, 302], ['board', 'board', 640, 415]]) {
    if (typeof live[kind] !== 'function') continue;
    const m = (hiMats.get(thingId) || []).find((x) => x.uniforms.uHasMap.value > 0);
    if (!m) continue;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const tex = new THREE.CanvasTexture(c);
    // (the blockout's screen faces take a canvas the right way up flipped as WebGL flips by default — seen upside
    // down with the loader's own setting, 2026-12-07)
    tex.flipY = true;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    m.uniforms.uMap.value = tex;
    m.uniforms.uScreen.value = 1;
    lives.push({ kind, c, tex, every: kind === 'screen' ? 80 : 400, last: 0, frames: 0 });
  }

  // the sky, and the lake where the blockout has none
  const skyMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: SKY_FS, uniforms: shared, side: THREE.BackSide, depthWrite: false });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), skyMat);
  skyMesh.renderOrder = -1;
  scene.add(skyMesh);
  const hull = new THREE.Box3().setFromObject(model);
  const waterY = floors.length ? Math.min(...floors.map((f) => new THREE.Box3().setFromObject(f).min.y)) - 0.6 : -0.6;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: WATER_FS, uniforms: shared }));
  water.position.y = waterY;
  scene.add(water);

  /* ---- where you are */
  const pos = new THREE.Vector3();
  const view = { yaw: 0, pitch: 0, fov: 62 };
  let eyeH = 1.55;
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  function floorAt(x, z, fromY) {
    ray.set(new THREE.Vector3(x, fromY + 0.6, z), down);
    ray.far = 3;
    const hit = ray.intersectObjects(floors, false)[0];
    return hit ? hit.point.y : null;
  }
  const blocked = (from, dx, dz) => {
    const len = Math.hypot(dx, dz);
    if (!len) return false;
    const dir = new THREE.Vector3(dx / len, 0, dz / len);
    for (const h of [0.45, 1.1]) {
      ray.set(new THREE.Vector3(from.x, from.y - eyeH + h, from.z), dir);
      ray.far = len + RADIUS;
      if (ray.intersectObjects(solids, false).length) return true;
    }
    return false;
  };

  /* ---- the input */
  const keys = new Set();
  let still = 0, settling = null, active = false, drag = null, hovered = null;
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
      if (e.key === 'Escape') { e.preventDefault(); if (host().panelOpen) onEscape?.(); else settleNearest(); }
    } else {
      keys.delete(e.code);
      if (e.key === 'Shift') keys.delete('Shift');
    }
  };
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKey);
  addEventListener('blur', () => keys.clear());
  const pick = (e) => {
    const r = cv.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(p, camera);
    ray.far = 6;
    const hit = ray.intersectObjects(world.children, false)[0];
    return hit?.object?.userData?.thing || null;
  };
  cv.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, moved: false }; cv.setPointerCapture?.(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 5) drag.moved = true;
      if (drag.moved) {
        const vf = view.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * cv.clientWidth / Math.max(1, cv.clientHeight));
        view.yaw = drag.yaw + dx / cv.clientWidth * hf;
        view.pitch = Math.max(-1.2, Math.min(1.1, drag.pitch + dy / cv.clientHeight * vf));
        settling = null;
      }
      return;
    }
    const t = pick(e);
    if (t !== hovered) setHover(t);
    const r = cv.getBoundingClientRect();
    onHover?.(t, e.clientX - r.left, e.clientY - r.top);
  });
  cv.addEventListener('pointerup', (e) => {
    const was = drag;
    drag = null;
    if (!was || was.moved) return;
    const t = pick(e);
    if (t) onUse?.(t);
  });
  cv.addEventListener('pointerleave', () => { if (!drag) { setHover(null); onHover?.(null, 0, 0); } });
  function setHover(t) {
    if (hovered) hiMats.get(hovered)?.forEach((m) => { m.uniforms.uHi.value = 0; });
    hovered = t;
    if (t) hiMats.get(t)?.forEach((m) => { m.uniforms.uHi.value = 1; });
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
    shared.uLook.value = h.look === 'retro' ? 1 : 0;
    shared.uTime.value += h.reduced ? 0 : dt;
    shared.uBass.value = h.bass || 0;
    shared.uDark.value = h.dark || 0;
    shared.uFog.value.setRGB(...FOG[h.look === 'retro' ? 'retro' : 'vaporwave']).multiplyScalar(1 - 0.8 * (h.dark || 0));
    // turning with the arrows
    if (keys.has('ArrowLeft')) view.yaw += 1.6 * dt;
    if (keys.has('ArrowRight')) view.yaw -= 1.6 * dt;
    const [dx, dz] = stepOf(keys, view.yaw, dt, keys.has('Shift'));
    if (settling) {
      const k = Math.min(1, (now - settling.t0) / settling.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      pos.lerpVectors(settling.from, settling.to, e);
      if (k >= 1) {
        const id = settling.id;
        settling = null;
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
    } else if (keys.has('ArrowLeft') || keys.has('ArrowRight')) {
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
      keys.clear(); still = 0; settling = null;
      cv.hidden = false;
      size();
      active = true;
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(frame);
    },
    /** A key the boat saw first (the one that started the walk) counts as held. */
    press(code) { if (WALK_KEYS.has(code)) keys.add(code); },
    /** Back to the painting: stop drawing. */
    end() { active = false; keys.clear(); setHover(null); cv.hidden = true; },
    settleNearest,
    get active() { return active; },
    get position() { return [pos.x, pos.y, pos.z]; },
    get view() { return { ...view }; },
    get canvas() { return cv; },
    get draws() { return renderer.info.render.calls; },
    get things() { return [...hiMats.keys()]; },
    get bounds() { return [hull.min.toArray(), hull.max.toArray()]; },
    /** How many times each live face has been drawn. */
    get live() { return Object.fromEntries(lives.map((l) => [l.kind, l.frames])); },
    /**
     * Where thing `id` can be clicked now, in the page's pixels: its middle projected, then the nearest point around
     * it that a click there would pick (picking as the pointer does). null when it is out of sight.
     */
    spotOf(id) {
      const meshes = world.children.filter((o) => o.userData.thing === id);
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
    get floors() { return floors.length; },
    get solids() { return solids.length; },
  };
}
