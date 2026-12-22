import * as THREE from './three.js';
import { clamp, lerp, smoothstep } from './util.js';

// Time of day for Kaifeng (34.8 N) around Qingming (early April, solar declination ~ +6 deg).
// World axes: +x east, +z south, +y up.
const LAT = 34.8 * Math.PI / 180, DEC = 6 * Math.PI / 180;
const SHICHEN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const GENG = ['一更', '二更', '三更', '四更', '五更'];

export function sunVector(hours, out = new THREE.Vector3()) {
  const H = (hours - 12) * 15 * Math.PI / 180;
  const e = -Math.cos(DEC) * Math.sin(H), up = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H), n = Math.cos(LAT) * Math.sin(DEC) - Math.sin(LAT) * Math.cos(DEC) * Math.cos(H);
  return out.set(e, up, -n).normalize();
}
// a waxing gibbous moon (Qingming falls ~day 10-12 of the third lunar month): about 9 h behind the sun
export function moonVector(hours, out = new THREE.Vector3()) { sunVector(hours - 9.2, out); out.y = out.y * 0.95 + 0.04; return out.normalize(); }

export function clockText(h) {
  const hh = ((h % 24) + 24) % 24; const sc = SHICHEN[Math.floor(((hh + 1) % 24) / 2)];
  const m = Math.floor((hh % 1) * 60); const t = `${String(Math.floor(hh)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  let watch = ''; if (hh >= 19 || hh < 5) { const k = Math.floor(((hh - 19 + 24) % 24) / 2); watch = ' · ' + GENG[Math.min(4, k)]; }
  return { sc: sc + '时', t, watch };
}

const C = (r, g, b) => new THREE.Color(r, g, b);
const mixC = (a, b, t, out) => out.copy(a).lerp(b, clamp(t, 0, 1));

export class DayNight {
  constructor(hours = 9) {
    this.hours = hours; this.speed = 60; // game seconds per real second
    this.sun = new THREE.Vector3(); this.moon = new THREE.Vector3(); this.light = new THREE.Vector3();
    this.lightCol = new THREE.Color(); this.hemiSky = new THREE.Color(); this.hemiGround = new THREE.Color(); this.fog = new THREE.Color();
    this.zenith = new THREE.Color(); this.horizon = new THREE.Color(); this.glowCol = new THREE.Color();
    this.uGlow = { value: 0 }; // lantern / lit-interior emission, shared by materials
    this.lastEnv = -99; this.update(0);
  }
  get day() { return this._day; }
  // night factor 0 (day) .. 1 (full night)
  get night() { return this._night; }
  update(dt) {
    this.hours = (this.hours + dt * this.speed / 3600 + 24) % 24;
    const h = this.hours; sunVector(h, this.sun); moonVector(h, this.moon);
    const el = Math.asin(this.sun.y) * 180 / Math.PI; this.elev = el;
    const day = smoothstep(-6, 8, el); const gold = smoothstep(22, 3, el) * smoothstep(-5, 2, el); const night = smoothstep(-2, -14, el);
    this._day = day; this._night = night; this.gold = gold;
    // key light: the sun by day, the moon by night
    const useMoon = el < -3 && this.moon.y > 0.05;
    this.light.copy(useMoon ? this.moon : this.sun); if (this.light.y < 0.06) { this.light.y = 0.06; this.light.normalize(); }
    const sunCol = mixC(C(1.0, 0.94, 0.84), C(1.0, 0.62, 0.36), gold, new THREE.Color());
    if (useMoon) { this.lightCol.set(0.55, 0.64, 0.9); this.lightI = 0.26 * smoothstep(0.05, 0.3, this.moon.y) * night; }
    else { this.lightCol.copy(sunCol); this.lightI = 2.7 * smoothstep(-3, 10, el) * (1 - 0.35 * gold); }
    // sky dome colours
    const dayZ = C(0.083, 0.225, 0.44), dayH = C(0.68, 0.74, 0.76);
    const duskZ = C(0.095, 0.17, 0.34), duskH = C(0.95, 0.54, 0.31);
    const nightZ = C(0.008, 0.012, 0.03), nightH = C(0.03, 0.04, 0.07);
    const twilight = 1-smoothstep(-6,6,el);
    mixC(dayZ, duskZ, gold, this.zenith); this.zenith.lerp(C(0.038,0.071,0.16),twilight);
    mixC(this.zenith, nightZ, night, this.zenith);
    mixC(dayH, duskH, gold * 0.85, this.horizon); this.horizon.lerp(C(0.32,0.24,0.29),twilight);
    mixC(this.horizon, nightH, night, this.horizon);
    if (el < -2) { const tw = smoothstep(-14, -2, el) * (1 - smoothstep(-2, 3, el)); this.horizon.lerp(C(0.24, 0.2, 0.32), tw * 0.5); }
    // ambient
    mixC(C(0.62, 0.68, 0.78), C(0.5, 0.45, 0.5), gold * 0.6, this.hemiSky); mixC(this.hemiSky, C(0.22, 0.27, 0.41), night, this.hemiSky);
    mixC(C(0.42, 0.37, 0.3), C(0.4, 0.3, 0.24), gold * 0.6, this.hemiGround); mixC(this.hemiGround, C(0.05, 0.05, 0.06), night, this.hemiGround);
    this.hemiI = lerp(0.55, 0.21, night) * (1 - 0.25 * gold * (1 - night));
    this.envI = lerp(0.5, 0.05, night);
    mixC(C(0.67, 0.7, 0.7), C(0.74, 0.6, 0.5), gold * 0.7, this.fog); this.fog.lerp(C(0.25,0.21,0.25),twilight); mixC(this.fog, C(0.03, 0.036, 0.055), night, this.fog);
    this.exposure = lerp(0.95, 1.35, night) * (1 + 0.1 * gold * (1 - night));
    // lanterns: lit from dusk, most put out after midnight, all out at dawn
    const evening = smoothstep(16.8, 18.6, h) + (h < 6 ? 1 : 0);
    const late = h >= 23.5 ? lerp(1, 0.4, smoothstep(23.5, 24, h)) : h < 6 ? lerp(0.4, 0.25, smoothstep(0, 4, h)) * (1 - smoothstep(4.6, 5.8, h)) : 1;
    this.uGlow.value = clamp(evening, 0, 1) * late * smoothstep(4, -8, el);
    this.glowCol.set(1.0, 0.62, 0.3);
    return this;
  }
  // how many people are out, by kind of place/activity (0..1)
  presence(kind) {
    const h = this.hours; const s = smoothstep;
    switch (kind) {
      case 'country': return s(4.8, 7, h) * (1 - s(17.5, 19.5, h)) * 0.97 + 0.02;      // travellers, carts, field hands
      case 'work': return s(5.2, 6.5, h) * (1 - s(18, 19.3, h)) + 0.01;               // porters, trackers, laborers
      case 'market': return s(5.5, 7.2, h) * (1 - s(18.6, 20, h)) + 0.02;             // street stalls
      case 'night': return s(17.5, 19, h) * (1 - s(22.8, 24, h)) + (h < 2 ? 0.25 * (1 - h / 2) : 0); // night-market stalls
      case 'eat': return s(6, 8, h) * (1 - s(20.5, 24, h)) * 0.9 + (h < 1 ? 0.2 : 0) + 0.04; // taverns, tea houses (open late in Kaifeng)
      case 'boat': return 0.6 + 0.4 * s(5.5, 7, h) * (1 - s(18.5, 20, h));            // boat crews live aboard
      case 'watch': return h >= 19 || h < 5 ? 1 : 0;                                  // night watchmen
      case 'city': default: return s(5, 7, h) * (1 - s(18.3, 21.5, h)) * 0.95 + (h >= 18.5 && h < 22.5 ? 0.07 : 0) + 0.02;
    }
  }
}

// Keeps the scene's lights, fog, sky and water in step with the clock.
export class DayNightRig {
  constructor({ renderer, scene, sun, hemi, sky, water, trees, makeEnvSky, Q }) {
    Object.assign(this, { renderer, scene, sun, hemi, sky, water, trees, makeEnvSky, Q });
    this.pm = new THREE.PMREMGenerator(renderer); this.envScene = new THREE.Scene(); this.envSky = makeEnvSky(); this.envScene.add(this.envSky.mesh);
    this.lastEnvH = -99; this.envRT = null;
  }
  apply(D, dt) {
    const { scene, sun, hemi, sky } = this;
    sun.color.copy(D.lightCol); sun.intensity = D.lightI;
    hemi.color.copy(D.hemiSky); hemi.groundColor.copy(D.hemiGround); hemi.intensity = D.hemiI;
    scene.fog.color.copy(D.fog); scene.environmentIntensity = D.envI;
    this.renderer.toneMappingExposure = D.exposure;
    const u = sky.uniforms; u.sunDir.value.copy(D.sun); u.zenith.value.copy(D.zenith); u.horizon.value.copy(D.horizon); u.ground.value.copy(D.fog).multiplyScalar(0.9);
    if (u.moonDir) { u.moonDir.value.copy(D.moon); u.night.value = D.night; u.dusk.value = D.gold; }
    if (this.water) { const w = this.water.material.uniforms; w.skyTop.value.copy(D.zenith).lerp(D.horizon, 0.3); w.skyHor.value.copy(D.horizon); w.wakeActivity.value = 1-D.night; w.keyStrength.value = D.lightI / 2.7; w.amb.value = lerp(1, 0.12, D.night) * (1 - 0.2 * D.gold); }
    if (this.trees) this.trees.setSun(D.light, D.lightCol.clone().multiplyScalar(D.lightI / 2.7 + 0.05));
    // re-bake the image-based light when the sky has changed enough
    this.envCool = (this.envCool || 0) - (dt || 0);
    if ((Math.abs(D.hours - this.lastEnvH) > 0.25 && this.envCool <= 0) || this.lastEnvH < 0) {
      this.envCool = 3;
      this.lastEnvH = D.hours; const e = this.envSky.uniforms; e.time.value = sky.uniforms.time.value; e.sunDir.value.copy(D.sun); e.zenith.value.copy(D.zenith); e.horizon.value.copy(D.horizon); e.ground.value.copy(D.fog);
      if (e.moonDir) { e.moonDir.value.copy(D.moon); e.night.value = D.night; e.dusk.value = D.gold; e.noStars.value = 1; }
      const rt = this.pm.fromScene(this.envScene, 0.02, 1, 2000); if (this.envRT) this.envRT.dispose(); this.envRT = rt; scene.environment = rt.texture;
    }
  }
}

// A few real point lights follow the camera, taking the nearest lanterns / lit rooms / boat lamps / carried lanterns.
export class LightPool {
  constructor(scene, n, statics, boats) {
    this.statics = statics; this.boats = boats; this.lights = []; this.t = 0; this.sel = [];
    for (let i = 0; i < n; i++) { const L = new THREE.PointLight(0xffa860, 0, 15, 2); L.castShadow = false; scene.add(L); this.lights.push(L); }
    this.player = new THREE.PointLight(0xffb070, 0, 13, 2); scene.add(this.player);
  }
  update(dt, cam, glow, moving, playerLantern) {
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.25; const cx = cam.position.x, cz = cam.position.z; const cand = [];
      const consider = (x, y, z, k, room) => { const d2 = (x - cx) ** 2 + (z - cz) ** 2; if (d2 < 2500) cand.push({ x, y, z, d2, k, room }); };
      for (const s of this.statics) consider(s.x, s.y, s.z, s.room ? 1.6 : 1, s.room);
      const v = new THREE.Vector3();
      for (const g of this.boats.items) { const l = g.userData.lamp; if (!l) continue; v.set(l[0], l[1], l[2]).applyMatrix4(g.matrixWorld); consider(v.x, v.y, v.z, 0.8); }
      for (const m of moving) consider(m.x, m.y, m.z, 0.9);
      cand.sort((a, b) => a.d2 - b.d2); this.sel = cand.slice(0, this.lights.length);
    }
    this.lights.forEach((L, i) => { const s = this.sel[i]; if (!s || glow < 0.01) { L.intensity = 0; return; } L.position.set(s.x, s.y - (s.room ? 0 : 0.25), s.z); L.intensity = glow * 7.8 * s.k * (1 - smoothstep(1400, 2500, s.d2)); L.distance = s.room ? 11 : 15; });
    if (playerLantern) { this.player.position.copy(playerLantern); this.player.intensity = 2.2; } else this.player.intensity = 0;
  }
}
