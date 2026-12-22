import * as THREE from './three.js';
import { TAU, lerp, lin, mixc, mulc } from './util.js';

const BAMBOO = [1.32, 1.06, 0.72];
const TIMBER = [0.81, 0.64, 0.48];
const PAPER = lin(0xe9cd96);
const DYES = [0x526c75, 0xad6550, 0xc39d63, 0x758579, 0xc3aa84].map(hex => lin(hex));
const CELADON = lin(0x9fbca7);
const STONEWARE = lin(0x64483b);
const PORCELAIN = lin(0xe6decb);

// Oil-paper gores dip between the bamboo spokes. The narrow printed borders
// follow the same surface as the folds so they remain sharp at grazing angles.
export function parasol(K, x, foot, z, rimY, r, rng) {
  const panels = 16, rise = r * 0.37;
  const dye = rng.pick(DYES);
  const rings = [0.025, 0.29, 0.60, 0.81, 0.831, 0.89, 0.94, 0.953, 1];
  const point = (panel, along, t) => {
    const angle = (panel + along) * TAU / panels;
    const fold = Math.sin(Math.PI * along);
    const radius = r * t * (1 - 0.041 * fold * t);
    return [x + Math.cos(angle) * radius,
      rimY + rise * (1 - Math.pow(t, 1.42)) - fold * 0.085 * t,
      z + Math.sin(angle) * radius];
  };
  K.wood.cyl([x, foot, z], [x, rimY + rise + 0.10, z], 0.043, 0.035, 8, BAMBOO, true);
  K.wood.lathe(x, rimY + rise, z, [[0.11, 0], [0.115, 0.035], [0.068, 0.065], [0.032, 0.14], [0, 0.15]], 12, TIMBER);
  for (let p = 0; p < panels; p++) {
    const paper = mulc(dye, p % 2 ? 0.95 : 1.02);
    for (let j = 1; j < rings.length; j++) {
      const a = rings[j - 1], b = rings[j];
      const tint = j === 4 || j === 7 ? mixc(paper, PAPER, 0.67) : j === 6 ? mulc(paper, 0.78) : paper;
      for (let k = 0; k < 2; k++) {
        const u = k / 2, v = (k + 1) / 2;
        K.cloth.quad(point(p, u, a), point(p, v, a), point(p, v, b), point(p, u, b), tint,
          [p + u, a, p + v, b]);
      }
    }
    const rib = [0.03, 0.53, 1.015].map(t => {
      const [px, py, pz] = point(p, 0, t);
      return [px, py - 0.025, pz, 0.015];
    });
    K.wood.tube(rib, 5, BAMBOO);
    if (p % 2 === 0) K.wood.cyl([x, rimY + rise - 0.51, z], rib[1], 0.012, 0.012, 5, BAMBOO);
  }
}

export function stallAwning(K, w, d, backY, frontY, rng) {
  const dye = rng.pick(DYES);
  const panels = 6;
  const surface = (s, t) => [
    (s - 0.5) * w,
    lerp(backY, frontY, t) - 0.12 * Math.sin(Math.PI * t)
      - 0.06 * Math.sin(Math.PI * s) + 0.018 * Math.cos(TAU * s * panels),
    (t - 0.5) * d
  ];
  for (let k = 0; k < panels * 2; k++) {
    const a = k / (panels * 2), b = (k + 1) / (panels * 2);
    const tint = mixc(PAPER, dye, Math.floor(k / 2) % 3 === 0 ? 0.88 : 0.17);
    for (let j = 0; j < 4; j++) {
      const t = j / 4, u = (j + 1) / 4;
      K.cloth.quad(surface(a, u), surface(b, u), surface(b, t), surface(a, t), tint, [a * w, u * d, b * w, t * d]);
    }
    const left = surface(a, 1), right = surface(b, 1);
    const hem = (p, edge) => [p[0], p[1] - (edge % 2 ? 0.25 : 0.17), p[2] + 0.014];
    K.cloth.quad(hem(left, k), hem(right, k + 1), right, left, mulc(tint, 0.88));
  }
  for (const t of [0, 1]) K.wood.beam(surface(0, t), surface(1, t), 0.055, 0.065, BAMBOO);
}

