import * as THREE from './three.js';

// ---------------------------------------------------------------- random
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export class RNG {
  constructor(seed = 1) { this.f = mulberry32(seed); }
  next() { return this.f(); }
  range(a, b) { return a + (b - a) * this.f(); }
  int(a, b) { return Math.floor(a + (b - a + 1) * this.f()); }
  pick(arr) { return arr[Math.floor(this.f() * arr.length) % arr.length]; }
  chance(p) { return this.f() < p; }
  sign() { return this.f() < 0.5 ? -1 : 1; }
  gauss() { let u = 0, v = 0; while (u === 0) u = this.f(); v = this.f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2831853 * v); }
}

// ---------------------------------------------------------------- math
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
export const fract = (x) => x - Math.floor(x);
export const TAU = Math.PI * 2;

// sRGB hex -> linear rgb array (three's ColorManagement converts on setHex)
const _c = new THREE.Color();
export function lin(hex, mul = 1) { _c.setHex(hex); return [_c.r * mul, _c.g * mul, _c.b * mul]; }
export function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
export function mulc(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
export function jitter(c, rng, amt = 0.08) { const k = 1 + (rng.next() * 2 - 1) * amt; return [c[0] * k * (1 + (rng.next() - 0.5) * amt * 0.5), c[1] * k, c[2] * k * (1 + (rng.next() - 0.5) * amt * 0.5)]; }

// ---------------------------------------------------------------- noise (2D simplex, seeded)
export function makeNoise2D(seed = 1) {
  const rng = mulberry32(seed);
  const p = new Uint8Array(256); for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512), pm12 = new Uint8Array(512);
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; pm12[i] = perm[i] % 12; }
  const g = [1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0, -1];
  const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
  return function (xin, yin) {
    let n0 = 0, n1 = 0, n2 = 0;
    const s = (xin + yin) * F2; const i = Math.floor(xin + s), j = Math.floor(yin + s);
    const t = (i + j) * G2; const x0 = xin - (i - t), y0 = yin - (j - t);
    let i1, j1; if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) { const gi = pm12[ii + perm[jj]] * 2; t0 *= t0; n0 = t0 * t0 * (g[gi] * x0 + g[gi + 1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) { const gi = pm12[ii + i1 + perm[jj + j1]] * 2; t1 *= t1; n1 = t1 * t1 * (g[gi] * x1 + g[gi + 1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) { const gi = pm12[ii + 1 + perm[jj + 1]] * 2; t2 *= t2; n2 = t2 * t2 * (g[gi] * x2 + g[gi + 1] * y2); }
    return 70 * (n0 + n1 + n2);
  };
}
export function fbm(noise, x, y, oct = 4, lac = 2, gain = 0.5) {
  let a = 1, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f); n += a; a *= gain; f *= lac; }
  return s / n;
}

// Tileable value noise (period in lattice cells) for textures
export function makeTileNoise(seed = 1) {
  const rng = mulberry32(seed);
  const tab = new Float32Array(4096); for (let i = 0; i < 4096; i++) tab[i] = rng();
  const hash = (x, y) => tab[((x * 73856093) ^ (y * 19349663)) & 4095];
  return function (x, y, period) {
    const xi = Math.floor(x), yi = Math.floor(y); const xf = x - xi, yf = y - yi;
    const p = period;
    const x0 = ((xi % p) + p) % p, y0 = ((yi % p) + p) % p, x1 = (x0 + 1) % p, y1 = (y0 + 1) % p;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(x0, y0), b = hash(x1, y0), c = hash(x0, y1), d = hash(x1, y1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
}
export function tileFbm(tn, x, y, period, oct = 4) {
  let a = 1, s = 0, n = 0, f = 1;
  for (let i = 0; i < oct; i++) { s += a * tn(x * f, y * f, period * f); n += a; a *= 0.5; f *= 2; }
  return s / n;
}

// ---------------------------------------------------------------- polylines
// Catmull-Rom smoothing of points [x,z,...extras]
export function smoothPath(pts, seg = 6) {
  const out = [];
  const n = pts.length;
  const dim = pts[0].length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < seg; s++) {
      const t = s / seg, t2 = t * t, t3 = t2 * t;
      const o = [];
      for (let d = 0; d < dim; d++) {
        if (d < 2) o.push(0.5 * ((2 * p1[d]) + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3));
        else o.push(p1[d] + (p2[d] - p1[d]) * t);
      }
      out.push(o);
    }
  }
  out.push(pts[n - 1].slice());
  return out;
}

