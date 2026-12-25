import { TAU, lerp, lin, mixc, mulc, jitter } from './util.js';

// What stands inside a shop and hangs on its front, by trade: a tavern's stacked wine jars, a
// chemist's wall of drawers, bolts of silk, shelves of bowls, hanging scrolls, curtains and banners.
// `K` is the house's own builder; `D` holds small things that are only drawn from close by.

const TEA = [1.1, 0.78, 0.5], LACQUER = [1.05, 0.38, 0.36], EBONY = [0.42, 0.33, 0.28], LIME = [0.98, 0.86, 0.68];
const DYE = [0x3d5a7a, 0x9c3f33, 0xb8862f, 0x4f7560, 0x7d4f6e, 0xd9c79e, 0x2f4058, 0xb56a4a, 0x86a08a].map((h) => lin(h));
const GLAZE = [0x9fbca7, 0xe6decb, 0x64483b, 0x8fae9d, 0xd7cfb8].map((h) => lin(h));
export const PAINTINGS = 8; // hanging scrolls in the sign picture: 'scroll0' …

export function tradeOf(b, text) {
  if (/药|太丞|医|丸|应症/.test(text)) return 'medicine';
  if (/帛|布|鞋|帽|衣/.test(text)) return 'silk';
  if (/香铺|檀|粉|花/.test(text)) return 'incense';
  if (/酒|正店|脚店|醪|禄|十千|曹三郎/.test(text) || b.caiLou) return 'wine';
  if (/饼|面|饭|馒头|果|饮|汤|茶|肉|鱼/.test(text)) return 'food';
  if (/米|油|杂货|刀|车/.test(text)) return 'grain';
  if (/纸|神课|命|决疑|解/.test(text)) return 'paper';
  return b.tables > 0 ? 'wine' : null;
}

// Shared shapes for goods; every jar, bowl or bolt in town is an instance of one of these.
export const WARE_MATERIAL = { wjar: 'pot', bowl: 'glaze', vase: 'glaze', bolt: 'cloth', chest: 'wood', drawer: 'wood', tray: 'mat', censer: 'pot' };
export function wareGeometries(MeshBuilder) {
  const mk = (f) => { const m = new MeshBuilder(null, 256); m.uvScale = 1; f(m); return m.toGeometry(); }, one = [1, 1, 1];
  return {
    wjar: mk((m) => {
      m.lathe(0, 0, 0, [[0.15, 0], [0.235, 0.17], [0.25, 0.32], [0.19, 0.47], [0.115, 0.53]], 10, [0.2, 0.125, 0.08]); m.lathe(0, 0.5, 0, [[0.17, 0], [0.14, 0.045], [0, 0.11]], 8, lin(0x9a3a2c));
      m.quad([-0.075, 0.2, 0.25], [0.075, 0.2, 0.25], [0.075, 0.38, 0.246], [-0.075, 0.38, 0.246], lin(0xb5402f));
    }),
    bowl: mk((m) => m.lathe(0, 0, 0, [[0.038, 0], [0.072, 0.047], [0.085, 0.068], [0.07, 0.05], [0, 0.02]], 9, mulc(one, 0.8), one)),
    vase: mk((m) => m.lathe(0, 0, 0, [[0.045, 0], [0.095, 0.09], [0.1, 0.17], [0.045, 0.27], [0.032, 0.35], [0.055, 0.4]], 9, mulc(one, 0.75), one)),
    bolt: mk((m) => { m.cyl([0, 0.072, -0.5], [0, 0.072, 0.5], 0.072, 0.072, 8, one, true); m.cyl([0, 0.072, 0.5], [0, 0.072, 0.54], 0.02, 0.02, 5, [0.5, 0.36, 0.22], true); }),
    chest: mk((m) => { m.box(0, 0, 0, 1, 1, 1, one, 'tn'); m.box(0, 1, 0, 1.06, 0.1, 1.06, mulc(one, 0.8), 'n'); }),
    drawer: mk((m) => { m.box(0, 0, 0.008, 1, 1, 0.016, one, 'n'); m.box(0, 0.34, 0.026, 0.08, 0.1, 0.02, [0.7, 0.5, 0.2], 'n'); m.quad([-0.2, 0.55, 0.018], [0.2, 0.55, 0.018], [0.2, 0.78, 0.018], [-0.2, 0.78, 0.018], [3.4, 3.8, 3.7]); }),
    tray: mk((m) => m.lathe(0, 0, 0, [[0.1, 0], [0.14, 0.14], [0.13, 0.15], [0.1, 0.12], [0, 0.17]], 9, [1.2, 1, 0.7])),
    censer: mk((m) => m.lathe(0, 0, 0, [[0.05, 0], [0.09, 0.05], [0.1, 0.12], [0.07, 0.15], [0.04, 0.2], [0, 0.22]], 9, [0.13, 0.12, 0.08])),
  };
}
const wineJar = (put, x, y, z, s, k) => put('wjar', x, y, z, s, s, s, k * 0.8 - 0.4, mulc([1, 1, 1], 0.7 + k * 0.6));
const bowl = (put, x, y, z, c) => put('bowl', x, y, z, 1, 1, 1, 0, c);
const vase = (put, x, y, z, s, c) => put('vase', x, y, z, s, s, s, 0, c);
const bolt = (put, x, y, z, len, c) => put('bolt', x, y, z, 1, 1, len, 0, c);

