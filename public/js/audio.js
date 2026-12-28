// All sound is made on the fly, so there are no audio files to load.
const NOTE = (n) => 110 * Math.pow(2, n / 12);
export class Sound {
  constructor() { this.on = true; this.talk = false; this.key = 0; }
  get quiet() { return this.on && !!this.ctx && this.ctx.state !== 'running'; }
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = this.ctx = new A(), out = this.out = c.createGain(), comp = c.createDynamicsCompressor();
    out.gain.value = this.on ? 0.8 : 0; out.connect(comp).connect(c.destination);
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0); let b = 0;
    for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6; }
    this.noise = buf;
    const n = c.createBufferSource(); n.buffer = buf; n.loop = true; this.engF = c.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 200; this.eng = c.createGain(); this.eng.gain.value = 0; n.connect(this.engF).connect(this.eng).connect(out); n.start();
    this.wet = c.createGain(); this.wet.gain.value = 0.35; const dl = c.createDelay(1), fb = c.createGain(); dl.delayTime.value = 0.31; fb.gain.value = 0.42; this.wet.connect(dl); dl.connect(fb).connect(dl); dl.connect(out);
    this.next = c.currentTime + 0.3; this.bar = 0; this.timer = setInterval(() => this.music(), 200);
    for (const n of ['pointerup', 'keydown']) addEventListener(n, () => { if (c.state === 'suspended') c.resume(); }); // a controller button alone may not be enough to turn sound on
    document.addEventListener('visibilitychange', () => (document.hidden ? c.suspend() : c.resume()));
  }
  set(on) { this.on = on; if (this.ctx) this.out.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05); if (!on) window.speechSynthesis?.cancel(); }
  tone(f, t = 0, len = 0.4, vol = 0.15, type = 'sine', slide = 0, wet = true) {
    if (!this.ctx || !this.on || this.ctx.state !== 'running') return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), s = c.currentTime + t;
    o.type = type; o.frequency.setValueAtTime(f, s); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), s + len);
    g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(vol, s + 0.015); g.gain.exponentialRampToValueAtTime(0.0004, s + len);
    o.connect(g).connect(this.out); if (wet) g.connect(this.wet); o.start(s); o.stop(s + len + 0.05);
  }
  hiss(len = 0.3, vol = 0.3, freq = 900, t = 0) {
    if (!this.ctx || !this.on || this.ctx.state !== 'running') return;
    const c = this.ctx, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), s = c.currentTime + t; n.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.7;
    g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(0.0005, s + len); n.connect(f).connect(g).connect(this.out); n.start(s, Math.random()); n.stop(s + len);
  }
  music() { // slow, sparse chords that change with the nearest world
    const c = this.ctx; if (!this.on || c.state !== 'running') { this.next = c.currentTime + 0.3; return; }
    if (this.next < c.currentTime - 1) this.next = c.currentTime;
    while (this.next < c.currentTime + 0.5) {
      const ch = [[0, 7, 16, 23], [5, 12, 21, 24], [-3, 9, 16, 19], [7, 14, 17, 26]][this.bar++ % 4], t = this.next - c.currentTime;
      for (const n of ch) { const o = c.createOscillator(), g = c.createGain(), s = this.next; o.type = 'triangle'; o.frequency.value = NOTE(n + this.key); o.detune.value = Math.random() * 10 - 5; g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.022, s + 2.2); g.gain.linearRampToValueAtTime(0, s + 7.5); o.connect(g).connect(this.out); o.start(s); o.stop(s + 7.6); }
      for (let i = 0; i < 3; i++) if (Math.random() < 0.7) this.tone(NOTE(this.key + 24 + [0, 2, 4, 7, 9, 12][(Math.random() * 6) | 0]), t + i * 1.6 + Math.random() * 0.8, 1.6, 0.028);
      this.next += 6;
    }
  }
  engine(v) { if (!this.ctx) return; const t = this.ctx.currentTime; this.eng.gain.setTargetAtTime(Math.min(0.32, v * 0.3), t, 0.12); this.engF.frequency.setTargetAtTime(140 + v * 900, t, 0.15); }
  crystal() { [0, 4, 7, 12, 16].forEach((n, i) => this.tone(NOTE(36 + n), i * 0.065, 0.7, 0.12)); }
  friend() { [0, 7, 4, 12, 9, 16].forEach((n, i) => this.tone(NOTE(31 + n), i * 0.11, 0.6, 0.12, 'triangle')); }
  fanfare() { [0, 0, 7, 12, 7, 12, 16, 19, 24].forEach((n, i) => { this.tone(NOTE(24 + n), i * 0.16, 0.8, 0.12, 'triangle'); this.tone(NOTE(36 + n), i * 0.16, 0.6, 0.05); }); }
  bell() { [1, 2.01, 2.76, 5.4].forEach((k, i) => this.tone(196 * k, 0, 3.4 / (i + 1), 0.16 / (i + 1))); }
  voice(f) { this.tone(f, 0, 0.18, 0.13, 'triangle', 1.5); this.tone(f * 1.3, 0.16, 0.24, 0.12, 'triangle', 0.8); if (f < 200) this.tone(f, 0.3, 1.8, 0.2, 'sine', 1.8); }
  jump() { this.tone(260, 0, 0.22, 0.08, 'sine', 1.9, false); }
  boing() { this.tone(150, 0, 0.5, 0.18, 'sine', 3); }
  thud() { this.hiss(0.25, 0.7, 160); }
  step(wet) { this.hiss(0.07, wet ? 0.2 : 0.11, wet ? 1400 : 420); }
  whoosh() { this.hiss(1.3, 0.55, 500); }
  pop() { this.tone(500, 0, 0.35, 0.1, 'sine', 2.4); this.hiss(0.5, 0.5, 1600, 0.35); }
  click() { this.tone(520, 0, 0.09, 0.07, 'triangle', 1.3, false); }
  say(text) {
    const s = window.speechSynthesis; if (!this.on || !this.talk || !s || !window.SpeechSynthesisUtterance) return;
    s.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = 0.95; u.pitch = 1.15; u.volume = 0.9; s.speak(u);
  }
}