// Split-bamboo blinds shade the outer dining bays. Individual slats leave
// thin slivers of light, with a wound lower rail and three binding cords.
export function bambooBlind(K, x, top, z, width, drop) {
  const cane = [1.17,0.98,0.68], tie = [0.38,0.29,0.18];
  const rows = Math.ceil(drop/0.049);
  for (let i=0; i<rows; i++) {
    const t=i/rows, y=top-drop*t;
    const sag=0.029*Math.sin(t*Math.PI);
    K.mat.box(x,y-0.040,z+sag,width,0.040,0.023,mulc(cane,0.87+0.13*Math.cos(4.1*i)));
  }
  const rollY=top-drop, r=0.087;
  K.mat.cyl([x-width/2-0.03,rollY,z],[x+width/2+0.03,rollY,z],r,r,12,cane,true);
  K.wood.cyl([x+width/2+0.06,rollY,z],[x-width/2-0.08,rollY,z],0.032,0.032,8,BAMBOO,true);
  for (const k of [-0.40,0,0.40]) {
    const xx=x+width*k;
    const pts=Array.from({length:7},(_,i)=>[xx,top-i*drop/6,z+0.015+0.029*Math.sin(Math.PI*i/6),0.010]);
    K.mat.tube(pts,4,tie);
    K.mat.cyl([xx-0.01,rollY,z],[xx+0.01,rollY,z],r+0.004,r+0.004,12,tie);
  }
}

function teaBowl(K, x, y, z, r, col) {
  K.glaze.lathe(x, y, z, [[r * 0.36, 0], [r * 0.38, 0.022], [r * 0.62, r * 0.27],
    [r * 0.91, r * 0.61], [r, r * 0.9], [r * 0.92, r * 0.91],
    [r * 0.79, r * 0.51], [r * 0.43, r * 0.25], [0, r * 0.23]], 20, mulc(col,0.74), col);
  K.glaze.lathe(x,y,z,[[r*0.985,r*0.855],[r*1.007,r*0.90],[r*0.925,r*0.915]],20,mixc(col,PAPER,0.53));
}

function wineFlask(K, x, y, z, s) {
  const profile = [[0.11, 0], [0.14, 0.025], [0.17, 0.20], [0.18, 0.31],
    [0.15, 0.39], [0.059, 0.43], [0.047, 0.53], [0.074, 0.55], [0.072, 0.57],
    [0.049, 0.57], [0.044, 0.52], [0, 0.50]];
  K.glaze.lathe(x, y, z, profile.map(([r, h]) => [r*s, h*s]), 24, mulc(CELADON,0.62), CELADON);
  const ring = (points, color) => K.glaze.lathe(x,y,z,points.map(([r,h]) => [r*s,h*s]),24,color);
  ring([[0.114,0.003],[0.143,0.025],[0.143,0.033]], lin(0xb39b76));
  ring([[0.167,0.351],[0.165,0.356],[0.162,0.361]], mulc(CELADON,0.66));
  ring([[0.072,0.551],[0.076,0.558],[0.073,0.571],[0.050,0.572]], mixc(CELADON,PAPER,0.5));
}

function produceTray(K, x, y, z, r, rng) {
  K.mat.lathe(x, y, z, [[0.75*r, 0], [0.82*r, 0.02], [r, 0.085], [r, 0.105],
    [r - 0.018, 0.11], [0.80*r, 0.045], [0, 0.04]], 16, BAMBOO);
  const fruit = (px, py, pz) => {
    const size = r * 0.23;
    K.dark.sphere(px, py, pz, size, 9, 6, lin(rng.pick([0xdb9850, 0xb8773d, 0xdca653])), 0.81);
    K.dark.lathe(px, py + size * 0.76, pz, [[size * 0.34, 0], [0.012, 0.01], [0.007, 0.021]], 5, lin(0x59633e));
  };
  for (let i = 0; i < 8; i++) {
    const a = TAU * i / 8;
    fruit(x + Math.cos(a) * r * 0.62, y + 0.05 + r * 0.16, z + Math.sin(a) * r * 0.62);
  }
  fruit(x, y + 0.05 + r * 0.16, z);
  fruit(x + 0.2*r, y + 0.05 + r * 0.45, z);
}

