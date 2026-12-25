import * as THREE from './three.js';

// Distant trees. Each tree model is photographed once from the side, colour and surface direction,
// into a small atlas; far away it is drawn as an upright card that turns with the view and is lit
// like the model. Thousands of trees cost two triangles each.
const CELL = 256, COLS = 4;

export class TreeCards {
  // shapes: [{ parts: [{ geometry, map, tint }] }]  (bark and foliage of one model)
  constructor(renderer, shapes, uniforms) {
    this.shapes = shapes; const rows = Math.ceil(shapes.length / COLS), W = CELL * COLS, H = CELL * rows; this.rows = rows;
    const target = () => new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
    this.color = target(); this.normal = target();
    const shot = (withNormal) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexColors: true, uniforms: { map: { value: null }, solid: { value: 0 }, cut: { value: 0.35 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN, vC; void main(){ vUv = uv; vN = normal; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform float solid, cut; varying vec2 vUv; varying vec3 vN, vC;
        void main(){ vec4 t = texture2D(map, vUv); if (solid < 0.5 && t.a < cut) discard; ${withNormal ? 'gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0);' : 'gl_FragColor = vec4(sqrt(t.rgb * vC), 1.0);'} }` });
    // the empty part of a cell carries the foliage colour too, or crowns get black rims (a clear colour is multiplied by its alpha)
    const backing = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { c: { value: new THREE.Vector3() } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform vec3 c; void main(){ gl_FragColor = vec4(c, 0.0); }' })); backing.renderOrder = -1; backing.frustumCulled = false;
    const mats = [shot(false), shot(true)], scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200), box = new THREE.Box3();
    const old = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), auto = renderer.autoClear; renderer.autoClear = false;
    this.cells = shapes.map((s, i) => {
      box.makeEmpty(); for (const p of s.parts) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }
      const r = Math.max(-box.min.x, box.max.x, 0.5), y0 = Math.max(box.min.y, -0.3), y1 = box.max.y; cam.left = -r; cam.right = r; cam.bottom = y0; cam.top = y1; cam.position.set(0, 0, 100); cam.updateProjectionMatrix();
      scene.clear(); scene.add(backing); const meshes = s.parts.map((p) => { const m = new THREE.Mesh(p.geometry, mats[0]); scene.add(m); return m; });
      for (const [k, t] of [[0, this.color], [1, this.normal]]) {
        t.viewport.set((i % COLS) * CELL, Math.floor(i / COLS) * CELL, CELL, CELL); t.scissor.copy(t.viewport); t.scissorTest = true; renderer.setRenderTarget(t);
        renderer.setClearColor(0x000000, 0); renderer.clear(); if (k) backing.material.uniforms.c.value.set(0.5, 0.75, 0.75); else backing.material.uniforms.c.value.fromArray(s.fringe);
        for (let j = 0; j < meshes.length; j++) { const M = mats[k].clone(); M.uniforms.map.value = s.parts[j].map; M.uniforms.solid.value = s.parts[j].solid ? 1 : 0; M.uniforms.cut.value = s.parts[j].cut || 0.35; meshes[j].material = M; }
        renderer.render(scene, cam);
      }
      return { w: 2 * r, y0, h: y1 - y0 };
    });
    renderer.setRenderTarget(old); renderer.setClearColor(clear, alpha); renderer.autoClear = auto;
    this.uniforms = { uCardN: { value: this.normal.texture }, uEye: { value: new THREE.Vector3() }, uNear: { value: 100 }, uSun: uniforms.uSun, uSunCol: uniforms.uSunCol, uTime: uniforms.uTime };
    this.material = this._patch(new THREE.MeshStandardMaterial({ map: this.color.texture, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.92, envMapIntensity: 0.4 }), true);
    this.depth = this._patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.color.texture, alphaTest: 0.4, side: THREE.DoubleSide }), false);
    this.meshes = [];
  }
  _patch(mat, lit) {
    const cells = this.cells.map((c, i) => `vec4(${c.w.toFixed(3)}, ${c.y0.toFixed(3)}, ${c.h.toFixed(3)}, ${i.toFixed(1)})`).join(', ');
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 iPlace; attribute vec4 iLook; // xyz and scale; tint and cell (negative = mirrored)
uniform vec3 uEye; uniform float uNear, uTime; varying vec3 vTint; varying vec3 vSide; varying float vFlip;
const vec4 CELLS[${this.cells.length}] = vec4[${this.cells.length}](${cells});`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
  int cell = int(abs(iLook.w) - 0.5); vec4 C = CELLS[cell]; vFlip = sign(iLook.w); vTint = iLook.rgb;
  vMapUv = (vec2(mod(C.w, ${COLS.toFixed(1)}), floor(C.w / ${COLS.toFixed(1)})) + clamp(vec2(0.5 + position.x * vFlip, position.y), 0.004, 0.996)) / vec2(${COLS.toFixed(1)}, ${this.rows.toFixed(1)});`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
  vSide = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  float sway = position.y * position.y * 0.16 * sin(uTime * 1.25 + iPlace.x * 0.13 + iPlace.z * 0.09);
  vec3 transformed = iPlace.xyz + (vSide * (position.x * C.x + sway) + vec3(0.0, C.y + position.y * C.z, 0.0)) * iPlace.w;
  if (distance(iPlace.xz, uEye.xz) < uNear) transformed = vec3(0.0, -1e4, 0.0); // the real model stands here`);
      if (!lit) return;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uCardN; uniform vec3 uSun, uSunCol; varying vec3 vTint, vSide; varying float vFlip;')
        .replace('#include <map_fragment>', `vec4 card = texture2D(map, vMapUv); vec2 px = vMapUv * vec2(textureSize(map, 0)); vec2 ax = dFdx(px), ay = dFdy(px);
  card.a *= 1.0 + 0.4 * max(0.5 * log2(max(dot(ax, ax), dot(ay, ay))), 0.0); // keep crowns full when they shrink
  diffuseColor = vec4(card.rgb * card.rgb * vTint, card.a);`)
        .replace('#include <normal_fragment_begin>', `float faceDirection = 1.0; vec3 nC = texture2D(uCardN, vMapUv).xyz * 2.0 - 1.0;
  vec3 nW = vSide * nC.x * vFlip + vec3(0.0, nC.y, 0.0) + cross(vSide, vec3(0.0, 1.0, 0.0)) * nC.z; vec3 normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz); vec3 nonPerturbedNormal = normal;`)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  { vec3 sV = normalize((viewMatrix * vec4(uSun, 0.0)).xyz); float tr = pow(max(dot(-normalize(vViewPosition), sV), 0.0), 3.0);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * (tr * 0.45 + 0.04); }`);
    };
    mat.customProgramCacheKey = () => (lit ? 'qmcard' : 'qmcardD') + this.cells.length;
    return mat;
  }
  // trees: [{ x, y, z, scale, cell, flip, tint }], split into square blocks so whole blocks can be culled
  build(trees, scene, block = 420) {
    const blocks = new Map(); for (const t of trees) { const k = `${Math.floor(t.x / block)}|${Math.floor(t.z / block)}`; if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(t); }
    for (const list of blocks.values()) {
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = list.length;
      const P = new Float32Array(list.length * 4), L = new Float32Array(list.length * 4), box = new THREE.Box3(), v = new THREE.Vector3();
      list.forEach((t, i) => { P.set([t.x, t.y, t.z, t.scale], i * 4); L.set([t.tint[0], t.tint[1], t.tint[2], (t.cell + 1) * (t.flip ? -1 : 1)], i * 4); box.expandByPoint(v.set(t.x, t.y, t.z)); box.expandByPoint(v.set(t.x, t.y + 16 * t.scale, t.z)); });
      g.setAttribute('iPlace', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iLook', new THREE.InstancedBufferAttribute(L, 4));
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 12; g.boundingBox = box;
      const m = new THREE.Mesh(g, this.material); m.customDepthMaterial = this.depth; m.castShadow = true; m.receiveShadow = false; m.matrixAutoUpdate = false; scene.add(m); this.meshes.push(m);
    }
  }
}
