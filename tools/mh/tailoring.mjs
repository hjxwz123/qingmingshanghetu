// Fit the garment to the final bind skeleton. This pass also works on the
// distributed pack, which contains the fitted heads, hands and shoes.
import { DataUtils, MathUtils } from '../../lib/three.module.js';
import { CharacterMeshBuilder } from '../../js/humans.js';
import { TEMPLATES, RB_TEMPLATES } from './templates.mjs';

const { lerp, clamp, smoothstep } = MathUtils;
const tau = Math.PI * 2,
  X = [1, 0, 0],
  Z = [0, 0, 1];
const ring = (c, rx, rz, extra) => ({ c, rx, rz, u: X, v: Z, ...extra });
const mid = (a, b, f) => a.map((v, i) => lerp(v, b[i], f));

function unpack(buf, L) {
  const view = (type, key, length) => new type(buf.buffer, buf.byteOffset + L[key], length);
  const pos = view(Uint16Array, 'p', L.n * 3);
  return {
    P: Float32Array.from(pos, DataUtils.fromHalfFloat),
    N: view(Int8Array, 'nr', L.n * 4),
    UV: view(Uint16Array, 'uv', L.n * 2),
    BI: view(Uint8Array, 'bi', L.n * 4),
    BW: view(Uint8Array, 'bw', L.n * 4),
    D: view(Int8Array, 'dr', L.n * 4),
    I: view(L.i32 ? Uint32Array : Uint16Array, 'i', L.ni)
  };
}

// Isolate the scalp shell from ties, hairpins and the old stacked crown pieces.
// UV seams in the packed mesh duplicate positions along the same surface.
function scalpBounds(m, spec, joints) {
  const mat = spec.head.startsWith('futou')
    ? 6
    : ['kerchief', 'douli', 'bunScarf'].includes(spec.head)
      ? 3
      : 4;
  const parents = new Map(),
    welded = new Map(),
    { P, I } = m;
  function root(i) {
    let p = i;
    while (parents.get(p) !== p) p = parents.get(p);
    while (i !== p) {
      const next = parents.get(i);
      parents.set(i, p);
      i = next;
    }
    return p;
  }
  for (let i = 0; i < P.length / 3; i++) {
    if (m.D[i * 4 + 3] !== mat || P[i * 3 + 1] < joints.head[1] - 0.04) continue;
    const key = P.subarray(i * 3, i * 3 + 3).join(',');
    parents.set(i, welded.get(key) ?? i);
    welded.set(key, i);
  }
  for (let i = 0; i < I.length; i += 3) {
    const [a, b, c] = I.subarray(i, i + 3);
    if (parents.has(a) && parents.has(b) && parents.has(c)) {
      parents.set(root(b), root(a));
      parents.set(root(c), root(a));
    }
  }
  const groups = new Map();
  for (const i of parents.keys()) {
    const id = root(i),
      g = groups.get(id) || [];
    g.push(i);
    groups.set(id, g);
  }
  const volume = (ids) =>
    [0, 1, 2].reduce((v, k) => {
      const values = ids.map((i) => P[3 * i + k]);
      return v * (Math.max(...values) - Math.min(...values));
    }, 1);
  // The detailed small bun can have more vertices than an entire scalp.
  // Its swept volume is always smaller than the skull's.
  let shell = null,
    largest = 0;
  for (const ids of groups.values()) {
    const v = volume(ids);
    if (v > largest) {
      shell = ids;
      largest = v;
    }
  }
  if (!shell) throw new Error('Scalp shell missing for ' + spec.head);
  const ys = shell.map((i) => P[3 * i + 1]),
    top = Math.max(...ys);
  const crown = shell.filter((i) => P[3 * i + 1] > top - 0.115 && P[3 * i + 1] < top - 0.016);
  const bounds = (k) => [
    Math.min(...crown.map((i) => P[3 * i + k])),
    Math.max(...crown.map((i) => P[3 * i + k]))
  ];
  const [x0, x1] = bounds(0),
    [z0, z1] = bounds(2);
  return { top, x: (x0 + x1) / 2, z: (z0 + z1) / 2, rx: (x1 - x0) / 2, rz: (z1 - z0) / 2 };
}

