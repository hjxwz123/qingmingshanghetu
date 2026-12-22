import * as THREE from './three.js';
import { MeshBuilder, RNG, lerp, clamp, smoothstep, mulc, jitter, TAU } from './util.js';
import { WATER_Y } from './layout.js';

// Each panel bellies between two stiff bamboo battens. The sheet at the clew
// and the halyard at the yard meet actual fittings on the hull and mast.
function battenedSail(W, cloth, mastZ, footY, height, setting) {
  const open = { set: 1, reefed: 0.63, furled: 0.12 }[setting];
  const angle = 0.74, alongX = Math.sin(angle), alongZ = -Math.cos(angle);
  const panels = 7;
  const point = (u,v) => {
    const span = lerp(7.0,5.3,v);
    const along = (u-0.24)*span + 0.26*v;
    const belly = Math.sin(Math.PI*u)*(0.07 + 0.33*open*Math.sin(Math.PI*v)
      + (0.07+0.17*open)*Math.abs(Math.sin(Math.PI*v*panels)));
    return [alongX*along - alongZ*belly, footY + height*0.23 + v*height*0.64*open
      + (u-0.24)*(0.28+v*1.18*open), mastZ + alongZ*along + alongX*belly];
  };
  const linen = setting === 'reefed' ? [0.70,0.46,0.26] : [0.82,0.68,0.47];
  for (let j=0; j<panels; j++) for (let k=0; k<2; k++) for (let i=0; i<12; i++) {
    const u = i/12, w = (i+1)/12, v = (j+k/2)/panels, t = v+0.5/panels;
    const col = mulc(linen, 0.93+0.08*Math.sin(j*17+Math.floor(i/3)*8));
    cloth.quad(point(u,v),point(w,v),point(w,t),point(u,t),col,[u*4,v*4,w*4,t*4]);
  }
  for (let j=0; j<=panels; j++) {
    const v = j/panels, r = j===0 || j===panels ? 0.055 : 0.029;
    W.tube(Array.from({length:9}, (_,i)=>[...point(i/8,v),r]),6,[1.2,0.95,0.63]);
    if (j%2===0) W.beam(point(1,v),[1.65,footY+0.10,mastZ-4.5],0.019,0.019,HULLD);
  }
  W.beam(point(0.24,1),[0,footY+height,mastZ+Math.sin(0.05)*height],0.027,0.027,HULLD);
}

