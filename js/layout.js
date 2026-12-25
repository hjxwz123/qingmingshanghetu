// World plan for 清明上河图. Pure data + placement logic (no three.js).
// Coordinates: x = east (painting right), z = south (painting bottom), meters.
// The painting maps linearly: x = (s-0.5)*780, z = (v-0.55)*80, s,v in [0,1] across the painted silk.
import { RNG, Polyline, BandField, smoothPath, clamp, rectsOverlap, makeNoise2D, fbm, lerp } from './util.js';

export const WORLD = { x0: -500, x1: 500, z0: -290, z1: 290 };
export const PAINT = { L: 780, D: 80, V0: 0.55, cm: 528.7, aspect: 36788 / 1740 };
export const WATER_Y = -1.0;
export function paintToWorld(s, v) { return [(s - 0.5) * PAINT.L, (v - PAINT.V0) * PAINT.D]; }
export function worldToPaint(x, z) { return [x / PAINT.L + 0.5, z / PAINT.D + PAINT.V0]; }
// Position read off my 16-segment survey of the scroll: segment k (0 = left/city end), pixel (xi, yi) in a 1400x1050 view.
export const P = (k, xi, yi) => [50.908 * k + 0.03636 * xi - 407.3, 0.0788 * yi - 45.2];

// ------------------------------------------------------------------ water
// Bian river centerline [x, z, width]: enters at the top (north) near s≈0.39, passes under the Rainbow Bridge,
// runs along the middle band and leaves through the bottom edge near s≈0.76.
const RIVER_PTS = [
  [-100, -300, 40], [-94, -200, 40], [-88, -130, 40], [-82, -75, 40], [-77, -45, 42], [-70, -24, 40], [-50, -21.5, 27], [-30, -22.5, 24],
  [2.7, -24, 26], [30, -17, 32], [56, -8, 42], [86, 4, 58], [120, 14, 66], [152, 17, 70], [180, 32, 64], [200, 60, 54],
  [212, 110, 50], [218, 170, 50], [222, 300, 50]];
const STREAMS = [
  // countryside stream in the foreground of the right end (s 0.88-1.0)
  { id: 'stream', pts: [[204, 78, 14], [240, 58, 18], [270, 44, 22], [296, 34, 28], [322, 27, 36], [348, 24, 40], [372, 24, 40], [400, 24, 40], [440, 27, 40], [480, 30, 40], [520, 32, 40]] },
  // little tributary crossed by the plank bridge (s≈0.99)
  { id: 'brook', pts: [[366, -140, 4], [365, -60, 4.5], [364, -20, 5], [363.5, 0, 5.5], [363, 8, 7]] },
  // ditch below the flat bridge outside the city gate (s≈0.21)
  { id: 'ditch', pts: [[-222, 15.5, 6], [-222, 40, 8], [-220, 90, 8], [-218, 160, 8], [-216, 300, 8]] },
];

// One stock entry drives both the objects on the counter and the vendor's menu.
const STALL_STOCK = [
  ['buns', [['炊饼', 3], ['羊肉包子', 6], ['胡饼', 4]]],
  ['fruit', [['鲜果一兜', 8], ['枣儿', 5]]],
  ['ceramics', [['香饮子', 6], ['甘豆汤', 4]]],
  ['cakes', [['煎鱼', 10], ['糍糕', 4]]],
  ['sweets', [['糖果子', 5], ['麻团', 3]]],
  ['baskets', [['草鞋', 15], ['竹篮', 20]]],
  ['candles', [['灯笼', 25], ['蜡烛', 10]]],
  ['paper', [['纸钱', 8], ['柳枝', 2]]],
];

