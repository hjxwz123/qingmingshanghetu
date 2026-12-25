import * as THREE from './three.js';

// Walking, solved per skeleton. Foot pitch and stance-knee flexion follow
// measured human gait (heel strike, flat foot, heel rise, toe-off, swing);
// the feet are planted on the real sole of the shoe and the pelvis, trunk and
// arms are built on top of that. Every style comes in several stride lengths
// that share one phase, so slow walkers take short steps instead of long ones
// in slow motion. Clips are baked to the bone texture: nothing here runs per frame.
const { clamp, degToRad, radToDeg, lerp, smoothstep } = THREE.MathUtils;
const TAU = 2 * Math.PI;
const FRAMES = 32;
export const STRIDES = [1, 0.78, 0.58, 0.4];

// Periodic cubic through [phase, value] knots with limited slopes (no overshoot).
function curve(knots) {
  const n = knots.length, x = knots.map((k) => k[0]), y = knots.map((k) => k[1]);
  const at = (i) => ((i % n) + n) % n;
  const h = x.map((v, i) => (i === n - 1 ? 1 + x[0] : x[i + 1]) - v), d = y.map((v, i) => (y[at(i + 1)] - v) / h[i]);
  const m = d.map((v, i) => { const u = d[at(i - 1)]; if (u * v <= 0) return 0; const a = h[at(i - 1)], b = h[i]; return 3 * (a + b) / ((2 * b + a) / u + (b + 2 * a) / v); });
  return (p) => {
    p -= Math.floor(p); let i = n - 1; if (p >= x[0]) { i = 0; while (i < n - 1 && x[i + 1] <= p) i++; } else p += 1;
    const t = (p - x[i]) / h[i], j = at(i + 1), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (3 * t2 - 2 * t3) * y[j] + (t3 - t2) * h[i] * m[j];
  };
}
// Angle of the foot to the ground through one cycle (0 = this heel strikes, 0.62 = toe-off); positive lifts the heel.
const STANCE = 0.62;
const footPitch = curve([[0, -21], [0.03, -14], [0.07, -4], [0.11, 0], [0.38, 0], [0.44, 4.5], [0.5, 16], [0.55, 34], [0.6, 54], [0.645, 62], [0.69, 57], [0.75, 39], [0.81, 18], [0.87, 0], [0.92, -12], [0.97, -20]]);
// Knee flexion of the supporting leg from its heel strike to the other one's.
const stanceKnee = curve([[0, 5], [0.06, 12], [0.13, 18], [0.2, 16], [0.3, 9], [0.38, 5.5], [0.45, 7], [0.5, 12], [0.75, 30]]);
// Height of the swinging foot's lowest point: up as the knee folds, low at mid-swing, soft landing.
const clearance = curve([[0, 0], [0.12, 0.45], [0.3, 1], [0.5, 0.82], [0.72, 0.62], [0.9, 0.2], [0.999, 0]]);
// The toes stay on the ground while the heel rises over the ball of the foot.
const toeBend = (a) => (a > 0 ? 38 * Math.tanh(a / 38) : 0);

