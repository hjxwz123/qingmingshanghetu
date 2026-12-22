import { lerp, lin, mulc, RNG } from './util.js';
import { parasol, stallAwning, vendorBench } from './market.js';
import { Kit, lantern } from './arch.js';
import { WATER_Y } from './layout.js';

const WOOD = [0.78, 0.7, 0.62], WOODD = [0.55, 0.48, 0.42], RAIL = [0.7, 0.62, 0.54];

const VENDORS = [[-12, 1], [-9, -1], [-6, 1], [4, -1], [8, 1], [11, -1], [14, 1], [-15, -1]];

function bridgeRail(K, x, length, surface) {
  const bays = Math.round((2*length-1) / 1.65);
  const at = i => lerp(-length+0.5, length-0.5, i/bays);
  const cap = lin(0x85674d);
  for (let i = 0; i <= bays; i++) {
    const u = at(i), y = surface(u), major = i % 3 === 0 || i === bays;
    K.wood.box(x, y-0.25, u, 0.16, major ? 1.35 : 1.26, 0.16, RAIL);
    if (major) {
      K.wood.box(x, y+1.01, u, 0.235, 0.07, 0.235, WOODD);
      K.dark.lathe(x, y+1.08, u, [[0.10, 0], [0.068, 0.044], [0.115, 0.11],
        [0.09, 0.18], [0.022, 0.25], [0, 0.26]], 8, cap);
    }
    if (i === bays) continue;
    const end = at(i+1), mid = (u+end)/2;
    for (const [h,w,d] of [[0.99,0.15,0.11], [0.70,0.065,0.062], [0.21,0.10,0.095]]) {
      K.wood.beam([x,y+h,u], [x,surface(end)+h,end], w,d,RAIL);
    }
    // Two straight struts meet at a short kingpost in every bay.
    for (const edge of [u+0.09, end-0.09]) K.wood.beam([x,surface(edge)+0.24,edge],
      [x,surface(mid)+0.67,mid], 0.048,0.055,WOOD);
    K.wood.box(x, surface(mid)+0.21, mid, 0.064, 0.48, 0.072, WOODD);
  }
}

function crane(K, x, y, z, face) {
  const ivory = lin(0xe5dfce), ink = lin(0x423e36);
  K.dark.sphere(x, y+0.19, z, 0.22, 14, 8, ivory, 0.74, 1.7, 0.75);
  for (const side of [-1, 1]) {
    K.dark.sphere(x-face*0.08, y+0.19, z+side*0.10, 0.16, 12, 8, ivory, 0.65, 1.45, 0.48);
    K.dark.tube([[x-face*0.12, y+0.20, z+side*0.11, 0.074],
      [x-face*0.32, y+0.15, z+side*0.09, 0.06], [x-face*0.48, y+0.14, z+side*0.08, 0.008]], 7, ink);
    K.wood.cyl([x, y-0.10, z+side*0.07], [x, y+0.11, z+side*0.07], 0.021, 0.022, 6, WOODD);
  }
  K.dark.tube([[x+face*0.19,y+0.23,z,0.10], [x+face*0.32,y+0.37,z,0.071],
    [x+face*0.28,y+0.52,z,0.051], [x+face*0.35,y+0.66,z,0.048]], 9, ivory);
  K.dark.sphere(x+face*0.36,y+0.66,z,0.082,10,6,ivory,0.87,1.12);
  K.dark.sphere(x+face*0.36,y+0.716,z,0.039,8,5,lin(0xa24636),0.48);
  K.dark.cyl([x+face*0.42,y+0.66,z],[x+face*0.62,y+0.64,z],0.033,0.003,7,ink);
}