function headwear(B, spec, b, scalp, lod) {
  const { x, z, rx, rz, top } = scalp;
  const seg = [40, 20, 12][lod],
    w = () => [[b.head, 1]];
  const gauze = spec.head.startsWith('futou');
  const scarf = ['kerchief', 'bunScarf', 'douli'].includes(spec.head);
  const cloth = gauze || scarf,
    mat = gauze ? 6 : scarf ? 14 : 4;
  const h = rx / 0.084;
  // The front band sits above the brow. Its back follows the occiput;
  // successive courses fill out the rear crown of a folded cloth cap.
  function crown(t, inset = 0) {
    const phi = 1.44 * (1 - t);
    const front = (a) => Math.max(0, Math.sin(a));
    const r =
      (gauze ? Math.pow(Math.sin(phi), 0.62) : Math.sin(phi) + 0.05 * Math.sin(Math.PI * t)) * (1 + inset);
    return ring(
      [
        x,
        top -
          (cloth ? 0.094 : 0.089) * h +
          (0.092 + (gauze ? 0.024 : scarf ? 0.007 : 0.006)) * h * Math.cos(phi),
        z - (gauze ? 0.041 : 0.021) * h * t
      ],
      rx * r * (cloth ? 1.1 : 1.055),
      rz * r * (cloth ? 1.075 : 1.045),
      {
        off: (a) => [
          0,
          h *
            ((0.015 * Math.sin(a) - 0.02 * Math.max(0, -Math.sin(a))) * (1 - t) ** 1.3 -
              (gauze ? 0.018 : 0) * front(a) * Math.sin(Math.PI * t)),
          0
        ],
        f: (a) => 1 + (cloth ? 0.009 : 0.013) * Math.cos((cloth ? 5 : 9) * a + t * 3) * Math.sin(phi)
      }
    );
  }
  B.loft(
    [0, 0.16, 0.34, 0.53, 0.7, 0.84, 0.94, 0.995].map((t) => crown(t)),
    seg,
    mat,
    w,
    { capEnd: [0, 1, 0] }
  );
  if (cloth)
    B.loft([crown(0.035, -0.065), crown(0.035, 0.009), crown(0.09, 0.018), crown(0.165, 0.013)], seg, mat, w);
  // A hair roll sits against the back of the skull. The binding and the pin
  // share its rigid head transform, including when the character bows.
  if (['bun', 'bunScarf', 'topknot', 'tufts'].includes(spec.head)) {
    const tufts = spec.head === 'tufts',
      small = spec.head === 'topknot';
    for (const side of tufts ? [-1, 1] : [0]) {
      const cx = x + side * rx * 0.61,
        cz = z - rz * (tufts ? 0.26 : small ? 0.54 : 0.79);
      const cy = top + h * (tufts ? -0.024 : small ? -0.008 : -0.028);
      const size = h * (tufts ? 0.026 : small ? 0.035 : 0.055);
      const rows = [-0.98, -0.78, -0.48, -0.17, 0.16, 0.48, 0.77, 0.98].map((v) => {
        const r = size * Math.sqrt(1 - v * v);
        return ring([cx, cy + v * size * 0.75, cz - 0.009 * h * v], r * 1.14, r * 0.89, {
          f: (a) => 1 + 0.048 * Math.cos(6 * a + v * 2.2)
        });
      });
      B.loft(rows, seg, 4, w, { capStart: [0, -1, 0], capEnd: [0, 1, 0] });
    }
  }
}

