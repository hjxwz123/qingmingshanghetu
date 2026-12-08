// node tools/mh/mocap.mjs  ->  assets/people/mocap.json
// Retargets CMU motion capture (BVH, Bruce Hahne's conversion) onto the scene's 21-bone rig:
// our bone's world rotation = BVH joint world rotation * (rotation taking our bind direction to the BVH rest direction).
import fs from 'fs';
import * as THREE from '../../lib/three.module.js';
import { ROOT } from './mh.mjs';

const SRC = `${ROOT}/raw/cmu`;
const D2R = Math.PI / 180;

function parseBVH(file) {
  const txt = fs.readFileSync(file, 'utf8'); const tok = txt.split(/\s+/).filter(Boolean); let i = 0;
  const joints = []; const stack = [];
  const readJoint = (parent) => {
    const name = tok[i++]; const j = { name, parent, offset: null, channels: [], children: [], end: null }; joints.push(j); if (parent) parent.children.push(j);
    i++; // {
    while (tok[i] !== '}') {
      const t = tok[i++];
      if (t === 'OFFSET') { j.offset = [+tok[i++], +tok[i++], +tok[i++]]; }
      else if (t === 'CHANNELS') { const n = +tok[i++]; for (let k = 0; k < n; k++) j.channels.push(tok[i++]); }
      else if (t === 'JOINT') readJoint(j);
      else if (t === 'End') { i++; i++; i++; j.end = [+tok[i++], +tok[i++], +tok[i++]]; i++; }
    }
    i++; // }
  };
  while (tok[i] !== 'ROOT') i++; i++; readJoint(null);
  while (tok[i] !== 'Frames:') i++; i++; const nF = +tok[i++]; i += 2; const dt = +tok[i++];
  const nCh = joints.reduce((a, j) => a + j.channels.length, 0); const data = new Float32Array(nF * nCh);
  for (let k = 0; k < nF * nCh; k++) data[k] = +tok[i++];
  return { joints, byName: Object.fromEntries(joints.map((j) => [j.name, j])), nF, dt, nCh, data };
}
// forward kinematics for one frame: world position + quaternion per joint
function fk(b, f) {
  const out = new Map(); let c = f * b.nCh; const q = new THREE.Quaternion(), e = new THREE.Quaternion(), ax = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) };
  for (const j of b.joints) {
    const pos = new THREE.Vector3(...j.offset); q.identity();
    for (const ch of j.channels) { const v = b.data[c++]; if (ch.endsWith('position')) { pos[ch[0].toLowerCase()] = v; } else { e.setFromAxisAngle(ax[ch[0]], v * D2R); q.multiply(e); } }
    if (!j.parent) { /* root position channels are absolute */ }
    const P = j.parent ? out.get(j.parent.name) : null;
    const wq = P ? P.q.clone().multiply(q) : q.clone();
    const wp = P ? pos.clone().applyQuaternion(P.q).add(P.p) : pos.clone();
    out.set(j.name, { p: wp, q: wq });
  }
  return out;
}
const restPos = (b) => { const out = new Map(); for (const j of b.joints) { const P = j.parent ? out.get(j.parent.name) : new THREE.Vector3(); out.set(j.name, P.clone().add(new THREE.Vector3(...j.offset))); } return out; };

