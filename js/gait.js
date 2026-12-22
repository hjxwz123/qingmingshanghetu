import * as THREE from './three.js';

const { clamp, degToRad, radToDeg, lerp, smoothstep, smootherstep } = THREE.MathUtils;
const TAU = 2 * Math.PI;
const stance = 0.60; // both feet support the body for the first and last tenth of each step
const strides = { walk: 1.15, walkFast: 1.42, carry: 1.00, bearer: 0.94, push: 0.98, pull: 0.89 };
const workArms = {
  carry: { rUp: [-38, 0, -22], rLo: [-118, 0, 0], rHand: [0, 0, -15] },
  bearer: { lUp: [-25, 0, 18], lLo: [-110, 0, 0] },
  push: { lUp: [-34, 0, 14], lLo: [-24, 0, 0], rUp: [-34, 0, -14], rLo: [-24, 0, 0] },
  pull: { lUp: [-22, 0, 14], lLo: [-95, 0, 0], rUp: [-30, 0, -10], rLo: [-105, 0, 0] }
};

// Sample the lowest point of the actual shoe as it rolls from heel to toe.
// This also compensates the ankle's forward motion around that contact point.
function soleProfile(geometry, ankle, toe, side, scale) {
  const points = [];
  if (geometry) {
    const { position, aDroop } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const material = aDroop.array[i * 4 + 3], y = position.getY(i);
      // Closed shoes, straw sandals and bare feet have different soles.
      if (material !== 10 && material !== 5 && material !== 0) continue;
      if (y > ankle.y || side * position.getX(i) < 0) continue;
      points.push([y - ankle.y, position.getZ(i) - ankle.z]);
    }
  }
  if (!points.length) points.push([-ankle.y, -0.055 * scale], [-ankle.y, toe.z - ankle.z + 0.04 * scale]);
  const samples = [];
  for (let angle = -15; angle <= 36; angle++) {
    const c = Math.cos(degToRad(angle)), s = Math.sin(degToRad(angle));
    let low = Infinity, shift = 0;
    for (const [y, z] of points) {
      const height = c * y - s * z;
      if (height < low) { low = height; shift = z - (s * y + c * z); }
    }
    samples.push({ height: -low, shift });
  }
  return samples;
}