function clothing(B, S, T, j, b, lod) {
  const h = j.neck[1] / 1.42,
    seg = [40, 20, 12][lod],
    armSeg = [20, 12, 8][lod];
  const wide = S.sleeves === 'wide',
    female = S.legs === 'skirt';
  const long = ['robe', 'roundrobe'].includes(S.outfit);
  const hip = j.hips[1],
    waist = j.spine[1],
    chest = j.chest[1],
    neck = j.neck[1];
  const knee = j.lShin[1],
    ankle = j.lFoot[1],
    shoulder = j.lUp[0];
  const hem = {
    robe: ankle + 0.075 * h,
    roundrobe: ankle + 0.068 * h,
    short: lerp(knee, hip, 0.44),
    jacket: lerp(knee, hip, 0.17),
    beizi: knee - 0.025 * h,
    ru: waist + 0.012 * h
  }[S.outfit];
  const beltY = S.outfit === 'ru' ? waist + 0.042 * h : waist + 0.004 * h;
  const shoulderY = j.lUp[1] + 0.038 * h,
    neckY = neck + 0.028 * h;
  const neckR = (female ? 0.059 : 0.067) * h;
  const waistR = shoulder * 0.78 + 0.012 * h;
  const hemR = waistR + (long ? 0.115 : female ? 0.101 : 0.062) * h;
  const waistZ = j.spine[2] * 0.35 + 0.009 * h;
  // Ordered from neckline to hem. A merged shoulder yoke takes the sleeve
  // load, while the waist, lapels and braiding use the same underlying surface.
  const profile = [
    [neckY, neckR, neckR * 0.9, j.neck[2]],
    [neck - 0.001 * h, neckR * 1.34, 0.079 * h, j.neck[2]],
    [shoulderY, shoulder * 1.02, 0.105 * h, j.lUp[2]],
    [shoulderY - 0.045 * h, shoulder * 0.96, 0.125 * h, j.lUp[2]],
    [chest, shoulder * 0.89, 0.143 * h, j.chest[2] * 0.25 + 0.008 * h],
    [lerp(chest, waist, 0.6), waistR + 0.019 * h, 0.133 * h, waistZ],
    [waist, waistR, 0.125 * h, waistZ],
    [hip, waistR + 0.043 * h, 0.149 * h, waistZ * 0.5],
    [lerp(hip, hem, 0.45), lerp(waistR + 0.043 * h, hemR, 0.55), 0.17 * h, 0],
    [hem, hemR, (long ? 0.197 : 0.18) * h, 0]
  ].filter((r, i) => i === 0 || i === 9 || r[0] > hem + 0.002 * h);
  // The ru ends at its high waistband, where its separate skirt takes over.
  if (S.outfit === 'ru') profile[profile.length - 1] = [hem, waistR + 0.008 * h, 0.131 * h, waistZ];
  function sample(y) {
    for (let i = 1; i < profile.length; i++)
      if (y >= profile[i][0] || i === profile.length - 1) {
        const a = profile[i - 1],
          c = profile[i],
          span = a[0] - c[0],
          f = clamp((a[0] - y) / span, 0, 1);
        const prev = profile[Math.max(0, i - 2)],
          next = profile[Math.min(profile.length - 1, i + 1)];
        const eased = f * f * (3 - 2 * f),
          tangentA = f * (1 - f) * (1 - f) * span,
          tangentC = f * f * (f - 1) * span;
        return [
          y,
          ...[1, 2, 3].map(
            (k) =>
              lerp(a[k], c[k], eased) +
              (tangentA * (c[k] - prev[k])) / (prev[0] - c[0]) +
              (tangentC * (next[k] - a[k])) / (a[0] - next[0])
          )
        ];
      }
  }
  function bodyRing(y, extra = 0) {
    const [, rx, rz, z] = sample(y);
    const drop = clamp((waist - y) / Math.max(0.001, waist - hem), 0, 1);
    const gather = Math.exp(-(((y - waist) / (0.105 * h)) ** 2));
    const shoulderFold = Math.exp(-(((y - chest) / (0.134 * h)) ** 2));
    return ring([0, y, z], rx + extra, rz + extra, {
      f: (a) =>
        1 +
        drop * (0.06 * Math.cos(9 * a + drop * 1.4) + 0.028 * Math.sin(6 * a - 0.5)) +
        0.036 * gather * Math.cos(7 * a + ((y - waist) * 23) / h) +
        0.024 * shoulderFold * Math.sin(6 * a - (2.6 * (y - chest)) / h) * Math.abs(Math.cos(a))
    });
  }
  function weight(y, x) {
    if (y < hip) {
      const lower = smoothstep(hip - y, 0, Math.max(0.1 * h, hip - knee));
      const leg = lower * (long || female ? 0.54 : 0.77),
        left = smoothstep(x, -0.14 * h, 0.14 * h);
      return [
        [b.hips, 1 - leg],
        [b.lThigh, leg * left],
        [b.rThigh, leg * (1 - left)]
      ];
    }
    if (y < waist) {
      const f = smoothstep(y, hip, waist);
      return [
        [b.hips, 1 - f],
        [b.spine, f]
      ];
    }
    const spine = 1 - smoothstep(y, waist, chest);
    const s = x < 0 ? 'r' : 'l',
      shoulderPull =
        0.66 * smoothstep(y, chest, shoulderY) * smoothstep(Math.abs(x), shoulder * 0.4, shoulder);
    return [
      [b.spine, spine],
      [b.chest, 1 - spine - shoulderPull],
      [b[s + 'Clav'], shoulderPull]
    ];
  }
  const bw = (i, a, p) => weight(p[1], p[0]);
  const ys = profile.map((r) => r[0]);
  for (let y = hem + 0.036 * h; y < shoulderY; y += [0.042, 0.081, 0.14][lod] * h) ys.push(y);
  ys.sort((a, b) => b - a);
  const yokeTop = ys.indexOf(shoulderY),
    yokeBottom = ys.indexOf(chest);
  const halfHole = Math.max(2, Math.round(seg * 0.135));
  const shell = B.loft(
    ys.map((y) => bodyRing(y)),
    seg,
    1,
    bw
  );
  // Open the two armholes in the torso grid. The gussets below start on
  // these exact vertices and interpolate the same bone weights at the seam.
  const original = B.I.splice(B.I.length - (ys.length - 1) * seg * 6);
  for (let row = 0; row < ys.length - 1; row++)
    for (let col = 0; col < seg; col++) {
      const sideDistance = Math.min(col + 0.5, Math.abs(col + 0.5 - seg / 2), seg - col - 0.5);
      if (row >= yokeTop && row < yokeBottom && sideDistance < halfHole) continue;
      const k = (row * seg + col) * 6;
      B.I.push(...original.slice(k, k + 6));
    }
  function armhole(side) {
    const center = side === 'l' ? 0 : seg / 2,
      loop = [];
    const edge = (row, col) => loop.push(shell[row][(center + col + seg) % seg].p);
    for (let i = -halfHole; i < halfHole; i++) edge(yokeTop, i);
    for (let j = yokeTop; j < yokeBottom; j++) edge(j, halfHole);
    for (let i = halfHole; i > -halfHole; i--) edge(yokeBottom, i);
    for (let j = yokeBottom; j > yokeTop; j--) edge(j, -halfHole);
    return loop;
  }
  function band(y0, y1, mat, rise) {
    B.loft(
      [bodyRing(y0, rise), bodyRing((y0 + y1) / 2, rise + 0.0018 * h), bodyRing(y1, rise)],
      seg,
      mat,
      bw,
      { uv: (j, i) => [j / 2, i / seg] }
    );
  }
  band(hem + 0.013 * h, hem + 0.003 * h, 1, 0.0018 * h);
  // Each lapel is sampled on the same chest ellipse and uses its weights.
  // Extend it over the shoulder into the neckband instead of projecting
  // isolated ribbon vertices to whichever arm or shoulder is nearest.
  function lapel(side, endY, endAngle, width, material, lift) {
    const startY = neckY - 0.001 * h;
    const levels = [startY, ...ys.filter((y) => y < startY && y > endY), endY];
    for (let j = 1; j < [26, 17, 10][lod]; j++) levels.push(lerp(startY, endY, j / [26, 17, 10][lod]));
    levels.sort((a, b) => b - a);
    B.surface(
      levels.length - 1,
      4,
      (j0, i) => {
        const y = levels[j0],
          t = (startY - y) / (startY - endY),
          u = i / 4;
        const a =
          lerp(side * 0.82, endAngle, Math.sin((t * Math.PI) / 2)) + ((u - 0.5) * width) / sample(y)[1];
        const r = bodyRing(y, lift + 0.001 * h * Math.sin(Math.PI * u)),
          th = Math.PI / 2 - a;
        const p = [r.rx * Math.cos(th) * r.f(th), y, r.c[2] + r.rz * Math.sin(th) * r.f(th)];
        return { p, uv: [u, t], mat: material, w: weight(y, p[0]) };
      },
      (j) => [0, levels[j], sample(levels[j])[3]],
      false
    );
  }
  band(neckY, neckY - 0.019 * h, S.outfit === 'roundrobe' ? 3 : 11, 0.003 * h);
  if (S.outfit !== 'roundrobe') {
    if (S.outfit === 'beizi') {
      B.surface(
        ys.length - 1,
        8,
        (j0, i) => {
          const y = ys[j0],
            t = clamp((neckY - y) / (neckY - hem), 0, 1);
          const a = (i / 4 - 1) * lerp(0.82, 0.22, Math.sin((t * Math.PI) / 2));
          const r = bodyRing(y, 0.0018 * h),
            th = Math.PI / 2 - a;
          const p = [r.rx * Math.cos(th) * r.f(th), y, r.c[2] + r.rz * Math.sin(th) * r.f(th)];
          return { p, uv: [i / 8, t], mat: 11, w: weight(y, p[0]) };
        },
        (i) => [0, ys[i], sample(ys[i])[3]],
        false
      );
      for (const side of [-1, 1]) lapel(side, hem + 0.012 * h, side * 0.22, 0.031 * h, 3, 0.0048 * h);
    } else {
      const endY = Math.max(hem + 0.011 * h, waist + 0.024 * h);
      const meet = lerp(neckY, endY, 0.46);
      const meetAngle = lerp(0.82, -0.99, Math.sin((0.46 * Math.PI) / 2));
      lapel(-1, meet, meetAngle, 0.032 * h, 11, 0.0035 * h);
      lapel(1, endY, -0.99, 0.041 * h, 3, 0.0075 * h);
    }
  }
  if (S.outfit !== 'beizi')
    band(beltY + 0.021 * h, Math.max(hem + 0.001 * h, beltY - 0.02 * h), 3, 0.011 * h);

  for (const side of ['l', 'r']) {
    const up = j[side + 'Up'],
      el = j[side + 'Lo'],
      wrist = j[side + 'Hand'];
    const armW = (t) => {
      const follow = smoothstep(t, -0.18, 0.28),
        bend = smoothstep(t, 0.7, 1.27);
      return [
        [b[side + 'Clav'], 1 - follow],
        [b[side + 'Up'], follow * (1 - bend)],
        [b[side + 'Lo'], follow * bend]
      ];
    };
    const armRing = (t, r, d) => {
      const c = t < 1 ? mid(up, el, t) : mid(el, wrist, t - 1);
      if (t < 0) c[0] *= 1 + t * 0.58;
      // The opening is oval and deepens behind the wrist in a wide sleeve.
      return ring(c, r * h, d * h, {
        f: (a) =>
          1 +
          0.038 * Math.sin(5 * a + t * 1.4) +
          0.027 * Math.cos(4 * a - t * 6) * Math.exp(-((t - 1) ** 2) / 0.16),
        off: (a) => [0, wide ? 0.012 * h * t * Math.cos(2 * a) : 0, 0]
      });
    };
    const rolled = S.sleeves === 'rolled',
      end = rolled && !T.rb ? 1.46 : 1.98;
    const start = 0.43,
      rows = [
        [start, 0.069, 0.08],
        [0.71, 0.069, 0.078],
        [0.97, 0.061, 0.071],
        [1.17, 0.059, 0.069],
        [end, wide ? 0.08 : 0.05, wide ? 0.101 : 0.059]
      ];
    const socket = armhole(side),
      sign = side === 'l' ? 1 : -1,
      rim = armRing(...rows[0]);
    const sleeveSeg = socket.length,
      angles = socket.map((p) =>
        Math.atan2(
          (p[2] - j.lUp[2]) / (0.111 * h),
          (sign * (p[1] - (shoulderY + chest) * 0.5)) / ((shoulderY - chest) * 0.5)
        )
      );
    // Unwrap each rectangular armhole onto its oval sleeve. All following
    // sleeve courses use the same angular samples, so elbows can flex freely.
    const point = (r, a) => {
      const f = r.f(a),
        d = r.off(a);
      return [r.c[0] + r.rx * Math.cos(a) * f + d[0], r.c[1] + d[1], r.c[2] + r.rz * Math.sin(a) * f + d[2]];
    };
    const gussetStart = B.M.length,
      gussetIndex = B.I.length;
    B.surface(
      4,
      sleeveSeg,
      (row, col) => {
        const k = col % sleeveSeg,
          a = angles[k],
          f = row / 4,
          p = mid(socket[k], point(rim, a), f);
        p[0] += sign * 0.016 * h * Math.sin(Math.PI * f);
        p[1] += 0.024 * h * Math.sin(Math.PI * f) * Math.max(0, sign * Math.cos(a));
        const w = [
          ...weight(socket[k][1], socket[k][0]).map(([n, w]) => [n, w * (1 - f)]),
          ...armW(start).map(([n, w]) => [n, w * f])
        ];
        return { p, w, mat: 1, uv: [col / sleeveSeg, f * 0.2] };
      },
      (row) => mid([up[0] * 0.68, (shoulderY + chest) * 0.5, up[2]], rim.c, row / 4)
    );
    // Interpolate a shoulder normal across the direction change from the
    // vertical armhole to the sleeve. A rectangular armhole has corners,
    // but they must not leave a hard diagonal in the deltoid's shading.
    for (let row = 0; row <= 4; row++)
      for (let col = 0; col <= sleeveSeg; col++) {
        const k = col % sleeveSeg,
          a = angles[k],
          f = row / 4;
        const p = socket[k],
          z = (p[2] - up[2]) / (0.105 * h);
        const upper = smoothstep(p[1], chest, shoulderY);
        const from = [sign * (0.65 + 0.15 * upper), 0.15 + 0.65 * upper, z * 1.5];
        const n = mid(from, [Math.cos(a), 0.09, Math.sin(a)], f);
        const len = Math.hypot(...n),
          index = 3 * (gussetStart + row * (sleeveSeg + 1) + col);
        for (let axis = 0; axis < 3; axis++) B.N[index + axis] = n[axis] / len;
      }
    for (let i = gussetIndex; i < B.I.length; i += 3) {
      const [a, c, d] = B.I.slice(i, i + 3),
        u = [0, 1, 2].map((k) => B.P[3 * c + k] - B.P[3 * a + k]);
      const v = [0, 1, 2].map((k) => B.P[3 * d + k] - B.P[3 * a + k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (n.reduce((dot, x, k) => dot + x * (B.N[3 * a + k] + B.N[3 * c + k] + B.N[3 * d + k]), 0) < 0) {
        B.I[i + 1] = d;
        B.I[i + 2] = c;
      }
    }
    B.surface(
      rows.length - 1,
      sleeveSeg,
      (i, col) => ({
        p: point(armRing(...rows[i]), angles[col % sleeveSeg]),
        w: armW(rows[i][0]),
        mat: 1,
        uv: [col / sleeveSeg, i / (rows.length - 1)]
      }),
      (i) => armRing(...rows[i]).c
    );
    const [t, r, d] = rows.at(-1),
      trim = rolled ? 0.16 : 0.082;
    const cuffRows = [
      [t - trim, r + 0.005, d + 0.005],
      [t - 0.025, r + 0.007, d + 0.007],
      [t, r + 0.003, d + 0.003],
      [t - 0.005, r * 0.79, d * 0.79]
    ];
    B.surface(
      3,
      sleeveSeg,
      (i, col) => ({
        p: point(armRing(...cuffRows[i]), angles[col % sleeveSeg]),
        w: armW(cuffRows[i][0]),
        mat: rolled ? 1 : 3,
        uv: [i / 3, col / sleeveSeg]
      }),
      (i) => armRing(...cuffRows[i]).c
    );
    if (S.feet !== 'straw' || T.rb) footwear(B, j, b, side, h, armSeg, S.feet === 'straw');
    if (female) continue;
    // Continuous trouser legs and gaiters reach the actual shoe opening.
    const thigh = j[side + 'Thigh'],
      shin = j[side + 'Shin'],
      foot = j[side + 'Foot'];
    const legRing = (t, r, d) =>
      ring(t <= 1 ? mid(thigh, shin, t) : mid(shin, foot, t - 1), r * h, d * h, {
        f: (a) => 1 + 0.04 * Math.sin(6 * a + t * 0.9)
      });
    const lw = (t) => {
      const bend = smoothstep(t, 0.78, 1.23);
      return [
        [b[side + 'Thigh'], 1 - bend],
        [b[side + 'Shin'], bend]
      ];
    };
    const cuff = S.legs === 'rolled' ? 1.4 : S.legs === 'wraps' ? 1.36 : 1.99;
    const hiddenTop = hem + 0.07 * h;
    const startT =
      hiddenTop > knee
        ? clamp((hip - hiddenTop) / (hip - knee), 0, 0.97)
        : 1 + clamp((knee - hiddenTop) / (knee - ankle), 0, 0.93);
    const trousers = [
      [startT, long ? 0.056 : 0.087, long ? 0.058 : 0.098],
      ...[
        [0.58, 0.095, 0.105],
        [0.82, 0.091, 0.1],
        [1, 0.079, 0.087]
      ].filter(([t]) => t > startT + 0.02),
      [cuff, long ? 0.045 : 0.056, long ? 0.048 : 0.061]
    ];
    B.loft(
      trousers.map((r) => legRing(...r)),
      armSeg,
      2,
      (i) => lw(trousers[i][0])
    );
    if (S.legs === 'wraps' || (S.legs === 'rolled' && T.rb)) {
      const wraps = [
        [1.21, 0.065, 0.073],
        [1.4, 0.069, 0.072],
        [1.61, 0.061, 0.064],
        [1.85, 0.048, 0.051],
        [2.06, 0.046, 0.046]
      ];
      B.loft(
        wraps.map((r) => legRing(...r)),
        armSeg,
        11,
        (i) => lw(wraps[i][0])
      );
    }
  }
  if (female) {
    const yTop = S.outfit === 'ru' ? hem + 0.006 * h : hem + 0.04 * h;
    const bottom = 0.05 * h;
    const rows = Array.from({ length: [17, 11, 7][lod] }, (_, i) => i / ([17, 11, 7][lod] - 1));
    B.loft(
      rows.map((t) =>
        ring(
          [0, lerp(yTop, bottom, t), lerp(waistZ, 0, t)],
          lerp(S.outfit === 'ru' ? waistR + 0.009 * h : hemR - 0.034 * h, hemR + 0.033 * h, t),
          lerp(S.outfit === 'ru' ? 0.133 * h : 0.148 * h, 0.218 * h, t),
          { f: (a) => 1 + (0.018 + 0.07 * t) * Math.sin(13 * a + 0.7 * t) + 0.019 * t * Math.sin(7 * a - t) }
        )
      ),
      seg,
      2,
      bw
    );
  }
}

// Sew the vamp around the foot's long axis. The sole, heel and instep share
// a closed outline; both trouser hems and wraps tuck into the shoe opening.
function footwear(B, j, b, side, h, seg, straw) {
  const foot = j[side + 'Foot'],
    toe = j[side + 'Toe'],
    length = Math.max(0.105 * h, toe[2] - foot[2]);
  const heel = foot[2] - 0.066 * h,
    tip = foot[2] + length + 0.067 * h;
  const rows = [
    [0, 0.002, 0.043],
    [0.035, 0.037, 0.074],
    [0.16, 0.047, 0.101],
    [0.3, 0.05, 0.111],
    [0.47, 0.052, 0.1],
    [0.64, 0.055, 0.077],
    [0.79, 0.057, 0.057],
    [0.9, 0.05, 0.045],
    [0.97, 0.03, 0.039],
    [1, 0.002, 0.031]
  ];
  const w = () => [[b[side + 'Foot'], 1]];
  // A single closed cross-section contains the arch, sole edge and underside.
  B.surface(
    rows.length - 1,
    seg,
    (row, i) => {
      const [f, width, top] = rows[row],
        a = (tau * (i % seg)) / seg;
      const x = lerp(foot[0], toe[0], f * 0.78),
        z = lerp(heel, tip, f);
      const c = Math.cos(a),
        sn = Math.sin(a),
        rise = 0.009 * h * smoothstep(f, 0.78, 1);
      const floor = 0.001 * h + rise,
        welt = 0.012 * h + rise;
      const y = c >= 0 ? welt + c ** 0.84 * (top * h - welt) : welt + (welt - floor) * Math.max(-1, c * 3.2);
      return {
        p: [x + width * h * Math.sign(sn) * Math.abs(sn) ** 0.77, y, z],
        mat: straw ? 5 : 10,
        uv: [f, i / seg],
        w: w()
      };
    },
    (row) => [foot[0], 0.031 * h, lerp(heel, tip, rows[row][0])]
  );
}

function neckInsert(B, m, j, b, h, lod) {
  // Rocketbox splits the face and modern shirt between the two halves of
  // its atlas. Rebuild only the covered underside of the neck using a small
  // sample from this person's cheek, so there is skin below the moving jaw.
  let uv = [0.25, 0.5],
    best = Infinity;
  for (let i = 0; i < m.P.length / 3; i++) {
    if (m.D[i * 4 + 3] !== 0 || DataUtils.fromHalfFloat(m.UV[i * 2]) >= 0.5) continue;
    const d =
      (m.P[i * 3] - 0.042 * h) ** 2 +
      (m.P[3 * i + 1] - j.head[1] - 0.062 * h) ** 2 +
      (m.P[3 * i + 2] - j.head[2] - 0.065 * h) ** 2;
    if (d < best) {
      best = d;
      uv = [DataUtils.fromHalfFloat(m.UV[i * 2]), DataUtils.fromHalfFloat(m.UV[i * 2 + 1])];
    }
  }
  const rows = [
    [-0.035, 0.073, 0.061],
    [0.0, 0.063, 0.056],
    [0.034, 0.055, 0.052],
    [0.072, 0.054, 0.055],
    [0.091, 0.052, 0.053]
  ];
  B.loft(
    rows.map(([y, rx, rz]) => ring([0, j.neck[1] + y * h, j.neck[2] + 0.008 * h], rx * h, rz * h)),
    [28, 18, 12][lod],
    0,
    (i) => [
      [b.neck, 1 - i / 4],
      [b.head, i / 4]
    ],
    { uv: (row, col) => [uv[0] + 0.0015 * Math.sin((tau * col) / [28, 18, 12][lod]), uv[1] + 0.002 * row] }
  );
}

// At an armhole both panels share positions, weights and material. Smooth
// lighting across that seam while retaining hard edges at the woven trims.
function smoothSeams(B, start) {
  const groups = new Map();
  for (let i = start; i < B.M.length; i++)
    if (B.M[i] === 1) {
      const key = B.P.slice(i * 3, i * 3 + 3)
        .map((v) => Math.round(v * 1e7))
        .join(',');
      const group = groups.get(key) || [];
      group.push(i);
      groups.set(key, group);
    }
  for (const ids of groups.values())
    if (ids.length > 1) {
      const n = [0, 0, 0];
      for (const i of ids) for (let k = 0; k < 3; k++) n[k] += B.N[i * 3 + k];
      const l = Math.hypot(...n);
      if (l < 0.01) continue;
      for (const i of ids) for (let k = 0; k < 3; k++) B.N[i * 3 + k] = n[k] / l;
    }
}

function eyebrows(B, m, j, b, h, lod) {
  const eyes = [],
    face = [];
  for (let t = 0; t < m.I.length; t += 3) {
    const ids = [m.I[t], m.I[t + 1], m.I[t + 2]];
    if (m.D[ids[0] * 4 + 3] === 7) eyes.push(...ids);
    if (
      m.D[ids[0] * 4 + 3] === 0 &&
      ids.every((i) => m.P[i * 3 + 1] > j.head[1] && m.P[i * 3 + 2] > j.head[2])
    )
      face.push(ids);
  }
  if (!eyes.length) return;
  for (const sign of [-1, 1]) {
    const side = eyes.filter((i) => sign * m.P[i * 3] > 0);
    const xs = side.map((i) => sign * m.P[i * 3]),
      ys = side.map((i) => m.P[i * 3 + 1]);
    if (!xs.length) continue;
    const center = (Math.min(...xs) + Math.max(...xs)) / 2,
      y0 = Math.max(...ys) + 0.004 * h;
    function skinZ(x, y) {
      let z = -Infinity;
      for (const [i, j, k] of face) {
        const [a, b, c] = [i, j, k].map((ii) => m.P.subarray(3 * ii, 3 * ii + 3));
        const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        if (Math.abs(d) < 1e-10) continue;
        const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
        const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
        if (u >= 0 && v >= 0 && u + v <= 1) z = Math.max(z, u * a[2] + v * b[2] + (1 - u - v) * c[2]);
      }
      return z;
    }
    const count = [14, 9, 6][lod],
      points = [];
    for (let i = 0; i <= count; i++) {
      const t = i / count,
        x = sign * (center + lerp(-0.02, 0.027, t) * h);
      const midY = y0 + h * (0.004 * Math.sin(Math.PI * t) - 0.003 * t);
      const width = h * (0.00025 + 0.0028 * Math.sin(Math.PI * (0.02 + 0.96 * t)) ** 0.6 * (1 - 0.55 * t));
      const pair = [midY - width, midY + width].map((y) => [x, y, skinZ(x, y) + 0.0013 * h]);
      if (pair.every((p) => Number.isFinite(p[2]))) points.push(pair);
    }
    if (points.length > 2)
      B.surface(
        points.length - 1,
        1,
        (i, k) => ({
          p: points[i][k],
          uv: [i / (points.length - 1), k],
          mat: 15,
          w: [[b.head, 1]]
        }),
        (i) => [0, points[i][0][1], j.head[2]],
        false
      );
  }
}

function appendOriginal(B, m, i, index) {
  if (index.has(i)) return index.get(i);
  const j = B.M.length;
  index.set(i, j);
  B.P.push(...m.P.subarray(i * 3, i * 3 + 3));
  for (let k = 0; k < 3; k++) B.N.push(m.N[4 * i + k] / 127);
  for (let k = 0; k < 2; k++) B.UV.push(DataUtils.fromHalfFloat(m.UV[2 * i + k]));
  B.M.push(m.D[4 * i + 3]);
  B.BI.push(...m.BI.subarray(4 * i, 4 * i + 4));
  for (let k = 0; k < 4; k++) B.BW.push(m.BW[4 * i + k] / 255);
  return j;
}
function dress(m, T, S, scalp, lod, detail) {
  const j = Object.fromEntries(T.rig.map(([n, , p]) => [n, p])),
    b = Object.fromEntries(T.rig.map(([n], i) => [n, i]));
  const B = new CharacterMeshBuilder(),
    index = new Map(),
    h = j.neck[1] / 1.42;
  function keep(i) {
    const mat = m.D[4 * i + 3],
      y = m.P[i * 3 + 1],
      x = m.P[i * 3],
      bone = T.rig[m.BI[i * 4]][0];
    if (mat === 0) {
      if (/head|neck|chest/.test(bone) && y > j.neck[1] - 0.08 * h)
        return !T.rb || DataUtils.fromHalfFloat(m.UV[2 * i]) < 0.5;
      if (/Hand|Lo/.test(bone)) return y < j.lHand[1] + (S.sleeves === 'rolled' && !T.rb ? 0.175 : 0.053) * h;
      return (
        S.feet === 'straw' &&
        !T.rb &&
        y < (S.legs === 'rolled' && !T.rb ? lerp(j.lShin[1], j.lFoot[1], 0.22) : j.lFoot[1] + 0.025 * h)
      );
    }
    if (mat === 7 || mat === 8 || (mat === 5 && (y > j.head[1] || !T.rb))) return true;
    if (y < j.head[1] - 0.155 * h) return false;
    // Keep the original hairline at temples and nape, the futou wings and
    // trailing ties. Remove the separate old buns, including their pins.
    return (
      [3, 4, 6].includes(mat) &&
      (bone === 'head' || bone === 'neck') &&
      y < scalp.top - 0.009 * h &&
      (y > j.head[1] - 0.035 * h || m.P[i * 3 + 2] < scalp.z || Math.abs(x) > scalp.rx)
    );
  }
  for (let t = 0; t < m.I.length; t += 3) {
    const a = m.I[t],
      c = m.I[t + 1],
      d = m.I[t + 2];
    if (keep(a) && keep(c) && keep(d))
      B.I.push(
        appendOriginal(B, m, a, index),
        appendOriginal(B, m, c, index),
        appendOriginal(B, m, d, index)
      );
  }
  for (let i = 0; i < B.M.length; i++)
    if ([3, 4, 6].includes(B.M[i])) {
      const f = smoothstep(B.P[3 * i + 1], scalp.top - 0.081 * h, scalp.top - 0.012 * h);
      B.P[3 * i] = lerp(B.P[3 * i], scalp.x, f * 0.16);
      B.P[3 * i + 2] = lerp(B.P[3 * i + 2], scalp.z, f * 0.16);
      B.P[3 * i + 1] -= 0.013 * h * f;
    }
  const clothStart = B.M.length;
  clothing(B, S, T, j, b, lod);
  smoothSeams(B, clothStart);
  if (T.rb) neckInsert(B, m, j, b, h, lod);
  else eyebrows(B, detail, j, b, h, lod);
  headwear(B, S, b, scalp, lod);
  return B;
}

export function tailorPeople(meta, src) {
  if (meta.tailoring === 1) return src;
  const chunks = [];
  let length = 0;
  function push(view) {
    const pad = (4 - (length % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      length += pad;
    }
    const at = length,
      bytes = Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    chunks.push(bytes);
    length += bytes.length;
    return at;
  }
  function pack(B) {
    const n = B.M.length,
      nr = new Int8Array(n * 4),
      dr = new Int8Array(n * 4),
      bw = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      let sum = 0,
        largest = 0;
      for (let k = 0; k < 4; k++) {
        if (k < 3) nr[4 * i + k] = Math.round(127 * clamp(B.N[3 * i + k], -1, 1));
        bw[4 * i + k] = Math.round(255 * B.BW[4 * i + k]);
        sum += bw[4 * i + k];
        if (bw[4 * i + k] > bw[4 * i + largest]) largest = k;
      }
      bw[4 * i + largest] += 255 - sum;
      dr[4 * i + 3] = B.M[i];
    }
    const i32 = n > 65535;
    return {
      n,
      ni: B.I.length,
      i32,
      p: push(Uint16Array.from(B.P, DataUtils.toHalfFloat)),
      nr: push(nr),
      uv: push(Uint16Array.from(B.UV, DataUtils.toHalfFloat)),
      bi: push(Uint8Array.from(B.BI)),
      bw: push(bw),
      dr: push(dr),
      i: push((i32 ? Uint32Array : Uint16Array).from(B.I))
    };
  }
  for (const [name, T] of Object.entries(meta.templates)) {
    const S = TEMPLATES[name] || RB_TEMPLATES[name],
      meshes = T.lods.map((L) => unpack(src, L));
    const scalp = scalpBounds(meshes[0], S, Object.fromEntries(T.rig.map(([n, , p]) => [n, p])));
    T.lods = meshes.map((m, lod) => pack(dress(m, T, S, scalp, lod, meshes[0])));
    T.tris = T.lods.map((L) => L.ni / 3);
  }
  meta.tailoring = 1;
  return Buffer.concat(chunks);
}