// our rig (bind positions from a representative template)
const meta = JSON.parse(fs.readFileSync(`${ROOT}/assets/people/people.json`, 'utf8'));
const RIG = meta.templates.man.rig; const BP = Object.fromEntries(RIG.map(([n, , p]) => [n, new THREE.Vector3(...p)])); const PARENT = Object.fromEntries(RIG.map(([n, p]) => [n, p]));
const PROFILES = {
  cmu: {
    hips: ['Hips', 'spine', 'Spine'], spine: ['Spine', 'chest', 'Spine1'], chest: ['Spine1', 'neck', 'Neck'], neck: ['Neck', 'head', 'Head'], head: ['Head', '+y', '@end'],
    lClav: ['LeftShoulder', 'lUp', 'LeftArm'], lUp: ['LeftArm', 'lLo', 'LeftForeArm'], lLo: ['LeftForeArm', 'lHand', 'LeftHand'], lHand: ['LeftHand', '=lLo', 'LeftFingerBase'],
    rClav: ['RightShoulder', 'rUp', 'RightArm'], rUp: ['RightArm', 'rLo', 'RightForeArm'], rLo: ['RightForeArm', 'rHand', 'RightHand'], rHand: ['RightHand', '=rLo', 'RightFingerBase'],
    lThigh: ['LeftUpLeg', 'lShin', 'LeftLeg'], lShin: ['LeftLeg', 'lFoot', 'LeftFoot'], lFoot: ['LeftFoot', 'lToe', 'LeftToeBase'], lToe: ['LeftToeBase', '+z', '@end'],
    rThigh: ['RightUpLeg', 'rShin', 'RightLeg'], rShin: ['RightLeg', 'rFoot', 'RightFoot'], rFoot: ['RightFoot', 'rToe', 'RightToeBase'], rToe: ['RightToeBase', '+z', '@end'],
  },
  bandai: {
    hips: ['Hips', 'spine', 'Spine'], spine: ['Spine', 'chest', 'Chest'], chest: ['Chest', 'neck', 'Neck'], neck: ['Neck', 'head', 'Head'], head: ['Head', '+y', '@end'],
    lClav: ['Shoulder_L', 'lUp', 'UpperArm_L'], lUp: ['UpperArm_L', 'lLo', 'LowerArm_L'], lLo: ['LowerArm_L', 'lHand', 'Hand_L'], lHand: ['Hand_L', '=lLo', '@end'],
    rClav: ['Shoulder_R', 'rUp', 'UpperArm_R'], rUp: ['UpperArm_R', 'rLo', 'LowerArm_R'], rLo: ['LowerArm_R', 'rHand', 'Hand_R'], rHand: ['Hand_R', '=rLo', '@end'],
    lThigh: ['UpperLeg_L', 'lShin', 'LowerLeg_L'], lShin: ['LowerLeg_L', 'lFoot', 'Foot_L'], lFoot: ['Foot_L', 'lToe', 'Toes_L'], lToe: ['Toes_L', '+z', '@end'],
    rThigh: ['UpperLeg_R', 'rShin', 'LowerLeg_R'], rShin: ['LowerLeg_R', 'rFoot', 'Foot_R'], rFoot: ['Foot_R', 'rToe', 'Toes_R'], rToe: ['Toes_R', '+z', '@end'],
  },
};
let MAP = PROFILES.cmu;
const ORDER = RIG.map(([n]) => n);

