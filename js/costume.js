import * as THREE from './three.js';
import { MeshBuilder, TAU } from './util.js';

// Accessories share the original garment vertex's bone weights and the
// character's draw call. Positions are in the template's own bind pose.
const SILK = 3, JADE = 12, BRASS = 13;
const WHITE = [1, 1, 1];

function hairpin(B, x, y, z, scale) {
  const p = (dx, dy, dz, r) => [x + dx*scale, y + dy*scale, z + dz*scale, r*scale];
  B.cur.kind = BRASS;
  B.tube([p(-0.11,-0.035,0,0.002), p(0.03,0,0,0.005), p(0.105,0.025,0,0.005)], 6, WHITE);
  const [cx, cy, cz] = p(0.115, 0.032, 0, 0);
  B.cur.kind = JADE;
  for (let k = 0; k < 5; k++) {
    const a = TAU*k/5;
    B.sphere(cx + Math.cos(a)*0.014*scale, cy + Math.sin(a)*0.014*scale, cz,
      0.010*scale, 8, 5, WHITE, 1, 1, 0.62);
  }
  B.cur.kind = BRASS;
  B.sphere(cx,cy,cz+0.006*scale,0.007*scale,8,5,WHITE);
  for (const dx of [0.095, 0.12]) {
    const h = dx > 0.10 ? 0.065 : 0.043;
    B.tube([p(dx,0.024,0,0.0017), p(dx+0.006,0.024-h,0.008,0.0015)], 5, WHITE);
    const [bx, by, bz] = p(dx+0.006,0.022-h,0.008,0);
    B.cur.kind = JADE;
    B.sphere(bx,by,bz,0.006*scale,8,5,WHITE,1.5);
    B.cur.kind = BRASS;
  }
}

function beltPendant(B, x, y, z, scale) {
  const p = (dx, dy, dz, r) => [x + dx*scale, y + dy*scale, z + dz*scale, r*scale];
  B.cur.kind = SILK;
  B.tube([p(0,0,0,0.005), p(0.007,-0.048,0.013,0.004), p(0.021,-0.086,0.027,0.004)], 6, WHITE);
  B.cur.kind = JADE;
  const ring = [];
  for (let k = 0; k <= 18; k++) {
    const a = TAU*k/18;
    ring.push(p(0.021+Math.cos(a)*0.028, -0.116+Math.sin(a)*0.031, 0.032, 0.0075));
  }
  B.tube(ring, 7, WHITE);
  B.cur.kind = BRASS;
  B.sphere(...p(0.021,-0.152,0.033,0.008), 8, 6, WHITE);
  B.cur.kind = SILK;
  const [tx, ty, tz] = p(0.021,-0.220,0.037,0);
  B.lathe(tx,ty,tz,[[0.012,0],[0.010,0.026],[0.004,0.052],[0.007,0.060],[0.003,0.066]]
    .map(([r,h]) => [r*scale,h*scale]), 8, WHITE);
}

export function makeOrnament(name, geo, template) {
  const pin = /woman/i.test(name);
  if (!pin && !/scholar|merchant/i.test(name)) return null;
  const { position, aDroop, aBoneIdx, aBoneW } = geo.attributes;
  const waist = template.rig.find(([bone]) => bone === 'spine')[2];
  const scale = template.hipH / 0.9;
  const head = template.rig.find(([bone]) => bone === 'head')[2];
  let anchor = -1, best = -Infinity;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const material = aDroop.array[4*i + 3] & 31;
    if (material !== (pin ? 4 : SILK)) continue;
    if (!pin && (z < waist[2]+0.035*scale || Math.abs(y-waist[1]) > 0.095*scale)) continue;
    const score = pin ? y - 1.2*Math.abs(z - head[2] + 0.085*scale) - 0.5*Math.abs(x) : z - 3*Math.abs(x-0.115*scale) - 4*Math.abs(y-waist[1]-0.01*scale);
    if (score > best) { anchor = i; best = score; }
  }
  if (anchor < 0) return null;
  const B = new MeshBuilder({ kind: 1 }, 320);
  const x = position.getX(anchor), y = position.getY(anchor), z = position.getZ(anchor);
  if (pin) hairpin(B, x, y-0.025*scale, z, scale);
  else beltPendant(B, x, y, z+0.008*scale, scale);
  const slice = attr => attr.array.slice(anchor*4, anchor*4 + 4);
  return { B, bones: slice(aBoneIdx), weights: slice(aBoneW) };
}

// Match the packed asset layout (half-float positions/UVs, signed-byte normals,
// unsigned-byte skin weights) so all instances and their shadow pass can share it.
export function attachOrnament(geo, ornament) {
  const { B, bones, weights } = ornament;
  const count = geo.attributes.position.count;
  const half = THREE.DataUtils.toHalfFloat;
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const size = attr.itemSize;
    const data = new attr.array.constructor((count + B.nv)*size);
    data.set(attr.array);
    for (let i = 0; i < B.nv; i++) {
      const k = (count+i)*size;
      switch (name) {
        case 'position': for (let j = 0; j < 3; j++) data[k+j] = half(B.pos[i*3+j]); break;
        case 'normal': for (let j = 0; j < 3; j++) data[k+j] = Math.round(127*THREE.MathUtils.clamp(B.nor[i*3+j],-1,1)); break;
        case 'uv': data[k] = half(B.uvs[i*2]); data[k+1] = half(B.uvs[i*2+1]); break;
        case 'aBoneIdx': data.set(bones, k); break;
        case 'aBoneW': data.set(weights, k); break;
        case 'aDroop': data[k+3] = B.ex.kind[i]; break;
      }
    }
    // Preserve Float16BufferAttribute and the normalization flag on byte attributes.
    attr.array = data;
    attr.count = count+B.nv;
  }
  const old = geo.index.array;
  const idx = count+B.nv > 65535 || old instanceof Uint32Array ?
    new Uint32Array(old.length+B.ni) : new Uint16Array(old.length+B.ni);
  idx.set(old);
  for (let i = 0; i < B.ni; i++) idx[old.length+i] = count+B.idx[i];
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
}