export function wares(K, x, y, z, width, depth, rng, kind) {
  const ends = width * 0.29;
  if (kind === 'tea') {
    teaBowl(K, x - width*0.21, y, z, 0.095, CELADON);
    teaBowl(K, x + width*0.24, y, z + depth*0.11, 0.085, PORCELAIN);
  } else if (kind === 'ceramics') {
    wineFlask(K, x - width*0.36, y, z, 0.88);
    wineFlask(K, x - width*0.135, y, z - depth*0.19, 0.68);
    for (let row = 0; row < 2; row++) for (let i = 0; i < 2; i++) {
      teaBowl(K, x + width * (0.12 + 0.25 * i), y, z + (row - 0.5) * depth * 0.42,
        Math.min(width * 0.103, depth * 0.20), row ? PORCELAIN : STONEWARE);
    }
  } else if (kind === 'cloth') {
    const radius = Math.min(0.11, depth * 0.14);
    for (let k = 0; k < 4; k++) {
      const pz = z + (k - 1.5) * radius * 2.05, py = y + radius;
      const half = width * (0.31 + (k % 2) * 0.07);
      K.cloth.cyl([x - half, py, pz], [x + half, py, pz], radius, radius, 14, DYES[k], true);
      for (const side of [-1, 1]) {
        const tie = x + side * half * 0.59;
        K.mat.cyl([tie - 0.014, py, pz], [tie + 0.014, py, pz], radius + 0.003, radius + 0.003, 12, BAMBOO);
        K.wood.cyl([x + side * half, py, pz], [x + side * (half + 0.025), py, pz], 0.027, 0.027, 8, TIMBER, true);
      }
      // MeshBuilder.cyl caps the far end only.
      K.cloth.cyl([x - half + 0.018, py, pz], [x - half - 0.001, py, pz], radius * 0.996, radius, 14, DYES[k], true);
    }
  } else if (kind === 'baskets') {
    for (const side of [-1, 1]) {
      const cx = x + side * ends, r = Math.min(width * 0.18, depth * 0.40);
      K.mat.lathe(cx, y, z, [[r*0.68, 0], [r, 0.24], [r*1.02, 0.26],
        [r*0.94, 0.27], [r*0.64, 0.03], [0, 0.03]], 16, BAMBOO);
      const handle = [];
      for (let j = 0; j <= 12; j++) {
        const a = Math.PI * j / 12;
        handle.push([cx + Math.cos(a) * r, y + 0.24 + Math.sin(a) * 0.22, z, 0.014]);
      }
      K.mat.tube(handle, 5, BAMBOO);
    }
  } else if (kind === 'candles') {
    for (let i = 0; i < 6; i++) {
      const px = x + (i % 3 - 1) * width * 0.24, pz = z + (Math.floor(i/3) - 0.5) * depth * 0.34;
      const h = rng.range(0.18, 0.32);
      K.dark.lathe(px, y, pz, [[0.052, 0], [0.05, h], [0.035, h+0.006], [0, h-0.004]], 10, PAPER);
      K.wood.cyl([px, y+h, pz], [px, y+h+0.016, pz], 0.004, 0.004, 4, TIMBER);
    }
  } else if (kind === 'paper') {
    for (let i = 0; i < 4; i++) {
      const px = x + (i % 2 - 0.5) * width * 0.46, pz = z + (Math.floor(i/2) - 0.5) * depth * 0.44;
      for (let j = 0; j < 4; j++) K.cloth.boxR(px, y + j*0.016, pz, width*0.35, 0.016, depth*0.38, rng.range(-0.07, 0.07), mulc(PAPER, 1 - 0.04*j));
    }
  } else if (['buns', 'cakes', 'sweets'].includes(kind)) {
    const r = Math.min(width * 0.22, depth * 0.45);
    const tint = kind === 'buns' ? PORCELAIN : kind === 'cakes' ? PAPER : lin(0xc49356);
    for (const side of [-1, 1]) {
      const cx = x + side * width * 0.25;
      K.mat.lathe(cx, y, z, [[r*0.96, 0], [r, 0.12], [r*0.94, 0.13], [r*0.93, 0.074], [0, 0.074]], 18, BAMBOO);
      if (kind === 'buns') {
        const vent = new THREE.Vector3(cx,y+0.13,z);
        if (K.mat.m) vent.applyMatrix4(new THREE.Matrix4().fromArray(K.mat.m));
        K.kit.steamSources.push(vent);
      }
      for (let j = 0; j < 6; j++) {
        const a = TAU*j/6, size = r*0.27;
        K.dark.sphere(cx + Math.cos(a)*r*0.62, y + 0.074 + size*0.52,
          z + Math.sin(a)*r*0.62, size, 9, 5, tint, kind === 'cakes' ? 0.57 : 0.83);
      }
    }
  } else {
    const r = Math.min(width * 0.22, depth * 0.44);
    for (const side of [-1, 1]) produceTray(K, x + side * width * 0.245, y, z, r, rng);
  }
}

export function vendorBench(K, x, y, z, w, d, h, rng, kind) {
  const wood = K.wood;
  const iw = w - 0.14, id = d - 0.12;
  for (const side of [-1, 1]) {
    for (const edge of [-1, 1]) wood.box(x + side * iw / 2, y, z + edge * id / 2, 0.08, h, 0.08, TIMBER);
    wood.box(x + side * iw / 2, y + 0.19, z, 0.065, 0.07, id, TIMBER);
    wood.box(x, y + h - 0.15, z + side * id / 2, iw, 0.13, 0.055, TIMBER);
  }
  wood.box(x, y + h - 0.065, z, w, 0.065, d, BAMBOO);
  const runner = mixc(rng.pick(DYES), PAPER, 0.2), left = x - w * 0.38, right = x + w * 0.28;
  const front = z + d / 2 + 0.008, top = y + h + 0.005;
  K.cloth.quad([left, top, front], [right, top, front], [right, top, z - d/2], [left, top, z - d/2], runner);
  K.cloth.quad([left, top - 0.19, front + 0.014], [right, top - 0.21, front + 0.014],
    [right, top, front], [left, top, front], runner);
  wares(K, x, top, z, w, d, rng, kind);
}
