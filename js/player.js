import * as THREE from './three.js';
import { clamp, lerp } from './util.js';
import { WATER_Y } from './layout.js';

const R = 0.32, HEIGHT = 1.72, STEP = 0.5, EYE = 1.6;

export class Solids {
  constructor(list) {
    this.list = list; this.cell = 8; this.grid = new Map();
    for (const s of list) {
      const r = Math.hypot(s.hw, s.hd) + 0.5; s.c = Math.cos(s.ry || 0); s.s = Math.sin(s.ry || 0);
      for (let i = Math.floor((s.x - r) / this.cell); i <= Math.floor((s.x + r) / this.cell); i++)
        for (let j = Math.floor((s.z - r) / this.cell); j <= Math.floor((s.z + r) / this.cell); j++) {
          const k = i * 73856 + j; let L = this.grid.get(k); if (!L) { L = []; this.grid.set(k, L); } L.push(s);
        }
    }
  }
  near(x, z) { return this.grid.get(Math.floor(x / this.cell) * 73856 + Math.floor(z / this.cell)) || []; }
  local(s, x, z) { const dx = x - s.x, dz = z - s.z; return [dx * s.c - dz * s.s, dx * s.s + dz * s.c]; }
  top(s, lx, lz) {
    if (s.top) return s.top(lx, lz);
    if (s.ramp) { const r = s.ramp; const t = clamp(((r.axis === 'z' ? lz + s.z : lx + s.x) - r.a) / (r.b - r.a), 0, 1); return lerp(r.ya, r.yb, t); }
    return s.y1;
  }
  // true if a body of radius r standing at feetY would intersect a solid that is not walkable from there
  blocked(x, z, feetY, r = 0.32, h = 1.72) {
    for (const s of this.near(x, z)) {
      const [lx, lz] = this.local(s, x, z);
      if (Math.abs(lx) > s.hw + r || Math.abs(lz) > s.hd + r) continue;
      if (this.top(s, lx, lz) <= feetY + 0.5) continue;
      if (s.y0 != null && s.y0 > feetY + h) continue;
      return true;
    }
    return false;
  }
  // highest walkable surface at (x,z) not above feetY+STEP (decks, ramps, wall tops)
  support(x, z, feetY) {
    let best = -1e9;
    for (const s of this.near(x, z)) {
      if (s.navOnly) continue;
      const [lx, lz] = this.local(s, x, z); if (Math.abs(lx) > s.hw || Math.abs(lz) > s.hd) continue;
      const t = this.top(s, lx, lz); if (t <= feetY + STEP && t > best) best = t;
    }
    return best;
  }
}