// Hinged mast on the boat approaching 虹桥. The mast foot and the belaying
// points stay fixed to the ship while the head moves and the stays pay out.
class LoweringMast {
  constructor(mats, y, z, height, anchors) {
    this.root = new THREE.Group();
    this.pivot = new THREE.Group();
    this.pivot.position.set(0,y,z);
    this.root.add(this.pivot);
    this.height = height; this.elapsed = 0;
    const spar = new MeshBuilder(), pennon = new MeshBuilder();
    for (const side of [-1,1]) {
      spar.cyl([side*0.94,0,0],[side*0.06,height,0],0.12,0.07,10,HULLD,true);
      for (let i=0; i<3; i++) {
        const h=height-0.28-i*0.08;
        spar.cyl([side*0.09,h,0],[side*0.09,h+0.046,0],0.087,0.087,8,[1.19,0.9,0.55]);
      }
    }
    for (let i=1; i<=4; i++) {
      const t=i/5, half=lerp(0.94,0.06,t);
      spar.cyl([-half,height*t,0],[half,height*t,0],0.046,0.045,8,DECK,true);
    }
    pennon.quad([0,height-0.32,0],[0.65,height-0.37,0.16],[0.72,height-0.17,0.18],[0,height,0],[0.64,0.13,0.06]);
    pennon.tri([0.65,height-0.37,0.16],[1.27,height-0.27,0.28],[0.72,height-0.17,0.18],[0.56,0.12,0.06]);
    for (const [builder,material] of [[spar,mats.wood],[pennon,mats.cloth]]) {
      const mesh=new THREE.Mesh(builder.toGeometry(),material); mesh.castShadow=mesh.receiveShadow=true;
      this.pivot.add(mesh);
    }
    this.anchors=anchors.map(a=>new THREE.Vector3(...a));
    this.head=new THREE.Vector3(); this.direction=new THREE.Vector3(); this.up=new THREE.Vector3(0,1,0);
    this.segment=new THREE.Object3D();
    const rope = new THREE.MeshStandardMaterial({color:0x685541,roughness:0.94});
    this.stays=new THREE.InstancedMesh(new THREE.CylinderGeometry(0.019,0.019,1,5),rope,anchors.length);
    this.stays.frustumCulled=false; this.root.add(this.stays); this.pose(0);
  }
  pose(t) {
    const tilt=lerp(-0.20,-1.36,smoothstep(0.12,0.94,t));
    this.pivot.rotation.x=tilt;
    this.head.set(0,this.height*Math.cos(tilt),this.height*Math.sin(tilt)).add(this.pivot.position);
    for (let i=0; i<this.anchors.length; i++) {
      const a=this.anchors[i], d=this.direction.subVectors(this.head,a), length=d.length();
      const seg=this.segment;
      seg.position.copy(a).lerp(this.head,0.5); seg.scale.set(1,length,1);
      seg.quaternion.setFromUnitVectors(this.up,d.multiplyScalar(1/length)); seg.updateMatrix();
      this.stays.setMatrixAt(i,seg.matrix);
    }
    this.stays.instanceMatrix.needsUpdate=true;
  }
  update(dt,distance) {
    const previous=this.elapsed;
    if (distance<85) this.elapsed=Math.min(15,this.elapsed+dt);
    if (distance>125) this.elapsed=0;
    if (previous!==this.elapsed) this.pose(this.elapsed/15);
    return smoothstep(0.52,1,this.elapsed/15);
  }
}

// Song river boats: flat-bottomed hulls with transom bow & stern, arched mat covers, cabins, balanced rudder, A-frame mast.
const HULL = [0.5, 0.4, 0.32], HULLD = [0.32, 0.26, 0.2], DECK = [0.7, 0.62, 0.52], MATC = [0.95, 0.86, 0.66], CAB = [0.78, 0.68, 0.58];

