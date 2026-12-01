/**
 * The few WebGL pieces the painted boat needs (docs/DECISIONS.md 2026-11-30): vectors, 4×4 matrices, a program, a
 * texture, and box/quad geometry. No library, as pond.js: the site has no build step and two runtime dependencies.
 */

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};

/** Column-major 4×4, as WebGL reads them. */
export const m4 = {
  ident: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  },
  persp(fovY, aspect, near, far) {
    const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  },
  /** The view matrix of an eye at `e` with right r, up u, forward f (unit, orthogonal). */
  view(e, r, u, f) {
    return [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -v3.dot(r, e), -v3.dot(u, e), v3.dot(f, e), 1];
  },
  trans: (t) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1],
  scale: (s) => [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1],
  /** A rotation by `a` radians about the unit axis `k`. */
  rot(k, a) {
    const [x, y, z] = k, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
      t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1];
  },
  /** The same rotation about an axis through `p`. */
  rotAt(p, k, a) { return m4.mul(m4.trans(p), m4.mul(m4.rot(k, a), m4.trans([-p[0], -p[1], -p[2]]))); },
  apply(m, p) {
    const x = p[0], y = p[1], z = p[2], w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
  },
};

export function program(gl, vs, fs) {
  const { p, vsh, fsh } = startProgram(gl, vs, fs);
  return finishProgram(gl, p, vsh, fsh);
}

/**
 * The same program, compiled without stopping the page (2026-12-01). Asking for a shader's status makes the page wait
 * for the GPU's compiler, and the boat's two programs took 2.1 s of a 5 s freeze on Iris Xe (D3D11 compiles slowly).
 * With KHR_parallel_shader_compile the compiler works on its own while the frames go on; we only look once it says
 * it is done. Without the extension it resolves on the next frame, compiled the old way.
 */
export function programAsync(gl, vs, fs) {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  const { p, vsh, fsh } = startProgram(gl, vs, fs);
  return new Promise((res, rej) => {
    const check = () => {
      if (ext && !gl.isContextLost() && !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) { setTimeout(check, 30); return; }
      try { res(finishProgram(gl, p, vsh, fsh)); } catch (e) { rej(e); }
    };
    setTimeout(check, 0);
  });
}

function startProgram(gl, vs, fs) {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram();
  const vsh = sh(gl.VERTEX_SHADER, vs), fsh = sh(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, vsh);
  gl.attachShader(p, fsh);
  gl.linkProgram(p);
  return { p, vsh, fsh };
}

function finishProgram(gl, p, vsh, fsh) {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    for (const s of [vsh, fsh]) if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    throw new Error(gl.getProgramInfoLog(p) || 'link');
  }
  const u = {}, a = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, name);
  }
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i < n; i++) {
    const name = gl.getActiveAttrib(p, i).name;
    a[name] = gl.getAttribLocation(p, name);
  }
  return { p, u, a };
}

/** A texture from an image or a canvas. No mipmaps: the panoramas are only ever magnified, and a mip chain would draw
 *  a seam where the equirectangular u wraps. */
export function texture(gl, src, { wrapS = 'clamp' } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

export function upload(gl, t, src) {
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
}

/**
 * A picture fetched and decoded off the page's thread (2026-12-01). texImage2D of a fresh <img> decodes the JPEG right
 * there, on the page: the boat's paintings took 1.2 s of its start that way. An ImageBitmap arrives decoded; so does an
 * <img> whose decode() has resolved, the way left for a browser without createImageBitmap.
 */
export async function loadBitmap(url) {
  if (globalThis.createImageBitmap) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`image ${url}: ${r.status}`);
    const blob = await r.blob();
    try { return await createImageBitmap(blob); } catch { /* an older createImageBitmap: the <img> below */ }
  }
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

/**
 * Geometry as plain arrays: positions (world metres), normals, and a 0–1 uv per face. A box is its 6 faces; a quad
 * is centre c, unit right r and up u, half sizes hw, hh (its uv 0,0 top-left, as a canvas).
 */
export function boxGeo(b) {
  const [x0, y0, z0, x1, y1, z1] = b;
  const F = [
    [[x1, y1, z1], [x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [0, 0, 1]],
    [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [0, 0, -1]],
    [[x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [1, 0, 0]],
    [[x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [-1, 0, 0]],
    [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]],
  ];
  const pos = [], nrm = [], uv = [], idx = [];
  F.forEach(([a, b2, c, d, n], i) => {
    // corners in the order top-right, top-left, bottom-left, bottom-right seen from outside → uv 1,0 0,0 0,1 1,1
    pos.push(...a, ...b2, ...c, ...d);
    for (let k = 0; k < 4; k++) nrm.push(...n);
    uv.push(1, 0, 0, 0, 0, 1, 1, 1);
    const o = i * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  return { pos, nrm, uv, idx };
}

export function quadGeo(c, r, u, hw, hh) {
  const p = (sx, sy) => [c[0] + r[0] * hw * sx + u[0] * hh * sy, c[1] + r[1] * hw * sx + u[1] * hh * sy, c[2] + r[2] * hw * sx + u[2] * hh * sy];
  const n = v3.norm(v3.cross(r, u));
  return { pos: [...p(-1, 1), ...p(1, 1), ...p(1, -1), ...p(-1, -1)], nrm: [...n, ...n, ...n, ...n], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
}

/** A quad from four corners (top-left, top-right, bottom-right, bottom-left). */
export function cornersGeo(q) {
  const n = v3.norm(v3.cross(v3.sub(q[1], q[0]), v3.sub(q[3], q[0])));
  return { pos: [...q[0], ...q[1], ...q[2], ...q[3]], nrm: [...n, ...n, ...n, ...n], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
}

export function merge(list) {
  const out = { pos: [], nrm: [], uv: [], idx: [] };
  for (const g of list) {
    const o = out.pos.length / 3;
    out.pos.push(...g.pos); out.nrm.push(...g.nrm); out.uv.push(...g.uv); out.idx.push(...g.idx.map((i) => i + o));
  }
  return out;
}

export function mesh(gl, g) {
  const buf = (data, T = Float32Array, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, new T(data), gl.STATIC_DRAW); return b; };
  return { pos: buf(g.pos), nrm: buf(g.nrm), uv: buf(g.uv), idx: buf(g.idx, Uint16Array, gl.ELEMENT_ARRAY_BUFFER), n: g.idx.length };
}

/** Where a ray from `o` along unit `d` enters the box, or Infinity. */
export function hitBox(o, d, b) {
  let t0 = -Infinity, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const inv = 1 / (d[i] || 1e-9);
    let ta = (b[i] - o[i]) * inv, tb = (b[i + 3] - o[i]) * inv;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
  }
  return t1 >= t0 && t1 > 0 ? Math.max(t0, 0) : Infinity;
}

/** Where a ray meets a plane through p with normal n, or null. */
export function hitPlane(o, d, p, n) {
  const den = v3.dot(d, n);
  if (Math.abs(den) < 1e-6) return null;
  const t = v3.dot(v3.sub(p, o), n) / den;
  return t > 0 ? v3.add(o, v3.scale(d, t)) : null;
}
