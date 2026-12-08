// Sound: a slow guzheng score (plucked-string synthesis, pentatonic, through a hall reverb) over a quiet, place-aware
// ambience: river, a soft street bed, birds by day, crickets and the watchman's clapper at night.
const PENTA = [0, 2, 4, 7, 9]; // gong shang jue zhi yu
const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class Ambience {
  constructor() { this.ctx = null; this.on = false; this.musicOn = true; }
  start() {
    if (this.ctx) { this.ctx.resume(); this.on = true; return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(); this.on = true;
    this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(c.destination);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3; comp.connect(this.master); this.bus = comp;
    // hall reverb from a synthetic impulse response
    const irLen = Math.floor(c.sampleRate * 3.2); const ir = c.createBuffer(2, irLen, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < irLen; i++) { const t = i / irLen; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.2) * (i < 200 ? i / 200 : 1); } }
    this.verb = c.createConvolver(); this.verb.buffer = ir; const vg = c.createGain(); vg.gain.value = 0.32; this.verb.connect(vg).connect(this.bus);
    // smooth noise source (brown-ish) for water / wind / street bed
    const len = c.sampleRate * 4; const buf = c.createBuffer(1, len, c.sampleRate); const nd = buf.getChannelData(0); let b = 0;
    for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); nd[i] = b * 3.2; }
    for (let i = 0; i < 2000; i++) { const k = i / 2000; nd[i] *= k; nd[len - 1 - i] *= k; } // seamless-ish loop
    this.noise = () => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 3); return s; };
    const lp = (f, q = 0.7) => { const x = c.createBiquadFilter(); x.type = 'lowpass'; x.frequency.value = f; x.Q.value = q; return x; };
    // river: two slowly modulated low-passed layers
    this.water = c.createGain(); this.water.gain.value = 0; this.water.connect(this.bus);
    for (const f of [520, 1100]) { const n = this.noise(), F = lp(f), g = c.createGain(); g.gain.value = f > 600 ? 0.35 : 0.8; const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07 + Math.random() * 0.08; lg.gain.value = f * 0.25; lfo.connect(lg).connect(F.frequency); lfo.start(); n.connect(F).connect(g).connect(this.water); }
    // wind
    this.wind = c.createGain(); this.wind.gain.value = 0.035; const wn = this.noise(), wf = lp(260); wn.connect(wf).connect(this.wind).connect(this.bus); this.windF = wf;
    // street bed: a distant, even murmur (no syllable bursts)
    this.crowd = c.createGain(); this.crowd.gain.value = 0; this.crowd.connect(this.bus);
    for (const f of [380, 620, 900]) { const n = this.noise(), F = c.createBiquadFilter(); F.type = 'bandpass'; F.frequency.value = f; F.Q.value = 1.4; const g = c.createGain(); g.gain.value = 0.22; const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.2 + Math.random() * 0.3; lg.gain.value = 0.08; lfo.connect(lg).connect(g.gain); lfo.start(); n.connect(F).connect(g).connect(this.crowd); }
    this.birds = c.createGain(); this.birds.gain.value = 0; this.birds.connect(this.bus); this.birds.connect(this.verb); this.nextBird = 0;
    this.insects = c.createGain(); this.insects.gain.value = 0; this.insects.connect(this.bus); this.nextCricket = 0;
    this.knock = c.createGain(); this.knock.gain.value = 0.35; this.knock.connect(this.bus); this.knock.connect(this.verb); this.nextKnock = 0;
    // music
    this.music = c.createGain(); this.music.gain.value = this.musicOn ? 0.5 : 0; this.music.connect(this.bus); this.music.connect(this.verb);
    this.strings = new Map(); this.prepareStrings();
    this.nextNote = c.currentTime + 1.5; this.phraseQ = [];
    this.master.gain.setTargetAtTime(0.85, c.currentTime, 1.5);
    this.timer = setInterval(() => this.schedule(), 120);
  }
  stop() { if (this.ctx) this.ctx.suspend(); this.on = false; }
  toggleMusic() { this.musicOn = !this.musicOn; if (this.music) this.music.gain.setTargetAtTime(this.musicOn ? 0.5 : 0, this.ctx.currentTime, 0.6); return this.musicOn; }

  // ---------------------------------------------------------------- guzheng: Karplus-Strong plucks rendered once per string
  prepareStrings() {
    const c = this.ctx; const sr = c.sampleRate; const root = 50; // D3 gong
    const notes = []; for (let o = 0; o < 3; o++) for (const p of PENTA) notes.push(root + o * 12 + p); notes.push(root + 36);
    this.scale = notes;
    for (const m of notes) {
      const f = midiHz(m); const dur = 4.2; const n = Math.floor(sr * dur); const buf = c.createBuffer(1, n, sr); const d = buf.getChannelData(0);
      const N = Math.max(2, Math.round(sr / f)); const ring = new Float32Array(N);
      let prev = 0; for (let i = 0; i < N; i++) { const w = Math.random() * 2 - 1; prev = prev * 0.45 + w * 0.55; ring[i] = prev; } // softer finger-pick excitation
      const damp = 0.4965 + Math.min(0.0032, f / 300000); let idx = 0, last = 0;
      for (let i = 0; i < n; i++) { const a = ring[idx], b2 = ring[(idx + 1) % N]; const v = (a + b2) * damp; ring[idx] = v; idx = (idx + 1) % N; last = last * 0.2 + v * 0.8; d[i] = last; }
      // pluck transient + body resonance (simple)
      let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i])); for (let i = 0; i < n; i++) d[i] = d[i] / (pk || 1) * (1 - i / n * 0.15);
      this.strings.set(m, buf);
    }
  }
  pluck(m, t, vel = 0.6, pan = 0) {
    const c = this.ctx; const buf = this.strings.get(m); if (!buf) return;
    const s = c.createBufferSource(); s.buffer = buf; const g = c.createGain(); g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 3.6, 0.3);
    const tone = c.createBiquadFilter(); tone.type = 'peaking'; tone.frequency.value = 320; tone.Q.value = 1.1; tone.gain.value = 4;
    const lpf = c.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = 2600 + vel * 2000;
    const p = c.createStereoPanner ? c.createStereoPanner() : null; s.connect(tone).connect(lpf).connect(g);
    if (p) { p.pan.value = pan; g.connect(p).connect(this.music); } else g.connect(this.music);
    s.start(t); s.stop(t + 4.2);
  }
  // compose one phrase: mostly stepwise in the pentatonic scale, ornamented, ending on a stable degree
  phrase() {
    const L = this.scale.length; const ph = []; let i = 5 + Math.floor(Math.random() * 5); const n = 5 + Math.floor(Math.random() * 6);
    const beat = 0.62 + Math.random() * 0.2; let t = 0;
    if (Math.random() < 0.7) ph.push({ t: 0, m: this.scale[Math.floor(Math.random() * 3)], v: 0.42 }); // low root on the downbeat
    for (let k = 0; k < n; k++) {
      const step = [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)]; i = Math.max(3, Math.min(L - 1, i + step));
      if (Math.random() < 0.18 && k > 0) { for (let g = 3; g > 0; g--) ph.push({ t: t - g * 0.07, m: this.scale[Math.max(0, i - g)], v: 0.25 }); } // gliss into the note
      const dur = [1, 1, 0.5, 1.5, 2][Math.floor(Math.random() * 5)] * beat; ph.push({ t, m: this.scale[i], v: 0.5 + Math.random() * 0.2 });
      if (Math.random() < 0.12) ph.push({ t: t + 0.01, m: this.scale[Math.max(0, i - 5)], v: 0.32 }); // octave below (撮)
      t += dur;
    }
    const end = [0, 3, 5, 8, 10].map((k) => Math.min(L - 1, k)); const ei = end.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a)); ph.push({ t, m: this.scale[ei], v: 0.55 }); ph.push({ t: t + 0.02, m: this.scale[Math.max(0, ei - 5)], v: 0.35 });
    return { notes: ph, len: t + 2.5 + Math.random() * 3.5 };
  }
  schedule() {
    if (!this.ctx || !this.on) return; const c = this.ctx; const now = c.currentTime;
    if (this.musicOn && now + 0.4 > this.nextNote) {
      const P = this.phrase(); const t0 = Math.max(now + 0.1, this.nextNote); const sparse = this.nightK || 0;
      for (const nt of P.notes) this.pluck(nt.m, t0 + Math.max(0, nt.t) + (Math.random() - 0.5) * 0.03, nt.v, (Math.random() - 0.5) * 0.5);
      this.nextNote = t0 + P.len * (1 + sparse * 0.6);
    } else if (!this.musicOn) this.nextNote = now + 1;
  }

  // ---------------------------------------------------------------- incidental sounds
  chirp(t) {
    const c = this.ctx; const o = c.createOscillator(), g = c.createGain(); o.type = 'sine';
    const f0 = 2600 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) { const s = t + i * (0.12 + Math.random() * 0.06); o.frequency.setValueAtTime(f0 * (1 + Math.random() * 0.15), s); o.frequency.exponentialRampToValueAtTime(f0 * (0.8 + Math.random() * 0.4), s + 0.08); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.025, s + 0.015); g.gain.linearRampToValueAtTime(0, s + 0.085); }
    const p = c.createStereoPanner ? c.createStereoPanner() : null; o.connect(g); if (p) { p.pan.value = Math.random() * 1.6 - 0.8; g.connect(p).connect(this.birds); } else g.connect(this.birds);
    o.start(t); o.stop(t + n * 0.2 + 0.1);
  }
  cricket(t) {
    const c = this.ctx; const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = 4300 + Math.random() * 600; const n = 3 + Math.floor(Math.random() * 3);
    g.gain.setValueAtTime(0, t); for (let i = 0; i < n; i++) { const s0 = t + i * 0.09; g.gain.setValueAtTime(0, s0); g.gain.linearRampToValueAtTime(0.012, s0 + 0.012); g.gain.linearRampToValueAtTime(0, s0 + 0.055); }
    const p = c.createStereoPanner ? c.createStereoPanner() : null; o.connect(g); if (p) { p.pan.value = Math.random() * 2 - 1; g.connect(p).connect(this.insects); } else g.connect(this.insects);
    o.start(t); o.stop(t + n * 0.09 + 0.1);
  }
  clapper(t, n) {
    const c = this.ctx;
    for (let i = 0; i < n; i++) { const s0 = t + i * 0.6; const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(880, s0); o.frequency.exponentialRampToValueAtTime(620, s0 + 0.08); const g = c.createGain(); g.gain.setValueAtTime(0, s0); g.gain.linearRampToValueAtTime(0.5, s0 + 0.003); g.gain.exponentialRampToValueAtTime(0.001, s0 + 0.14); o.connect(g).connect(this.knock); o.start(s0); o.stop(s0 + 0.2); }
  }
  update(mix) {
    if (!this.ctx || !this.on) return; const c = this.ctx, t = c.currentTime;
    const f = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
    const day = f(mix.day ?? 1), night = f(mix.night ?? 0); this.nightK = night;
    try {
      this.water.gain.setTargetAtTime(f(mix.water) * 0.16, t, 1.2);
      this.crowd.gain.setTargetAtTime(f(mix.crowd) * 0.09 * (1 - 0.7 * night), t, 1.5);
      this.birds.gain.setTargetAtTime((0.4 + f(mix.country) * 0.6) * day, t, 1.5);
      this.insects.gain.setTargetAtTime(night * (0.4 + 0.6 * f(mix.country)), t, 2.5);
      this.windF.frequency.setTargetAtTime(220 + Math.sin(t * 0.13) * 70, t, 1.5);
    } catch (e) { return; }
    if (t > this.nextBird && day > 0.2) { this.chirp(t + 0.05); this.nextBird = t + (mix.country > 0.5 ? 2.5 : 6) + Math.random() * 6; }
    if (night > 0.3 && t > this.nextCricket) { this.cricket(t + 0.05); this.nextCricket = t + 0.35 + Math.random() * (mix.country > 0.5 ? 0.6 : 1.8); }
    if (night > 0.6 && (mix.country ?? 0) < 0.5 && t > this.nextKnock) { this.clapper(t + 0.1, 2 + Math.floor(Math.random() * 2)); this.nextKnock = t + 40 + Math.random() * 40; }
  }
}