export class Polyline {
  constructor(pts) {
    this.p = pts; this.n = pts.length;
    this.cum = new Float32Array(this.n);
    for (let i = 1; i < this.n; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    this.length = this.cum[this.n - 1];
  }
  at(d, out = {}) {
    d = clamp(d, 0, this.length);
    let lo = 0, hi = this.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= d) lo = m; else hi = m; }
    const a = this.p[lo], b = this.p[hi]; const L = this.cum[hi] - this.cum[lo] || 1e-6;
    const t = (d - this.cum[lo]) / L;
    out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t;
    out.dx = (b[0] - a[0]) / L; out.dz = (b[1] - a[1]) / L;
    out.i = lo; out.t = t;
    if (a.length > 2) out.w = a[2] + (b[2] - a[2]) * t;
    return out;
  }
  nearest(x, z) {
    let best = 1e9, bs = 0, side = 1, bw = 0;
    for (let i = 0; i < this.n - 1; i++) {
      const a = this.p[i], b = this.p[i + 1];
      const vx = b[0] - a[0], vz = b[1] - a[1]; const L2 = vx * vx + vz * vz || 1e-9;
      let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2; t = clamp(t, 0, 1);
      const px = a[0] + vx * t, pz = a[1] + vz * t; const d = Math.hypot(x - px, z - pz);
      if (d < best) { best = d; bs = this.cum[i] + t * Math.sqrt(L2); side = (vx * (z - a[1]) - vz * (x - a[0])) > 0 ? 1 : -1; bw = a.length > 2 ? a[2] + (b[2] - a[2]) * t : 0; }
    }
    return { d: best, s: bs, side, w: bw };
  }
}

// Signed "excess distance" field: for each cell, min over segments of (dist - halfWidth). <0 means inside the band.
export class BandField {
  constructor(x0, z0, x1, z1, res) {
    this.x0 = x0; this.z0 = z0; this.res = res;
    this.nx = Math.ceil((x1 - x0) / res) + 1; this.nz = Math.ceil((z1 - z0) / res) + 1;
    this.d = new Float32Array(this.nx * this.nz).fill(1e4);
  }
  // pts: [x,z,width]
  addPath(pts, maxReach = 40) {
    const { x0, z0, res, nx, nz, d } = this;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const hw0 = a[2] * 0.5, hw1 = b[2] * 0.5;
      const reach = Math.max(hw0, hw1) + maxReach;
      const ix0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach - x0) / res)), ix1 = Math.min(nx - 1, Math.ceil((Math.max(a[0], b[0]) + reach - x0) / res));
      const iz0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach - z0) / res)), iz1 = Math.min(nz - 1, Math.ceil((Math.max(a[1], b[1]) + reach - z0) / res));
      const vx = b[0] - a[0], vz = b[1] - a[1]; const L2 = vx * vx + vz * vz || 1e-9;
      for (let iz = iz0; iz <= iz1; iz++) {
        const z = z0 + iz * res;
        for (let ix = ix0; ix <= ix1; ix++) {
          const x = x0 + ix * res;
          let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = a[0] + vx * t, pz = a[1] + vz * t;
          const e = Math.hypot(x - px, z - pz) - (hw0 + (hw1 - hw0) * t);
          const k = iz * nx + ix; if (e < d[k]) d[k] = e;
        }
      }
    }
  }
  // circle / rect stamps
  addDisc(cx, cz, r) {
    const { x0, z0, res, nx, nz, d } = this; const reach = r + 30;
    const ix0 = Math.max(0, Math.floor((cx - reach - x0) / res)), ix1 = Math.min(nx - 1, Math.ceil((cx + reach - x0) / res));
    const iz0 = Math.max(0, Math.floor((cz - reach - z0) / res)), iz1 = Math.min(nz - 1, Math.ceil((cz + reach - z0) / res));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const e = Math.hypot(x0 + ix * res - cx, z0 + iz * res - cz) - r; const k = iz * nx + ix; if (e < d[k]) d[k] = e;
    }
  }
  sample(x, z) {
    const fx = (x - this.x0) / this.res, fz = (z - this.z0) / this.res;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < 0 || iz < 0 || ix >= this.nx - 1 || iz >= this.nz - 1) return 1e4;
    const tx = fx - ix, tz = fz - iz, k = iz * this.nx + ix, d = this.d;
    return (d[k] * (1 - tx) + d[k + 1] * tx) * (1 - tz) + (d[k + this.nx] * (1 - tx) + d[k + this.nx + 1] * tx) * tz;
  }
}