// stride (m) and speed (m/s) are for a 0.95 m hip height. arms: swing | back | front | one
const STYLES = {
  walk: { stride: 1.28, speed: 1.1 }, walkFast: { stride: 1.46, speed: 1.5, arm: 1.2, lean: 4 },
  walk_normal: { stride: 1.28, speed: 1.1 }, walk_happy: { stride: 1.36, speed: 1.24, arm: 1.2, bounce: 1.25 }, walk_active: { stride: 1.42, speed: 1.36, arm: 1.25, lean: 4 },
  walk_masculinity: { stride: 1.32, speed: 1.16, arm: 1.05, width: 1.2, twist: 1.2 }, walk_feminine: { stride: 1.06, speed: 0.94, arms: 'front', width: 0.6, list: 1.25 },
  walk_tired: { stride: 1.08, speed: 0.86, arm: 0.75, lean: 7, head: 7, crouch: 3 }, walk_old: { stride: 0.78, speed: 0.6, arm: 0.6, lean: 12, head: 3, crouch: 9, width: 1.25, list: 0.7 },
  walk_proud: { stride: 1.18, speed: 0.88, arms: 'back', lean: -1, head: -2 }, walk_scholar: { stride: 1.16, speed: 0.92, arms: 'one', lean: 1 },
  walk_childish: { stride: 1.3, speed: 1.35, arm: 1.35, bounce: 1.5 }, walk_notconfident: { stride: 1.0, speed: 0.8, arms: 'front', lean: 4, head: 7 }, walk_sad: { stride: 1.02, speed: 0.76, arm: 0.6, lean: 5, head: 12 },
  carry: { stride: 1.02, speed: 1.08, arm: 0.9, lean: 5, crouch: 3, bounce: 1.3, list: 0.7 }, bearer: { stride: 0.98, speed: 1.0, arm: 0.8, lean: 3, crouch: 3, list: 0.6 },
  push: { stride: 1.0, speed: 0.9, lean: 10, head: -4, crouch: 5, list: 0.6 }, pull: { stride: 0.9, speed: 0.66, lean: 20, head: -6, crouch: 7, list: 0.6 },
};
const WORK_ARMS = {
  carry: { rUp: [-38, 0, -22], rLo: [-118, 0, 0], rHand: [0, 0, -15] },
  bearer: { lUp: [-25, 0, 18], lLo: [-110, 0, 0] },
  push: { lUp: [-34, 0, 10], lLo: [-24, 0, 0], rUp: [-34, 0, -10], rLo: [-24, 0, 0] },
  pull: { lUp: [-22, 0, 14], lLo: [-95, 0, 0], rUp: [-30, 0, -10], rLo: [-105, 0, 0] },
};
export const isWalk = (name) => name in STYLES;

// Lowest point of the actual shoe for every foot angle, toes bending as they do on the skinned mesh.
const A0 = -26, A1 = 66;
function soleProfile(rig, geometry, ankle, toe, side, scale) {
  const pts = [], iToe = rig.index[(side > 0 ? 'l' : 'r') + 'Toe'];
  if (geometry) {
    const { position, aDroop, aBoneIdx, aBoneW } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const mat = aDroop.array[i * 4 + 3] & 31, y = position.getY(i);
      if (mat !== 10 && mat !== 5 && mat !== 0) continue; // closed shoes, straw sandals, bare feet
      if (y > ankle.y || side * position.getX(i) < 0) continue;
      let w = 0; for (let k = 0; k < 4; k++) if (aBoneIdx.array[i * 4 + k] === iToe) w += aBoneW.array[i * 4 + k] / 255;
      pts.push([y - ankle.y, position.getZ(i) - ankle.z, w]);
    }
  }
  if (!pts.length) pts.push([-ankle.y, -0.055 * scale, 0], [-ankle.y, toe.z - ankle.z, 0], [-ankle.y, toe.z - ankle.z + 0.05 * scale, 1]);
  const ty = toe.y - ankle.y, tz = toe.z - ankle.z, out = [];
  for (let a = A0; a <= A1; a++) {
    const c = Math.cos(degToRad(a)), s = Math.sin(degToRad(a)), b = -degToRad(toeBend(a)), cb = Math.cos(b), sb = Math.sin(b);
    let low = Infinity, shift = 0;
    for (const [y0, z0, w] of pts) {
      const dy = y0 - ty, dz = z0 - tz, y = lerp(y0, ty + dy * cb - dz * sb, w), z = lerp(z0, tz + dy * sb + dz * cb, w);
      const height = c * y - s * z; if (height < low) { low = height; shift = z0 - (s * y + c * z); }
    }
    out.push([-low, shift]);
  }
  // smooth the switch between contact points
  return out.map((_, i) => { const m = [0, 0]; let n = 0; for (let k = -2; k <= 2; k++) { const q = out[clamp(i + k, 0, out.length - 1)]; m[0] += q[0]; m[1] += q[1]; n++; } return [m[0] / n, m[1] / n]; });
}