// a rotation frame from a primary direction and a reference "forward"
function basis(dir, fwd, up) { const x = dir.clone().normalize(); let ref = Math.abs(x.dot(fwd)) > 0.92 ? up : fwd; const z = ref.clone().sub(x.clone().multiplyScalar(ref.dot(x))).normalize(); const y = z.clone().cross(x); return new THREE.Matrix4().makeBasis(x, y, z); }
function retarget(b) {
  MAP = b.byName.joint_Root ? PROFILES.bandai : PROFILES.cmu;
  const R = restPos(b);
  const J = (n) => MAP[n][0];
  const ourDir = (n) => { const [, c] = MAP[n]; if (c === '+y') return new THREE.Vector3(0, 1, 0); if (c === '+z') return new THREE.Vector3(0, 0, 1); if (c[0] === '=') { const p = c.slice(1); return BP[n].clone().sub(BP[p]).normalize(); } return BP[c].clone().sub(BP[n]).normalize(); };
  const restEnd = (j) => R.get(j).clone().add(new THREE.Vector3(...b.byName[j].end));
  const bvhDir = (n) => { const [j, c, cj] = MAP[n]; if (cj === '@end') { if (c === '=lLo' || c === '=rLo') return new THREE.Vector3(...b.byName[j].end).normalize(); return new THREE.Vector3(...b.byName[j].end).normalize(); } return R.get(cj).clone().sub(R.get(j)).normalize(); };
  // the performer's body axes in the rest pose (rest poses need not be upright)
  const upR = R.get(J('head')).clone().sub(R.get(J('hips'))).normalize();
  const leftR = R.get(J('lThigh')).clone().sub(R.get(J('rThigh'))); leftR.sub(upR.clone().multiplyScalar(leftR.dot(upR))).normalize();
  const fwdR = leftR.clone().cross(upR).normalize();
  const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);
  const delta = Object.fromEntries(ORDER.map((n) => { const Mo = basis(ourDir(n), FWD, UP), Mb = basis(bvhDir(n), fwdR, upR); return [n, new THREE.Quaternion().setFromRotationMatrix(Mb.multiply(Mo.clone().transpose()))]; }));
  const frames = []; const endL = new THREE.Vector3(...b.byName[J('lToe')].end), endR = new THREE.Vector3(...b.byName[J('rToe')].end);
  const WS = []; for (let f = 0; f < b.nF; f++) WS.push(fk(b, f));
  // skeletons with hidden joint orients (Bandai): align against the most neutral standing frame instead of the rest pose
  let refMode = MAP === PROFILES.bandai, ref = null;
  if (refMode) {
    const dirOf = (W, n) => { const [j, c, cj] = MAP[n]; if (cj === '@end') return new THREE.Vector3(...b.byName[j].end).applyQuaternion(W.get(j).q).normalize(); return W.get(cj).p.clone().sub(W.get(j).p).normalize(); };
    let f0 = 0, best = 1e9; const DOWN = new THREE.Vector3(0, -1, 0);
    for (let f = 0; f < b.nF; f++) { const W = WS[f]; let e = 0; for (const n of ['lUp', 'rUp', 'lLo', 'rLo', 'lThigh', 'rThigh', 'lShin', 'rShin']) e += dirOf(W, n).angleTo(DOWN); e += dirOf(W, 'spine').angleTo(UP) * 2; if (e < best) { best = e; f0 = f; } }
    const W0 = WS[f0]; const left0 = W0.get(J('lThigh')).p.clone().sub(W0.get(J('rThigh')).p); left0.y = 0; const fwd0 = left0.clone().cross(UP).normalize();
    const H0 = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(fwd0.x, fwd0.z)); const H0i = H0.clone().invert();
    ref = {}; for (const n of ORDER) { const d0 = dirOf(W0, n).applyQuaternion(H0i); const S = new THREE.Quaternion().setFromUnitVectors(ourDir(n), d0); ref[n] = W0.get(J(n)).q.clone().invert().multiply(H0).multiply(S); }
  }
  for (let f = 0; f < b.nF; f++) {
    const W = WS[f]; const wq = {}; for (const n of ORDER) wq[n] = W.get(J(n)).q.clone().multiply(refMode ? ref[n] : delta[n]);
    const lt = endL.clone().applyQuaternion(W.get(J('lToe')).q).add(W.get(J('lToe')).p), rt = endR.clone().applyQuaternion(W.get(J('rToe')).q).add(W.get(J('rToe')).p);
    const left = W.get(J('lThigh')).p.clone().sub(W.get(J('rThigh')).p); left.y = 0; const fwd = left.clone().cross(UP).normalize();
    frames.push({ wq, hip: W.get(J('hips')).p.clone(), lf: W.get(J('lFoot')).p.clone(), rf: W.get(J('rFoot')).p.clone(), lt, rt, fwd });
  }
  let ground = 1e9; for (const k of frames) ground = Math.min(ground, k.lt.y, k.rt.y, k.lf.y - 0.02, k.rf.y - 0.02);
  const hs = frames.map((k) => k.hip.y - ground).sort((a, c) => a - c); const hipRest = hs[Math.floor(hs.length * 0.6)];
  const scale = BP.hips.y / hipRest;
  return { frames, scale, dt: b.dt, hipRest, ground };
}
// turn a frame range into a looping clip: heading removed, root made relative to the travel line, local Euler angles out
function makeClip(T, f0, f1, nOut, { travel = true, blend = 0.18 } = {}) {
  const fr = T.frames.slice(f0, f1 + 1); const n = fr.length;
  let fx = 0, fz = 0; for (const k of fr) { fx += k.fwd.x; fz += k.fwd.z; }
  const heading = Math.atan2(fx, fz); const qH = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -heading);
  const p0 = fr[0].hip.clone(), p1 = fr[n - 1].hip.clone(); const vel = p1.clone().sub(p0).multiplyScalar(1 / (n - 1));
  const stride = travel ? Math.hypot(p1.x - p0.x, p1.z - p0.z) * T.scale : 0;
  const groundY = T.ground;
  const sample = (u) => { // u in [0, n-1]
    const i = Math.min(n - 2, Math.floor(u)), t = u - i; const A = fr[i], B = fr[i + 1];
    const wq = {}; for (const nm of ORDER) wq[nm] = qH.clone().multiply(A.wq[nm].clone().slerp(B.wq[nm], t));
    const hip = A.hip.clone().lerp(B.hip, t); const lin = travel ? p0.clone().addScaledVector(vel, u) : p0.clone();
    const rel = hip.clone().sub(lin); rel.y = hip.y; rel.applyQuaternion(qH);
    return { wq, rel };
  };
  const out = []; const head = sample(0);
  for (let k = 0; k < nOut; k++) {
    const u = (k / nOut) * (n - 1); let S = sample(u);
    // crossfade the tail into the head so the loop is seamless
    const tb = k / nOut; if (tb > 1 - blend) { const w = (tb - (1 - blend)) / blend; const w2 = w * w * (3 - 2 * w); for (const nm of ORDER) S.wq[nm].slerp(head.wq[nm], w2); S.rel.lerp(head.rel, w2); }
    const rot = {};
    for (const nm of ORDER) { const p = PARENT[nm]; const local = p ? S.wq[p].clone().invert().multiply(S.wq[nm]) : S.wq[nm].clone(); const e = new THREE.Euler().setFromQuaternion(local, 'YXZ'); rot[nm] = [+(e.x / D2R).toFixed(2), +(e.y / D2R).toFixed(2), +(e.z / D2R).toFixed(2)]; }
    const root = [+(S.rel.x * T.scale).toFixed(4), +((S.rel.y - groundY) * T.scale - BP.hips.y).toFixed(4), +(S.rel.z * T.scale).toFixed(4)];
    out.push({ rot, root });
  }
  return { frames: out, stride: +stride.toFixed(3), seconds: +((n - 1) * T.dt).toFixed(3) };
}
// gait: consecutive left-foot strikes (foot lowest and slowest)
function gaitCycle(T, from = 0) {
  const F = T.frames; const ys = F.map((k) => k.lf.y); const sp = F.map((k, i) => (i ? k.lf.distanceTo(F[i - 1].lf) * T.scale / T.dt : 9));
  const gap = Math.round(0.6 / T.dt), w = Math.max(2, Math.round(0.03 / T.dt));
  const strikes = []; for (let i = Math.max(from, w); i < F.length - w; i++) { if (ys[i] <= Math.min(...ys.slice(i - w, i + w + 1)) && sp[i] < 0.35 && (!strikes.length || i - strikes[strikes.length - 1] > gap)) strikes.push(i); }
  return strikes;
}
// the gait cycle nearest the middle of a take (skips starting and stopping steps)
function midCycle(T) {
  const s = gaitCycle(T); const mid = T.frames.length / 2; let best = null, bd = 1e9;
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length && j <= i + 2; j++) {
    const dur = (s[j] - s[i]) * T.dt; if (dur < 0.85 || dur > 1.75) continue;
    // a real cycle has the other foot striking near its middle
    const a = s[i], b = s[j]; let rmin = 1e9, ri = -1; for (let k = a + 2; k < b - 2; k++) { const y = T.frames[k].rf.y; if (y < rmin) { rmin = y; ri = k; } }
    const rel = (ri - a) / (b - a); if (rel < 0.3 || rel > 0.7) continue;
    const d = Math.abs((a + b) / 2 - mid); if (d < bd) { bd = d; best = [a, b]; }
  }
  return best;
}
function stillest(T, len) { // window where the hips move least
  const F = T.frames; let best = 0, bv = 1e9; for (let i = 0; i + len < F.length; i += 10) { let v = 0; for (let k = i + 1; k <= i + len; k += 4) v += F[k].hip.distanceTo(F[k - 4] ? F[k - 4].hip : F[k].hip); if (v < bv) { bv = v; best = i; } } return best;
}