// ---------------------------------------------------------------- mesh builder
// Indexed geometry accumulator with an optional affine transform and extra float attributes.
export class MeshBuilder {
  constructor(extras = null, cap = 2048) {
    this.cap = cap; this.icap = cap * 2;
    this.pos = new Float32Array(cap * 3); this.nor = new Float32Array(cap * 3);
    this.uvs = new Float32Array(cap * 2); this.col = new Float32Array(cap * 3);
    this.idx = new Uint32Array(this.icap);
    this.nv = 0; this.ni = 0; this.m = null; this.stack = [];
    this.uvScale = 0.5; // texture repeats per meter
    this.extras = extras; this.ex = {}; this.cur = {};
    if (extras) for (const k in extras) { this.ex[k] = new Float32Array(cap * extras[k]); this.cur[k] = extras[k] === 1 ? 0 : new Array(extras[k]).fill(0); }
  }
  _grow(nv, ni) {
    if (this.nv + nv > this.cap) {
      let c = this.cap; while (this.nv + nv > c) c *= 2;
      const g = (a, s) => { const n = new Float32Array(c * s); n.set(a); return n; };
      this.pos = g(this.pos, 3); this.nor = g(this.nor, 3); this.uvs = g(this.uvs, 2); this.col = g(this.col, 3);
      if (this.extras) for (const k in this.extras) this.ex[k] = g(this.ex[k], this.extras[k]);
      this.cap = c;
    }
    if (this.ni + ni > this.icap) {
      let c = this.icap; while (this.ni + ni > c) c *= 2;
      const n = new Uint32Array(c); n.set(this.idx); this.idx = n; this.icap = c;
    }
  }
  push(m4) { this.stack.push(this.m); if (this.m) { const r = new THREE.Matrix4().fromArray(this.m).multiply(m4); this.m = r.elements.slice(); } else this.m = m4.elements.slice(); }
  pop() { this.m = this.stack.pop() || null; }
  // translate + rotate about Y
  pushTR(x, y, z, ry = 0, s = 1) { const m = new THREE.Matrix4().makeRotationY(ry); if (s !== 1) m.scale(new THREE.Vector3(s, s, s)); m.setPosition(x, y, z); this.push(m); }
  v(x, y, z, nx, ny, nz, u, w, c) {
    if (this.nv >= this.cap) this._grow(1, 0);
    const m = this.m, i3 = this.nv * 3;
    if (m) {
      const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14];
      let NX = m[0] * nx + m[4] * ny + m[8] * nz, NY = m[1] * nx + m[5] * ny + m[9] * nz, NZ = m[2] * nx + m[6] * ny + m[10] * nz;
      const l = Math.hypot(NX, NY, NZ) || 1; NX /= l; NY /= l; NZ /= l;
      this.pos[i3] = X; this.pos[i3 + 1] = Y; this.pos[i3 + 2] = Z; this.nor[i3] = NX; this.nor[i3 + 1] = NY; this.nor[i3 + 2] = NZ;
    } else {
      this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z; this.nor[i3] = nx; this.nor[i3 + 1] = ny; this.nor[i3 + 2] = nz;
    }
    this.uvs[this.nv * 2] = u; this.uvs[this.nv * 2 + 1] = w;
    this.col[i3] = c[0]; this.col[i3 + 1] = c[1]; this.col[i3 + 2] = c[2];
    if (this.extras) for (const k in this.extras) { const s = this.extras[k]; if (s === 1) this.ex[k][this.nv] = this.cur[k]; else for (let q = 0; q < s; q++) this.ex[k][this.nv * s + q] = this.cur[k][q]; }
    return this.nv++;
  }
  t(a, b, c) { if (this.ni + 3 > this.icap) this._grow(0, 3); this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c; }
  q(a, b, c, d) { this.t(a, b, c); this.t(a, c, d); }

  // planar quad p0..p3 counter-clockwise seen from the front
  quad(p0, p1, p2, p3, c, uv = null, c2 = null) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    let u0, v0, u1, v1;
    if (uv) { [u0, v0, u1, v1] = uv; } else { const s = this.uvScale; u0 = 0; v0 = 0; u1 = Math.hypot(ux, uy, uz) * s; v1 = Math.hypot(vx, vy, vz) * s; }
    const cb = c2 || c;
    const a = this.v(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, cb), b = this.v(p1[0], p1[1], p1[2], nx, ny, nz, u1, v0, cb);
    const cc = this.v(p2[0], p2[1], p2[2], nx, ny, nz, u1, v1, c), d = this.v(p3[0], p3[1], p3[2], nx, ny, nz, u0, v1, c);
    this.q(a, b, cc, d);
  }
  tri(p0, p1, p2, c, uv = null) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const s = this.uvScale;
    const uvs = uv || [0, 0, Math.hypot(ux, uy, uz) * s, 0, 0, Math.hypot(vx, vy, vz) * s];
    const a = this.v(p0[0], p0[1], p0[2], nx, ny, nz, uvs[0], uvs[1], c), b = this.v(p1[0], p1[1], p1[2], nx, ny, nz, uvs[2], uvs[3], c), d = this.v(p2[0], p2[1], p2[2], nx, ny, nz, uvs[4], uvs[5], c);
    this.t(a, b, d);
  }
  // axis-aligned box: x,z center, y bottom. skip: string of faces to omit ('b' bottom, 't' top, 'n','s','e','w')
  box(x, y, z, sx, sy, sz, c, skip = '', ctop = null) {
    const x0 = x - sx / 2, x1 = x + sx / 2, y0 = y, y1 = y + sy, z0 = z - sz / 2, z1 = z + sz / 2;
    const s = this.uvScale; const ct = ctop || c;
    if (!skip.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], ct, [x0 * s, z1 * s, x1 * s, z0 * s]);
    if (!skip.includes('b')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], c);
    if (!skip.includes('s')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c, [x0 * s, y0 * s, x1 * s, y1 * s], c); // +z
    if (!skip.includes('n')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c, [-x1 * s, y0 * s, -x0 * s, y1 * s]); // -z
    if (!skip.includes('e')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], c, [-z1 * s, y0 * s, -z0 * s, y1 * s]); // +x
    if (!skip.includes('w')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], c, [z0 * s, y0 * s, z1 * s, y1 * s]); // -x
  }
  // rotated box (about Y through its center)
  boxR(x, y, z, sx, sy, sz, ry, c, skip = '') { this.pushTR(x, 0, z, ry); this.box(0, y, 0, sx, sy, sz, c, skip); this.pop(); }
  // box between two points (beam/log with square section)
  beam(a, b, w, h, c) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const L = Math.hypot(dx, dy, dz); if (L < 1e-5) return;
    const m = new THREE.Matrix4(); const dir = new THREE.Vector3(dx, dy, dz).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    m.compose(new THREE.Vector3(a[0], a[1], a[2]), q, new THREE.Vector3(1, 1, 1));
    this.push(m); this.box(0, -h / 2, L / 2, w, h, L, c); this.pop();
  }
  // tapered cylinder between points
  cyl(a, b, r0, r1, seg, c, caps = false, c1 = null, vScale = null) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const L = Math.hypot(dx, dy, dz); if (L < 1e-5) return;
    const ax = dx / L, ay = dy / L, az = dz / L;
    // perpendicular basis
    let px, py, pz; if (Math.abs(ay) < 0.9) { px = az; py = 0; pz = -ax; } else { px = 0; py = -az; pz = ay; }
    let l = Math.hypot(px, py, pz); px /= l; py /= l; pz /= l;
    const qx = ay * pz - az * py, qy = az * px - ax * pz, qz = ax * py - ay * px;
    const base = this.nv; const cb = c1 || c; const vs = vScale == null ? this.uvScale : vScale;
    const slope = (r0 - r1) / L;
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * TAU; const cs = Math.cos(th), sn = Math.sin(th);
      const nx = px * cs + qx * sn, ny = py * cs + qy * sn, nz = pz * cs + qz * sn;
      const nnx = nx + ax * slope, nny = ny + ay * slope, nnz = nz + az * slope; const nl = Math.hypot(nnx, nny, nnz);
      this.v(a[0] + nx * r0, a[1] + ny * r0, a[2] + nz * r0, nnx / nl, nny / nl, nnz / nl, i / seg, 0, c);
      this.v(b[0] + nx * r1, b[1] + ny * r1, b[2] + nz * r1, nnx / nl, nny / nl, nnz / nl, i / seg, L * vs, cb);
    }
    for (let i = 0; i < seg; i++) { const k = base + i * 2; this.q(k, k + 2, k + 3, k + 1); }
    if (caps) {
      const ct = this.v(b[0], b[1], b[2], ax, ay, az, 0.5, 0.5, cb); const s0 = this.nv;
      for (let i = 0; i <= seg; i++) { const th = (i / seg) * TAU; const cs = Math.cos(th), sn = Math.sin(th); this.v(b[0] + (px * cs + qx * sn) * r1, b[1] + (py * cs + qy * sn) * r1, b[2] + (pz * cs + qz * sn) * r1, ax, ay, az, 0.5 + cs * 0.5, 0.5 + sn * 0.5, cb); }
      for (let i = 0; i < seg; i++) this.t(ct, s0 + i, s0 + i + 1);
    }
  }
  // polyline tube with per-point radius (for branches): pts [[x,y,z,r]], returns nothing
  // uTile: meters of circumference per texture repeat (wraps an integer number of times); pts[i][4] = lobe amplitude (irregular trunk)
  tube(pts, seg, c, vScale = 0.5, c1 = null, uTile = 0, lobeSeed = 0) {
    const n = pts.length; const base = this.nv;
    const uRep = uTile > 0 ? Math.max(1, Math.round((2 * Math.PI * pts[0][3]) / uTile)) : 0;
    let px = 1, py = 0, pz = 0, vacc = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2]; const L = Math.hypot(ax, ay, az) || 1; ax /= L; ay /= L; az /= L;
      if (i === 0) { if (Math.abs(ay) < 0.9) { px = az; py = 0; pz = -ax; } else { px = 0; py = -az; pz = ay; } }
      // re-orthogonalize p against a
      const d = px * ax + py * ay + pz * az; px -= ax * d; py -= ay * d; pz -= az * d; const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
      const qx = ay * pz - az * py, qy = az * px - ax * pz, qz = ax * py - ay * px;
      if (i > 0) vacc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      const r = pts[i][3]; const cc = c1 ? mixc(c, c1, i / (n - 1)) : c;
      const lobe = pts[i][4] || 0;
      for (let k = 0; k <= seg; k++) {
        const th = (k / seg) * TAU; const cs = Math.cos(th), sn = Math.sin(th);
        const nx = px * cs + qx * sn, ny = py * cs + qy * sn, nz = pz * cs + qz * sn;
        const ph = lobeSeed + (pts[i][5] || 0);
        const rr = lobe ? r * (1 + lobe * (0.55 * Math.sin(3 * th + ph) + 0.3 * Math.sin(5 * th + ph * 1.7) + 0.15 * Math.sin(8 * th + ph * 2.3))) : r;
        this.v(pts[i][0] + nx * rr, pts[i][1] + ny * rr, pts[i][2] + nz * rr, nx, ny, nz, uRep ? (k / seg) * uRep : k / seg * Math.max(1, Math.round(r * 12)) * 0.5, vacc * vScale, cc);
      }
    }
    const R = seg + 1;
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) { const a = base + i * R + k; this.q(a, a + 1, a + R + 1, a + R); }
  }
  sphere(x, y, z, r, ws, hs, c, sy = 1, sx = 1, sz = 1) {
    const base = this.nv;
    for (let j = 0; j <= hs; j++) {
      const ph = (j / hs) * Math.PI; const cy = Math.cos(ph), syy = Math.sin(ph);
      for (let i = 0; i <= ws; i++) {
        const th = (i / ws) * TAU; const nx = Math.cos(th) * syy, nz = Math.sin(th) * syy, ny = cy;
        this.v(x + nx * r * sx, y + ny * r * sy, z + nz * r * sz, nx / sx, ny / sy, nz / sz, i / ws, j / hs, c);
      }
    }
    const R = ws + 1;
    for (let j = 0; j < hs; j++) for (let i = 0; i < ws; i++) { const a = base + j * R + i; this.q(a, a + R, a + R + 1, a + 1); }
  }
  // lathe around Y: prof = [[r,y],...] bottom to top
  lathe(x, y, z, prof, seg, c, cTop = null) {
    const base = this.nv; const n = prof.length;
    for (let j = 0; j < n; j++) {
      const a = prof[Math.max(0, j - 1)], b = prof[Math.min(n - 1, j + 1)];
      const dr = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dr, dy) || 1; const nr = dy / l, ny = -dr / l;
      const cc = cTop ? mixc(c, cTop, j / (n - 1)) : c;
      for (let i = 0; i <= seg; i++) {
        const th = (i / seg) * TAU; const cs = Math.cos(th), sn = Math.sin(th);
        this.v(x + cs * prof[j][0], y + prof[j][1], z + sn * prof[j][0], cs * nr, ny, sn * nr, i / seg, prof[j][1] * this.uvScale, cc);
      }
    }
    const R = seg + 1;
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < seg; i++) { const a = base + j * R + i; this.q(a, a + R, a + R + 1, a + 1); }
  }
  // param grid: fn(i,j,out) fills out=[x,y,z,u,v]; normals by finite differences; flip reverses winding
  grid(nu, nv, fn, c, flip = false, colFn = null) {
    const P = new Float32Array((nu + 1) * (nv + 1) * 5); const o = [0, 0, 0, 0, 0];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { fn(i, j, o); P.set(o, (j * (nu + 1) + i) * 5); }
    const base = this.nv; const R = nu + 1;
    const g = (i, j, k) => P[(j * R + i) * 5 + k];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(nu, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nv, j + 1);
      const ux = g(i1, j, 0) - g(i0, j, 0), uy = g(i1, j, 1) - g(i0, j, 1), uz = g(i1, j, 2) - g(i0, j, 2);
      const vx = g(i, j1, 0) - g(i, j0, 0), vy = g(i, j1, 1) - g(i, j0, 1), vz = g(i, j1, 2) - g(i, j0, 2);
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
      if (flip) { nx = -nx; ny = -ny; nz = -nz; }
      const cc = colFn ? colFn(i, j) : c;
      this.v(g(i, j, 0), g(i, j, 1), g(i, j, 2), nx / l, ny / l, nz / l, g(i, j, 3), g(i, j, 4), cc);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * R + i;
      if (flip) this.q(a, a + R, a + R + 1, a + 1); else this.q(a, a + 1, a + R + 1, a + R);
    }
    return P;
  }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.nv * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, this.nv * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uvs.slice(0, this.nv * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, this.nv * 3), 3));
    if (this.extras) for (const k in this.extras) g.setAttribute(k, new THREE.BufferAttribute(this.ex[k].slice(0, this.nv * this.extras[k]), this.extras[k]));
    const idx = this.nv < 65535 ? new Uint16Array(this.idx.subarray(0, this.ni)) : this.idx.slice(0, this.ni);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
  get empty() { return this.ni === 0; }
}