// 虹桥: a woven timber arch (two interlocking systems of straight logs bound by cross beams), no piers.
export function buildRainbowBridge(kit, plan, ctx) {
  const B = plan.bridge; const L = B.half; const S = ctx.solids;
  const gS = ctx.heightAt(B.south[0], B.south[1]), gN = ctx.heightAt(B.north[0], B.north[1]);
  const rise = 5.6, Wd = 8.0, hw = Wd / 2;
  const deckY = (u) => lerp(gS, gN, (u + L) / (2 * L)) + rise * Math.pow(Math.max(0, 1 - (u / L) ** 2), 1.2) + 0.08;
  const surface = u => deckY(u) + 0.3;
  B.deckY = deckY;
  B.toLocal = (x, z) => { const dx = x - B.cx, dz = z - B.cz; return [dx * B.az - dz * B.ax, dx * B.ax + dz * B.az]; }; // [across, along]
  B.deckAt = (x, z) => { const [lx, u] = B.toLocal(x, z); if (Math.abs(lx) > hw + 0.2 || Math.abs(u) > L) return null; return surface(u); };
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
  for (const [u, y] of [[-6.6,4.25],[6.6,4.25],[-10.1,2.95],[10.1,2.95],[0,4.95],[-13,yS+0.3],[13,yS+0.3]]) {
    W.cyl([-aw/2-0.5,y+0.12,u], [aw/2+0.5,y+0.12,u], 0.21,0.21,12,WOODD,true);
    for (const side of [-1,1]) {
      const x = side*(aw/2-0.05);
      // Three turns bind the end rib and the transverse bearing together.
      const turns = [];
      for (let i = 0; i <= 36; i++) {
        const t = i/36, a = t*6*Math.PI;
        turns.push([x+(t-0.5)*0.23+0.20*Math.sin(a), y+0.10+0.30*Math.cos(a),
          u+0.22*Math.sin(a), 0.024]);
      }
      K.mat.tube(turns,5,[1.20,1.05,0.77]);
      W.cyl([side*(aw/2+0.28),y-0.08,u], [side*(aw/2+0.28),y+0.42,u], 0.052,0.064,7,WOOD,true);
    }
  }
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
  const planks = Math.ceil(2*L / 0.33);
  const timberRng = new RNG(31);
  for (let i = 0; i < planks; i++) {
    const u = lerp(-L, L, i/planks), v = lerp(-L, L, (i+1)/planks);
    const split = i % 2 ? 1.30 : -1.30;
    for (const [left, right] of [[-hw, split-0.005], [split+0.005, hw]]) {
      const coat = mulc(WOOD, timberRng.range(0.87, 1.12));
      const start = u+0.005, end = v-0.005, y = surface(start), yy = surface(end);
      const uv = timberRng.range(0, 7);
      const across = timberRng.int(0,6)/7 + 0.018;
      W.grid(1, 1, (i,j,o) => {
        o[0] = i ? right : left; o[1] = j ? yy : y; o[2] = j ? end : start;
        o[3] = across + j*0.085; o[4] = uv + o[0]*0.45;
      }, coat, true);
      W.quad([left,yy-0.30,end], [right,yy-0.30,end], [right,yy,end], [left,yy,end], WOODD);
    }
  }
  W.grid(2, NU, (i, j, o) => { const u = -L + (2 * L * j) / NU; const x = -hw + (Wd * i) / 2; o[0] = x; o[1] = deckY(u) - 0.3; o[2] = u; o[3] = x * 0.5; o[4] = u * 0.5; }, WOODD, false);
  for (const sx of [1, -1]) {
    W.grid(NU, 1, (j, k, o) => { const u = -L + (2 * L * j) / NU; o[0] = sx * (hw + 0.06); o[1] = surface(u) - k * 0.93; o[2] = u; o[3] = u * 0.5; o[4] = k * 0.4; }, mulc(WOOD, 0.85), sx < 0);
  }
  for (const sx of [1, -1]) bridgeRail(K, sx*(hw - 0.1), L, surface);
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
      crane(K, x, y0 + 8.58, u, sx*su);
      K.brick.box(x, y0 - 0.3, u, 0.9, 0.6, 0.9, [0.7, 0.68, 0.64]);
    }
  }
  // small stalls and umbrellas on the deck (the painting shows vendors lining both sides)
  const rng = new RNG(77);
  const stock = ['fruit', 'cloth', 'ceramics', 'baskets', 'buns', 'cloth', 'fruit', 'ceramics'];
  VENDORS.forEach(([u, sx], i) => {
    const x = sx * (hw - 1), y = surface(u);
    Kit.push(K, x, y, u, -sx*Math.PI/2);
    vendorBench(K, 0, 0, 0, 1.60, 0.90, 0.80, rng, stock[i]);
    if (i % 3 !== 1) parasol(K, 0, -0.12, -0.54, 2.16, 1.36, rng);
    else {
      for (const px of [-0.84, 0.84]) for (const pz of [-0.52, 0.52]) {
        K.wood.cyl([px,-0.12,pz], [px,pz < 0 ? 2.34 : 2.12,pz], 0.034,0.03,6,WOODD);
      }
      stallAwning(K, 1.88, 1.18, 2.36, 2.13, rng);
    }
    if ([1,2,4,7].includes(i)) {
      Kit.push(K,0.62,0,-0.24,0);
      K.wood.cyl([0.66,0,-0.48],[0.66,2.82,-0.48],0.049,0.033,8,WOODD,true);
      K.wood.beam([0.66,2.77,-0.48],[0.66,2.77,0.37],0.055,0.071,WOOD);
      K.wood.beam([0.66,2.35,-0.48],[0.66,2.77,0.06],0.038,0.047,WOOD);
      lantern(K,0.66,2.22,0.32,[1.0,0.56,0.24],0.22,0.27);
      Kit.pop(K);
    }
    Kit.pop(K);
  });
  Kit.pop(K);
  // walkable deck + railings
  S.push({ x: B.cx, z: B.cz, hw: hw - 0.15, hd: L, ry: B.rot, y0: WATER_Y - 4, top: (lx, lz) => surface(lz), kind: 'deck' });
  for (const sx of [1, -1]) {
    const cx = B.cx + sx * (hw - 0.05) * B.az, cz = B.cz - sx * (hw - 0.05) * B.ax;
    S.push({ x: cx, z: cz, hw: 0.2, hd: L - 0.2, ry: B.rot, y0: WATER_Y - 4, top: (lx, lz) => surface(lz) + 1.20, kind: 'rail' });
  }
  for (const [u, sx] of VENDORS) {
    const lx = sx * (hw - 1.0); const x = B.cx + lx * B.az + u * B.ax, z = B.cz - lx * B.ax + u * B.az;
    S.push({ x, z, hw: 0.55, hd: 0.9, ry: B.rot, y0: WATER_Y - 4, top: () => surface(u) + 1.2, kind: 'prop' });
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