export function buildBoat(spec, mats) {
  const rng = new RNG(spec.seed || 1);
  let loweringMast = null;
  const W = new MeshBuilder(null, 2048), M = new MeshBuilder(null, 512), Cl = new MeshBuilder(null, 256), La = new MeshBuilder(null, 128);
  W.uvScale = 0.5; M.uvScale = 0.6; Cl.uvScale = 0.7;
  const Lb = spec.len, Bb = spec.beam, small = spec.type === 'small';
  const D = small ? 0.85 : spec.type === 'cargo' ? 1.75 : 1.95; const draft = small ? 0.35 : 0.85;
  const hwOf = (s) => (Bb / 2) * (1 - 0.5 * Math.pow(Math.abs(2 * s - 1), 2.4));
  const sheer = (s) => D + (s < 0.5 ? 1.1 : 0.75) * Math.pow(Math.abs(2 * s - 1), 3) * (small ? 0.5 : 1);
  const rock = (s) => (small ? 0.25 : 0.6) * smoothstep(0.5, 1.0, Math.abs(2 * s - 1));
  const zOf = (s) => (s - 0.5) * Lb;
  const NS = small ? 18 : 28;
  const sec = (s) => { const hw = hwOf(s), sh = sheer(s), rb = rock(s); return [[0, rb], [0.55 * hw, rb + 0.03], [0.88 * hw, rb + 0.28 * (sh - rb)], [0.99 * hw, rb + 0.62 * (sh - rb)], [1.03 * hw, sh]]; };
  // hull shell: cross index c in -4..4
  const g = W.grid(8, NS, (i, j, o) => {
    const s = j / NS; const c = i - 4; const p = sec(s)[Math.abs(c)]; const sx = c < 0 ? -1 : 1;
    o[0] = p[0] * sx; o[1] = p[1]; o[2] = zOf(s); o[3] = c * 0.35; o[4] = zOf(s) * 0.5;
  }, HULL, false, (i, j) => { const c = Math.abs(i - 4); return c >= 3 ? HULL : mulc(HULLD, 1); });
  // inner face of the gunwale strakes (seen from the deck)
  W.grid(2, NS, (i, j, o) => { const s = j / NS; const hw = hwOf(s) * 1.0, sh = sheer(s); o[0] = (i - 1) * hw; o[1] = sh - 0.14; o[2] = zOf(s); o[3] = o[0] * 0.5; o[4] = o[2] * 0.5; }, DECK, true);
  // wales
  for (const sx of [1, -1]) {
    const pts = []; for (let j = 0; j <= NS; j++) { const s = j / NS; pts.push([sx * hwOf(s) * 1.04, sheer(s) - 0.05, zOf(s), 0.11]); }
    W.tube(pts, 5, HULLD, 0.5);
    const pts2 = []; for (let j = 0; j <= NS; j++) { const s = j / NS; pts2.push([sx * hwOf(s) * 1.0, rock(s) + 0.55 * (sheer(s) - rock(s)), zOf(s), 0.08]); }
    W.tube(pts2, 4, HULLD, 0.5);
  }
  // Overlapping upper strakes catch a thin shadow along the sheer.
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const t = 0.62 + k*0.12;
      const seam = [];
      for (let j = 0; j <= NS; j++) {
        const s = j/NS, hw = hwOf(s);
        const breadth = hw*lerp(0.99, 1.03, (t-0.62)/0.38);
        seam.push([side*(breadth+0.012), lerp(rock(s),sheer(s),t), zOf(s), small ? 0.015 : 0.023]);
      }
      W.tube(seam, 5, mulc(HULL, 1.22));
    }
    W.grid(1, NS, (i,j,o) => {
      const s = j/NS;
      o[0] = side*hwOf(s)*(1 + i*0.03); o[1] = sheer(s)-0.14+i*0.14;
      o[2] = zOf(s); o[3] = i*0.08; o[4] = o[2]*0.5;
    }, DECK, side > 0);
  }
  // transoms
  for (const s of [0, 1]) {
    const pts = sec(s); const z = zOf(s); const ctr = [0, (pts[0][1] + pts[4][1]) / 2, z];
    const ring = []; for (let c = -4; c <= 4; c++) { const p = pts[Math.abs(c)]; ring.push([p[0] * (c < 0 ? -1 : 1), p[1], z]); }
    for (let k = 0; k < ring.length - 1; k++) { if (s === 1) W.tri(ctr, ring[k], ring[k + 1], HULL); else W.tri(ctr, ring[k + 1], ring[k], HULL); }
    if (s === 1) W.tri(ctr, ring.at(-1), ring[0], HULL);
    else W.tri(ctr, ring[0], ring.at(-1), HULL);
    W.box(0, pts[4][1] - 0.35, z + (s === 1 ? 0.08 : -0.08), hwOf(s) * 2.1, 0.4, 0.16, HULLD);
  }
  const deckAt = (s) => sheer(s) - 0.14;
  // The mooring warp lies outside the crew lane and rises with the deck.
  const moor = 0.91, cx = hwOf(moor)*0.67, cz = zOf(moor);
  const coilRadius = small ? 0.19 : 0.34;
  const rope = [];
  for (let i = 0; i <= 72; i++) {
    const t = i/72, angle = t*TAU*3.15;
    const r = coilRadius*(0.24+0.76*t);
    const z = cz + Math.sin(angle)*r*1.15;
    rope.push([cx + Math.cos(angle)*r, deckAt(z/Lb+0.5)+0.025, z, small ? 0.012 : 0.022]);
  }
  M.tube(rope, 6, [1.16, 0.93, 0.60], 2);
  const cleatZ = cz + coilRadius*1.55, cleatY = deckAt(cleatZ/Lb+0.5);
  W.lathe(cx, cleatY, cleatZ, [[0.069,0], [0.052,0.12], [0.086,0.15], [0.086,0.18], [0,0.18]], 10, HULLD);
  const last = rope.at(-1);
  M.tube([last, [cx+0.15,cleatY+0.04,cleatZ-0.10,last[3]],
    [cx+0.04,cleatY+0.09,cleatZ,last[3]]], 5, MATC);
  const crew = []; const sp = (s, x, pose = 'stand', ry = 0, y = null) => crew.push({ x, y: y ?? deckAt(s), z: zOf(s), pose, ry });

  if (small) {
    // one arched canopy
    arch(M, -0.3 * Lb / 2, 0.2 * Lb / 2, hwOf(0.5) * 0.95, deckAt(0.5) + 0.25, 1.0, MATC);
    W.cyl([0.5, deckAt(0.1), zOf(0.06)], [1.6, draft - 0.3, zOf(-0.1)], 0.04, 0.04, 4, HULLD); // oar
    sp(0.12, 0.2, 'scull', Math.PI); if (rng.chance(0.6)) sp(0.85, 0, 'sit');
  } else {
    if (spec.type === 'passenger') {
      const s0 = 0.22, s1 = 0.84; const z0 = zOf(s0), z1 = zOf(s1); const hw = hwOf(0.5) * 0.86; const y0 = deckAt(0.5), h = 2.05;
      for (const sx of [1, -1]) {
        W.box(sx * hw, y0, (z0 + z1) / 2, 0.12, 0.8, z1 - z0, CAB);
        const n = Math.round((z1 - z0) / 1.25);
        for (let k = 0; k < n; k++) { const za = lerp(z0, z1, k / n) + 0.1, zb = lerp(z0, z1, (k + 1) / n) - 0.1; const x = sx * (hw + 0.07); const paper = (k + (sx > 0 ? 0 : 1)) % 3 === 0;
          if (sx > 0) La.quad([x, y0 + 0.8, zb], [x, y0 + 0.8, za], [x, y0 + h - 0.25, za], [x, y0 + h - 0.25, zb], [1, 1, 1], paper ? [0.5, 0, 1, 1] : [0, 0, 0.5, 1]);
          else La.quad([x, y0 + 0.8, za], [x, y0 + 0.8, zb], [x, y0 + h - 0.25, zb], [x, y0 + h - 0.25, za], [1, 1, 1], paper ? [0.5, 0, 1, 1] : [0, 0, 0.5, 1]);
          W.box(sx * hw, y0 + 0.8, za - 0.1, 0.14, h - 0.8, 0.12, CAB); }
        W.box(sx * hw, y0 + h - 0.25, (z0 + z1) / 2, 0.14, 0.25, z1 - z0, CAB);
      }
      W.box(0, y0, z0, hw * 2, h, 0.12, CAB); W.box(0, y0, z1, hw * 2, h, 0.12, CAB);
      // shallow roof with overhang
      M.grid(6, 2, (i, j, o) => { const t = i / 6; const x = (t * 2 - 1) * (hw + 0.5); const z = lerp(z0 - 0.5, z1 + 0.5, j / 2); o[0] = x; o[1] = y0 + h + 0.35 * Math.cos((t * 2 - 1) * 1.2); o[2] = z; o[3] = x * 0.6; o[4] = z * 0.6; }, MATC, true);
      M.grid(6, 2, (i, j, o) => { const t = i / 6; const x = (t * 2 - 1) * (hw + 0.5); const z = lerp(z0 - 0.5, z1 + 0.5, j / 2); o[0] = x; o[1] = y0 + h + 0.35 * Math.cos((t * 2 - 1) * 1.2) - 0.06; o[2] = z; o[3] = x * 0.6; o[4] = z * 0.6; }, mulc(CAB, 0.7), false);
      // railing on the foredeck
      for (const sx of [1, -1]) for (let s = 0.86; s < 0.97; s += 0.03) W.box(sx * hwOf(s) * 0.95, deckAt(s), zOf(s), 0.07, 0.8, 0.07, CAB);
      sp(0.9, 0.6, 'stand', 0); sp(0.15, -0.8, 'scull', Math.PI); sp(0.92, -0.8, 'stand', 0.4); sp(0.1, 0.6, 'stand', Math.PI);
    } else {
      // arched mat covers over the hold (several overlapping spans)
      const spans = spec.type === 'grain' ? [[0.3, 0.46], [0.44, 0.6], [0.58, 0.72]] : [[0.32, 0.5], [0.48, 0.66]];
      spans.forEach(([a, b2], k) => arch(M, zOf(a), zOf(b2), hwOf((a + b2) / 2) * 0.98, deckAt((a + b2) / 2) + 0.15, (spec.type === 'grain' ? 1.55 : 1.35) + k * 0.06, jitter(MATC, rng, 0.08)));
      // stern cabin with a low gable roof
      const cs0 = 0.1, cs1 = 0.29; const hw = hwOf(0.2) * 0.9; const y0 = deckAt(0.2), h = 1.95;
      W.box(0, y0, (zOf(cs0) + zOf(cs1)) / 2, hw * 2, h, zOf(cs1) - zOf(cs0), CAB, 't');
      for (const sx of [1, -1]) La.quad([sx * (hw + 0.01), y0 + 0.9, sx > 0 ? zOf(cs1) - 0.6 : zOf(cs0) + 0.6], [sx * (hw + 0.01), y0 + 0.9, sx > 0 ? zOf(cs0) + 0.6 : zOf(cs1) - 0.6], [sx * (hw + 0.01), y0 + 1.7, sx > 0 ? zOf(cs0) + 0.6 : zOf(cs1) - 0.6], [sx * (hw + 0.01), y0 + 1.7, sx > 0 ? zOf(cs1) - 0.6 : zOf(cs0) + 0.6], [1, 1, 1], [0, 0, 0.5, 1]);
      M.grid(2, 1, (i, j, o) => { const x = (i - 1) * (hw + 0.45); o[0] = x; o[1] = y0 + h + 0.55 - Math.abs(i - 1) * 0.55; o[2] = lerp(zOf(cs0) - 0.4, zOf(cs1) + 0.4, j); o[3] = x * 0.6; o[4] = o[2] * 0.6; }, MATC, true);
      M.grid(2, 1, (i, j, o) => { const x = (i - 1) * (hw + 0.45); o[0] = x; o[1] = y0 + h + 0.5 - Math.abs(i - 1) * 0.55; o[2] = lerp(zOf(cs0) - 0.4, zOf(cs1) + 0.4, j); o[3] = x * 0.6; o[4] = o[2] * 0.6; }, mulc(CAB, 0.6), false);
      // deck cargo
      if (rng.chance(0.6)) for (let k = 0; k < 6; k++) Cl.sphere(rng.range(-hw * 0.6, hw * 0.6), deckAt(0.82) + 0.2, zOf(0.78 + rng.range(-0.04, 0.06)), 0.4, 6, 4, jitter([0.85, 0.78, 0.62], rng, 0.08), 0.55, 1, 0.75);
      sp(0.86, 0.5, 'stand', 0); sp(0.08, 0.0, 'stand', Math.PI); sp(0.8, -0.8, 'stand', 0.3); if (rng.chance(0.5)) { const sm = spans[0]; sp((sm[0] + sm[1]) / 2, 0, 'stand', Math.PI / 2, deckAt((sm[0] + sm[1]) / 2) + 0.15 + (spec.type === 'grain' ? 1.55 : 1.35)); }
    }
    // balanced rudder & tiller
    const zs = zOf(0) - 0.25;
    W.box(0, rock(0) - 1.2, zs - 0.9, 0.14, 2.3, 1.7, HULLD);
    W.cyl([0, rock(0) - 1.0, zs], [0, sheer(0) + 0.9, zs], 0.13, 0.13, 6, HULLD);
    W.beam([0, sheer(0) + 0.7, zs], [0, sheer(0) + 0.9, zs + 2.4], 0.08, 0.08, HULLD);
    // sculling oar
    W.beam([0.9, sheer(0.05) + 0.3, zOf(0.04)], [2.6, rock(0.02) - 0.6, zOf(-0.12)], 0.09, 0.09, HULLD);
    // mast (A-frame) or towing post
    if (spec.mast || spec.type === 'grain') {
      const sm = spec.type === 'grain' ? 0.7 : 0.66; const zb = zOf(sm), yb = deckAt(sm); const Hm = spec.type === 'grain' ? 11 : 8.5;
      const anchors = [[0,sheer(1)+0.2,zOf(1)], [0,sheer(0)+0.5,zOf(0.05)],
        ...[-1,1].map(side=>[side*hwOf(0.45),sheer(0.45),zOf(0.45)])];
      if (spec.bridgeBoat) {
        const hinge=yb+1.53;
        for (const side of [-1,1]) {
          W.beam([side*1.20,yb,zb],[side*0.94,hinge+0.14,zb],0.21,0.25,HULL);
          W.beam([side*1.48,yb,zb+0.78],[side*0.94,hinge,zb],0.13,0.14,DECK);
        }
        W.cyl([-1.12,hinge,zb],[1.12,hinge,zb],0.105,0.105,10,HULLD,true);
        loweringMast=new LoweringMast(mats,hinge,zb,Hm-0.8,anchors);
      } else {
        const top=[0,yb+Math.cos(0.05)*Hm,zb+Math.sin(0.05)*Hm];
        for (const side of [-1,1]) W.cyl([side*0.95,yb,zb],top,0.11,0.07,8,HULLD);
        for (let k=1; k<4; k++) {
          const t=k/4, y=lerp(yb,top[1],t), z=lerp(zb,top[2],t), half=0.95*(1-t);
          W.beam([-half,y,z],[half,y,z],0.05,0.05,HULLD);
        }
        if (spec.sail) battenedSail(W,Cl,zb,yb,Hm,spec.sail);
        for (const anchor of anchors) W.beam(top,anchor,0.025,0.025,[0.25,0.22,0.18]);
      }
      if (spec.bridgeBoat) { for (let k = 0; k < 5; k++) sp(0.75 + k * 0.035, (k % 2 ? -1 : 1) * rng.range(0.6, 1.5), 'pole', rng.range(-0.5, 0.5)); sp(0.95, 0, 'wave', 0); sp(0.52, -0.6, 'wave', 0.2, deckAt(0.52) + 0.15 + 1.61); sp(0.38, 0.5, 'pole', -0.3, deckAt(0.38) + 0.15 + 1.55); }
    } else if (spec.towed) {
      W.cyl([0, deckAt(0.9), zOf(0.9)], [0, deckAt(0.9) + 5, zOf(0.9)], 0.1, 0.07, 6, HULLD);
    }
    if (spec.poling) { sp(0.9, 1.0, 'pole', -0.4); sp(0.93, -0.9, 'pole', 0.3); }
  }
  // a paper lamp hung at the stern for the night
  const G = new MeshBuilder(null, 64); let lamp = null;
  if (!small || rng.chance(0.5)) { const sl = small ? 0.22 : 0.16; const x = small ? 0 : hwOf(sl) * 0.6; const y = sheer(sl) + (small ? 0.9 : 1.6); const z = zOf(sl);
    W.cyl([x, sheer(sl) - 0.2, z], [x, y + 0.5, z], 0.025, 0.025, 4, [0.3, 0.25, 0.2]); G.sphere(x, y, z, 0.16, 8, 6, [1.0, 0.82, 0.52], 1.25); lamp = [x, y, z]; }
  const group = new THREE.Group();
  const add = (b, m, cast = true) => { if (b.empty) return; const mesh = new THREE.Mesh(b.toGeometry(), m); mesh.castShadow = cast; mesh.receiveShadow = true; group.add(mesh); };
  add(W, mats.wood); add(M, mats.mat); add(Cl, mats.cloth); add(La, mats.lattice, false); if (mats.glow) add(G, mats.glow, false);
  if (loweringMast) group.add(loweringMast.root);
  group.userData = { spec, crew, draft, loweringMast, bob: rng.range(0, 6.28), lamp };
  return group;
}

