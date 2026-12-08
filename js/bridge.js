import * as THREE from './three.js';
import { lerp, clamp, mulc, RNG } from './util.js';
import { Kit } from './arch.js';
import { WATER_Y } from './layout.js';

const WOOD = [0.78, 0.7, 0.62], WOODD = [0.55, 0.48, 0.42], RAIL = [0.7, 0.62, 0.54];

// 虹桥: a woven timber arch (two interlocking systems of straight logs bound by cross beams), no piers.
export function buildRainbowBridge(kit, plan, ctx) {
  const B = plan.bridge; const L = B.half; const S = ctx.solids;
  const gS = ctx.heightAt(B.south[0], B.south[1]), gN = ctx.heightAt(B.north[0], B.north[1]);
  const rise = 5.6, Wd = 8.0, hw = Wd / 2;
  const deckY = (u) => lerp(gS, gN, (u + L) / (2 * L)) + rise * Math.pow(Math.max(0, 1 - (u / L) ** 2), 1.2) + 0.08;
  B.deckY = deckY;
  B.toLocal = (x, z) => { const dx = x - B.cx, dz = z - B.cz; return [dx * B.az - dz * B.ax, dx * B.ax + dz * B.az]; }; // [across, along]
  B.deckAt = (x, z) => { const [lx, u] = B.toLocal(x, z); if (Math.abs(lx) > hw + 0.2 || Math.abs(u) > L) return null; return deckY(u) + 0.3; };
  const K = kit.at(B.cx, B.cz);
  Kit.push(K, B.cx, 0, B.cz, B.rot);
  const W = K.wood;
  // ---- arch ribs
  const yS = WATER_Y + 0.55;
  const A = [[-13, yS], [-6.6, 4.25], [6.6, 4.25], [13, yS]];
  const Bs = [[-13, yS + 0.6], [-10.1, 2.95], [0, 4.95], [10.1, 2.95], [13, yS + 0.6]];
  const nR = 21, aw = 8.4;
  for (let i = 0; i < nR; i++) {
    const x = -aw / 2 + (i * aw) / (nR - 1); const sys = i % 2 === 0 ? A : Bs;
    for (let k = 0; k < sys.length - 1; k++) W.cyl([x, sys[k][1], sys[k][0]], [x, sys[k + 1][1], sys[k + 1][0]], 0.17, 0.16, 6, i % 4 < 2 ? WOOD : mulc(WOOD, 0.9));
  }
  // cross beams at the nodes
  for (const [u, y] of [[-6.6, 4.25], [6.6, 4.25], [-10.1, 2.95], [10.1, 2.95], [0, 4.95], [-13, yS + 0.3], [13, yS + 0.3]]) W.cyl([-aw / 2 - 0.5, y + 0.12, u], [aw / 2 + 0.5, y + 0.12, u], 0.21, 0.21, 7, WOODD, true);
  // posts from arch to deck & longitudinal deck beams
  for (const u of [-11.5, -8.4, -6.6, -3.3, 0, 3.3, 6.6, 8.4, 11.5]) {
    const ya = u === 0 ? 5.1 : Math.abs(u) <= 6.6 ? 4.4 : Math.abs(u) <= 10.1 ? lerp(2.95, 4.25, (10.1 - Math.abs(u)) / 3.5) + 0.1 : lerp(yS, 2.95, (13 - Math.abs(u)) / 2.9) + 0.1;
    const yd = deckY(u) - 0.35;
    if (yd - ya > 0.15) for (const x of [-3.6, -1.2, 1.2, 3.6]) W.box(x, ya, u, 0.18, yd - ya, 0.18, WOODD);
  }
  for (const x of [-3.9, -2.6, -1.3, 0, 1.3, 2.6, 3.9]) {
    const pts = []; for (let k = 0; k <= 30; k++) { const u = -16 + (32 * k) / 30; pts.push([x, deckY(u) - 0.42, u]); }
    for (let k = 0; k < pts.length - 1; k++) W.beam(pts[k], pts[k + 1], 0.22, 0.25, WOODD);
  }
  // ---- deck (planks) with fascia boards
  const NU = 44;
  W.grid(2, NU, (i, j, o) => { const u = -L + (2 * L * j) / NU; const x = -hw + (Wd * i) / 2; o[0] = x; o[1] = deckY(u); o[2] = u; o[3] = x * 0.5; o[4] = u * 0.5; }, [0.72, 0.64, 0.56], true);
  W.grid(2, NU, (i, j, o) => { const u = -L + (2 * L * j) / NU; const x = -hw + (Wd * i) / 2; o[0] = x; o[1] = deckY(u) - 0.3; o[2] = u; o[3] = x * 0.5; o[4] = u * 0.5; }, WOODD, false);
  for (const sx of [1, -1]) {
    W.grid(NU, 1, (j, k, o) => { const u = -L + (2 * L * j) / NU; o[0] = sx * (hw + 0.06); o[1] = deckY(u) + 0.12 - k * 0.75; o[2] = u; o[3] = u * 0.5; o[4] = k * 0.4; }, mulc(WOOD, 0.85), sx < 0);
  }
  // railing (勾栏)
  for (const sx of [1, -1]) {
    const x = sx * (hw - 0.1);
    for (let u = -L + 0.5; u <= L - 0.4; u += 1.55) W.box(x, deckY(u) - 0.05, u, 0.13, 1.15, 0.13, RAIL);
    const top = [], mid = [];
    for (let k = 0; k <= 34; k++) { const u = -L + 0.5 + ((2 * L - 1) * k) / 34; top.push([x, deckY(u) + 1.05, u]); mid.push([x, deckY(u) + 0.5, u]); }
    for (let k = 0; k < top.length - 1; k++) { W.beam(top[k], top[k + 1], 0.12, 0.1, RAIL); W.beam(mid[k], mid[k + 1], 0.06, 0.06, RAIL); }
    for (let u = -L + 1.2; u <= L - 1; u += 1.55) W.beam([x, deckY(u) + 0.1, u], [x, deckY(u + 0.75) + 0.98, u + 0.75], 0.04, 0.04, RAIL);
  }
  // ---- abutments and ramps
  for (const su of [1, -1]) {
    const g = su > 0 ? gN : gS;
    K.brick.box(0, WATER_Y - 3, su * 14, aw + 2.4, g - WATER_Y + 3.1, 3.6, [0.75, 0.73, 0.7]);
    for (let u = 13; u < L; u += 1.0) {
      const uu = su * u, uu2 = su * Math.min(L, u + 1.0);
      for (const sx of [1, -1]) {
        const x = sx * (hw + 0.05);
        const p = [[x, g - 0.6, uu], [x, g - 0.6, uu2], [x, deckY(uu2) - 0.2, uu2], [x, deckY(uu) - 0.2, uu]];
        if (sx * su > 0) K.brick.quad(p[1], p[0], p[3], p[2], [0.82, 0.8, 0.76]); else K.brick.quad(p[0], p[1], p[2], p[3], [0.82, 0.8, 0.76]);
      }
    }
    // 华表 / bridge-end marker poles with cross boards and cranes
    for (const sx of [1, -1]) {
      const u = su * (L - 1.0), x = sx * (hw + 1.4), y0 = g;
      W.cyl([x, y0 - 0.4, u], [x, y0 + 8.5, u], 0.16, 0.12, 8, WOODD);
      W.box(x, y0 + 7.2, u, 0.12, 0.22, 1.9, WOODD); W.box(x, y0 + 7.2, u, 1.9, 0.22, 0.12, WOODD);
      K.cloth.sphere(x, y0 + 8.75, u, 0.22, 6, 4, [1.1, 1.08, 1.0], 0.7, 1.4, 0.8); K.cloth.cyl([x + 0.2, y0 + 8.85, u], [x + 0.45, y0 + 9.25, u], 0.05, 0.03, 4, [1.1, 1.08, 1.0]);
      K.brick.box(x, y0 - 0.3, u, 0.9, 0.6, 0.9, [0.7, 0.68, 0.64]);
    }
  }
  // small stalls and umbrellas on the deck (the painting shows vendors lining both sides)
  const rng = new RNG(77);
  for (const [u, sx] of [[-12, 1], [-9, -1], [-6, 1], [4, -1], [8, 1], [11, -1], [14, 1], [-15, -1]]) {
    const x = sx * (hw - 1.0); const y = deckY(u);
    W.box(x, y, u, 0.9, 0.7, 1.6, mulc(WOOD, 0.8));
    if (rng.chance(0.6)) {
      W.cyl([x, y, u], [x, y + 2.4, u], 0.04, 0.04, 5, WOODD); K.mat.lathe(x, y + 2.0, u, [[1.4, 0], [1.05, 0.25], [0.45, 0.45], [0.05, 0.55]], 12, [0.9, 0.82, 0.64]);
    } else {
      K.mat.quad([x - sx * 0.5, y + 1.9, u - 1], [x - sx * 0.5, y + 1.9, u + 1], [x + sx * 0.55, y + 1.6, u + 1], [x + sx * 0.55, y + 1.6, u - 1], [0.92, 0.86, 0.72]);
      for (const du of [-0.9, 0.9]) W.cyl([x - sx * 0.45, y, u + du], [x - sx * 0.45, y + 1.9, u + du], 0.035, 0.035, 4, WOODD);
    }
    // goods
    for (let k = 0; k < 4; k++) K.mat.lathe(x + rng.range(-0.3, 0.3), y + 0.7, u + rng.range(-0.6, 0.6), [[0, 0], [0.16, 0.01], [0.2, 0.15], [0, 0.12]], 6, [0.85, 0.78, 0.6]);
  }
  Kit.pop(K);
  // walkable deck + railings
  S.push({ x: B.cx, z: B.cz, hw: hw - 0.15, hd: L, ry: B.rot, y0: WATER_Y - 4, top: (lx, lz) => deckY(lz) + 0.3, kind: 'deck' });
  for (const sx of [1, -1]) {
    const cx = B.cx + sx * (hw - 0.05) * B.az, cz = B.cz - sx * (hw - 0.05) * B.ax;
    S.push({ x: cx, z: cz, hw: 0.2, hd: L - 0.2, ry: B.rot, y0: WATER_Y - 4, top: (lx, lz) => deckY(lz) + 1.25, kind: 'rail' });
  }
  for (const [u, sx] of [[-12, 1], [-9, -1], [-6, 1], [4, -1], [8, 1], [11, -1], [14, 1], [-15, -1]]) {
    const lx = sx * (hw - 1.0); const x = B.cx + lx * B.az + u * B.ax, z = B.cz - lx * B.ax + u * B.az;
    S.push({ x, z, hw: 0.55, hd: 0.9, ry: B.rot, y0: WATER_Y - 4, top: () => deckY(u) + 1.5, kind: 'prop' });
  }
  return B;
}