// Oriented rectangle helpers (center, half sizes, angle) for placement/collision
export function rectCorners(cx, cz, hw, hd, ry) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const ax = c, az = -s, bx = s, bz = c; // local x axis -> (c, -s); local z axis -> (s, c) (three.js rotation about Y)
  return [
    [cx - ax * hw - bx * hd, cz - az * hw - bz * hd], [cx + ax * hw - bx * hd, cz + az * hw - bz * hd],
    [cx + ax * hw + bx * hd, cz + az * hw + bz * hd], [cx - ax * hw + bx * hd, cz - az * hw + bz * hd]];
}
export function rectsOverlap(A, B) {
  // SAT for two OBBs given as {x,z,hw,hd,ry}
  const axes = [];
  for (const R of [A, B]) { const c = Math.cos(R.ry), s = Math.sin(R.ry); axes.push([c, -s], [s, c]); }
  const ca = rectCorners(A.x, A.z, A.hw, A.hd, A.ry), cb = rectCorners(B.x, B.z, B.hw, B.hd, B.ry);
  for (const [ax, az] of axes) {
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const p of ca) { const d = p[0] * ax + p[1] * az; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const p of cb) { const d = p[0] * ax + p[1] * az; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
export const sleep0 = () => new Promise((r) => setTimeout(r, 0));
