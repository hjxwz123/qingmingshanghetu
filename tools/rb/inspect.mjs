// node tools/rb/inspect.mjs file.fbx — parse an FBX with three's FBXLoader (no DOM) and print structure
import fs from 'fs';
import * as THREE from '../../lib/three.module.js';
THREE.TextureLoader.prototype.load = function () { return new THREE.Texture(); };
const { FBXLoader } = await import('../vendor/three/FBXLoader.js');
const buf = fs.readFileSync(process.argv[2]);
const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
let meshes = 0; const bones = [];
root.traverse((o) => {
  if (o.isSkinnedMesh || o.isMesh) { meshes++; const g = o.geometry; console.log('mesh', o.name, o.isSkinnedMesh ? 'skinned' : '', 'verts', g.attributes.position.count, 'tris', g.index ? g.index.count / 3 : g.attributes.position.count / 3, 'groups', g.groups.length, 'mats', (Array.isArray(o.material) ? o.material : [o.material]).map((m) => m.name).join(','), 'attrs', Object.keys(g.attributes).join(','), 'morph', Object.keys(g.morphAttributes).length ? g.morphAttributes.position?.length : 0); }
  if (o.isBone) bones.push(o.name);
});
console.log('bones', bones.length, bones.join(' | '));
console.log('animations', root.animations.map((a) => `${a.name}:${a.duration.toFixed(2)}s/${a.tracks.length}`).join(' '));
const box = new THREE.Box3().setFromObject(root); console.log('bbox', box.min.toArray().map((x) => x.toFixed(2)).join(','), box.max.toArray().map((x) => x.toFixed(2)).join(','));
