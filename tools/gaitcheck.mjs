// node tools/gaitcheck.mjs [template] [style] [strideIndex] [out.json]
// Checks a walk clip against human norms without a browser: joint ranges, foot slip, ground contact, joint positions for plotting.
import fs from 'node:fs';
import * as THREE from '../lib/three.module.js';
import { walkingClips } from '../js/gait.js';
import { Rig } from '../js/skin.js';
const [,, name = 'man', style = 'walk_normal', k = '0', out = ''] = process.argv;
const meta = JSON.parse(fs.readFileSync('assets/people/people.json')), buf = fs.readFileSync('assets/people/people.bin');
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), T = meta.templates[name], L = T.lods[0];
const attr = (array, itemSize, get) => ({ array, count: L.n, getX: (i) => get(i * itemSize), getY: (i) => get(i * itemSize + 1), getZ: (i) => get(i * itemSize + 2) });
const P = new Uint16Array(ab, L.p, L.n * 3), geometry = { attributes: { position: attr(P, 3, (i) => THREE.DataUtils.fromHalfFloat(P[i])), aDroop: { array: new Int8Array(ab, L.dr, L.n * 4) }, aBoneIdx: { array: new Uint8Array(ab, L.bi, L.n * 4) }, aBoneW: { array: new Uint8Array(ab, L.bw, L.n * 4) } } };
const rig = new Rig(T.rig.map(([n, p, pos]) => ({ name: n, parent: p, pos })));
const t0 = performance.now(), clips = walkingClips(rig, geometry)({ name: style }), clip = clips[+k];
const N = 40, rows = [], at = (b) => new THREE.Vector3().setFromMatrixPosition(rig.world[rig.index[b]]);
const deg = (a, b) => Math.acos(THREE.MathUtils.clamp(a.dot(b) / a.length() / b.length(), -1, 1)) * 180 / Math.PI;
for (let i = 0; i < N; i++) {
  const { rot, root } = clip.fn(i / N); rig.pose(rot, root); const J = Object.fromEntries(rig.bones.map((b) => [b.name, at(b.name).toArray().map((v) => +v.toFixed(4))]));
  const th = at('lShin').sub(at('lThigh')), sh = at('lFoot').sub(at('lShin')), ua = at('lLo').sub(at('lUp')), fa = at('lHand').sub(at('lLo'));
  rows.push({ t: i / N, hip: Math.atan2(th.z, -th.y) * 180 / Math.PI, knee: deg(th, sh), elbow: deg(ua, fa), arm: Math.atan2(ua.z, -ua.y) * 180 / Math.PI, abd: Math.atan2(ua.x, -ua.y) * 180 / Math.PI, y: root[1], ankle: at('lFoot').toArray(), J });
}
const rng = (f) => { const v = rows.map(f); return `${Math.min(...v).toFixed(1)}..${Math.max(...v).toFixed(1)}`; };
const kn = (p) => rows[Math.round(p * N) % N].knee.toFixed(0);
console.log(`${name} ${clip.name}: stride ${clip.stride.toFixed(2)} m, ${clip.speed.toFixed(2)} m/s, ${(clip.stride / clip.speed).toFixed(2)} s per cycle, ${(performance.now() - t0).toFixed(0)} ms`);
console.log(`hip flexion ${rng((r) => r.hip)} (norm -10..30) | knee ${rng((r) => r.knee)} (norm 5..60) at 0/.13/.38/.5/.6/.72: ${[0, 0.13, 0.38, 0.5, 0.6, 0.72].map(kn).join('/')} (norm 5/18/5/12/37/62)`);
console.log(`arm swing ${rng((r) => r.arm)} | elbow ${rng((r) => r.elbow)} | arm abduction ${rng((r) => r.abd)} | pelvis rise ${((Math.max(...rows.map((r) => r.y)) - Math.min(...rows.map((r) => r.y))) * 100).toFixed(1)} cm (norm 3..5) mean ${(rows.reduce((a, r) => a + r.y, 0) / N * 100).toFixed(1)} cm`);
// flat-foot slip: ankle + stride*t must stay constant between 12% and 38%
const z = rows.filter((r) => r.t >= 0.12 && r.t <= 0.37).map((r) => r.ankle[2] + clip.stride * r.t); console.log(`foot slip while flat ${((Math.max(...z) - Math.min(...z)) * 1000).toFixed(1)} mm`);
if (out) fs.writeFileSync(out, JSON.stringify({ rows, stride: clip.stride }));