// One shelf board's worth of stock between x0 and x1.
function stock(put, trade, x0, x1, y, z, deep, rng) {
  if (trade === 'silk') { for (let x = x0 + 0.09; x < x1 - 0.08; x += 0.155) { bolt(put, x, y, z, deep * 0.9, jitter(rng.pick(DYE), rng, 0.12)); if (rng.chance(0.7)) bolt(put, x + 0.077, y + 0.128, z, deep * 0.9, jitter(rng.pick(DYE), rng, 0.12)); } return; }
  if (trade === 'wine') { for (let x = x0 + 0.17; x < x1 - 0.12; x += rng.range(0.3, 0.36)) wineJar(put, x, y, z, 0.62, rng.next()); return; }
  if (trade === 'paper') { for (let x = x0 + 0.2; x < x1 - 0.15; x += 0.4) put('chest', x, y, z, 0.3, rng.range(0.08, 0.2), deep * 0.75, rng.range(-0.06, 0.06), jitter(rng.pick([[3.6, 4.4, 4.4], [3.6, 4.4, 4.4], [1.8, 0.5, 0.4], [2.2, 1.7, 0.5]]), rng, 0.06)); return; }
  for (let x = x0 + 0.13; x < x1 - 0.1; x += rng.range(0.2, 0.34)) {
    const k = rng.next(), c = rng.pick(GLAZE);
    if (trade === 'incense' || trade === 'medicine') { if (k < 0.45) put('chest', x, y, z, 0.19, rng.range(0.1, 0.2), 0.17, 0, k < 0.2 ? LACQUER : EBONY); else if (k < 0.8) vase(put, x, y, z, rng.range(0.55, 0.85), c); else put('censer', x, y, z, 1, 1, 1, 0, [1, 1, 1]); }
    else if (trade === 'grain') { if (k < 0.55) put('tray', x, y, z, 1, 1, 1, 0, [1, 1, 1]); else wineJar(put, x, y, z, 0.5, k); }
    else if (k < 0.5) { for (let j = 0, n = rng.int(1, 4); j < n; j++) bowl(put, x, y + j * 0.03, z, c); } else if (k < 0.85) vase(put, x, y, z, rng.range(0.6, 0.95), c); else wineJar(put, x, y, z, 0.42, rng.next());
  }
}
function shelves(K, put, trade, x, y0, z, w, rows, rng, wood) {
  const gap = 0.52, deep = 0.42, H = rows * gap + 0.14;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.wood.box(x + sx * (w / 2 - 0.03), y0, z + sz * (deep / 2 - 0.03), 0.06, H, 0.06, wood);
  for (let r = 0; r <= rows; r++) { K.wood.box(x, y0 + 0.1 + r * gap, z, w, 0.035, deep, wood); if (r < rows) stock(put, trade, x - w / 2, x + w / 2, y0 + 0.136 + r * gap, z, deep, rng); }
  return H;
}
// A chemist's cabinet: rows of small drawers with knobs and paper labels.
function drawers(K, put, x, y0, z, w, h, wood) {
  K.wood.box(x, y0, z, w, h, 0.45, mulc(wood, 0.8)); K.wood.box(x, y0 + h, z, w + 0.1, 0.05, 0.52, wood);
  const nx = Math.round(w / 0.32), ny = Math.round((h - 0.3) / 0.24), dx = w / nx, dy = (h - 0.3) / ny, f = z + 0.226;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) put('drawer', x - w / 2 + (i + 0.5) * dx, y0 + 0.26 + j * dy, f, dx - 0.03, dy - 0.03, 1, 0, wood);
}
export function scroll(D, atlas, x, y, z, w, rng, ry = 0) {
  const s = atlas.map['scroll' + rng.int(0, PAINTINGS - 1)]; if (!s) return; const h = w / s.aspect, [u0, v0, u1, v1] = s.uv, c = Math.cos(ry), n = Math.sin(ry);
  const P = (lx, ly, lz) => [x + lx * c + lz * n, y - h + ly, z - lx * n + lz * c];
  D.sign.quad(P(-w / 2, 0, 0.012), P(w / 2, 0, 0.012), P(w / 2, h, 0.012), P(-w / 2, h, 0.012), [1, 1, 1], [u0, v0, u1, v1]);
  D.wood.cyl(P(-w / 2 - 0.05, 0, 0.02), P(w / 2 + 0.05, 0, 0.02), 0.022, 0.022, 6, EBONY, true); D.wood.cyl(P(-w / 2 - 0.02, h, 0.015), P(w / 2 + 0.02, h, 0.015), 0.012, 0.012, 5, EBONY, true);
}

