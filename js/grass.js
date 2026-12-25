import * as THREE from './three.js';
import { mulberry32, smoothstep, clamp } from './util.js';
import { WORLD, WATER_Y } from './layout.js';
import { grassBlades } from './textures.js';

// Close-range ground cover that follows the camera: crossed-blade grass tufts on grassy ground, pebbles on bare earth.
export class GroundCover {
  constructor(scene, terr, plan, solidGrid, Q, uTime) {
    this.terr = terr; this.plan = plan; this.G = solidGrid; this.Q = Q;
    this.R = Q >= 1 ? 30 : 17; this.cell = Q >= 1 ? 0.5 : 0.7; this.maxN = Q >= 1 ? 14000 : 4500;
    // tuft geometry: three crossed quads, uv.y = 0 at the root
    const pos = [], uv = [], nor = [], idx = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI; const c = Math.cos(a) * 0.32, s = Math.sin(a) * 0.32; const b = pos.length / 3;
      pos.push(-c, 0, -s, c, 0, s, c, 0.5, s, -c, 0.5, -s); uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      for (let q = 0; q < 4; q++) nor.push(0, 1, 0);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(this.maxN * 3), 3); g.setAttribute('aTint', tint); this.tint = tint;
    const mat = new THREE.MeshStandardMaterial({ map: grassBlades(Q), alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.92 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute vec3 aTint; varying vec3 vTint;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
          float sw = uv.y * uv.y; float ph = uTime * 1.9 + ip.x * 0.37 + ip.z * 0.29;
          transformed.x += sw * (0.07 * sin(ph) + 0.03 * sin(ph * 2.7 + 1.3));
          transformed.z += sw * 0.05 * cos(ph * 1.3);
          vTint = aTint;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vTint;')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;'); // both sides of a blade catch the sky
    };
    const m = new THREE.InstancedMesh(g, mat, this.maxN); m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false; m.layers.set(1);
    scene.add(m); this.mesh = m;
    // pebbles
    const pg = new THREE.IcosahedronGeometry(0.026, 1); { const p = pg.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.22 * Math.sin(x * 170 + 1) * Math.cos(z * 140 + y * 90); p.setXYZ(i, x * k * 1.35, y * k * 0.55, z * k); } pg.computeVertexNormals(); }
    const pm = new THREE.MeshStandardMaterial({ color: 0x6e6353, roughness: 0.95 });
    this.peb = new THREE.InstancedMesh(pg, pm, Q >= 1 ? 1600 : 500); this.peb.count = 0; this.peb.frustumCulled = false; this.peb.receiveShadow = true; this.peb.layers.set(1); scene.add(this.peb);
    this.last = new THREE.Vector3(1e9, 0, 1e9); this.wallX = (plan.wall?.x ?? -257) + 8;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this.sp = terr.splatData; this.sw = terr.splatW; this.sh = terr.splatH;
  }
  hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  splat(x, z) {
    const i = clamp(Math.floor(x - WORLD.x0), 0, this.sw - 1), j = clamp(Math.floor(z - WORLD.z0), 0, this.sh - 1); const k = (j * this.sw + i) * 4;
    return [this.sp[k] / 255, this.sp[k + 1] / 255, this.sp[k + 2] / 255];
  }
  rebuild(cx, cz) {
    const R = this.R, C = this.cell; const i0 = Math.floor((cx - R) / C), i1 = Math.floor((cx + R) / C), j0 = Math.floor((cz - R) / C), j1 = Math.floor((cz + R) / C);
    let n = 0, np = 0; const m = this._m, q = this._q, e = this._e, p = this._p, s = this._s; const tint = this.tint.array;
    const H = this.terr.heightAt, roadF = this.plan.roadF, G = this.G; const pmax = this.peb.instanceMatrix.count;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const h1 = this.hash(i, j), h2 = this.hash(i + 17, j - 9), h3 = this.hash(i - 31, j + 5);
      const x = (i + h1) * C, z = (j + h2) * C; const dx = x - cx, dz = z - cz; const d2 = dx * dx + dz * dz; if (d2 > R * R) continue;
      const [rd, gr, fl] = this.splat(x, z);
      const y = H(x, z); if (y < WATER_Y + 0.25) continue;
      const onRoad = rd > 0.45 || roadF.sample(x, z) < 0.3;
      const pg = onRoad || fl > 0.4 ? 0 : Math.min(0.92, smoothstep(0.25, 0.7, gr) * 0.9 + (x > this.wallX ? 0.34 * smoothstep(0.3, 0.8, 0.5 + 0.3 * Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.17)) + 0.3 * Math.sin(z * 0.43 + 1.3 * Math.sin(x * 0.23))) + 0.04 : 0.03)); // spring growth comes in drifts
      if (n < this.maxN && h3 < pg) {
        if (G && G.blocked(x, z, y, 0.05, 0.4)) continue;
        const d = Math.sqrt(d2); const fade = smoothstep(R, R * 0.72, d);
        const sc = (0.45 + this.hash(i * 3, j * 7) * 0.7) * fade;
        if (sc < 0.05) continue;
        e.set(0, this.hash(i, j * 3) * Math.PI, 0); q.setFromEuler(e); p.set(x, y - 0.02, z); s.set(sc, sc * (0.8 + h2 * 0.6), sc); m.compose(p, q, s); this.mesh.setMatrixAt(n, m);
        const dry = this.hash(i + 5, j + 5); const k = 0.95 + h1 * 0.35; tint[n * 3] = k * (dry < 0.25 ? 1.55 : 1.12); tint[n * 3 + 1] = k * (dry < 0.25 ? 1.2 : 1.05); tint[n * 3 + 2] = k * 0.85;
        n++;
      } else if (np < pmax && h3 > 0.975 && d2 < (R * 0.45) ** 2 && gr < 0.35 && fl < 0.3) {
        e.set(h1 * 0.4, h2 * 6, h1 * 0.3); q.setFromEuler(e); const sc = 0.35 + h2 * h2 * 1.1; p.set(x, y + 0.002, z); s.set(sc, sc, sc); m.compose(p, q, s); this.peb.setMatrixAt(np++, m);
      }
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; this.tint.needsUpdate = true;
    this.peb.count = np; this.peb.instanceMatrix.needsUpdate = true;
  }
  update(cam) {
    const dx = cam.position.x - this.last.x, dz = cam.position.z - this.last.z;
    if (dx * dx + dz * dz > (this.R * 0.18) ** 2) { this.last.copy(cam.position); this.rebuild(cam.position.x, cam.position.z); }
  }
}