if (process.argv[2] === 'check2') {
  const b0 = parseBVH(process.argv[3]); const T = retarget(b0); const f = Math.floor(b0.nF / 2); const W = fk(b0, f); const fr = T.frames[f];
  for (const n of ['hips', 'spine', 'chest', 'neck', 'lUp', 'lLo', 'lThigh', 'lShin', 'lFoot']) {
    const [j, c, cj] = MAP[n]; const ch = c[0] === '=' || c[0] === '+' ? null : c; if (!ch) continue;
    const d = BP[ch].clone().sub(BP[n]).normalize().applyQuaternion(fr.wq[n]); const m = W.get(cj).p.clone().sub(W.get(j).p).normalize();
    console.log(n.padEnd(7), 'ours', d.toArray().map((x) => x.toFixed(2)).join(','), ' mocap', m.toArray().map((x) => x.toFixed(2)).join(','));
  }
  const up = W.get('Head').p.clone().sub(W.get('Hips').p).normalize(); console.log('mocap up', up.toArray().map((x) => x.toFixed(2)).join(','), 'hip', W.get('Hips').p.toArray().map((x) => x.toFixed(1)).join(','));
  process.exit(0);
}
if (process.argv[2] === 'elbow') {
  const b0 = parseBVH(`${SRC}/${process.argv[3]}.bvh`); const out = [];
  for (let f = 0; f < b0.nF; f += 15) { const W = fk(b0, f); const a = W.get('LeftArm').p, e = W.get('LeftForeArm').p, h = W.get('LeftHand').p; const u = e.clone().sub(a).normalize(), v = h.clone().sub(e).normalize(); const hip = W.get('Hips').p; out.push(`${(Math.acos(Math.min(1, u.dot(v))) / D2R).toFixed(0)}/${(Math.asin(-u.y) / D2R).toFixed(0)}`); }
  console.log('elbow-bend/upperarm-below-horizontal', out.join(' ')); process.exit(0);
}
if (process.argv[2] === 'check') {
  const b0 = parseBVH(`${SRC}/07_04.bvh`); const T = retarget(b0); const f = 120; const W = fk(b0, f);
  const fr = T.frames[f];
  for (const [ours, child, ja, jb] of [['lUp', 'lLo', 'LeftArm', 'LeftForeArm'], ['lLo', 'lHand', 'LeftForeArm', 'LeftHand'], ['lThigh', 'lShin', 'LeftUpLeg', 'LeftLeg']]) {
    const d = BP[child].clone().sub(BP[ours]).normalize().applyQuaternion(fr.wq[ours]); const m = W.get(jb).p.clone().sub(W.get(ja).p).normalize();
    console.log(ours, 'ours', d.toArray().map((x) => x.toFixed(2)).join(','), ' mocap', m.toArray().map((x) => x.toFixed(2)).join(','));
  }
  // local euler round trip through a Rig-style FK
  const clip = makeClip(T, f, f + 40, 4, { travel: false, blend: 0 }); const R0 = clip.frames[0].rot; const Wq = {};
  for (const n of ORDER) { const r = R0[n]; const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * D2R, r[1] * D2R, r[2] * D2R, 'YXZ')); Wq[n] = PARENT[n] ? Wq[PARENT[n]].clone().multiply(q) : q; }
  for (const [ours, child] of [['lUp', 'lLo'], ['lLo', 'lHand']]) console.log('rt', ours, BP[child].clone().sub(BP[ours]).normalize().applyQuaternion(Wq[ours]).toArray().map((x) => x.toFixed(2)).join(','));
  process.exit(0);
}
if (process.argv[2] === 'analyze') {
  for (const f of process.argv.slice(3)) {
    const T = retarget(parseBVH(`${SRC}/${f}.bvh`)); const F = T.frames; const sec = Math.round(1 / T.dt); const out = [];
    for (let s0 = 0; s0 + sec <= F.length; s0 += sec) { let hv = 0, fv = 0; for (let k = s0 + 1; k < s0 + sec; k++) { hv += F[k].hip.distanceTo(F[k - 1].hip); fv += F[k].lf.distanceTo(F[k - 1].lf) + F[k].rf.distanceTo(F[k - 1].rf); } out.push(`${(s0 / sec) | 0}:${(hv * T.scale).toFixed(2)}/${(fv * T.scale).toFixed(2)}`); }
    console.log(f, out.join(' '));
  }
  process.exit(0);
}
const clips = {}; const info = {};
{ const T = retarget(parseBVH(`${SRC}/07_01.bvh`)); const s = gaitCycle(T); info.walkStrikes = s; const [a, b] = s.length >= 3 ? [s[1], s[2]] : [s[0], s[1]]; const c = makeClip(T, a, b, 30); clips.walk = c; }
{ const T = retarget(parseBVH(`${SRC}/07_04.bvh`)); const s = gaitCycle(T); const [a, b] = s.length >= 3 ? [s[1], s[2]] : [s[0], s[1]]; clips.walkSlow = makeClip(T, a, b, 32);
  // this performer carries the forearms high: relax the elbows toward a natural hang
  for (const fr of clips.walkSlow.frames) for (const k of ['lLo', 'rLo']) fr.rot[k] = fr.rot[k].map((v, i) => +(v * (i === 0 ? 0.5 : 0.7)).toFixed(2)); }
{ const T = retarget(parseBVH(`${SRC}/09_01.bvh`)); const s = gaitCycle(T); info.runStrikes = s; if (s.length >= 2) clips.run = makeClip(T, s[0], s[1], 22); }
{ const T = retarget(parseBVH(`${SRC}/18_08.bvh`)); const L = Math.round(7 / T.dt); const a = Math.round(T.frames.length * 0.25); clips.talk = makeClip(T, a, Math.min(T.frames.length - 1, a + L), 64, { travel: false, blend: 0.25 }); }
{ const T = retarget(parseBVH(`${SRC}/18_08.bvh`)); const a = Math.round(9 / T.dt), L = Math.round(7 / T.dt); clips.idle = makeClip(T, a, Math.min(T.frames.length - 1, a + L), 64, { travel: false, blend: 0.3 });
  // standing at ease: keep the performer's weight shifts and head, let the arms hang
  clips.idle.frames.forEach((fr, k) => { const t = k / 64, sw = Math.sin(t * Math.PI * 2); Object.assign(fr.rot, { lClav: [0, 0, 1 * sw], rClav: [0, 0, -1 * sw], lUp: [-3 + 2 * sw, 0, 5], lLo: [-12, 0, 0], lHand: [0, 0, 8], rUp: [-3 - 2 * sw, 0, -5], rLo: [-14, 0, 0], rHand: [0, 0, -8] }); }); }