// The room behind an open front: panelled walls, stock along the back, a counter, seats further in.
export function fitRoom(K, D, b, o) {
  const { y0, w, d, wh, rng, woodC, atlas, table, put } = o, trade = o.trade || rng.pick(['silk', 'ware', 'grain', 'incense', 'paper', 'ware']);
  const back = -d / 2 + 0.17, front = d / 2, frame = trade === 'wine' ? mixc(woodC, LACQUER, b.lacquer ? 0.35 : 0.1) : mulc(woodC, 0.9), low = mulc(frame, 0.62);
  // walls: lime plaster between studs over a boarded dado, darker towards the ceiling where smoke gathers
  const plaster = jitter(LIME, rng, 0.05), wall = (ax, az, bx, bz, ka, kb) => { // rooms darken away from the street; ka, kb: light at either end
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 1.75)), ux = (bx - ax) / L, uz = (bz - az) / L, px = -uz * 0.025, pz = ux * 0.025, P = (s, y, k = 0) => [ax + ux * s + px * k, y, az + uz * s + pz * k];
    for (let i = 0; i < n; i++) { const a = L * i / n, e = L * (i + 1) / n, k = lerp(ka, kb, (i + 0.5) / n); K.wood.quad(P(a, y0), P(e, y0), P(e, y0 + 0.85), P(a, y0 + 0.85), mulc(low, k)); K.lining.quad(P(a, y0 + 0.85), P(e, y0 + 0.85), P(e, y0 + wh), P(a, y0 + wh), mulc(plaster, k * 0.6), null, mulc(plaster, k)); }
    for (const y of [0.82, wh * 0.66, wh - 0.12]) K.wood.beam(P(0, y0 + y, 1), P(L, y0 + y, 1), 0.06, 0.1, frame);
    for (let i = 0; i <= n; i++) K.wood.beam(P(L * i / n, y0, 1), P(L * i / n, y0 + wh, 1), 0.09, 0.06, frame);
  };
  const deep = Math.max(0.42, 0.95 - d * 0.045); wall(-w / 2 + 0.17, back, w / 2 - 0.17, back, deep, deep); if (b._side?.[-1] !== false) wall(-w / 2 + 0.14, front - 0.15, -w / 2 + 0.14, back, 1, deep); if (b._side?.[1] !== false) wall(w / 2 - 0.14, back, w / 2 - 0.14, front - 0.15, deep, 1);
  const side = rng.sign(), run = w - 1.0;
  if (trade === 'medicine') { drawers(K, put, side * run * 0.14, y0, back + 0.3, run * 0.66, 1.95, [0.85, 0.6, 0.46]); stock(put, trade, side * run * 0.14 - run * 0.32, side * run * 0.14 + run * 0.32, y0 + 2.0, back + 0.3, 0.4, rng); scroll(D, atlas, -side * run * 0.38, y0 + wh - 0.3, back + 0.05, 0.62, rng); }
  else if (trade === 'wine') {
    // jars stacked against one side, scrolls and a lattice screen at the back, tables between
    const jw = Math.min(3.2, w * 0.3), jx = side * (w / 2 - 0.35 - jw / 2);
    for (let r = 0; r < 3; r++) for (let i = 0; i < Math.floor(jw / 0.52) - (r >> 1); i++) wineJar(put, jx - jw / 2 + 0.28 + i * 0.52 + (r % 2) * 0.24, y0 + 0.04 + r * 0.5, back + 0.38 + (r ? 0 : 0.02), 0.98, rng.next());
    const n = Math.max(1, Math.floor((w - jw - 1.4) / 1.9)); for (let i = 0; i < n; i++) scroll(D, atlas, -side * (w / 2 - 1.2 - i * 1.75), y0 + wh - 0.28, back + 0.05, 0.66, rng);
    if (!b.tables || b.caiLou) for (let i = 0, m = Math.floor((w - 2) / 2.3); i < m; i++) for (let r = 0, R = Math.floor((d - 3.6) / 2.2); r < Math.min(R, 2); r++) if (rng.chance(0.75)) table(K, -w / 2 + 1.5 + i * 2.3 + rng.range(-0.15, 0.15), d / 2 - 1.6 - r * 2.1, y0, rng);
  } else {
    const units = run > 7 ? 3 : run > 4 ? 2 : 1, uw = Math.min(2.6, run / units - 0.35), bare = rng.int(0, units);
    for (let i = 0; i < units; i++) { const x = (i - (units - 1) / 2) * (run / units); if (i === bare) { scroll(D, atlas, x - 0.45, y0 + wh - 0.3, back + 0.05, 0.62, rng); scroll(D, atlas, x + 0.45, y0 + wh - 0.3, back + 0.05, 0.62, rng); } else shelves(K, put, trade === 'food' ? 'ware' : trade, x, y0, back + 0.32, uw, wh > 2.7 ? 4 : 3, rng, frame); }
  }
  if (trade === 'silk') for (let i = 0, n = Math.floor(w / 1.7); i < n; i++) { // lengths of cloth hung to show the pattern
    const x = -w / 2 + 0.9 + i * 1.7, z = -d / 2 + d * 0.42, c = jitter(rng.pick(DYE), rng, 0.1), len = rng.range(1.0, 1.5); D.wood.box(x, y0 + wh - 0.2, z, 0.9, 0.03, 0.03, TEA); D.cloth.box(x, y0 + wh - 0.2 - len, z, 0.72, len, 0.012, c); D.cloth.box(x, y0 + wh - 0.2 - len + 0.12, z, 0.725, 0.05, 0.016, mixc(c, [1, 1, 1], 0.45)); }
  if (trade === 'grain') for (let i = 0; i < 4; i++) { const x = -side * (w / 2 - 0.7 - i * 0.62), z = d / 2 - 1.0; K.wood.cyl([x, y0, z], [x, y0 + 0.5, z], 0.24, 0.29, 10, frame); D.mat.lathe(x, y0 + 0.44, z, [[0.27, 0], [0.18, 0.09], [0, 0.14]], 10, rng.pick([[1.5, 1.3, 0.9], [1.2, 0.7, 0.4], [0.7, 0.75, 0.4]])); }
  // counter by the street, with cups, a ledger and an abacus-like tray
  const cw = Math.min(w * 0.36, 3.6), cx = side * (w / 2 - cw / 2 - 0.4), cz = d / 2 - 0.95;
  K.wood.box(cx, y0, cz, cw, 0.92, 0.55, frame); K.wood.box(cx, y0 + 0.92, cz, cw + 0.12, 0.05, 0.66, mulc(frame, 1.25)); for (let i = 1; i < Math.round(cw / 0.6); i++) D.wood.box(cx - cw / 2 + i * cw / Math.round(cw / 0.6), y0 + 0.06, cz + 0.28, 0.035, 0.82, 0.02, low);
  stock(put, trade === 'silk' || trade === 'paper' ? trade : 'ware', cx - cw / 2 + 0.1, cx + cw * 0.15, y0 + 0.97, cz, 0.45, rng); D.cloth.boxR(cx + cw * 0.33, y0 + 0.97, cz, 0.32, 0.03, 0.24, 0.2, lin(0xe4d6b2));
  return trade;
}