// 平桥 on pile trestles (outside the gate) and the little plank bridge at the scroll's start
export function buildFlatBridge(kit, p, ctx, opts = {}) {
  const K = kit.at(p.x, p.z); const S = ctx.solids;
  const len = p.len, w = opts.width || 3.2, hw = w / 2;
  const ga = ctx.heightAt(p.x - len / 2 - 1, p.z), gb = ctx.heightAt(p.x + len / 2 + 1, p.z);
  const y = Math.max(ga, gb, WATER_Y + 0.9) + (opts.lift ?? 0.15);
  Kit.push(K, p.x, 0, p.z, p.rot || 0);
  const W = K.wood;
  W.box(0, y - 0.25, 0, len, 0.25, w, [0.7, 0.62, 0.55]);
  for (const sz of [1, -1]) W.box(0, y - 0.55, sz * (hw - 0.1), len, 0.35, 0.22, WOODD);
  const step = opts.step || 3.2;
  for (let x = -len / 2 + 0.3; x <= len / 2; x += step) {
    for (const sz of [1, -1]) W.cyl([x, WATER_Y - 2.0, sz * (hw - 0.25)], [x, y - 0.25, sz * (hw - 0.25)], 0.12, 0.11, 6, WOODD);
    W.box(x, y - 0.6, 0, 0.25, 0.3, w + 0.3, WOODD);
    if (!opts.noBrace) W.beam([x, WATER_Y - 0.5, -hw + 0.25], [x, y - 0.6, hw - 0.25], 0.08, 0.08, WOODD);
  }
  // railings
  const rails = opts.oneRail ? [1] : [1, -1];
  for (const sz of rails) {
    for (let x = -len / 2; x <= len / 2 + 0.01; x += 1.6) W.box(x, y, sz * (hw - 0.08), 0.12, 1.0, 0.12, RAIL);
    W.box(0, y + 0.95, sz * (hw - 0.08), len, 0.1, 0.14, RAIL); W.box(0, y + 0.45, sz * (hw - 0.08), len, 0.06, 0.06, RAIL);
  }
  Kit.pop(K);
  const ry = p.rot || 0;
  S.push({ x: p.x, z: p.z, hw: len / 2 + 0.5, hd: hw - 0.1, ry, y0: WATER_Y - 3, top: () => y, kind: 'deck' });
  for (const sz of rails) { const ox = -Math.sin(ry) * 0, oz = sz * (hw - 0.05); S.push({ x: p.x + Math.sin(ry) * oz, z: p.z + Math.cos(ry) * oz, hw: len / 2, hd: 0.15, ry, y0: WATER_Y - 3, top: () => y + 1.05, kind: 'rail' }); }
  return y;
}