export function walkingClips(rig, geometry = null) {
  const joint = (name) => new THREE.Vector3(...rig.bones[rig.index[name]].pos);
  const pelvis = joint('hips'), scale = pelvis.y / 0.95, X = new THREE.Vector3(1, 0, 0);
  const legs = ['l', 'r'].map((prefix, i) => {
    const hip = joint(prefix + 'Thigh'), knee = joint(prefix + 'Shin'), ankle = joint(prefix + 'Foot');
    const thigh = knee.clone().sub(hip), shin = ankle.clone().sub(knee), side = i ? -1 : 1;
    return { prefix, side, offset: hip.sub(pelvis), ankle, a: thigh.length(), b: shin.length(), thighDir: thigh.normalize(), shinDir: shin.normalize(),
      sole: soleProfile(rig, geometry, ankle, joint(prefix + 'Toe'), side, scale) };
  });
  const arms = ['l', 'r'].map((prefix, i) => {
    const s = joint(prefix + 'Up'), e = joint(prefix + 'Lo'), w = joint(prefix + 'Hand'), up = e.clone().sub(s), lo = w.clone().sub(e);
    return { prefix, side: i ? -1 : 1, a: up.length(), b: lo.length(), upDir: up.normalize(), loDir: lo.normalize() };
  });
  const E = new THREE.Euler(0, 0, 0, 'YXZ');
  const quat = (r) => new THREE.Quaternion().setFromEuler(E.set(degToRad(r[0]), degToRad(r[1]), degToRad(r[2]), 'YXZ'));
  const local = (parent, world) => { E.setFromQuaternion(parent.clone().invert().multiply(world), 'YXZ'); return [radToDeg(E.x), radToDeg(E.y), radToDeg(E.z)]; };
  // two-bone solve: middle joint for a chain of lengths a, b from p to q bending toward `pole`
  const middle = (p, q, a, b, pole) => {
    const d = q.clone().sub(p), L = clamp(d.length(), Math.abs(a - b) + 1e-4, a + b - 1e-4); d.normalize();
    const along = (L * L + a * a - b * b) / (2 * L), side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return p.clone().addScaledVector(d, along).addScaledVector(side, Math.sqrt(Math.max(0, a * a - along * along)));
  };

  // one stride length of one style
  function build(name, factor) {
    const S = STYLES[name], mode = S.arms || 'swing';
    const stride = S.stride * factor * scale, e = clamp(S.stride * factor / 1.32, 0.3, 1.12), lean = S.lean ?? 2, crouch = S.crouch || 0;
    const st = STANCE + 0.055 * (1 - Math.min(1, e)); // slower walking keeps both feet down for longer
    const norm = (p) => { p -= Math.floor(p); return p < st ? p * STANCE / st : STANCE + (p - st) * (1 - STANCE) / (1 - st); };
    const heel = clamp(e, 0.25, 1.08) * (name === 'walk_old' ? 0.5 : 1), push = lerp(0.42, 1, clamp((e - 0.3) / 0.6, 0, 1)) * (name === 'walk_old' ? 0.7 : 1);
    const pitch = (p) => { const a = footPitch(norm(p)); return a < 0 ? a * heel : a * push; };
    const lift = 0.036 * scale * lerp(0.62, 1, clamp(e, 0, 1)) * (S.bounce || 1), width = 0.062 * scale * (S.width || 1);
    const footAt = (leg, p) => {
      p -= Math.floor(p); const angle = pitch(p), k = clamp(angle - A0, 0, A1 - A0 - 1e-3), i = Math.floor(k), f = k - i;
      const A = leg.sole[i], B = leg.sole[i + 1], s = clamp((p - st) / (1 - st), 0, 1);
      const pos = new THREE.Vector3(leg.side * (width + 0.012 * scale * Math.sin(Math.PI * s) ** 2), lerp(A[0], B[0], f) + (s > 0 && s < 1 ? lift * clearance(s) : 0),
        leg.ankle.z + lerp(A[1], B[1], f) + stride * (0.245 + 0.02 * (st - STANCE) / 0.055 - p + s * s * (3 - 2 * s)));
      return { pos, angle, s };
    };
    const hipsRot = (t) => [2 + lean * 0.22, -5 * e * (S.twist || 1) * Math.cos(TAU * t), 3.6 * Math.min(1, e) * (S.list || 1) * Math.sin(TAU * (t + 0.06))];
    const sway = (t) => scale * lerp(0.024, 0.017, clamp(e, 0, 1)) * Math.sin(TAU * (t - 0.02));
    const hipAt = (leg, t, q) => leg.offset.clone().applyQuaternion(q).add(pelvis).setX(leg.offset.clone().applyQuaternion(q).x + pelvis.x + sway(t));
    // Pelvis height that gives the supporting knee its measured flexion, kept to the smooth part (2 and 4 cycles per stride).
    const M = 48, raw = [];
    for (let k = 0; k < M; k++) {
      const t = k / M, lead = t < 0.5 ? legs[0] : legs[1], p = t % 0.5, q = quat(hipsRot(t)), hip = hipAt(lead, t, q), foot = footAt(lead, p).pos;
      const flex = degToRad(4 + crouch * 1.6 + (stanceKnee(p) - 4) * lerp(0.55, 1, clamp(e, 0, 1))), d2 = lead.a ** 2 + lead.b ** 2 + 2 * lead.a * lead.b * Math.cos(flex);
      raw.push(foot.y + Math.sqrt(Math.max(0, d2 - (foot.x - hip.x) ** 2 - (foot.z - hip.z) ** 2)) - hip.y);
    }
    const H = [0, 2, 4].map((k) => { let c = 0, s = 0; raw.forEach((v, i) => { c += v * Math.cos(TAU * k * i / M); s += v * Math.sin(TAU * k * i / M); }); const g = (k ? 2 : 1) / M; return [k, c * g, s * g]; });
    const height = (t) => H.reduce((v, [k, c, s]) => v + c * Math.cos(TAU * k * t) + s * Math.sin(TAU * k * t), 0);

    return (t) => {
      const hips = hipsRot(t), hipsQ = quat(hips), root = [sway(t), height(t), 0.006 * scale * Math.sin(2 * TAU * (t - 0.1))];
      const feet = legs.map((leg) => {
        const f = footAt(leg, t + (leg.side < 0 ? 0.5 : 0)), hip = hipAt(leg, t, hipsQ); hip.z += root[2];
        const reach = (leg.a + leg.b) * 0.9985, flat = (f.pos.x - hip.x) ** 2 + (f.pos.z - hip.z) ** 2;
        root[1] = Math.min(root[1], f.pos.y + Math.sqrt(Math.max(0, reach * reach - flat)) - hip.y);
        return { ...f, hip };
      });
      const trunk = 4.2 * e * (S.twist || 1) * Math.cos(TAU * (t - 0.03)), tilt = -1.1 * Math.min(1, e) * Math.sin(TAU * (t + 0.02));
      const dy = trunk - hips[1], dz = tilt - hips[2], hx = S.head || 0, bob = 0.9 * e * Math.cos(2 * TAU * (t - 0.08));
      const rot = { hips, spine: [lean * 0.35, dy * 0.45, dz * 0.55], chest: [lean * 0.43 + bob * 0.4, dy * 0.55, dz * 0.45],
        neck: [-lean * 0.45 + hx * 0.5, -trunk * 0.5, -tilt * 0.5], head: [-2 - lean * 0.5 + hx * 0.5 - bob * 0.4, -trunk * 0.42, -tilt * 0.4] };
      legs.forEach((leg, i) => {
        const { pos, hip, angle, s } = feet[i], n = leg.prefix; hip.y += root[1];
        const pole = new THREE.Vector3(leg.side * 0.1, 0, 1), knee = middle(hip, pos, leg.a, leg.b, pole);
        const thighQ = new THREE.Quaternion().setFromUnitVectors(leg.thighDir, knee.clone().sub(hip).normalize());
        const shinQ = new THREE.Quaternion().setFromUnitVectors(leg.shinDir, pos.clone().sub(knee).normalize());
        rot[n + 'Thigh'] = local(hipsQ, thighQ); rot[n + 'Shin'] = local(thighQ, shinQ);
        rot[n + 'Foot'] = local(shinQ, new THREE.Quaternion().setFromAxisAngle(X, degToRad(angle)));
        rot[n + 'Toe'] = [-toeBend(angle) * (1 - 0.6 * smoothstep(s, 0.12, 0.6)), 0, 0];
      });
      const swing = (arm, k) => {
        const c = Math.cos(TAU * (t - 0.03)) * arm.side, l = Math.cos(TAU * (t - 0.085)) * arm.side, n = arm.prefix;
        rot[n + 'Clav'] = [0, c * 2 * e, 0];
        rot[n + 'Up'] = [-1 + c * 15.5 * e * k, -arm.side * 12, -arm.side * 2.5];
        rot[n + 'Lo'] = [-(9 - l * 9 * e * k), -arm.side * 8, 0];
        rot[n + 'Hand'] = [-3 + l * 4 * e, -arm.side * 14, arm.side * 3];
      };
      for (const arm of arms) swing(arm, S.arm ?? 1);
      if (mode !== 'swing') {
        // hands held behind the back, gathered in front of the waist, or one of each
        rig.solve(rot, root);
        const at = (b) => new THREE.Vector3().setFromMatrixPosition(rig.world[rig.index[b]]), turn = (b) => new THREE.Quaternion().setFromRotationMatrix(rig.world[rig.index[b]]);
        const chestQ = turn('chest'), waist = at('spine');
        for (const arm of arms) {
          if (mode === 'one' && arm.side > 0) continue;
          const n = arm.prefix, back = mode === 'back', s = at(n + 'Up'), breath = 0.004 * Math.cos(2 * TAU * t);
          const hand = new THREE.Vector3(arm.side * (back ? 0.035 : 0.055), back ? 0.0 : 0.045 + breath, back ? -0.185 : 0.205).multiplyScalar(scale).applyQuaternion(chestQ).add(waist);
          const elbow = middle(s, hand, arm.a, arm.b, new THREE.Vector3(arm.side * (back ? 0.75 : 0.85), -0.35, back ? -0.35 : -0.5).applyQuaternion(chestQ));
          const upQ = new THREE.Quaternion().setFromUnitVectors(arm.upDir, elbow.clone().sub(s).normalize());
          const loQ = new THREE.Quaternion().setFromUnitVectors(arm.loDir, hand.clone().sub(elbow).normalize());
          rot[n + 'Clav'] = [0, 0, 0]; rot[n + 'Up'] = local(chestQ, upQ); rot[n + 'Lo'] = local(upQ, loQ); rot[n + 'Hand'] = [0, 0, 0];
        }
      }
      Object.assign(rot, WORK_ARMS[name]);
      return { rot, root };
    };
  }

  // -> the full stride plus shorter ones named `${name}@k`; all share phase and frame count
  return (clip) => {
    const S = STYLES[clip.name]; if (!S) return [clip];
    return STRIDES.map((f, k) => ({ name: k ? `${clip.name}@${k}` : clip.name, frames: FRAMES, stride: S.stride * f * scale, speed: S.speed * scale, fn: build(clip.name, f) }));
  };
}

// The baked stride that suits a speed: step length grows with the square root of
// speed, cadence takes the rest. `now` is the current choice, kept near a boundary.
export function strideFor(clips, name, speed, now = null) {
  const full = clips[name]; if (!full || !full.speed) return full;
  const want = Math.sqrt(clamp(speed / full.speed, 0.02, 1)); let best = full, err = Infinity;
  STRIDES.forEach((f, k) => { const c = k ? clips[`${name}@${k}`] : full; if (!c) return; const d = Math.abs(Math.log(want / f)) - (c === now ? 0.06 : 0); if (d < err) { err = d; best = c; } });
  return best;
}