// Cloth along the head of an open front: a short dyed valance in panels.
export function valance(D, w, nb, top, z, rng, trade) {
  const c = trade === 'wine' ? rng.pick([DYE[0], DYE[1], DYE[6]]) : rng.pick(DYE), pale = mixc(c, [0.85, 0.8, 0.68], 0.75), bay = w / nb, h = rng.range(0.4, 0.55);
  for (let i = 0; i < nb; i++) {
    const n = 8, x0 = -w / 2 + i * bay + 0.14, x1 = x0 + bay - 0.28, P = (s, t) => [lerp(x0, x1, s), top - t * h - 0.03 * Math.sin(s * Math.PI), z + 0.02 * Math.cos(s * TAU * 3) * t];
    for (let k = 0; k < n; k++) { const a = k / n + 0.006, e = (k + 1) / n - 0.006; for (const [t0, t1, q] of [[0, 0.72, c], [0.72, 0.84, pale], [0.84, 1, c]]) D.cloth.quad(P(a, t1), P(e, t1), P(e, t0), P(a, t0), mulc(q, 0.88 + 0.12 * (k % 2))); }
  }
}
// A tavern's banner on a slanting pole. Blue channel of the colour carries how freely it moves.
export function banner(K, atlas, id, x, y, z, side, h = 2.1) {
  const s = atlas.map[id]; if (!s) return; const w = h * s.aspect, [u0, v0, u1, v1] = s.uv, tip = [x, y + 0.85, z + 1.15];
  K.wood.cyl([x, y - 0.25, z - 0.1], [x, y + 1.0, z + 1.33], 0.035, 0.025, 6, TEA); K.wood.cyl([x - w / 2 - 0.05, tip[1] - 0.06, tip[2]], [x + w / 2 + 0.05, tip[1] - 0.06, tip[2]], 0.018, 0.018, 5, TEA);
  const N = 9; for (let i = 0; i < N; i++) { const a = i / N, e = (i + 1) / N, P = (sx, t) => [x + sx * w / 2, tip[1] - 0.08 - t * h, tip[2]];
    K.banner.quad(P(-1, e), P(1, e), P(1, a), P(-1, a), [1, 1, a], [u0, lerp(v1, v0, e), u1, lerp(v1, v0, a)], [1, 1, e]); }
}
// Painted timber for the great houses: bands of green and blue with white edges at the beam ends.
export function paintBeam(D, x0, x1, y, z, h, face = 1) {
  const blue = [0.35, 0.95, 1.9], green = [0.5, 1.6, 0.95], white = [2.6, 3.3, 4.2], red = [1.7, 0.42, 0.34], L = x1 - x0, t = 0.012, q = (a, e, y0, y1, c) => D.wood.box((a + e) / 2, y + y0 * h, z + face * t / 2, e - a, (y1 - y0) * h, t, c, face > 0 ? 'n' : 's');
  q(x0, x1, 0.02, 0.1, green); q(x0, x1, 0.9, 0.98, green); q(x0, x1, 0.12, 0.16, white); q(x0, x1, 0.84, 0.88, white);
  for (const e of [0, 1]) { let a = e ? x1 : x0; const dir = e ? -1 : 1; for (const [len, c] of [[0.16, green], [0.03, white], [0.2, blue], [0.03, white], [0.14, green], [0.03, white], [0.12, red]]) { const n = a + dir * Math.min(len, L * 0.12); q(Math.min(a, n), Math.max(a, n), 0.18, 0.82, c); a = n; } }
}