// Bandai Namco Research motion dataset 1 (CC BY-NC 4.0): walking styles and everyday gestures
const BN = `${ROOT}/raw/bandai`;
for (const st of ['normal', 'old', 'tired', 'feminine', 'masculinity', 'happy', 'proud', 'childish', 'not-confident', 'sad', 'active']) {
  const f = `${BN}/walk_${st}.bvh`; if (!fs.existsSync(f)) continue; const T = retarget(parseBVH(f)); const c = midCycle(T);
  if (!c) { info['nocycle_' + st] = 1; continue; } const name = 'walk_' + st.replace('-', '');
  clips[name] = makeClip(T, c[0], c[1], 30);
}
for (const g of ['bow_normal', 'bow_old', 'bow_feminine', 'bow_proud', 'guide_normal', 'guide_old', 'guide_feminine', 'call_normal', 'respond_normal']) {
  const f = `${BN}/${g}.bvh`; if (!fs.existsSync(f)) continue; const T = retarget(parseBVH(f));
  clips[g] = makeClip(T, 0, T.frames.length - 1, Math.min(96, Math.max(32, Math.round(T.frames.length * T.dt * 12))), { travel: false, blend: 0.12 });
}
// standing clips from conversations: the performers look down at their partners; level the gaze, keep the motion
for (const k of ['idle', 'talk']) { const F = clips[k] && clips[k].frames; if (!F) continue;
  for (const [bone, keep] of [['neck', 0.0], ['head', 0.0], ['chest', 0.4], ['spine', 0.6]]) { const m = F.reduce((a, fr) => a + fr.rot[bone][0], 0) / F.length; for (const fr of F) fr.rot[bone][0] = +(fr.rot[bone][0] - m * (1 - keep)).toFixed(2); } }
fs.writeFileSync(`${ROOT}/assets/people/mocap.json`, JSON.stringify({ source: 'CMU Graphics Lab Motion Capture Database (BVH conversion by B. Hahne); Bandai Namco Research Motion Dataset 1 (CC BY-NC 4.0)', clips }));
console.log(JSON.stringify(info), Object.entries(clips).map(([k, c]) => `${k}: ${c.frames.length}f stride ${c.stride} m / ${c.seconds}s`).join(' | '));