// Built once per skeleton. The resulting clips use the same GPU bone texture
// as the other actions, so none of the leg solving runs in the render loop.
export function walkingClips(rig, geometry = null) {
  const joint = name => new THREE.Vector3(...rig.bones[rig.index[name]].pos);
  const pelvis = joint('hips'), scale = pelvis.y / 0.95;
  const legs = ['l', 'r'].map((prefix, i) => {
    const hip = joint(prefix + 'Thigh'), knee = joint(prefix + 'Shin'), ankle = joint(prefix + 'Foot');
    const thigh = knee.clone().sub(hip), shin = ankle.clone().sub(knee);
    const side = i ? -1 : 1;
    return { prefix, side, offset: hip.sub(pelvis), ankle, thighLength: thigh.length(), shinLength: shin.length(),
      thighDir: thigh.normalize(), shinDir: shin.normalize(), sole: soleProfile(geometry, ankle, joint(prefix+'Toe'), side, scale) };
  });
  const axisX = new THREE.Vector3(1, 0, 0);
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const local = (parent, world) => {
    euler.setFromQuaternion(parent.clone().invert().multiply(world), 'YXZ');
    return [radToDeg(euler.x), radToDeg(euler.y), radToDeg(euler.z)];
  };
  return (clip, capturedStride) => {
    if (!(clip.name in strides) && !clip.name.startsWith('walk_')) return clip;
    const name = clip.name;
    const stride = clamp(capturedStride ? capturedStride * 0.90 : strides[name] || strides.walk, 0.74, 1.52) * scale;
    const ease = clamp(stride / (1.35 * scale), 0.55, 1.12);
    const lean = ({ walk_old: 7, walk_tired: 5, walk_sad: 4, push: 9, pull: 18, carry: 4, bearer: 3 })[name] ?? 2;
    const lift = (name === 'walk_old' ? 0.042 : 0.068) * scale * ease;
    const armSwing = ({walk_tired: 0.64, walk_old: 0.72, walk_proud: 0.82, walk_active: 1.20, walk_childish: 1.15})[name] ?? 1;
    return { name, frames: 40, stride, fn(t) {
      const wave = Math.cos(TAU * t), sway = Math.sin(TAU * t);
      const hipYaw = -4.5 * ease * wave;
      const roll = -2.3 * ease * sway;
      const rot = { hips: [2, hipYaw, roll], spine: [lean * 0.48, -hipYaw * 0.82, -roll * 0.48],
        chest: [lean * 0.52, -hipYaw, -roll * 0.40], neck: [-lean * 0.53, hipYaw * 0.48, 0],
        head: [-2 - lean * 0.42, hipYaw * 0.25, -roll * 0.12] };
      const hipsQ = new THREE.Quaternion().setFromEuler(euler.set(...rot.hips.map(degToRad), 'YXZ'));
      const root = [scale * 0.017 * sway, -scale * (0.024 + 0.014 * Math.cos(2 * TAU * (t-0.055))), 0];
      const targets = legs.map(leg => {
        const p = (t + (leg.side < 0 ? 0.5 : 0)) % 1;
        const swing = clamp((p - stance) / (1 - stance), 0, 1);
        const heel = -10 * ease, toe = 28 * ease;
        const clearance = Math.sin(Math.PI*swing)**2 * (1.34 - 0.84*swing);
        const angle = p <= stance
          ? heel * (1 - smoothstep(p, 0, 0.13)) + toe * smoothstep(p, 0.36, stance)
          : lerp(toe, heel, smoothstep(swing, 0.035, 0.80));
        const index = angle + 15, k = Math.floor(index), f = index - k;
        const a = leg.sole[k], b = leg.sole[k + 1];
        const foot = new THREE.Vector3(leg.ankle.x * 0.80 + leg.side * 0.009 * scale * Math.sin(Math.PI * swing) ** 2,
          lerp(a.height, b.height, f) + lift * clearance,
          leg.ankle.z + lerp(a.shift, b.shift, f) + stride * (0.265 - p + smootherstep(swing, 0, 1)));
        const hip = leg.offset.clone().applyQuaternion(hipsQ).add(pelvis);
        hip.x += root[0];
        // Lower the pelvis just enough at heel strike for either leg to reach.
        const reach = leg.thighLength + leg.shinLength - 0.004 * scale;
        const horizontal = (foot.x - hip.x) ** 2 + (foot.z - hip.z) ** 2;
        root[1] = Math.min(root[1], foot.y + Math.sqrt(Math.max(0, reach * reach - horizontal)) - hip.y);
        return { foot, hip, angle };
      });
      legs.forEach((leg, i) => {
        const { foot, hip, angle } = targets[i];
        const prefix = leg.prefix;
        hip.y += root[1];
        const toward = foot.clone().sub(hip), distance = toward.length();
        toward.divideScalar(distance);
        // The knee bends forward in the plane through hip, ankle and forefoot.
        const bend = new THREE.Vector3(0, 0, 1).addScaledVector(toward, -toward.z).normalize();
        const along = (distance ** 2 + leg.thighLength ** 2 - leg.shinLength ** 2) / (2 * distance);
        const knee = hip.clone().addScaledVector(toward, along)
          .addScaledVector(bend, Math.sqrt(Math.max(0, leg.thighLength ** 2 - along ** 2)));
        const thighQ = new THREE.Quaternion().setFromUnitVectors(leg.thighDir, knee.clone().sub(hip).normalize());
        const shinQ = new THREE.Quaternion().setFromUnitVectors(leg.shinDir, foot.clone().sub(knee).normalize());
        const footQ = new THREE.Quaternion().setFromAxisAngle(axisX, degToRad(angle));
        rot[prefix+'Thigh'] = local(hipsQ, thighQ);
        rot[prefix+'Shin'] = local(thighQ, shinQ);
        rot[prefix+'Foot'] = local(shinQ, footQ);

        const arm = leg.side * Math.cos(TAU * (t - 0.045));
        const elbow = leg.side * Math.cos(TAU * (t - 0.105));
        rot[prefix+'Clav'] = [0, arm * 2.3 * ease, leg.side * sway * 0.9];
        rot[prefix+'Up'] = [1 + arm * 16 * ease * armSwing, leg.side * (6 - 2*arm), leg.side * (1.5 - 1.8*arm)];
        rot[prefix+'Lo'] = [-13 + 8.5 * ease * elbow * armSwing, -leg.side * (18 + 2*elbow), 0];
        rot[prefix+'Hand'] = [2 + 1.8 * leg.side * sway, -leg.side * 19, -leg.side * 2];
      });
      Object.assign(rot, workArms[name]);
      return { rot, root };
    }};
  };
}