function arch(M, z0, z1, rw, y0, rise, col) {
  const ribs = Math.max(2, Math.ceil((z1-z0)/0.80));
  const sides = 18, rows = ribs*4;
  // Woven matting sags between the bamboo hoops and wraps over the comb.
  const hoop = (angle, z, slack = 0) => [Math.cos(angle)*(rw-slack*0.4),
    y0 + Math.sin(angle)*(rise-slack), z];
  M.grid(sides, rows, (i,j,o) => {
    const angle = Math.PI*i/sides, t = j/rows;
    const sag = 0.045*Math.sin(Math.PI*t*ribs)**2;
    const p = hoop(angle, lerp(z0,z1,t), sag);
    o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; o[3] = angle*rw*0.68; o[4] = p[2]*0.68;
  }, col);
  for (let k = 0; k <= ribs; k++) {
    const z = lerp(z0,z1,k/ribs), band = [];
    for (let j = 0; j <= sides; j++) band.push([...hoop(j*Math.PI/sides,z,-0.018), 0.029]);
    M.tube(band, 6, mulc(col, 0.60));
  }
  for (const side of [-1, 1]) M.cyl([side*rw,y0,z0-0.09], [side*rw,y0,z1+0.09], 0.045,0.045,8,MATC,true);
}

export class Boats {
  constructor(plan, mats, scene) {
    this.items = []; this.plan = plan;
    for (const spec of plan.boats) {
      const g = buildBoat(spec, mats); g.position.set(spec.x, WATER_Y - g.userData.draft, spec.z); g.rotation.y = spec.heading;
      if (g.userData.loweringMast) this.bridgeBoat = g;
      if (spec.move) {
        const line=spec.stream ? plan.streams[0].line : plan.riverLine;
        const sign=spec.dir==='up' ? -1 : 1;
        const toBridge=(line.nearest(plan.bridge.cx,plan.bridge.cz).s-spec.s)*sign;
        g.userData.reach=Math.min(65,toBridge>0 ? Math.max(0,toBridge-28-spec.len/2) : Infinity,
          sign>0 ? line.length-spec.s : spec.s);
        g.userData.travel=0;
      }
      scene.add(g); this.items.push(g);
    }
  }
  beginVisit() {
    if (!this.bridgeBoat) return;
    const {loweringMast,spec}=this.bridgeBoat.userData;
    loweringMast.elapsed=0; loweringMast.pose(0);
    this.bridgeBoat.position.x=spec.x; this.bridgeBoat.position.z=spec.z;
  }
  update(t, dt, camera) {
    for (const g of this.items) {
      const u = g.userData, s = u.spec;
      if (u.loweringMast) {
        const travel=u.loweringMast.update(dt,Math.hypot(camera.position.x-s.x,camera.position.z-s.z))*4.1;
        g.position.x=s.x+Math.sin(s.heading)*travel; g.position.z=s.z+Math.cos(s.heading)*travel;
      } else if (s.move) {
        const line = s.stream ? this.plan.streams[0].line : this.plan.riverLine;
        const sign = s.dir === 'up' ? -1 : 1;
        // Start at the surveyed mooring and leave the central bridge span to
        // the lowering-mast crew. Restart the trip only beyond viewing range.
        if (u.travel>=u.reach && camera.position.distanceTo(g.position)>230 &&
            Math.hypot(camera.position.x-s.x,camera.position.z-s.z)>230) u.travel=0;
        u.travel=Math.min(u.reach,u.travel+dt*s.move);
        const at=line.at(s.s+sign*u.travel);
        const lane=lerp(s.off,clamp(s.off,-at.w*0.19,at.w*0.19),smoothstep(0,24,u.travel));
        g.position.x = at.x - at.dz * lane; g.position.z = at.z + at.dx * lane;
        g.rotation.y = Math.atan2(at.dx * sign, at.dz * sign);
      }
      g.position.y = WATER_Y - u.draft + Math.sin(t * 0.9 + u.bob) * 0.035;
      g.rotation.z = Math.sin(t * 0.7 + u.bob * 1.3) * 0.012; g.rotation.x = Math.sin(t * 0.55 + u.bob * 0.7) * 0.008;
      g.updateMatrixWorld();
    }
  }
}