export function buildPlan(seed = 20261119) {
  const rng = new RNG(seed);
  const noise = makeNoise2D(seed);
  const plan = { rng, noise };

  // ---- smoothed water courses
  const river = smoothPath(RIVER_PTS, 8);
  plan.river = river; plan.riverLine = new Polyline(river);
  plan.streams = STREAMS.map((s) => ({ id: s.id, pts: smoothPath(s.pts, 6) }));
  plan.streams.forEach((s) => (s.line = new Polyline(s.pts)));

  const res = 1;
  const water = new BandField(WORLD.x0, WORLD.z0, WORLD.x1, WORLD.z1, res);
  water.addPath(river, 30);
  for (const s of plan.streams) water.addPath(s.pts, 20);
  plan.water = water; // <0 inside water (relative to the nominal bank line)

  // ---- Rainbow Bridge, perpendicular to the river at its crossing
  {
    const L = plan.riverLine; const n = L.nearest(2.7, -24); const a = L.at(n.s);
    let ax = -a.dz, az = a.dx; if (az > 0) { ax = -ax; az = -az; } // axis points north
    const half = 22;
    plan.bridge = { cx: a.x, cz: a.z, ax, az, half, width: 9.2, rot: Math.atan2(ax, az), span: 26,
      south: [a.x - ax * half, a.z - az * half], north: [a.x + ax * half, a.z + az * half] };
  }
  const B = plan.bridge;

  // ---- roads [x, z, width]
  const roads = [
    { id: 'city', kind: 'city', pts: [[-500, 3, 14], [-420, 3, 14], [-380, 2.5, 14], [-340, 2, 15], [-300, 3, 14], [-280, 6, 12], [-266, 8, 9]] },
    { id: 'gate', kind: 'gate', pts: [[-266, 8, 5.2], [-248, 8, 5.2]], nob: true },
    { id: 'sub', kind: 'suburb', pts: [[-248, 8, 11], [-235, 9, 13], [-215, 8.5, 13], [-195, 5, 14], [-170, 1, 14], [-145, -2, 13], [-120, -3, 12], [-95, 1, 11], [-70, 3, 10], [-45, 2, 10], [-25, 0, 10], [-10, -1.5, 10], [B.south[0], B.south[1], 9]] },
    { id: 'nbE', kind: 'bank', pts: [[B.north[0], B.north[1], 8], [16, -41.5, 7], [35, -37.5, 7], [60, -34, 7], [90, -34, 7], [120, -35, 7], [150, -33, 7], [172, -21, 8], [192, -12, 8], [210, -8, 6], [228, -12, 5], [242, -20, 4.5]] },
    { id: 'nbW', kind: 'bank', pts: [[B.north[0], B.north[1], 8], [-12, -50, 7], [-32, -52, 7], [-46, -55, 7], [-54, -63, 6.5], [-58, -80, 6], [-62, -110, 6], [-66, -160, 6], [-72, -300, 6]] },
    { id: 'sbE', kind: 'bank', pts: [[B.south[0], B.south[1], 7], [12, 3, 6], [28, 8.5, 6], [42, 16, 6], [52, 24, 5.5], [64, 40, 5], [80, 60, 5], [100, 85, 5], [118, 120, 5]] },
    { id: 'cA', kind: 'country', pts: [[242, -20, 4.5], [262, -26, 4], [290, -25, 4], [316, -20, 4], [345, -21, 4], [380, -24, 4], [420, -26, 4], [480, -28, 4], [520, -28, 4]] },
    { id: 'cB', kind: 'country', pts: [[210, -8, 5], [222, 2, 5], [233, 12, 5], [248, 18, 5], [268, 20, 4.5], [288, 16, 4.5], [304, 8, 4.5], [318, 1, 4.5], [334, -3, 4.5], [350, -2, 4], [356.5, 0.5, 3.4], [370.5, 0.5, 3.4], [378, -3, 4], [392, -8, 4], [430, -10, 4], [480, -8, 4], [520, -8, 4]] },
    { id: 'village', kind: 'country', pts: [[304, 8, 4], [306, -7, 4], [322, -7.5, 4], [342, -7, 4], [352, -2.5, 4]] },
    { id: 'cityN', kind: 'city', pts: [[-332, 2, 9], [-332, -40, 9], [-334, -100, 8], [-336, -300, 8]] },
    { id: 'cityS', kind: 'city', pts: [[-350, 3, 8], [-350, 50, 8], [-352, 120, 8], [-354, 300, 8]] },
    { id: 'cityN2', kind: 'city', pts: [[-500, -62, 8], [-420, -62, 8], [-334, -62, 8]] },
    { id: 'cityS2', kind: 'city', pts: [[-500, 64, 8], [-420, 64, 8], [-350, 64, 8], [-275, 64, 7]] },
    { id: 'subN1', kind: 'suburb', pts: [[-186, 4, 6], [-188, -40, 6], [-192, -100, 5], [-196, -220, 5]] },
    { id: 'subN2', kind: 'suburb', pts: [[-124, -3, 6], [-122, -30, 6], [-112, -58, 5]] },
    { id: 'subS1', kind: 'suburb', pts: [[-149.5, 0, 6], [-149, 50, 6], [-147, 140, 5]] },
    { id: 'subS2', kind: 'suburb', pts: [[-104, 1, 5], [-105, 40, 5], [-106, 110, 5]] },
    { id: 'ditchPath', kind: 'path', pts: [[-241, 14, 3.5], [-236, 24, 3.5], [-231.5, 24, 3.2], [-212.5, 24, 3.2], [-206, 24, 3.5], [-200, 13, 3.5]] },
  ];
  for (const r of roads) { r.smooth = smoothPath(r.pts, r.pts.length > 3 ? 5 : 1); r.line = new Polyline(r.smooth); r.width = r.pts[1] ? r.pts[1][2] : r.pts[0][2]; }
  plan.roads = roads; plan.road = Object.fromEntries(roads.map((r) => [r.id, r]));

  const roadF = new BandField(WORLD.x0, WORLD.z0, WORLD.x1, WORLD.z1, res);
  for (const r of roads) roadF.addPath(r.smooth, 14);
  // plazas (packed earth)
  plan.plazas = [[-20, -4, 14], [-236, 7, 15], [-341, 3, 13], [184, -10, 9], [9, -49, 9], [-300, -1, 10], [-60, 4, 8]];
  for (const [x, z, r] of plan.plazas) roadF.addDisc(x, z, r);
  plan.roadF = roadF;

  // ---- city wall (x≈-257) with the gate platform
  plan.gate = { x: -257, z: 8, sx: 14, sz: 26, h: 9.5, passW: 5.4, passH: 6.2 };
  plan.wall = { x: -257, w: 12, h: 8, z0: -290, z1: 290 };

  // ---- fields in the countryside and suburbs (beyond the painted band)
  plan.fields = [];
  const addFields = (x0, x1, z0, z1, step, jitterRot) => {
    for (let x = x0; x < x1; x += step * rng.range(0.8, 1.2)) for (let z = z0; z < z1; z += step * rng.range(0.55, 0.9)) {
      const w = step * rng.range(0.7, 1.0), d = step * rng.range(0.4, 0.75), ry = rng.range(-jitterRot, jitterRot);
      const f = { x: x + w / 2, z: z + d / 2, hw: w / 2, hd: d / 2, ry, kind: rng.chance(0.55) ? 'green' : 'plowed' };
      if (fieldOk(f)) plan.fields.push(f);
    }
  };
  const fieldOk = (f) => {
    for (const [dx, dz] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const c = Math.cos(f.ry), s = Math.sin(f.ry);
      const px = f.x + (dx * f.hw * c + dz * f.hd * s), pz = f.z + (-dx * f.hw * s + dz * f.hd * c);
      if (water.sample(px, pz) < 3 || roadF.sample(px, pz) < 2) return false;
    }
    return true;
  };
  addFields(212, 500, -200, -34, 34, 0.12);
  addFields(300, 500, 60, 200, 34, 0.12);
  addFields(225, 300, 40, 140, 30, 0.1);
  addFields(-240, -110, -230, -70, 32, 0.1);
  addFields(-200, -110, 60, 200, 30, 0.1);
  addFields(120, 210, -200, -80, 30, 0.1);
  addFields(60, 200, 120, 260, 30, 0.1);

  // ---- footprints registry (buildings, structures) for overlap tests
  const FP = []; const grid = new Map(); const cell = 16;
  const keyOf = (i, j) => i * 10007 + j;
  const fpAABB = (f) => { const r = Math.hypot(f.hw, f.hd); return [f.x - r, f.z - r, f.x + r, f.z + r]; };
  const fpAdd = (f) => { FP.push(f); const [a, b, c, d] = fpAABB(f); for (let i = Math.floor(a / cell); i <= Math.floor(c / cell); i++) for (let j = Math.floor(b / cell); j <= Math.floor(d / cell); j++) { const k = keyOf(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(f); } };
  const fpHit = (f) => { const [a, b, c, d] = fpAABB(f); const seen = new Set(); for (let i = Math.floor(a / cell); i <= Math.floor(c / cell); i++) for (let j = Math.floor(b / cell); j <= Math.floor(d / cell); j++) { const L = grid.get(keyOf(i, j)); if (!L) continue; for (const g of L) { if (seen.has(g)) continue; seen.add(g); if (rectsOverlap(f, g)) return true; } } return false; };
  plan.fpAdd = fpAdd; plan.fpHit = fpHit; plan.footprints = FP;

  // reserved zones (no generic buildings)
  const gate = plan.gate;
  fpAdd({ x: gate.x, z: 0, hw: 7.5, hd: 300, ry: 0, reserved: true }); // wall corridor
  fpAdd({ x: gate.x - 13, z: gate.z, hw: 6, hd: 7, ry: 0, reserved: true }); // inside gate approach
  fpAdd({ x: B.cx, z: B.cz, hw: 6, hd: B.half + 4, ry: B.rot, reserved: true }); // bridge
  fpAdd({ x: -24, z: -9, hw: 14, hd: 4, ry: 0, reserved: true }); // stalls on the south bank
  fpAdd({ x: -222, z: 24, hw: 12, hd: 3, ry: 0, reserved: true }); // flat bridge
  fpAdd({ x: 364, z: 0.5, hw: 9, hd: 3, ry: 0, reserved: true }); // plank bridge
  fpAdd({ x: 363.8, z: -22.6, hw: 8, hd: 2.5, ry: 0.086, reserved: true }); // second plank bridge on the upper path
  for (const f of plan.fields) fpAdd({ ...f, reserved: true });

  const okSite = (f, opt = {}) => {
    const c = Math.cos(f.ry), s = Math.sin(f.ry);
    const pts = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]];
    for (const [dx, dz] of pts) {
      const px = f.x + dx * f.hw * c + dz * f.hd * s, pz = f.z - dx * f.hw * s + dz * f.hd * c;
      if (px < WORLD.x0 + 8 || px > WORLD.x1 - 8 || pz < WORLD.z0 + 8 || pz > WORLD.z1 - 8) return false;
      if (!opt.overWater && water.sample(px, pz) < (opt.waterGap ?? 2.5)) return false;
      if (roadF.sample(px, pz) < (opt.roadGap ?? 0.4)) return false;
    }
    return !fpHit(f);
  };
  plan.okSite = okSite;

  // ------------------------------------------------------------------ landmarks
  const L = [];
  const add = (b) => { b.fp = { x: b.x, z: b.z, hw: b.w / 2 + 0.4, hd: b.d / 2 + 0.4, ry: b.rot || 0 }; L.push(b); fpAdd(b.fp); return b; };
  const S = Math.PI; // rot = PI => front faces north (-z)

  // --- City end (s 0 – 0.17)
  add({ id: 'zhao', name: '赵太丞家', ...xz(-376.5, -13.6), rot: 0, w: 13, d: 10, type: 'shop', roof: 'xieshan', front: 'open', base: 0.45, colH: 3.6, district: 'city',
    signs: [{ id: 'zhao', text: '赵太丞家', dir: 'h', style: 'board', mount: 'plaque' }, { id: 'zhao1', text: '治酒所伤真方集香丸', dir: 'v', style: 'light', mount: 'stand', side: -1 }, { id: 'zhao2', text: '大理中丸医肠胃冷', dir: 'v', style: 'light', mount: 'stand', side: 1 }], awning: false, tables: 0, counter: true });
  add({ id: 'templeHall', ...xz(-381, -36), rot: 0, w: 19, d: 12, type: 'hall', roof: 'xieshan', front: 'door', base: 1.1, colH: 4.6, district: 'city', red: true, dougong: true });
  add({ id: 'templeGate', ...xz(-381, -22.5), rot: 0, w: 8, d: 5, type: 'gatehouse', roof: 'gable', front: 'door', base: 0.6, colH: 3.6, district: 'city', red: true });
  add({ id: 'jie', name: '解', ...xz(-371.5, 17.5), rot: S, w: 13, d: 10, type: 'shop', roof: 'gable', front: 'open', base: 0.35, colH: 3.3, district: 'city', signs: [{ id: 'jie', text: '解', dir: 'h', style: 'light', mount: 'hang' }], awning: true });
  add({ id: 'liu', name: '刘家上色沉檀拣香', ...xz(-341.5, -19), rot: Math.PI / 2, w: 10, d: 8, type: 'shop', roof: 'gable', front: 'open', base: 0.4, colH: 3.4, district: 'city', signs: [{ id: 'liu', text: '刘家上色沉檀拣香', dir: 'v', style: 'board', mount: 'stand', side: -1 }], counter: true });
  add({ id: 'sunyang', name: '孙羊正店', ...xz(-306, -17), rot: 0, w: 22, d: 14, type: 'shop', roof: 'xieshan', front: 'open', base: 0.6, colH: 3.6, stories: 2, district: 'city', dougong: true,
    signs: [{ id: 'sunyang', text: '孙羊店', dir: 'v', style: 'board', mount: 'stand', side: 1 }, { id: 'zhengdian', text: '正店', dir: 'h', style: 'light', mount: 'plaque2' }], caiLou: true, tables: 6 });
  add({ id: 'sunyangWing', ...xz(-322, -15.5), rot: 0, w: 11, d: 10, type: 'shop', roof: 'gable', front: 'open', base: 0.5, colH: 3.4, district: 'city', tables: 4, signs: [{ id: 'xianglao', text: '香醪', dir: 'v', style: 'red', mount: 'stand', side: -1 }] });
  add({ id: 'sunyangBack', ...xz(-300, -36), rot: 0, w: 18, d: 9, type: 'warehouse', roof: 'gable', front: 'wall', base: 0.4, colH: 3.6, district: 'city' });
  add({ id: 'wang', name: '久住王员外家', ...xz(-328, 20), rot: S, w: 16, d: 12, type: 'shop', roof: 'xieshan', front: 'lattice', base: 0.5, colH: 3.4, stories: 2, district: 'city', signs: [{ id: 'wang', text: '久住王员外家', dir: 'v', style: 'board', mount: 'stand', side: -1 }] });
  add({ id: 'pishang', ...xz(-396, -14), rot: 0, w: 12, d: 10, type: 'shop', roof: 'gable', front: 'open', base: 0.4, colH: 3.3, district: 'city', signs: [{ id: 'pibo', text: '王家罗明匹帛铺', dir: 'v', style: 'board', mount: 'stand', side: 1 }] });
  add({ id: 'yangjia', ...xz(-392, 17), rot: S, w: 12, d: 10, type: 'shop', roof: 'gable', front: 'open', base: 0.4, colH: 3.3, district: 'city', signs: [{ id: 'yangjia', text: '杨家应症', dir: 'v', style: 'light', mount: 'stand', side: 1 }] });
  add({ id: 'xiangyinzi', ...xz(-292, 17), rot: S, w: 12, d: 9, type: 'shop', roof: 'gable', front: 'open', base: 0.4, colH: 3.3, district: 'city', awning: true, tables: 3, signs: [{ id: 'xyz', text: '香饮子', dir: 'v', style: 'light', mount: 'stand', side: -1 }] });

  // --- Gate surroundings & suburb street (s 0.17 – 0.43)
  add({ id: 'compoundGate', ...xz(-157, -21.5), rot: 0, w: 7, d: 5, type: 'gatehouse', roof: 'gable', front: 'door', base: 0.5, colH: 3.4, district: 'suburb' });
  add({ id: 'compoundHall', ...xz(-158, -36), rot: 0, w: 15, d: 9, type: 'hall', roof: 'xieshan', front: 'door', base: 0.7, colH: 3.8, district: 'suburb' });
  plan.walls = [ // low courtyard walls [x0,z0,x1,z1]
    [-167, -22, -160.6, -22], [-153.4, -22, -147, -22], [-167, -22, -167, -46], [-147, -22, -147, -46], [-167, -46, -147, -46],
    [-292, -26, -280, -26], [-280, -26, -280, -42], [-280, -42, -292, -42],
  ];
  add({ id: 'restaurant4', ...xz(-163.5, 14.5), rot: S, w: 18, d: 11, type: 'shop', roof: 'xieshan', front: 'open', base: 0.5, colH: 3.6, district: 'suburb', tables: 6, awning: true, signs: [{ id: 'r4', text: '曹三郎', dir: 'v', style: 'light', mount: 'stand', side: 1 }] });
  add({ id: 'teahouse5', ...xz(-147, -14.5), rot: 0, w: 10, d: 8, type: 'shed', roof: 'thatch', front: 'open', base: 0.3, colH: 3.0, district: 'suburb', tables: 4, umbrella: true, signs: [{ id: 'cha5', text: '茶坊', dir: 'h', style: 'light', mount: 'plaque' }] });
  add({ id: 'shop5', ...xz(-132.5, -14.5), rot: 0, w: 16, d: 10, type: 'shop', roof: 'gable', front: 'open', base: 0.4, colH: 3.4, district: 'suburb', tables: 5 });
  add({ id: 'wheelwright', ...xz(-116, -13.5), rot: 0, w: 9, d: 8, type: 'shed', roof: 'gable', front: 'open', base: 0.2, colH: 3.1, district: 'suburb', wheels: true });
  add({ id: 'teahouse6', ...xz(-96, -12), rot: 0, w: 10, d: 8, type: 'shed', roof: 'thatch', front: 'open', base: 0.3, colH: 2.9, district: 'suburb', tables: 4, signs: [{ id: 'cha6', text: '饮子', dir: 'v', style: 'light', mount: 'stand', side: 1 }] });
  add({ id: 'pavilion6', ...xz(-66, 15), rot: 0, w: 20, d: 12, type: 'pavilion', roof: 'xieshan', front: 'open', base: 0.9, colH: 3.8, district: 'suburb', tables: 6, red: false });
  add({ id: 'shiqian', name: '十千脚店', ...xz(-45.5, 19), rot: S, w: 16, d: 13, type: 'shop', roof: 'xieshan', front: 'open', base: 0.5, colH: 3.6, stories: 1, district: 'suburb', caiLou: true, tables: 5,
    signs: [{ id: 'jiaodian', text: '脚店', dir: 'v', style: 'board', mount: 'stand', side: -1 }, { id: 'shiqian', text: '十千', dir: 'h', style: 'light', mount: 'plaque2' }] });
  add({ id: 'bridgeFoot', ...xz(-12, 15), rot: S, w: 15, d: 11, type: 'shop', roof: 'xieshan', front: 'open', base: 0.4, colH: 3.4, district: 'suburb', tables: 4, awning: true });

  // --- North bank & riverside (s 0.5 – 0.76)
  add({ id: 'stilts9', ...xz(86, -26), rot: 0, w: 16, d: 8, type: 'pavilion', roof: 'gable', front: 'open', base: 1.3, colH: 3.2, district: 'bank', tables: 5, stilts: true, overWater: true });
  add({ id: 'warehouse10', ...xz(142.7, -22.5), rot: 0, w: 20, d: 9, type: 'warehouse', roof: 'gable', front: 'door', base: 0.5, colH: 3.8, district: 'bank' });
  add({ id: 'tower11', ...xz(196.5, -41), rot: 0, w: 6, d: 6, type: 'pavilion', roof: 'hip', front: 'open', base: 2.6, colH: 2.8, district: 'bank' });
  add({ id: 'tavern11a', ...xz(176, -30.5), rot: 0.25, w: 18, d: 9, type: 'shed', roof: 'gable', front: 'open', base: 0.3, colH: 3.0, district: 'bank', tables: 6, awning: true });
  add({ id: 'tavern11b', ...xz(199, -23.5), rot: -0.2, w: 11, d: 9, type: 'shed', roof: 'thatch', front: 'open', base: 0.3, colH: 3.0, district: 'bank', tables: 5, signs: [{ id: 'jiu11', text: '小酒', dir: 'v', style: 'light', mount: 'stand', side: 1 }] });
  add({ id: 'tavern11c', ...xz(186, -38), rot: 0, w: 14, d: 8, type: 'shop', roof: 'gableZ', front: 'open', base: 0.3, colH: 3.1, district: 'bank', tables: 4 });

  // --- Countryside (s 0.76 – 1.0)
  add({ id: 'farm12', ...xz(212, -22), rot: 0, w: 16, d: 8, type: 'farm', roof: 'thatchHip', front: 'door', base: 0.3, colH: 2.6, district: 'country' });
  add({ id: 'farm12b', ...xz(206, -35), rot: 0.2, w: 8, d: 6, type: 'farm', roof: 'thatch', front: 'door', base: 0.2, colH: 2.4, district: 'country' });
  add({ id: 'teastall12', ...xz(233.5, 2.5), rot: 0, w: 10, d: 7, type: 'shop', roof: 'gable', front: 'open', base: 0.3, colH: 2.9, district: 'country', tables: 2 });
  add({ id: 'hut12', ...xz(251, 5.5), rot: 0, w: 7, d: 6, type: 'farm', roof: 'thatch', front: 'door', base: 0.2, colH: 2.4, district: 'country' });
  add({ id: 'hut13', ...xz(304, -14), rot: 0, w: 8, d: 6, type: 'farm', roof: 'thatchHip', front: 'door', base: 0.2, colH: 2.4, district: 'country' });
  add({ id: 'vil1', ...xz(311, -12), rot: 0, w: 9, d: 7, type: 'farm', roof: 'thatchHip', front: 'door', base: 0.3, colH: 2.5, district: 'country' });
  add({ id: 'vilOpen', ...xz(330, -11.5), rot: 0, w: 10, d: 7, type: 'shed', roof: 'thatchHip', front: 'open', base: 0.3, colH: 2.6, district: 'country', tables: 1 });
  add({ id: 'vil2', ...xz(334.5, -30.5), rot: 0, w: 11, d: 8, type: 'house', roof: 'gable', front: 'door', base: 0.4, colH: 3.0, district: 'country' });
  add({ id: 'vil4', ...xz(321, -29), rot: 0.1, w: 9, d: 6, type: 'farm', roof: 'thatchHip', front: 'door', base: 0.3, colH: 2.4, district: 'country' });
  // ---- additions read off the painting, section by section (world coords; see P())
  const AN = [
    // s0 – city end
    { id: 'a0well', x: -363, z: -14, rot: 0, w: 10, d: 9, type: 'house', roof: 'gable', front: 'wall', district: 'city' },
    { id: 'a0shed', x: -359.6, z: 16.5, rot: S, w: 8, d: 6, type: 'shed', roof: 'thatch', front: 'open', district: 'city', tables: 2 },
    // s1 – crossroads
    { id: 'a1west', x: -351, z: -17, rot: 0, w: 9, d: 8, type: 'shop', roof: 'gable', front: 'open', district: 'city', awning: true, signs: [{ id: 'a1s', text: '杂货', dir: 'v', style: 'light', mount: 'stand', side: 1 }] },
    { id: 'a1nw', x: -349, z: -31, rot: 0, w: 14, d: 10, type: 'house', roof: 'xieshan', front: 'door', district: 'city' },
    // s2 – inside the gate
    { id: 'a2A', x: -288.2, z: -17, rot: 0, w: 8.4, d: 8, type: 'shop', roof: 'gable', front: 'open', district: 'city', tables: 2 },
    { id: 'a2B', x: -277.6, z: -16.6, rot: 0, w: 10.4, d: 8, type: 'shop', roof: 'gable', front: 'open', district: 'city', counter: true },
    { id: 'a2D', x: -285.5, z: 27, rot: S, w: 11, d: 9, type: 'shop', roof: 'xieshan', front: 'lattice', district: 'city' },
    { id: 'a2E', x: -274, z: 28, rot: S, w: 7, d: 6, type: 'house', roof: 'gable', front: 'door', district: 'city' },
    // s3 – outside the gate
    { id: 'a3house', x: -208, z: -42, rot: 0, w: 9, d: 8, type: 'house', roof: 'gable', front: 'door', district: 'suburb' },
    // s4
    { id: 'a4shop1', x: -197, z: -40.5, rot: 0, w: 10, d: 8, type: 'shop', roof: 'gable', front: 'open', district: 'suburb', awning: true },
    { id: 'a4shop2', x: -180.4, z: -36, rot: -Math.PI / 2, w: 7, d: 7, type: 'shop', roof: 'gable', front: 'open', district: 'suburb' },
    { id: 'a4big', x: -186, z: 26, rot: S, w: 18, d: 11, type: 'shop', roof: 'xieshan', front: 'open', district: 'suburb', tables: 4 },
    // s5
    { id: 'a5west', x: -106, z: -16.5, rot: -Math.PI / 2, w: 12, d: 7, type: 'shop', roof: 'gable', front: 'open', district: 'suburb', awning: true },
    { id: 'a5fg1', x: -137, z: 21.8, rot: S, w: 17, d: 10, type: 'shop', roof: 'gable', front: 'shutters', district: 'suburb' },
    { id: 'a5fg2', x: -118.2, z: 23.4, rot: S, w: 13, d: 10, type: 'house', roof: 'xieshan', front: 'lattice', district: 'suburb' },
    // s6
    { id: 'a6fg1', x: -92.5, z: 22, rot: S, w: 11, d: 10, type: 'shop', roof: 'gable', front: 'open', district: 'suburb', tables: 3 },
    { id: 'a6fg2', x: -80, z: 29, rot: S, w: 12, d: 9, type: 'house', roof: 'xieshan', front: 'lattice', district: 'suburb' },
    // s7 – shops along the north bank, facing the moored boats
    { id: 'a7n1', x: -46, z: -42.5, rot: 0, w: 11, d: 7, type: 'shop', roof: 'gable', front: 'open', district: 'bank', tables: 2 },
    { id: 'a7n2', x: -33.5, z: -42.5, rot: 0, w: 11, d: 7, type: 'shop', roof: 'gable', front: 'open', district: 'bank', awning: true },
    { id: 'a7n3', x: -21, z: -42, rot: 0, w: 10, d: 7, type: 'shed', roof: 'gable', front: 'open', district: 'bank', tables: 3 },
    // s8 – south bank below the bridge
    { id: 'a8s1', x: 5, z: 20, rot: S, w: 10, d: 9, type: 'shop', roof: 'gable', front: 'open', district: 'bank' },
    { id: 'a8s2', x: 19.6, z: 18, rot: S, w: 17, d: 9, type: 'shop', roof: 'gable', front: 'open', district: 'bank', tables: 4, umbrella: true },
    { id: 'a8s3', x: 37, z: 26.5, rot: S, w: 14, d: 9, type: 'house', roof: 'xieshan', front: 'lattice', district: 'bank' },
    // s9–s10 – north bank quays
    { id: 'a9eat', x: 96.3, z: -42.8, rot: 0, w: 10, d: 7, type: 'shed', roof: 'gable', front: 'open', district: 'bank', tables: 3 },
    { id: 'a10white', x: 122, z: -25, rot: 0, w: 10, d: 7, type: 'house', roof: 'gable', front: 'wall', district: 'bank' },
    { id: 'a10wine', x: 124, z: -44, rot: 0, w: 12, d: 8, type: 'shop', roof: 'xieshan', front: 'open', district: 'bank', caiLou: true, tables: 2, signs: [{ id: 'a10s', text: '美禄', dir: 'v', style: 'board', mount: 'stand', side: 1 }] },
  ];
  plan.skipped = [];
  for (const b of AN) { const f = { x: b.x, z: b.z, hw: b.w / 2 + 0.4, hd: b.d / 2 + 0.4, ry: b.rot }; if (!okSite(f, { roadGap: 0.2, waterGap: 1.5 })) { plan.skipped.push(b.id); continue; } add({ base: 0.4, colH: 3.3, ...b }); }
  plan.landmarks = L;

  // ------------------------------------------------------------------ generic buildings along roads
  const buildings = L.slice();
  const SHOP_SIGNS = ['酒', '茶坊', '饼', '药铺', '香铺', '肉', '鱼', '米', '布', '饭', '客店', '面', '果子', '杂货', '油', '香饮子', '神课', '看命', '决疑', '王家', '李家输卖', '美禄', '天之美禄', '新酒', '汤', '馒头', '刘家', '张家', '孙家', '曹家', '车', '纸马', '刀', '鞋', '帽', '花', '粉'];
  let signN = 0;
  const genSigns = (p) => (rng.chance(p) ? [{ id: 'g' + (signN++), text: rng.pick(SHOP_SIGNS), dir: rng.chance(0.75) ? 'v' : 'h', style: rng.pick(['board', 'board', 'light', 'light', 'red']), mount: rng.chance(0.6) ? 'stand' : 'plaque', side: rng.sign() }] : []);
  const district = (x, z) => (x < -262 ? 'city' : x < -5 ? 'suburb' : x < 205 ? 'bank' : 'country');
  const styleFor = (dist, w, d, nearRoad) => {
    const b = { district: dist, base: rng.range(0.25, 0.55) };
    if (dist === 'city') {
      b.type = rng.chance(0.82) ? 'shop' : 'house'; b.stories = rng.chance(0.28) && w > 9 ? 2 : 1;
      b.roof = rng.pick(['gable', 'gable', 'gable', 'xieshan', 'gableZ']); b.colH = rng.range(3.1, 3.7);
      b.front = b.type === 'shop' ? rng.pick(['open', 'open', 'shutters', 'lattice']) : rng.pick(['door', 'lattice']);
      b.awning = b.type === 'shop' && rng.chance(0.35); b.tables = b.type === 'shop' && rng.chance(0.25) ? rng.int(1, 4) : 0; b.signs = b.type === 'shop' ? genSigns(0.75) : [];
    } else if (dist === 'suburb' || dist === 'bank') {
      const r = rng.next();
      b.type = r < 0.55 ? 'shop' : r < 0.78 ? 'house' : r < 0.92 ? 'shed' : 'warehouse';
      b.stories = b.type === 'shop' && w > 10 && rng.chance(0.12) ? 2 : 1;
      b.roof = b.type === 'shed' ? rng.pick(['gable', 'thatch', 'thatch']) : rng.pick(['gable', 'gable', 'gable', 'xieshan', 'gableZ', 'thatch']);
      b.colH = rng.range(2.9, 3.5); b.front = b.type === 'shop' || b.type === 'shed' ? rng.pick(['open', 'open', 'shutters']) : rng.pick(['door', 'lattice', 'wall']);
      b.awning = (b.type === 'shop' || b.type === 'shed') && rng.chance(0.45); b.tables = b.front === 'open' && rng.chance(0.4) ? rng.int(1, 4) : 0;
      b.signs = b.type === 'shop' ? genSigns(0.5) : []; b.umbrella = b.type === 'shed' && rng.chance(0.4);
    } else {
      b.type = rng.chance(0.82) ? 'farm' : 'house'; b.stories = 1; b.roof = b.type === 'farm' ? rng.pick(['thatch', 'thatchHip']) : 'gable';
      b.colH = rng.range(2.3, 2.8); b.front = 'door'; b.awning = false; b.tables = 0; b.signs = [];
    }
    return b;
  };
  const lineRoad = (road, o) => {
    const pl = road.line; const hw = road.width / 2;
    for (const side of o.sides || [-1, 1]) {
      let s = rng.range(0, 4);
      while (s < pl.length - 2) {
        const w = rng.range(o.wMin, o.wMax), d = rng.range(o.dMin, o.dMax);
        const a = pl.at(Math.min(pl.length, s + w / 2));
        const nx = -a.dz * side, nz = a.dx * side;
        const off = hw + o.setback + rng.range(0, o.jit || 0.6) + d / 2;
        const f = { x: a.x + nx * off, z: a.z + nz * off, hw: w / 2 + 0.25, hd: d / 2 + 0.25, ry: Math.atan2(-nx, -nz) };
        const dist = district(f.x, f.z);
        if ((o.only && !o.only.includes(dist)) || !okSite(f)) { s += 2.5; continue; }
        if (o.skip && rng.chance(o.skip)) { s += w + 3; continue; }
        const b = { x: f.x, z: f.z, rot: f.ry, w, d, ...styleFor(dist, w, d, true) };
        b.fp = f; fpAdd(f); buildings.push(b);
        s += w + (rng.chance(o.alley || 0.15) ? rng.range(2.5, 5) : rng.range(0.2, 0.8));
        // second row behind
        if (o.rows > 1 && rng.chance(o.row2 || 0.6)) {
          const w2 = rng.range(o.wMin, o.wMax), d2 = rng.range(o.dMin, o.dMax);
          const off2 = off + d / 2 + rng.range(2, 5) + d2 / 2;
          const f2 = { x: a.x + nx * off2, z: a.z + nz * off2, hw: w2 / 2 + 0.25, hd: d2 / 2 + 0.25, ry: f.ry + (rng.chance(0.3) ? Math.PI / 2 * rng.sign() : 0) };
          if (okSite(f2)) { const b2 = { x: f2.x, z: f2.z, rot: f.ry, w: w2, d: d2, ...styleFor(district(f2.x, f2.z), w2, d2, false) }; b2.front = rng.pick(['door', 'wall', 'lattice']); b2.signs = []; b2.tables = 0; b2.awning = false; b2.fp = f2; fpAdd(f2); buildings.push(b2); }
        }
      }
    }
  };
  const R = plan.road;
  lineRoad(R.city, { wMin: 8, wMax: 14, dMin: 9, dMax: 13, setback: 0.4, rows: 2, row2: 0.85, alley: 0.12 });
  lineRoad(R.cityN, { wMin: 8, wMax: 13, dMin: 9, dMax: 12, setback: 0.4, rows: 2, row2: 0.7 });
  lineRoad(R.cityS, { wMin: 8, wMax: 13, dMin: 9, dMax: 12, setback: 0.4, rows: 2, row2: 0.7 });
  lineRoad(R.cityN2, { wMin: 8, wMax: 13, dMin: 9, dMax: 12, setback: 0.4, rows: 2, row2: 0.6 });
  lineRoad(R.cityS2, { wMin: 8, wMax: 13, dMin: 9, dMax: 12, setback: 0.4, rows: 2, row2: 0.6 });
  lineRoad(R.sub, { wMin: 8, wMax: 14, dMin: 8, dMax: 12, setback: 0.6, rows: 2, row2: 0.55, alley: 0.25 });
  lineRoad(R.subN1, { wMin: 7, wMax: 12, dMin: 7, dMax: 10, setback: 0.8, rows: 1, skip: 0.3 });
  lineRoad(R.subN2, { wMin: 7, wMax: 12, dMin: 7, dMax: 10, setback: 0.8, rows: 1, skip: 0.2 });
  lineRoad(R.subS1, { wMin: 7, wMax: 12, dMin: 7, dMax: 10, setback: 0.8, rows: 1, skip: 0.35 });
  lineRoad(R.subS2, { wMin: 7, wMax: 12, dMin: 7, dMax: 10, setback: 0.8, rows: 1, skip: 0.35 });
  lineRoad(R.nbE, { wMin: 8, wMax: 14, dMin: 8, dMax: 11, setback: 0.8, rows: 2, row2: 0.6, alley: 0.25 });
  lineRoad(R.nbW, { wMin: 8, wMax: 13, dMin: 8, dMax: 11, setback: 0.8, rows: 2, row2: 0.5, alley: 0.3 });
  lineRoad(R.sbE, { wMin: 8, wMax: 13, dMin: 8, dMax: 11, setback: 0.6, rows: 2, row2: 0.5, alley: 0.3 });
  lineRoad(R.cA, { wMin: 7, wMax: 11, dMin: 6, dMax: 8, setback: 3, jit: 6, rows: 1, skip: 0.82 });
  lineRoad(R.cB, { wMin: 7, wMax: 11, dMin: 6, dMax: 8, setback: 3, jit: 6, rows: 1, skip: 0.8 });
  // scattered farmsteads in the outer countryside & suburbs
  for (let i = 0; i < 70; i++) {
    const x = rng.range(-240, 500), z = rng.chance(0.5) ? rng.range(-260, -70) : rng.range(70, 260);
    if (x > -262 && x < -250) continue;
    const w = rng.range(7, 11), d = rng.range(5.5, 8); const f = { x, z, hw: w / 2 + 0.3, hd: d / 2 + 0.3, ry: rng.range(-0.3, 0.3) };
    if (!okSite(f, { roadGap: 2 })) continue;
    const b = { x, z, rot: f.ry, w, d, ...styleFor('country', w, d, false) }; b.fp = f; fpAdd(f); buildings.push(b);
  }
  // dense city blocks beyond the painted band (filler courtyards)
  for (let i = 0; i < 260; i++) {
    const x = rng.range(-495, -270), z = rng.range(-280, 280);
    const w = rng.range(8, 13), d = rng.range(8, 12); const f = { x, z, hw: w / 2 + 0.6, hd: d / 2 + 0.6, ry: rng.chance(0.5) ? 0 : Math.PI / 2 };
    if (!okSite(f, { roadGap: 1.5 })) continue;
    const b = { x, z, rot: f.ry + (rng.chance(0.5) ? Math.PI : 0), w, d, ...styleFor('city', w, d, false) }; b.front = rng.pick(['door', 'wall', 'lattice']); b.signs = []; b.tables = 0; b.awning = false; b.fp = f; fpAdd(f); buildings.push(b);
  }
  plan.buildings = buildings;

  // ------------------------------------------------------------------ trees
  const trees = [];
  const treeOk = (x, z, r = 2.6, wgap = 1.5) => {
    if (water.sample(x, z) < wgap || roadF.sample(x, z) < 0.6) return false;
    return !fpHit({ x, z, hw: r, hd: r, ry: 0 });
  };
  const addTree = (x, z, type, scale = 1, force = false) => {
    if (!force && !treeOk(x, z)) return false;
    trees.push({ x, z, type, scale: scale * rng.range(0.85, 1.15), rot: rng.range(0, Math.PI * 2), seed: rng.int(0, 1e6) });
    return true;
  };
  // painting-specific trees
  // trees read off the painting (trunk positions), section by section
  const T0 = [
    // s0
    [[-387.7, -5.5], 'willow', 1.3], [[-355, -9], 'leafy', 1.35], [[-386.9, 14.7], 'bare', 0.9], [[-384, 33.6], 'willow', 1.3], [P(0, 560, 330), 'willow', 1.1], [[-372, -27], 'leafy', 1.1],
    // s1
    [[-309, 33.6], 'willow', 1.3], [[-356, -40], 'willow', 1.2],
    // s2
    [[-285.1, -7.4], 'willow', 1.45], [[-270, 24], 'bare', 1.1], [[-272, 34], 'willow', 1.2], [[-283, -42], 'willow', 1.2], [[-277, -36], 'bare', 1.0],
    // s3 – grove outside the gate, big willows by the flat bridge
    [[-240.8, 1.0], 'willow', 1.45], [[-236.4, 1.0], 'willow', 1.4], [[-229.1, -1.1], 'willow', 1.3], [[-225.9, -1.1], 'leafy', 1.25], [[-234, -14], 'willow', 1.3], [[-218.2, -27.1], 'willow', 1.3], [[-207.3, 1.0], 'willow', 1.3],
    [[-243.7, 33.6], 'willow', 1.3], [[-238.2, 29.7], 'willow', 1.2], [[-209.1, 33.6], 'willow', 1.2], [[-216.4, -36], 'leafy', 1.2],
    // s4 – three pollarded old willows in a row, trees left and below
    [[-199.3, -12.1], 'willow', 1.3], [[-194.6, -21.6], 'willow', 1.3], [[-200, -25.5], 'leafy', 1.2], [[-175.5, -13], 'oldWillow', 1.5], [[-171.5, -12.5], 'oldWillow', 1.5], [[-167.5, -12], 'oldWillow', 1.45],
    [[-173.1, 33.6], 'willow', 1.3], [[-200, 33.6], 'bare', 1.1],
    // s5
    [[-143.5, -9.3], 'oldWillow', 1.55], [[-150, -40], 'willow', 1.2], [[-145, -35], 'bare', 1.1], [[-129.1, -25.5], 'willow', 1.25], [[-109, 5], 'bare', 1.3], [[-117.5, -30], 'willow', 1.15],
    // s6
    [[-80, 10], 'bare', 1.2], [[-58, -3.6], 'willow', 1.2], [[-52, -4], 'willow', 1.15], [[-69.1, 33.6], 'bare', 1.1], [[-61.8, 32], 'bare', 1.1], [[-100, -18], 'willow', 1.2],
    // s8 – willows on the south bank
    [[45, 14], 'oldWillow', 1.35], [[29.5, 14], 'willow', 1.25],
    // s9
    [[66, -29.4], 'oldWillow', 1.3], [[50, 15.5], 'willow', 1.2],
    // s12
    [[210.9, -15.3], 'willow', 1.1], [[213.5, -14.5], 'willow', 1.05], [[226.1, -16.8], 'willow', 1.3], [[229, -19.2], 'willow', 1.2], [[241, -25.5], 'willow', 1.2], [[246.5, -27], 'willow', 1.2],
    [[243, 4], 'willow', 1.45], [[213, 10], 'oldWillow', 1.6], [[221.8, 10], 'bare', 0.7], [[225.4, 13.9], 'bare', 0.7], [[220, 6], 'bare', 0.65], [[257, -4], 'willow', 1.2],
    // s13 – the great pollarded willows
    [[263.5, 15.5], 'oldWillow', 1.4], [[267.5, 13.5], 'oldWillow', 1.35], [[272.5, 24.5], 'oldWillow', 1.6], [[280, 22], 'oldWillow', 1.55], [[284, 23.4], 'oldWillow', 1.5], [[289.5, 18.2], 'oldWillow', 1.5], [[260, -27.6], 'oldWillow', 1.3],
    [[281.8, -17.6], 'bare', 1.2], [[287.2, -21.6], 'bare', 1.25], [[292.7, -19.2], 'bare', 1.2], [[300, -26.6], 'bare', 1.2], [[302.9, -25.5], 'bare', 1.25],
    // s14 – bare trees in front of the village
    [[308, -4.2], 'bare', 1.3], [[310.9, -2.6], 'bare', 1.35], [[313.4, -4.5], 'bare', 1.25], [[316.3, -4.2], 'bare', 1.3], [[322.9, 3.4], 'bare', 1.4], [[325.4, 3.8], 'bare', 1.3], [[328, 3.4], 'bare', 1.35],
    [[338, -11], 'oldWillow', 1.3], [[345.5, -9.8], 'oldWillow', 1.2], [[347.2, -13], 'bare', 1.25], [[352, -15], 'bare', 1.3], [[352, -6], 'bare', 1.2], [[318, -24], 'bare', 1.2], [[327, -26], 'bare', 1.3],
    // s15 – the misty start of the scroll
    [[355.5, 3.0], 'bare', 1.3], [[368, -3.5], 'bare', 1.35], [[379, -7.5], 'bare', 1.3], [[369, -11], 'bare', 1.2], [[372, -15], 'bare', 1.2], [[384, -12], 'bare', 1.15],
  ];
  for (const [p, t, s] of T0) addTree(p[0], p[1], t, s, true);
  // riverbank willows
  const bankTrees = (line, getW, step, prob, types, minD, maxD) => {
    for (let s = 0; s < line.length; s += step * rng.range(0.7, 1.3)) {
      const a = line.at(s); const w = getW(a);
      for (const side of [-1, 1]) {
        if (!rng.chance(prob)) continue;
        const off = w / 2 + rng.range(minD, maxD);
        const x = a.x - a.dz * side * off, z = a.z + a.dx * side * off;
        if (Math.hypot(x - B.cx, z - B.cz) < B.half + 6) continue;
        if (line !== plan.riverLine && x > 255 && x < 395 && z > -2) continue;
        if (x < WORLD.x0 + 5 || x > WORLD.x1 - 5 || z < WORLD.z0 + 5 || z > WORLD.z1 - 5) continue;
        const t = rng.pick(types); addTree(x, z, t, rng.range(0.95, 1.3));
      }
    }
  };
  bankTrees(plan.riverLine, (a) => a.w, 10, 0.75, ['willow', 'willow', 'willow', 'oldWillow', 'leafy'], 2.2, 6);
  for (const s of plan.streams) bankTrees(s.line, (a) => a.w, s.id === 'stream' ? 15 : 12, s.id === 'stream' ? 0.4 : 0.7, s.id === 'ditch' ? ['willow', 'willow', 'leafy'] : ['bare', 'bare', 'willow'], 1.5, 5);
  // street trees between buildings
  for (const r of roads) {
    if (r.kind === 'gate' || r.kind === 'path') continue;
    const pl = r.line; const dens = r.kind === 'city' ? 0.12 : r.kind === 'suburb' ? 0.3 : r.kind === 'bank' ? 0.3 : 0.5;
    for (let s = 0; s < pl.length; s += rng.range(8, 16)) {
      const a = pl.at(s);
      for (const side of [-1, 1]) {
        if (!rng.chance(dens)) continue;
        const off = r.width / 2 + rng.range(1.2, 3.5);
        const x = a.x - a.dz * side * off, z = a.z + a.dx * side * off;
        const t = r.kind === 'country' ? (x > 290 ? rng.pick(['bare', 'bloom', 'tall']) : rng.pick(['bare', 'bloom', 'willow', 'oldWillow', 'tall'])) : rng.pick(['willow', 'willow', 'leafy', 'bloom', 'oldWillow']);
        addTree(x, z, t, rng.range(0.9, 1.25));
      }
    }
  }
  // groves & scattered trees
  for (let i = 0; i < 2600; i++) {
    const x = rng.range(-250, 500), z = rng.range(-285, 285);
    const country = x > 205; const band = z > -60 && z < 45;
    const p = country ? (band ? (x > 300 ? 0.12 : 0.1) : 0.35) : (band ? 0.12 : 0.22);
    if (!rng.chance(p)) continue;
    // cluster around noise
    if (fbm(noise, x * 0.015, z * 0.015, 3) < (country ? -0.15 : 0.05)) continue;
    let type;
    if (country) type = x > 290 ? rng.pick(['bare', 'bloom', 'bare', 'tall']) : rng.pick(['bare', 'willow', 'oldWillow', 'tall', 'bloom']);
    else type = rng.pick(['willow', 'leafy', 'bloom', 'bare', 'tall', 'oldWillow']);
    addTree(x, z, type, rng.range(0.8, 1.3));
  }
  // city courtyard trees
  for (let i = 0; i < 160; i++) { const x = rng.range(-495, -268), z = rng.range(-280, 280); if (rng.chance(0.5)) addTree(x, z, rng.pick(['leafy', 'willow', 'bloom', 'tall']), rng.range(0.8, 1.2)); }
  // no trunk may stand inside a house (all buildings can be entered)
  const inHouse = (t) => plan.buildings.some((b) => { const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0); const dx = t.x - b.x, dz = t.z - b.z; const lx = dx * c - dz * s, lz = dx * s + dz * c; return Math.abs(lx) < b.w / 2 + 0.9 && Math.abs(lz) < b.d / 2 + 0.9; });
  plan.trees = trees.filter((t) => !inHouse(t));

  // ------------------------------------------------------------------ boats [x, z, type, dir('up'|'down'), opts]
  const boatSpecs = [
    // s6 – five boats stacked along the south-west bank, two under way, one moored opposite
    [-86.2, -34.2, 'grain', 'up'], [-87.3, -29.5, 'cargo', 'up'], [-86.6, -24.3, 'grain', 'up'], [-82.2, -15.3, 'grain', 'up'], [-83, -40.9, 'small', 'up'],
    [-73.1, -27.1, 'cargo', 'up', { move: 0.3, poling: true }], [-66.2, -37.3, 'grain', 'up', { move: 0.35, mast: true }], [-55.7, -31.4, 'cargo', 'down'],
    // s7 – moored along the north bank
    [-46, -34, 'passenger', 'down'], [-30, -33.5, 'grain', 'down', { sail: 'furled' }], [-16, -33, 'cargo', 'down'],
    // s8 – the boat lowering its mast at the bridge; moored boats
    [18.5, -22.5, 'grain', 'up', { bridgeBoat: true, mast: true }], [32, -27, 'passenger', 'down'], [44, -27, 'cargo', 'down'], [52, -24.5, 'grain', 'down', { sail: 'reefed' }], [27, -4.5, 'cargo', 'down'], [42, -8, 'small', 'down'],
    // s9
    [82, -12, 'passenger', 'up', { towed: true, move: 0.25 }], [70, 0, 'cargo', 'down', { move: 0.2, poling: true }], [72, 20, 'grain', 'down'], [97, 0, 'cargo', 'down', { poling: true }],
    // s10–s11 – grain boats at the quays
    [113, -11, 'grain', 'down', { sail: 'reefed' }], [133, -9, 'cargo', 'down'], [146, -8, 'grain', 'down'], [111, -15, 'small', 'down'],
    [158, -6, 'cargo', 'up'], [181, 12, 'grain', 'down'], [196, 20, 'grain', 'down'],
    // beyond the painted band
    [-92, -120, 'grain', 'down', { move: 0.45, sail: 'set' }], [-90, -160, 'cargo', 'down'], [205, 110, 'grain', 'up', { sail: 'furled' }], [214, 160, 'cargo', 'up', { move: 0.3 }], [100, 30, 'small', 'down', { move: 0.6 }],
    // s14–s15 – the countryside stream
    [366.5, 9, 'small', 'down', { stream: true }], [330, 30, 'small', 'down', { stream: true }],
  ];
  plan.boats = boatSpecs.map(([x, z, type, dir, o = {}]) => placeBoat(plan, x, z, type, dir, o, rng));

  // ------------------------------------------------------------------ props
  plan.stalls = [];
  for (const [x, z, kind, rot = 0] of [
    [-356, -5.5, 'umbrella'], [-354.3, -9.5, 'umbrella'], [-350, -10, 'umbrella'], [-315, 12, 'umbrella'], [-340, -6, 'table'], [-352, 11, 'awning'], [-302, 9, 'table'],
    [-206, -1, 'awning'], [-222, 2.6, 'table'], [-218, 2.6, 'table'], [-214, 2.6, 'table'], [-182, -27, 'awning'], [-196.6, -7.5, 'umbrella'], [-201.4, -4, 'umbrella'], [-120, 8, 'table'],
    [-33.5, -2, 'awning'], [-28, -2.5, 'awning'], [-22.8, -6.6, 'umbrella'], [-18, -8, 'awning'], [-10.3, -5.8, 'umbrella'], [-17, 7, 'umbrella'], [-13.5, 6, 'umbrella'], [-38, 4, 'table'],
    [5, 6.5, 'umbrella', -0.3], [178, -14, 'umbrella', 0.3], [186, -16, 'table', 0.2]]) {
    const [wares, goods] = STALL_STOCK[plan.stalls.length % STALL_STOCK.length];
    plan.stalls.push({ x, z, rot, kind, wares, goods });
  }
  plan.props = [
    { type: 'well', x: -362, z: -2.5 },
    { type: 'caiLouSolo', x: -36.5, z: 9, rot: Math.PI }, // wine flag pole near 十千脚店
    { type: 'flagpole', x: -37, z: 9.5, text: 'xinjiu' },
    { type: 'crowPole', x: -33, z: -11.5 },
    { type: 'jarPile', x: -287, z: -33 },
    { type: 'sacks', x: 178.5, z: -12.5 }, { type: 'sacks', x: 104, z: -27 }, { type: 'sacks', x: 163, z: -29 },
    { type: 'haystack', x: 222, z: -28 }, { type: 'haystack', x: 208, z: -21 }, { type: 'haystack', x: 335, z: -40 }, { type: 'haystack', x: 260, z: -2 },
    { type: 'wheels', x: -110, z: -6.5 },
    { type: 'flatBridge', x: -222, z: 24, len: 19, rot: 0 },
    { type: 'plankBridge', x: 363.5, z: 0.5, len: 14, rot: 0 },
    { type: 'plankBridge', x: 363.8, z: -22.6, len: 12, rot: 0.086 },
  ];
  plan.fences = [
    [[245, 1], [245, 11], [258, 11], [258, 1]], [[208, -19], [208, -14], [222, -14]], [[300, -10], [300, -20]], [[311, -9.5], [347, -9.5]],
    [[-170, -21], [-167, -21]],
  ];

  // ------------------------------------------------------------------ regions for HUD (by painting s)
  plan.regions = REGIONS;
  return plan;

  function xz(x, z) { return { x, z }; }
}