export class Player {
  constructor(camera, dom, solids, heightAt, avatar) {
    this.cam = camera; this.dom = dom; this.solids = solids; this.heightAt = heightAt; this.avatar = avatar;
    this.pos = new THREE.Vector3(); this.vy = 0; this.yaw = 0; this.pitch = 0; this.mode = 'fp'; this.tpDist = 4.2;
    this.keys = {}; this.speed = 0; this.phase = 0; this.bob = 0; this.enabled = false; this.locked = false;
    this.joy = null; this.look = null; this.onGround = true;
    this._bind();
  }
  _bind() {
    addEventListener('keydown', (e) => {
      if (!this.enabled) return; const rep = this.keys[e.code]; this.keys[e.code] = true;
      if (e.code === 'KeyV') this.toggleView();
      if (e.code === 'Space') {
        e.preventDefault(); if (rep) return;
        // double-tap Space toggles free flight (like creative mode); a single tap jumps
        const now = performance.now();
        if (now - (this.lastSpace || 0) < 320) { this.setFly(!this.fly); this.lastSpace = 0; }
        else { this.lastSpace = now; if (!this.fly && this.onGround) { this.vy = 4.2; this.onGround = false; } }
      }
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    const d = this.dom;
    d.addEventListener('click', () => { if (!this.enabled || this.touch) return; if (document.pointerLockElement !== d && d.requestPointerLock) { try { const p = d.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {} } });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === d; this.onLockChange && this.onLockChange(this.locked); });
    addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked) this.turn(e.movementX, e.movementY, 0.0022);
      else if (this.dragging) this.turn(e.movementX, e.movementY, 0.0042);
    });
    d.addEventListener('mousedown', (e) => { if (!this.locked) this.dragging = true; });
    addEventListener('mouseup', () => { this.dragging = false; });
    d.addEventListener('wheel', (e) => { if (!this.enabled) return; if (this.mode === 'tp') this.tpDist = clamp(this.tpDist + e.deltaY * 0.004, 1.8, 12); e.preventDefault(); }, { passive: false });
    // touch: left half = joystick, right half = look
    d.addEventListener('touchstart', (e) => {
      this.touch = true;
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * 0.45 && !this.joy) this.joy = { id: t.identifier, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY };
        else if (!this.look) this.look = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
      this.onJoy && this.onJoy(this.joy);
      e.preventDefault();
    }, { passive: false });
    d.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (this.joy && t.identifier === this.joy.id) { this.joy.x = t.clientX; this.joy.y = t.clientY; }
        if (this.look && t.identifier === this.look.id) { this.turn(t.clientX - this.look.x, t.clientY - this.look.y, 0.005); this.look.x = t.clientX; this.look.y = t.clientY; }
      }
      this.onJoy && this.onJoy(this.joy);
      e.preventDefault();
    }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) { if (this.joy && t.identifier === this.joy.id) this.joy = null; if (this.look && t.identifier === this.look.id) this.look = null; } this.onJoy && this.onJoy(this.joy); };
    d.addEventListener('touchend', end); d.addEventListener('touchcancel', end);
  }
  setFly(on) { this.fly = on; this.vy = 0; if (!on) this.onGround = false; this.onFly && this.onFly(on); }
  turn(dx, dy, k) { this.yaw -= dx * k; this.pitch = clamp(this.pitch - dy * k, -1.35, 1.25); }
  toggleView() { this.mode = this.mode === 'fp' ? 'tp' : 'fp'; this.onView && this.onView(this.mode); }

  blockedAt(x, z, feetY) {
    for (const s of this.solids.near(x, z)) {
      if (s.navOnly) continue;
      const [lx, lz] = this.solids.local(s, x, z);
      if (Math.abs(lx) > s.hw + R || Math.abs(lz) > s.hd + R) continue;
      const t = this.solids.top(s, lx, lz);
      if (t <= feetY + STEP) continue;
      if (s.y0 != null && s.y0 > feetY + HEIGHT) continue;
      return true;
    }
    if (this.extraBlocked && this.extraBlocked(x, z, feetY)) return true;
    return false;
  }
  camBlocked(x, z, y) {
    for (const s of this.solids.near(x, z)) {
      if (s.kind !== 'bldg' && s.kind !== 'wall' && s.kind !== 'gate') continue;
      const [lx, lz] = this.solids.local(s, x, z); if (Math.abs(lx) > s.hw + 0.2 || Math.abs(lz) > s.hd + 0.2) continue;
      const t = this.solids.top(s, lx, lz); if (y < t && (s.y0 == null || y > s.y0)) return true;
    }
    return false;
  }
  groundAt(x, z, feetY) {
    const sup = this.solids.support(x, z, feetY);
    const h = this.heightAt(x, z);
    return { g: Math.max(h, sup), deck: sup > h - 0.01 && sup > -1e8, terrain: h };
  }
  // nearest valid standing spot to (x,z)
  findSpot(x, z, high = false) {
    const ok = (px, pz) => {
      // prefer ground level unless asked to stand on a raised deck (bridge)
      const sup = this.solids.support(px, pz, high ? 1e4 : this.heightAt(px, pz) + 0.6);
      const feet = Math.max(this.heightAt(px, pz), sup);
      if (!(sup > -1e8) && feet < WATER_Y - 0.15) return null;
      if (this.blockedAt(px, pz, feet)) return null;
      return feet;
    };
    for (let r = 0; r < 60; r += 0.7) {
      const n = Math.max(1, Math.round(r * 3));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r; const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        const f = ok(px, pz); if (f != null) return [px, f, pz];
      }
    }
    return [x, this.heightAt(x, z), z];
  }
  teleport(x, z, yaw = null, high = false) {
    const [px, py, pz] = this.findSpot(x, z, high);
    this.avatarYaw = (yaw ?? this.yaw) + Math.PI;
    this.pos.set(px, py, pz); this.vy = 0; if (yaw != null) this.yaw = yaw; this.pitch = 0;
  }
  update(dt) {
    const k = this.keys; let fx = 0, fz = 0;
    if (this.enabled) {
      if (k.KeyW || k.ArrowUp) fz += 1; if (k.KeyS || k.ArrowDown) fz -= 1; if (k.KeyA || k.ArrowLeft) fx -= 1; if (k.KeyD || k.ArrowRight) fx += 1;
      if (this.joy) { const dx = this.joy.x - this.joy.x0, dy = this.joy.y - this.joy.y0; const l = Math.hypot(dx, dy); if (l > 8) { fx += dx / Math.max(l, 60); fz -= dy / Math.max(l, 60); } }
    }
    if (this.sitting && (fx || fz || k.Space)) { this.sitting = false; this.moved = true; }
    if (this.sitting) { fx = 0; fz = 0; }
    const l = Math.hypot(fx, fz); const run = !this.fly && (k.ShiftLeft || k.ShiftRight || (this.joy && Math.hypot(this.joy.x - this.joy.x0, this.joy.y - this.joy.y0) > 90));
    const fast = this.fly && (k.KeyR || k.ControlLeft);
    const target = l > 0 ? (this.fly ? (fast ? 30 : 10) : run ? 6.0 : 1.5) : 0;
    this.speed = lerp(this.speed, target, 1 - Math.exp(-dt * 8));
    if (l > 0) { fx /= l; fz /= l; }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // forward = -z rotated by yaw
    const vx = (fx * cy - fz * sy) * this.speed, vz = (-fx * sy - fz * cy) * this.speed;
    const p = this.pos;
    const startX = p.x, startZ = p.z;
    const tryMove = (nx, nz) => {
      if (this.fly) { if (this.blockedAt(nx, nz, p.y) && !this.blockedAt(nx, nz, p.y + 1.2)) { p.y += 1.2; } if (this.blockedAt(nx, nz, p.y)) return false; p.x = clamp(nx, -2250, 2250); p.z = clamp(nz, -2150, 2150); return true; }
      if (this.blockedAt(nx, nz, p.y) || Math.abs(nx) > 2250 || Math.abs(nz) > 2150) return false;
      const gr = this.groundAt(nx, nz, p.y);
      if (!gr.deck && gr.terrain < WATER_Y - 0.25) return false;
      if (gr.g > p.y + STEP) return false;
      p.x = nx; p.z = nz; return true;
    };
    if (vx || vz) {
      const steps = Math.ceil((Math.hypot(vx, vz) * dt) / 0.25);
      for (let i = 0; i < steps; i++) {
        const dx = (vx * dt) / steps, dz = (vz * dt) / steps;
        if (!tryMove(p.x + dx, p.z + dz)) { if (!tryMove(p.x + dx, p.z)) tryMove(p.x, p.z + dz); }
      }
    }
    // vertical
    const gr = this.groundAt(p.x, p.z, p.y);
    if (this.fly) {
      const up = (k.Space ? 1 : 0) - (k.ShiftLeft || k.ShiftRight ? 1 : 0) + (this.flyUp || 0);
      this.vy = lerp(this.vy, up * (fast ? 18 : 7), 1 - Math.exp(-dt * 6));
      let ny = p.y + this.vy * dt; const floor = Math.max(gr.g, WATER_Y + 0.05);
      if (ny < floor) { ny = floor; this.vy = 0; }
      if (this.vy < 0 && this.blockedAt(p.x, p.z, ny)) { ny = p.y; this.vy = 0; } // don't sink into roofs
      p.y = Math.min(ny, 260); this.onGround = p.y <= floor + 0.02;
    } else if (this.vy > 0 || p.y > gr.g + 0.05) { this.vy -= 13 * dt; p.y += this.vy * dt; if (p.y <= gr.g) { p.y = gr.g; this.vy = 0; this.onGround = true; } else this.onGround = false; }
    else { p.y = gr.g; this.vy = 0; this.onGround = true; }
    // animation
    const dx = p.x - startX, dz = p.z - startZ;
    const distance = Math.hypot(dx, dz);
    const groundSpeed = dt > 0 ? distance / dt : 0;
    const moving = groundSpeed > 0.05;
    this.avatarYaw ??= this.yaw + Math.PI;
    if (moving) {
      const turn = Math.atan2(dx, dz) - this.avatarYaw;
      this.avatarYaw += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -8 * dt, 8 * dt);
    }
    const clipName = this.sitting ? 'sit' : this.fly && !this.onGround ? 'idle' : groundSpeed > 3.2 ? 'run' : moving ? 'walk' : 'idle';
    this.clipName = clipName;
    const advance = clipName === 'run' ? distance / 3.7 : /* what the planted foot covers in the run clip */ clipName === 'walk' ? distance / this.avatar.strideAt(groundSpeed) : dt * 0.12;
    this.gait = ((this.gait || 0) + advance) % 1;
    this.phase = this.gait * Math.PI * 2;
    this.bob = moving && this.onGround ? Math.sin(this.phase * 2) * (clipName === 'run' ? 0.05 : 0.03) * Math.min(1, this.speed / 2) : this.bob * 0.9;
    // camera
    const cam = this.cam;
    if (this.mode === 'fp') {
      cam.position.set(p.x, p.y + (this.sitting ? EYE - 0.5 : EYE) + this.bob, p.z);
      cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      this.avatar.mesh.visible = false;
    } else {
      this.avatar.mesh.visible = true;
      const tx = p.x, ty = p.y + 1.55, tz = p.z;
      const cp = Math.cos(this.pitch), dx = sy * cp, dy = -Math.sin(this.pitch), dz = cy * cp; // backwards vector
      let d = this.tpDist;
      for (let s = 0.4; s <= this.tpDist; s += 0.3) {
        const x = tx + dx * s, y = ty + dy * s + 0.25, z = tz + dz * s;
        if (y < this.heightAt(x, z) + 0.3 || this.camBlocked(x, z, y)) { d = Math.max(1.6, s - 0.35); break; }
      }
      cam.position.set(tx + dx * d, ty + dy * d + 0.25, tz + dz * d);
      cam.rotation.set(this.pitch - 0.08, this.yaw, 0, 'YXZ');
    }
    const amp = Math.min(1, this.speed / 2.2) * (this.onGround ? 1 : 0.2);
    this.avatar.set(p.x, p.y, p.z, this.sitting ? this.yaw + Math.PI : this.avatarYaw, amp, this.onGround ? this.clipName : 'idle', this.gait, dt);
  }
}
