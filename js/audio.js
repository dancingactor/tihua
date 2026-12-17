// 聲景：全部以 Web Audio API 即時合成，不需外部音檔

export class SoundScape {
  constructor() {
    this.ctx = null;
  }

  async init() {
    if (this.ctx) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp).connect(ctx.destination);

    this.buffers = {
      white: this.makeNoise('white'),
      pink: this.makeNoise('pink'),
      brown: this.makeNoise('brown'),
    };

    // 環境底層：極低的遠風
    this.ambientBus = ctx.createGain();
    this.ambientBus.gain.value = 0;
    this.ambientBus.connect(this.master);
    const amb = this.noise('brown');
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const ambGain = ctx.createGain();
    ambGain.gain.value = 0.22;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.1;
    lfo.connect(lfoGain).connect(ambGain.gain);
    amb.connect(lp).connect(ambGain).connect(this.ambientBus);
    amb.start();
    lfo.start();
    if (ctx.state === 'suspended') ctx.resume();
  }

  makeNoise(kind) {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
    return buf;
  }

  noise(kind) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.buffers[kind];
    s.loop = true;
    return s;
  }

  filter(type, freq, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  // 以 [時間, 音量] 點列建立包絡
  env(points, t0) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    for (const [t, v] of points) g.gain.linearRampToValueAtTime(v, t0 + t);
    return g;
  }

  playNoise(kind, chain, envPoints, dur) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const src = this.noise(kind);
    let node = src;
    for (const f of chain) node = node.connect(f);
    const g = this.env(envPoints, t0);
    node.connect(g).connect(this.master);
    src.start(t0, Math.random() * 3);
    src.stop(t0 + dur + 0.1);
    return { t0, filters: chain };
  }

  setAmbient(level, seconds = 2) {
    if (!this.ctx) return;
    const g = this.ambientBus.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(level, t + seconds);
  }

  // ── 詞彙觸發音 ──────────────────────────────

  // 雲：低沉風聲
  wind() {
    const bp = this.filter('bandpass', 260, 0.9);
    const r = this.playNoise('brown', [bp], [[1.6, 0.9], [3.8, 0.6], [5.5, 0]], 5.5);
    if (!r) return;
    bp.frequency.setValueAtTime(220, r.t0);
    bp.frequency.linearRampToValueAtTime(520, r.t0 + 2.2);
    bp.frequency.linearRampToValueAtTime(240, r.t0 + 5.5);
  }

  // 松：松濤，兩波起伏
  pines() {
    const bp = this.filter('bandpass', 900, 0.7);
    const hs = this.filter('highshelf', 3000, 0);
    hs.gain.value = -8;
    this.playNoise('pink', [bp, hs],
      [[1.2, 0.32], [2.3, 0.08], [3.5, 0.36], [5.2, 0]], 5.2);
  }

  // 幽人：低語般的環境聲（不可辨識的語音質地，無真人語音）
  murmur() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const dur = 4.2;
    const src = this.noise('pink');
    const f1 = this.filter('bandpass', 480, 4);
    const f2 = this.filter('bandpass', 1250, 5);
    const lp = this.filter('lowpass', 1100, 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    // 隨機的「音節」包絡，兩種聲道輪流（像兩人對語）
    let t = 0.2;
    let speaker = 0;
    while (t < dur - 0.4) {
      const n = 3 + Math.floor(Math.random() * 5);
      for (let i = 0; i < n && t < dur - 0.3; i++) {
        const len = 0.09 + Math.random() * 0.16;
        g.gain.linearRampToValueAtTime(0.25 + Math.random() * 0.35, t0 + t + len * 0.4);
        g.gain.linearRampToValueAtTime(0.03, t0 + t + len);
        t += len + Math.random() * 0.05;
      }
      f1.frequency.setValueAtTime(speaker ? 380 : 520, t0 + t);
      speaker ^= 1;
      t += 0.35 + Math.random() * 0.4;
    }
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    const out = ctx.createGain();
    out.gain.value = 0.55;
    src.connect(f1).connect(lp);
    src.connect(f2).connect(lp);
    lp.connect(g).connect(out).connect(this.master);
    src.start(t0, Math.random() * 3);
    src.stop(t0 + dur + 0.1);
  }

  // 夜閣：夜氣涼意，細高的空氣聲與幾聲遠處蟲鳴
  nightAir() {
    if (!this.ctx) return;
    const bp = this.filter('bandpass', 5500, 0.6);
    this.playNoise('white', [bp], [[1.5, 0.12], [3.5, 0.1], [5, 0]], 5);
    const ctx = this.ctx;
    for (let k = 0; k < 3; k++) {
      const start = ctx.currentTime + 0.6 + k * 1.3 + Math.random() * 0.4;
      const osc = ctx.createOscillator();
      osc.frequency.value = 4300 + Math.random() * 300;
      const am = ctx.createGain();
      am.gain.setValueAtTime(0, start);
      for (let i = 0; i < 4; i++) {
        am.gain.linearRampToValueAtTime(0.025, start + i * 0.07 + 0.01);
        am.gain.linearRampToValueAtTime(0, start + i * 0.07 + 0.045);
      }
      osc.connect(am).connect(this.master);
      osc.start(start);
      osc.stop(start + 0.4);
    }
  }

  // 奚僮：呼吸起伏
  breath(cycles = 2, snore = false) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const period = 2.4;
    const src = this.noise('pink');
    const lp = this.filter('lowpass', 750, 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    let saw, sawG;
    if (snore) {
      saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.value = 72;
      sawG = ctx.createGain();
      sawG.gain.setValueAtTime(0, t0);
      const slp = this.filter('lowpass', 260, 1);
      saw.connect(slp).connect(sawG).connect(this.master);
    }
    for (let i = 0; i < cycles; i++) {
      const s = i * period;
      // 吸氣
      g.gain.linearRampToValueAtTime(0.32, t0 + s + 0.9);
      g.gain.linearRampToValueAtTime(0.02, t0 + s + 1.1);
      // 呼氣
      g.gain.linearRampToValueAtTime(0.22, t0 + s + 1.4);
      g.gain.linearRampToValueAtTime(0, t0 + s + 2.3);
      if (snore) {
        sawG.gain.setValueAtTime(0, t0 + s);
        sawG.gain.linearRampToValueAtTime(0.05, t0 + s + 0.8);
        sawG.gain.linearRampToValueAtTime(0, t0 + s + 1.05);
      }
    }
    src.connect(lp).connect(g).connect(this.master);
    src.start(t0, Math.random() * 3);
    src.stop(t0 + cycles * period + 0.2);
    if (saw) {
      saw.start(t0);
      saw.stop(t0 + cycles * period + 0.2);
    }
  }

  // 黑甜鄉：聲景收斂為靜謐
  dream() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    this.setAmbient(0.12, 3);
    const lp = this.filter('lowpass', 600, 0.5);
    const g = this.env([[3, 0.12], [6.5, 0.1], [9.5, 0]], t0);
    lp.connect(g).connect(this.master);
    for (const f of [98, 146.8, 196, 293.7]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.004);
      const og = ctx.createGain();
      og.gain.value = f > 200 ? 0.15 : 0.3;
      o.connect(og).connect(lp);
      o.start(t0);
      o.stop(t0 + 9.6);
    }
    setTimeout(() => this.setAmbient(0.45, 4), 9500);
  }

  // ── 介面音 ───────────────────────────────

  // 毛筆落紙
  brush() {
    const bp = this.filter('bandpass', 2400, 1.2);
    const r = this.playNoise('white', [bp], [[0.04, 0.16], [0.3, 0]], 0.32);
    if (!r) return;
    bp.frequency.setValueAtTime(3200, r.t0);
    bp.frequency.linearRampToValueAtTime(1600, r.t0 + 0.3);
  }

  // 墨滴暈開
  inkDrop() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(320, t0);
    o.frequency.exponentialRampToValueAtTime(150, t0 + 0.5);
    const lp = this.filter('lowpass', 900, 0.5);
    const g = this.env([[0.02, 0.18], [1.2, 0]], t0);
    o.connect(lp).connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + 1.3);
  }

  // 印章落定
  stamp() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(150, t0);
    o.frequency.exponentialRampToValueAtTime(42, t0 + 0.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + 0.5);
    const lp = this.filter('lowpass', 1600, 0.7);
    this.playNoise('white', [lp], [[0.005, 0.7], [0.09, 0.05], [0.3, 0]], 0.3);
  }
}