function placeBoat(plan, x, z, type, dir, o, rng) {
  const line = o.stream ? plan.streams[0].line : plan.riverLine;
  const n = line.nearest(x, z); const a = line.at(n.s);
  const dims = { grain: [22, 5.2], cargo: [17, 4.6], passenger: [20, 4.8], small: [8, 2.2] }[type];
  const hw = (a.w || 20) / 2; const maxOff = Math.max(0, hw - dims[1] * 0.75 - 1.5);
  const off = clamp(n.d, 0, maxOff) * n.side;
  const px = a.x - a.dz * off, pz = a.z + a.dx * off;
  let hx = a.dx, hz = a.dz; if (dir === 'up') { hx = -hx; hz = -hz; }
  return { x: px, z: pz, heading: Math.atan2(hx, hz), type, len: dims[0], beam: dims[1], s: n.s, off, dir, stream: !!o.stream, ...o, seed: rng.int(0, 1e6) };
}

// Regions, by painting coordinate s (0 = left/city end, 1 = right/countryside start). The scroll is read right-to-left.
export const REGIONS = [
  { s0: 0.885, s1: 1.01, name: '郊野晨雾', sub: '汴京东郊 · 疏林薄雾', text: '卷首。早春的东郊，疏林尚未发叶，晨雾笼着河滩。五头毛驴驮着木炭，正踏着小路往城里去。' },
  { s0: 0.76, s1: 0.885, name: '清明归途', sub: '扫墓归来 · 柳枝插轿', text: '清明时节，扫墓归来的轿子上插着柳枝，骑马的仆从前呼后拥。路边老柳虬曲，村舍外黄牛卧息。' },
  { s0: 0.6, s1: 0.76, name: '汴河漕运', sub: '码头 · 纤夫 · 漕船', text: '汴河是北宋东京的命脉，江淮的粮米经此运抵京城。码头上脚夫扛着粮袋，纤夫拉着客船逆流而上。' },
  { s0: 0.49, s1: 0.6, name: '虹桥', sub: '木构飞桥 · 大船过桥', text: '全卷的高潮。无柱的木拱桥飞跨汴河，桥上摊贩林立、行人摩肩。桥下一艘大船正急着放倒桅杆，船上桥上一片呼喊。' },
  { s0: 0.43, s1: 0.49, name: '桥头市集', sub: '十千脚店 · 彩楼欢门', text: '虹桥南头最热闹的去处。十千脚店扎起高耸的彩楼欢门，酒旗上写着“新酒”，摊贩支起大伞叫卖。' },
  { s0: 0.3, s1: 0.43, name: '城郊街市', sub: '茶坊 · 车铺 · 饭庄', text: '从虹桥到城门的长街。茶坊里有人闲坐，车铺在修车轮，牛拉的太平车、两人抬的轿子在街上缓缓而行。' },
  { s0: 0.17, s1: 0.3, name: '城门内外', sub: '城楼 · 驼队 · 平桥', text: '高大的城门楼耸立在夯土墩台上。一支驼队正穿过门洞出城，门外古柳成荫，平桥上的人倚着栏杆看水。' },
  { s0: 0.085, s1: 0.17, name: '孙羊正店', sub: '城内最大的酒楼', text: '入城后最气派的酒楼。门前彩楼欢门扎得比屋檐还高，挂着“孙羊店”“正店”的招牌，后院里酒瓮堆积如山。' },
  { s0: -0.01, s1: 0.085, name: '十字街头', sub: '赵太丞家 · 刘家香铺', text: '卷尾的城内街市。赵太丞家医馆悬着药丸招牌，刘家沉檀香铺生意兴隆，十字路口人群围着听说书。' },
];
export function regionAt(s) { for (const r of REGIONS) if (s >= r.s0 && s < r.s1) return r; return REGIONS[0]; }
