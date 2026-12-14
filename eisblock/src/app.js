// ============================================================================
//  app.js – Einstellungen, Töne, Session (Timer), Vorführ-Modus, Leiste unten.
//  Gezeichnet wird in 3D (src/3d/main.js → window.Ice3D). Die 3D-Bühne meldet
//  Ereignisse ('land', 'crack', 'drip' …), hier werden dazu die Töne gespielt.
// ============================================================================
const DEVICE = document.documentElement.dataset.device || 'ipad';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nowMs = () => performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const ITEMS = Ice3D.ITEMS, THEMES = Ice3D.THEMES, MAX_ITEMS = Ice3D.MAX_ITEMS;
const ITEM_IDS = ITEMS.map((d) => d.id);
const itemDef = (id) => ITEMS.find((d) => d.id === id) || ITEMS[0];
const THEME_NAMES = { nacht: 'Nachtblau', polar: 'Polar', mitternacht: 'Mitternacht', violett: 'Violett' };
const PHONE_NAMES = { graphit: 'Graphit', silber: 'Silber', blau: 'Blau', rosa: 'Rosé', mint: 'Mint' };

// ---------- Einstellungen ----------------------------------------------------
const STORE_KEY = 'eisblock-generator-v1';
const RUN_KEY = 'eisblock-session-v1';
const STATS_KEY = 'eisblock-stats-v1';
function defaults() {
  return {
    session: { minutes: 25, speed: 1, notes: true },
    items: ['phone'],
    look: { phoneColor: 'graphit', customText: '📚', theme: 'nacht', drift: true, timer: true, mirror: false, quality: 'auto', fullscreen: true, autoHide: true },
    text: { show: true, prompt: '', running: '', done: '' },
    sound: { on: true, volume: 0.85, ambient: true, room: true },
    // Auswahl im Vorführ-Modus: 'spin' = Leiste drehen (wie eine Kiste öffnen), 'manual' = selbst antippen
    pick: { mode: 'spin', pool: ITEM_IDS.slice(), order: [] },
  };
}
function normalize(raw) {
  const out = defaults();
  if (!raw || typeof raw !== 'object') return out;
  for (const sec of ['session', 'look', 'text', 'sound']) {
    const src = raw[sec];
    if (!src || typeof src !== 'object') continue;
    for (const k of Object.keys(out[sec])) {
      const dv = out[sec][k], v = src[k];
      if (typeof dv === typeof v) out[sec][k] = typeof v === 'string' ? v.slice(0, 60) : v;
    }
  }
  const pk = raw.pick;
  if (pk && typeof pk === 'object') {
    if (pk.mode === 'spin' || pk.mode === 'manual') out.pick.mode = pk.mode;
    if (Array.isArray(pk.pool)) { const pool = [...new Set(pk.pool.filter((id) => ITEM_IDS.includes(id)))]; if (pool.length) out.pick.pool = pool; }
    if (Array.isArray(pk.order)) out.pick.order = [...new Set(pk.order.filter((id) => out.pick.pool.includes(id)))].slice(0, MAX_ITEMS);
  }
  if (Array.isArray(raw.items)) out.items = [...new Set(raw.items.filter((id) => ITEM_IDS.includes(id)))].slice(0, MAX_ITEMS);
  out.session.minutes = clamp(Math.round(Number(out.session.minutes) || 25), 1, 240);
  if (![1, 10, 60].includes(out.session.speed)) out.session.speed = 1;
  if (!Ice3D.PHONE_COLORS[out.look.phoneColor]) out.look.phoneColor = 'graphit';
  if (!THEMES[out.look.theme]) out.look.theme = 'nacht';
  if (!['auto', 'high', 'medium', 'low'].includes(out.look.quality)) out.look.quality = 'auto';
  out.look.customText = out.look.customText.slice(0, 12);
  out.sound.volume = clamp(Number(out.sound.volume) || 0, 0, 1);
  return out;
}
const Store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k || STORE_KEY) || 'null'); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* privat-Modus */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* egal */ } },
};
let settings = normalize(Store.get(STORE_KEY));
const spinMode = () => settings.pick.mode === 'spin';
let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => Store.set(STORE_KEY, settings), 250); }
window.addEventListener('pagehide', () => { Store.set(STORE_KEY, settings); Session.persist(); });

// ---------- Ton-Wiedergabe ---------------------------------------------------
function makeSilentWavUrl() {
  const n = 4000, b = new ArrayBuffer(44 + n), v = new DataView(b);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
// kleiner, dunkler Raum: frühe Reflexionen + kurzer, weicher Nachhall
function makeRoomIR(sr) {
  const len = Math.round(sr * 1.0), L = new Float32Array(len), R = new Float32Array(len);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  const early = [[0.011, 0.5], [0.017, 0.38], [0.023, 0.3], [0.031, 0.22], [0.043, 0.16]];
  for (const [t, g] of early) { const i = Math.round(t * sr); L[i] += g * (rnd() > 0 ? 1 : -1); R[Math.round((t + 0.003) * sr)] += g * (rnd() > 0 ? 1 : -1); }
  let lpL = 0, lpR = 0;
  for (let i = Math.round(0.02 * sr); i < len; i++) {
    const t = i / sr, env = Math.exp(-t / 0.22) * Math.min(1, (t - 0.02) / 0.015);
    lpL += (rnd() - lpL) * 0.42; lpR += (rnd() - lpR) * 0.42;      // dunkler: hohe Frequenzen weg
    L[i] += lpL * env * 0.55; R[i] += lpR * env * 0.55;
  }
  return { L, R };
}
const AudioEng = {
  ctx: null, bus: null, dry: null, wet: null, conv: null, master: null, comp: null,
  sources: new Set(), primed: false, silentEl: null, mute: 0,
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { this.ctx = new AC(); } catch (e2) { return null; } }
    const c = this.ctx;
    this.bus = c.createGain(); this.dry = c.createGain(); this.wet = c.createGain(); this.master = c.createGain();
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -10; this.comp.knee.value = 8; this.comp.ratio.value = 3;
    this.comp.attack.value = 0.003; this.comp.release.value = 0.15;
    this.bus.connect(this.dry); this.dry.connect(this.master);
    try {
      this.conv = c.createConvolver();
      const ir = makeRoomIR(c.sampleRate), b = c.createBuffer(2, ir.L.length, c.sampleRate);
      b.getChannelData(0).set(ir.L); b.getChannelData(1).set(ir.R);
      this.conv.buffer = b;
      this.bus.connect(this.conv); this.conv.connect(this.wet); this.wet.connect(this.master);
    } catch (e) { this.conv = null; }
    this.master.connect(this.comp); this.comp.connect(c.destination);
    this.apply();
    return c;
  },
  apply() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(settings.sound.on ? settings.sound.volume * 1.1 : 0, t, 0.03);
    this.wet.gain.setTargetAtTime(settings.sound.room ? 0.14 : 0, t, 0.03);
  },
  unlock() {
    const c = this.ensure();
    if (!c) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    Snd.load();
    if (!this.primed) {
      this.primed = true;
      try { const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(0); } catch (e) { /* egal */ }
      if (DEVICE === 'ipad') {
        try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* egal */ }
        if (!navigator.audioSession) {
          try { this.silentEl = new Audio(makeSilentWavUrl()); this.silentEl.loop = true; this.silentEl.play().catch(() => {}); } catch (e) { /* egal */ }
        }
      }
    } else if (this.silentEl && this.silentEl.paused) this.silentEl.play().catch(() => {});
  },
  ok() { return !!this.ctx && this.ctx.state === 'running' && settings.sound.on && !this.mute; },
  track(s) { this.sources.add(s); s.onended = () => this.sources.delete(s); },
  stopAll() { for (const s of this.sources) { try { s.stop(); } catch (e) { /* schon aus */ } } this.sources.clear(); },
};
['pointerdown', 'touchend', 'keydown', 'click'].forEach((ev) => document.addEventListener(ev, () => AudioEng.unlock(), { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && AudioEng.silentEl) AudioEng.silentEl.pause();
});

// echte Aufnahmen (sounds.js): einmal entpacken, Stille vorne abschneiden, Pegel angleichen
function b64ToBuf(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
function decode(c, buf) { return new Promise((res, rej) => { const p = c.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); }); }
const Snd = {
  bufs: {}, loading: null,
  load() {
    if (this.loading) return this.loading;
    const c = AudioEng.ensure();
    if (!c || typeof SAMPLES === 'undefined') return Promise.resolve();
    this.loading = (async () => {
      for (const [k, arr] of Object.entries(SAMPLES)) {
        this.bufs[k] = [];
        for (const s of arr) { try { this.bufs[k].push(this.prep(c, await decode(c, b64ToBuf(s)))); } catch (e) { console.warn('Ton', k, e); } }
      }
    })();
    return this.loading;
  },
  prep(c, b) {
    const d = b.getChannelData(0), sr = b.sampleRate;
    let first = 0;
    while (first < d.length && Math.abs(d[first]) < 0.002) first++;
    first = Math.max(0, first - Math.round(sr * 0.002));
    const n = d.length - first, out = c.createBuffer(1, n, sr), o = out.getChannelData(0);
    o.set(d.subarray(first));
    // Pegel: lautestes 100-ms-Fenster auf etwa −18 dB bringen
    const w = Math.round(sr * 0.1);
    let acc = 0, best = 0;
    for (let i = 0; i < n; i++) { acc += o[i] * o[i]; if (i >= w) acc -= o[i - w] * o[i - w]; if (acc > best) best = acc; }
    const rms = 10 * Math.log10(Math.max(best / w, 1e-9));
    out._g = clamp(Math.pow(10, (-18 - rms) / 20), 0.35, 2.2);
    return out;
  },
  play(name, o = {}) {
    if (!AudioEng.ok()) return;
    const list = this.bufs[name];
    if (!list || !list.length) return;
    const b = o.i != null ? list[o.i % list.length] : list[(Math.random() * list.length) | 0];
    const c = AudioEng.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = b; s.playbackRate.value = o.rate || 1;
    const gain = (o.gain == null ? 1 : o.gain) * b._g;
    let node = s;
    if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; node.connect(f); node = f; }
    node.connect(g);
    let out = g;
    if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(o.pan, -1, 1); g.connect(p); out = p; }
    out.connect(AudioEng.bus);
    const when = c.currentTime + 0.01 + (o.delay || 0);
    if (o.offset != null) {
      const off = clamp(o.offset, 0, Math.max(0, b.duration - 0.05)), dur = Math.min(o.dur || 0.2, b.duration - off), fade = Math.min(0.03, dur / 3);
      g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(gain, when + fade);
      g.gain.setValueAtTime(gain, when + dur - fade); g.gain.linearRampToValueAtTime(0, when + dur);
      s.start(when, off, dur + 0.01);
    } else {
      g.gain.value = gain;
      if (o.dur) { g.gain.setValueAtTime(gain, when + o.dur * 0.6); g.gain.linearRampToValueAtTime(0, when + o.dur); s.start(when, 0, o.dur + 0.02); }
      else s.start(when);
    }
    AudioEng.track(s);
  },
};
// ein paar leise, synthetische Klänge (Luftzug, dumpfer Aufprall, Glas-Ton, Vibration)
const Synth = {
  noise: null,
  noiseBuf() {
    if (this.noise) return this.noise;
    const c = AudioEng.ctx, n = c.sampleRate * 2, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return (this.noise = b);
  },
  out(node, pan) {
    const c = AudioEng.ctx;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; node.connect(p); p.connect(AudioEng.bus); }
    else node.connect(AudioEng.bus);
  },
  // kalter Luftzug, wenn das Eis kommt
  swell(dur, gain) {
    if (!AudioEng.ok()) return;
    const c = AudioEng.ctx, t = c.currentTime + 0.01;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf(); s.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(420, t); bp.frequency.exponentialRampToValueAtTime(2400, t + dur * 0.8);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 250;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(bp); bp.connect(hp); hp.connect(g); this.out(g);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
    AudioEng.track(s);
  },
  // dumpfer Aufprall (unter dem Knock-Sample, damit der Block Gewicht hat)
  thump(gain) {
    if (!AudioEng.ok()) return;
    const c = AudioEng.ctx, t = c.currentTime + 0.01;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(88, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.2);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g); this.out(g); o.start(t); o.stop(t + 0.42);
    AudioEng.track(o);
  },
  // heller, kurzer Glas-Ton am Ende (wie ein Löffel an einem Glas)
  chime(gain, delay = 0) {
    if (!AudioEng.ok()) return;
    const c = AudioEng.ctx, t = c.currentTime + 0.01 + delay;
    const f0 = 1318.5;
    [[1, 1, 1.8], [2.76, 0.32, 0.9], [5.4, 0.12, 0.45], [1.003, 0.5, 1.6]].forEach(([k, a, d]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f0 * k;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain * a, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); this.out(g, 0.08); o.start(t); o.stop(t + d + 0.05);
      AudioEng.track(o);
    });
  },
  // dezentes Klicken für Knöpfe
  tick(gain = 0.035) {
    if (!AudioEng.ok()) return;
    const c = AudioEng.ctx, t = c.currentTime + 0.005;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(2100, t); o.frequency.exponentialRampToValueAtTime(1400, t + 0.03);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(g); this.out(g); o.start(t); o.stop(t + 0.05);
  },
  // Dreh-Leiste: kurzes, trockenes Klicken (gefiltertes Rauschen statt Piepton)
  click(gain = 0.05) {
    if (!AudioEng.ok()) return;
    const c = AudioEng.ctx, t = c.currentTime + 0.004;
    const src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noiseBuf();
    bp.type = 'bandpass'; bp.frequency.value = rand(2600, 3400); bp.Q.value = 2.2;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
    src.connect(bp); bp.connect(g); this.out(g, rand(-0.06, 0.06));
    src.start(t, Math.random() * 1.5, 0.03);
  },
  // Handy vibriert – gedämpft, weil es im Eis steckt
  buzz(gain = 0.05) {
    if (!AudioEng.ok()) return;
    const c = AudioEng.ctx, t = c.currentTime + 0.01;
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 148;
    const am = c.createOscillator(); am.frequency.value = 31; const amg = c.createGain(); amg.gain.value = 0.35;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 330; lp.Q.value = 0.9;
    const g = c.createGain(); g.gain.value = 0;
    am.connect(amg); amg.connect(g.gain);
    for (const [a, b] of [[0, 0.32], [0.46, 0.78]]) {
      g.gain.setValueAtTime(0, t + a); g.gain.linearRampToValueAtTime(gain, t + a + 0.03);
      g.gain.setValueAtTime(gain, t + b - 0.04); g.gain.linearRampToValueAtTime(0, t + b);
    }
    o.connect(lp); lp.connect(g); this.out(g, 0.1);
    o.start(t); am.start(t); o.stop(t + 0.85); am.stop(t + 0.85);
    AudioEng.track(o);
  },
};
// Töne zu den Ereignissen der 3D-Bühne – leise und natürlich gehalten
const SFX = {
  charge: () => Synth.swell(1.15, 0.07),
  frost: () => Snd.play('frost', { gain: 0.38 }),
  grow: () => Snd.play('crackle', { gain: 0.42, dur: 3.4 }),
  land: () => { Snd.play('knock', { gain: 0.48, i: 0, rate: 0.92 }); Synth.thump(0.2); },
  clear: () => { Snd.play('crack', { gain: 0.16, i: 1, rate: 1.12, pan: -0.2 }); Snd.play('crack', { gain: 0.12, i: 0, delay: 0.6, rate: 1.22, pan: 0.3 }); },
  crack: (d) => Snd.play('crack', { gain: 0.36 * (d.gain || 1), pan: d.pan, rate: rand(0.9, 1.08) }),
  drip: (d) => Snd.play('drip', { gain: 0.26 * (d.gain || 1), pan: d.pan, rate: rand(0.92, 1.1) }),
  add: () => Synth.swell(0.7, 0.045),
  'add-in': () => { Snd.play('crackle', { gain: 0.36, offset: rand(0.3, 2.6), dur: 1.4 }); Snd.play('knock', { gain: 0.3, rate: 1.08, i: 1 }); },
  locked: () => Snd.play('knock', { gain: 0.2, rate: 1.35, i: 2 }),
  'shatter-crack': () => Snd.play('crack', { gain: 0.5, i: 3 }),
  shatter: () => { Snd.play('shatter', { gain: 0.62 }); Synth.thump(0.14); },
  'shard-hit': (d) => Snd.play('knock', { gain: (d.gain || 0.3) * 0.42, pan: d.pan, rate: rand(1.5, 2.0) }),
  collapse: () => Snd.play('splash', { gain: 0.36, i: 1 }),
  'item-drop': () => Snd.play('splash', { gain: 0.2, i: 2, rate: 1.15 }),
  free: (d) => { if (!d.early) Synth.chime(0.05, 0.3); },
};
// ganz feines Knistern, solange das Eis steht (kleine Schnipsel aus der Knister-Aufnahme)
const Ambient = {
  next: 1,
  update(dt) {
    if (!settings.sound.ambient || !Stage.ok || Stage.eng.mode !== 'frozen' || !AudioEng.ok()) return;
    this.next -= dt;
    if (this.next > 0) return;
    const m = Stage.eng.melt;
    this.next = rand(0.35, 2.2) * (1 - 0.45 * m);
    Snd.play('crackle', { offset: rand(0, 4.2), dur: rand(0.07, 0.24), gain: rand(0.05, 0.13), pan: rand(-0.5, 0.5), lp: 7000, rate: rand(0.9, 1.1) });
  },
};

// ---------- Bühne: 3D-Eisblock -----------------------------------------------
const QUALITY = ['high', 'medium', 'low'];
const MAX_PX = { high: 3.6e6, medium: 2.4e6, low: 1.4e6 };
const Stage = {
  canvas: null, eng: null, host: null, ok: false,
  level: 0, perf: [], skip: 30, acc: 0, lastT: 0, rendered: false, smoothUntil: 0,
  init() {
    if (!window.Ice3D) throw new Error('3D-Teil fehlt');
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'gl';
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); toast('Grafik wurde zurückgesetzt – bitte Seite neu laden.'); });
    this.eng = Ice3D.create(this.canvas, { keep: /[?&]review=/.test(location.search) });
    this.eng.on(onEngine);
    this.level = settings.look.quality === 'auto' ? 0 : QUALITY.indexOf(settings.look.quality);
    this.eng.setQuality(QUALITY[this.level]);
    this.ok = true;
  },
  mount(host) { this.host = host; host.prepend(this.canvas); this.fit(); },
  fit() {
    if (!this.host || !this.ok) return;
    const r = this.host.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const q = QUALITY[this.level], dprMax = Math.min(window.devicePixelRatio || 1, 2);
    const dpr = Math.min(dprMax, Math.sqrt(MAX_PX[q] / (r.width * r.height)));
    this.eng.resize(r.width, r.height, Math.max(0.5, dpr));
    this.skip = 20;
    HUD.layout();
  },
  setLevel(l) {
    this.level = clamp(l, 0, QUALITY.length - 1);
    this.eng.setQuality(QUALITY[this.level]);
    this.fit();
  },
  frame(t, dt) {
    if (!this.ok) return;
    const e = this.eng;
    this.acc += dt;
    // im ruhigen Schmelzen reichen 30 Bilder pro Sekunde (schont den Akku)
    const steady = ((e.mode === 'frozen' && !e.busy && !Slide.dragging) || e.mode === 'free') && t > this.smoothUntil;
    if (steady && this.acc < 1 / 30 - 0.004) { this.rendered = false; return; }
    // automatische Qualität: Abstand zum nächsten Bild nach einem gezeichneten Bild
    if (this.rendered && this.lastT && settings.look.quality === 'auto') {
      if (this.skip > 0) this.skip--;
      else {
        this.perf.push(t - this.lastT);
        if (this.perf.length >= 40) {
          const s = this.perf.slice().sort((x, y) => x - y), med = s[s.length >> 1];
          this.perf = [];
          if (med > 24 && this.level < QUALITY.length - 1) this.setLevel(this.level + 1);
        }
      }
    }
    e.tick(this.acc); this.acc = 0;
    e.render();
    this.rendered = true; this.lastT = t;
  },
};
let lastLoop = 0;
function loop(t) {
  requestAnimationFrame(loop);
  const dt = lastLoop ? clamp((t - lastLoop) / 1000, 0, 0.1) : 1 / 60;
  lastLoop = t;
  try {
    Session.update();
    Demo.update(t);
    Hold.update(t);
    Reel.update(t);
    Ambient.update(dt);
    Stage.frame(t, dt);
  } catch (e) { console.error(e); }
}

// ---------- Ereignisse der 3D-Bühne ------------------------------------------
const waiters = [];
function waitEvent(name, tok, ownerTok) {
  return new Promise((res) => waiters.push({ name, res, tok, ownerTok }));
}
function onEngine(name, d) {
  if (!AudioEng.mute && SFX[name]) { try { SFX[name](d); } catch (e) { console.warn(e); } }
  for (const w of waiters.slice()) if (w.name === name) { waiters.splice(waiters.indexOf(w), 1); w.res(true); }
  if (Demo.on) return;
  Session.onEvent(name, d);
}

// ---------- HUD: Texte, Timer, Schieber, Leiste -------------------------------
function liveSize() {
  if (Live.active && Live.el) return { w: Live.el.clientWidth, h: Live.el.clientHeight };
  if (DEVICE === 'mac' && settings.look.fullscreen && canFS() && screen.width && screen.height) return { w: screen.width, h: screen.height };
  return { w: window.innerWidth, h: window.innerHeight };
}
function itemPhrase(ids) {
  const acc = ids.map((id) => (id === 'custom' ? (settings.look.customText.trim() || 'es') : itemDef(id).acc));
  if (!acc.length) return 'deine Ablenkung';
  if (acc.length === 1) return acc[0];
  return acc.slice(0, -1).join(', ') + ' und ' + acc[acc.length - 1];
}
const AUTO_TEXT = {
  prompt: () => (spinMode() && !Reel.result && Session.state === 'idle' ? 'Dreh, was eingefroren wird' : `Friere ${itemPhrase(currentItems())} ein und lock in`),
  running: () => 'leer lassen = nur Eis & Timer',
  done: () => 'Geschafft! Das Eis ist geschmolzen.',
};
// was gerade im Lichtkegel liegt (vor dem Start) bzw. im Eis steckt
function idleItems() { return spinMode() ? (Reel.result ? [Reel.result] : []) : settings.items; }
function currentItems() {
  return Session.state === 'idle' ? idleItems() : Stage.eng.items;
}
const HUD = {
  el: null, preview: false, promptT: 0, shown: null, k: 1, focus: false, followT: 0,
  place(host, preview) { this.preview = preview; host.appendChild(this.el); this.layout(); },
  layout() {
    if (!this.el || !Stage.ok) return;
    const { w, h } = liveSize();
    const land = w > h * 1.15;
    const u = Math.min(w, h) / 100 * (land ? 0.84 : 1);
    this.el.style.setProperty('--u', u.toFixed(3) + 'px');
    if (this.preview) {
      const pv = $('#pvFrame');
      this.k = pv.clientWidth / w;
      Object.assign(this.el.style, { width: w + 'px', height: h + 'px', transform: `scale(${this.k})` });
    } else { this.k = 1; Object.assign(this.el.style, { width: '', height: '', transform: '' }); }
    // Bühne = Bereich zwischen Text oben und Timer unten. Im Fokus (Eis steht) ist dieser
    // Bereich viel größer – die Kamera fährt dann von selbst näher heran.
    const mid = $('#hudMid');
    const top = mid.offsetTop, mh = mid.offsetHeight;
    const f = this.focus;
    Stage.eng.setFrame({ yc: clamp((top + mh / 2) / h, 0.2, 0.7), fillH: clamp(mh * (f ? 0.9 : 0.84) / h, 0.18, f ? 0.86 : 0.8), fillW: land ? (f ? 0.6 : 0.5) : (f ? 0.9 : 0.78) });
    Reel.render();
  },
  // Zustand nur fürs Aussehen (die Vorschau nutzt das auch ohne echte Session)
  show(s) {
    if (this.el.dataset.state !== s) this.el.dataset.state = s;
    this.el.classList.toggle('spin', spinMode());
    this.el.classList.toggle('can-add', Session.state === 'running' && Reel.canAdd());
    this.prompt();
    this.applyFocus();
  },
  setState(s) {
    $('#done').hidden = s !== 'done';
    if (s !== 'running') Peek.reset();
    this.show(s);
    Tray.sync();
    Corners.update();
    syncSetupLocks();
  },
  // Fokus: sobald eingefroren wird, verschwinden Leiste, Schieber und Text – nur Eis und Timer bleiben
  applyFocus() {
    const st = this.el.dataset.state;
    const f = (st === 'freezing' || st === 'running' || st === 'ending') && !(st === 'running' && Peek.on);
    if (f === this.focus) return;
    this.focus = f;
    this.el.classList.toggle('focus', f);
    this.follow();
  },
  // während die Leisten auf- und zuklappen: Bildausschnitt mitführen
  follow(ms = 950) {
    const end = nowMs() + ms;
    Stage.smoothUntil = end + 1800;
    cancelAnimationFrame(this.followT);
    const step = () => { this.layout(); if (nowMs() < end) this.followT = requestAnimationFrame(step); };
    step();
  },
  prompt() {
    const st = this.el.dataset.state, T = settings.text;
    let txt;
    if (st === 'idle') txt = T.prompt.trim() || AUTO_TEXT.prompt();
    else if (st === 'done') txt = Session.early ? 'Früher aufgehört – das Eis ist zersprungen.' : (T.done.trim() || AUTO_TEXT.done());
    else txt = T.running.trim();                       // leer = kein Text, nur Eis & Timer
    if (!T.show) txt = '';
    if (txt === this.shown) return;
    const p = $('#prompt');
    const first = this.shown == null;
    this.shown = txt;
    clearTimeout(this.promptT);
    const put = () => { if (txt) p.textContent = txt; p.classList.toggle('swap', !txt); this.el.classList.toggle('no-text', !txt); this.follow(); };
    if (first) { put(); return; }
    p.classList.add('swap');
    if (!txt) this.el.classList.add('no-text');
    this.promptT = setTimeout(put, txt ? 300 : 450);
  },
  theme() {
    const th = THEMES[settings.look.theme];
    this.el.style.setProperty('--acc', th.accent);
    this.el.style.setProperty('--tim', th.timer);
    Live.el.style.background = th.bg1;
    $('#pvFrame').style.background = th.bg1;
  },
};
function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p2 = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p2(m)}:${p2(ss)}` : `${p2(m)}:${p2(ss)}`;
}
const Timer = {
  last: '', lastBar: -1,
  show(ms, frac) {
    const s = fmtTime(ms);
    if (s !== this.last) { this.last = s; $('#tNum').textContent = s; }
    const f = frac == null ? 1 : clamp(frac, 0, 1);
    if (Math.abs(f - this.lastBar) > 0.0005) { this.lastBar = f; $('#tBar').style.transform = `scaleX(${f.toFixed(4)})`; }
  },
};
function stepMinutes(dir) {
  const m = settings.session.minutes;
  let n;
  if (dir > 0) n = m < 60 ? Math.floor(m / 5) * 5 + 5 : Math.floor(m / 15) * 15 + 15;
  else n = m <= 60 ? Math.ceil(m / 5) * 5 - 5 : Math.ceil(m / 15) * 15 - 15;
  n = clamp(n, 5, 240);
  if (n === m) return;
  settings.session.minutes = n; save(); syncControls();
  Synth.tick();
}

// Schieber „Zum Einfrieren schieben“
const Slide = {
  dragging: false, p: 0, moved: false, x0: 0, el: null, knob: null,
  init() {
    this.el = $('#slide'); this.knob = $('#knob');
    const el = this.el;
    el.addEventListener('pointerdown', (e) => {
      if (Session.state !== 'idle' || Demo.on || e.button > 0) return;
      if (!settings.items.length) { toast('Wähle unten aus, was eingefroren wird.'); return; }
      el.setPointerCapture(e.pointerId);
      this.dragging = true; this.moved = false; this.x0 = e.clientX;
      this.knob.style.transition = 'none';
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      if (Math.abs(e.clientX - this.x0) > 4) this.moved = true;
      const r = el.getBoundingClientRect(), kw = this.knob.offsetWidth, pad = this.knob.offsetLeft;
      const scale = r.width / el.offsetWidth;                    // Vorschau ist verkleinert
      const span = (el.offsetWidth - kw - pad * 2) * scale;
      let x = settings.look.mirror ? r.right - e.clientX : e.clientX - r.left;
      this.set(clamp((x - (pad + kw / 2) * scale) / span, 0, 1));
    });
    const up = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.knob.style.transition = '';
      if (this.p > 0.82) { this.set(1); this.done(); }
      else if (!this.moved) this.hint();
      else this.back();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); this.auto(); } });
  },
  set(p) {
    this.p = p;
    const kw = this.knob.offsetWidth, pad = this.knob.offsetLeft;
    this.knob.style.transform = `translateX(${(p * (this.el.offsetWidth - kw - pad * 2)).toFixed(1)}px)`;
    this.el.setAttribute('aria-valuenow', Math.round(p * 100));
    this.el.querySelector('.slide-txt').style.opacity = String(1 - p * 1.4);
  },
  back() { this.knob.style.transition = 'transform .38s cubic-bezier(.3,1.4,.5,1)'; this.set(0); setTimeout(() => { this.knob.style.transition = ''; }, 400); },
  hint() {
    this.knob.style.transition = 'transform .22s ease-out'; this.set(0.16);
    setTimeout(() => this.back(), 230);
  },
  // per Taste: Knopf läuft von selbst durch
  auto() {
    if (Session.state !== 'idle' || Demo.on) return;
    if (!settings.items.length) { toast('Wähle unten aus, was eingefroren wird.'); return; }
    this.knob.style.transition = 'transform .32s cubic-bezier(.5,0,.3,1)'; this.set(1);
    setTimeout(() => this.done(), 300);
  },
  done() {
    AudioEng.unlock();
    const ok = Session.start();
    setTimeout(() => { this.knob.style.transition = 'none'; this.set(0); }, ok ? 700 : 0);
  },
};

// „Gedrückt halten: Session beenden“
const Hold = {
  active: false, t0: 0, dur: 1200, fill: null,
  init() {
    this.fill = $('#holdFill');
    const b = $('#hold');
    b.addEventListener('pointerdown', (e) => { if (e.button > 0) return; b.setPointerCapture(e.pointerId); this.down(); });
    b.addEventListener('pointerup', () => this.up());
    b.addEventListener('pointercancel', () => this.up());
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  },
  down() {
    if (Session.state !== 'running') return;
    this.active = true; this.t0 = nowMs();
    this.fill.style.transition = 'none';
  },
  up() {
    if (!this.active) return;
    // lange genug gehalten, aber noch kein Bild dazwischen (langsames Gerät): trotzdem beenden
    if (nowMs() - this.t0 >= this.dur) { this.update(this.t0 + this.dur); return; }
    this.active = false;
    Peek.touch();
    this.fill.style.transition = 'transform .3s ease-out';
    this.fill.style.transform = 'scaleX(0)';
  },
  update(t) {
    if (!this.active) return;
    const p = clamp((t - this.t0) / this.dur, 0, 1);
    this.fill.style.transform = `scaleX(${p.toFixed(3)})`;
    if (p >= 1) {
      this.active = false;
      Session.end();
      setTimeout(() => { this.fill.style.transition = 'none'; this.fill.style.transform = 'scaleX(0)'; }, 500);
    }
  },
};

// Leiste unten: auswählen (vor dem Start) oder dazulegen (während der Session)
const Thumbs = {
  urls: {}, t: 0, busy: false,
  make(ids) {
    if (!Stage.ok) return;
    try {
      const res = Stage.eng.thumbs(ids || ITEM_IDS, { size: 168 });
      Object.assign(this.urls, res);
    } catch (e) { console.warn(e); }
    Tray.build(); renderItemGrid(); Reel.refreshPics();
  },
  later(ids, ms = 450) {
    clearTimeout(this.t);
    const want = new Set([...(this.want || []), ...(ids || ITEM_IDS)]);
    this.want = [...want];
    this.t = setTimeout(() => { const w = this.want; this.want = null; this.make(w); }, ms);
  },
};
function itemLabel(id) {
  if (id === 'custom') { const t = settings.look.customText.trim(); return t && t.length <= 9 && !/\p{Extended_Pictographic}/u.test(t) ? t : 'Eigenes'; }
  return itemDef(id).name;
}
function itemPic(id, cls) {
  const u = Thumbs.urls[id];
  return u ? `<img src="${u}" alt="" draggable="false">` : `<i class="emo ${cls || ''}">${esc(itemDef(id).emoji)}</i>`;
}
const Tray = {
  build() {
    $('#tray').innerHTML = ITEMS.map((d) => `<button type="button" class="tile" data-id="${d.id}" aria-label="${esc(itemLabel(d.id))}">${itemPic(d.id)}<span>${esc(itemLabel(d.id))}</span><i class="badge"></i></button>`).join('');
    this.sync();
  },
  sync() {
    const st = Session.state, inIce = Stage.ok ? Stage.eng.items : [];
    const live = st !== 'idle';
    const full = inIce.length >= MAX_ITEMS;
    for (const t of $$('#tray .tile')) {
      const id = t.dataset.id;
      const sel = live ? inIce.includes(id) : settings.items.includes(id);
      t.classList.toggle('on', sel && !live);
      t.classList.toggle('frozen', sel && live);
      t.classList.toggle('dim', live && !sel && full);
      const b = t.querySelector('.badge');
      b.textContent = live ? (sel ? '🔒' : '') : (sel ? String(settings.items.indexOf(id) + 1) : '');
    }
  },
  flash(id, cls) {
    const t = $(`#tray .tile[data-id="${id}"]`);
    if (!t) return;
    t.classList.remove('pop', 'shake'); void t.offsetWidth; t.classList.add(cls);
  },
  tap(id) {
    AudioEng.unlock();
    const st = Session.state;
    if (Demo.on) return;
    if (st === 'idle') { toggleItem(id); return; }
    if (st === 'freezing') { toast('Einen Moment – das Eis friert gerade.'); return; }
    if (st !== 'running') return;
    const e = Stage.eng;
    if (e.items.includes(id)) {
      e.nope(); this.flash(id, 'shake');
      toast('🔒 Eingefroren – erst wenn das Eis geschmolzen ist.');
      return;
    }
    const r = e.addItem(id);
    if (r === 'ok') { this.flash(id, 'pop'); Session.added++; this.sync(); HUD.prompt(); Session.persist(); if (Peek.on) Peek.later(2600); }
    else if (r === 'busy') toast('Einen Moment – das Eis friert noch.');
    else if (r === 'full') { toast(`Mehr passt nicht in den Block (max. ${MAX_ITEMS}).`); this.flash(id, 'shake'); }
  },
};
function toggleItem(id) {
  const list = settings.items.slice();
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else if (list.length >= MAX_ITEMS) { toast(`Maximal ${MAX_ITEMS} Sachen passen in den Block.`); Tray.flash(id, 'shake'); return; }
  else list.push(id);
  settings.items = list; save();
  Synth.tick();
  afterItems();
}
function afterItems() {
  if (Session.state === 'idle' && !Demo.on && Stage.ok) Stage.eng.setItems(idleItems());
  Tray.sync(); renderItemGrid(); HUD.show(HUD.el.dataset.state); syncPlaceholders();
}
// wartet, bis die 3D-Bühne wieder im Ruhezustand ist (z. B. nach dem Zurücksetzen)
function whenIdle(fn, tries = 300) {
  if (Stage.eng.mode === 'idle') { fn(); return; }
  if (tries > 0) setTimeout(() => whenIdle(fn, tries - 1), 100);
}

// ---------- Dreh-Leiste: ziehen → dreht sich aus → bleibt auf einem Gegenstand stehen ----------
// Farben wie Seltenheits-Stufen: je seltener, desto weniger Karten in der Leiste
const RARE = { phone: '#eb4b4b', controller: '#d32ce6', headphones: '#8847ff', watch: '#8847ff', remote: '#4b69ff', choco: '#4b69ff', can: '#4b69ff', keys: '#4b69ff', custom: '#e4ae39' };
const RARE_W = { '#4b69ff': 1, '#8847ff': 0.72, '#d32ce6': 0.5, '#eb4b4b': 0.36, '#e4ae39': 0.28 };
// was beim nächsten Dreh herauskommt: festgelegte Reihenfolge, sonst Zufall (nie doppelt im Eis)
function pickResult() {
  const inIce = Session.state === 'idle' ? [] : Stage.eng.items;
  const cands = settings.pick.pool.filter((id) => !inIce.includes(id));
  if (!cands.length) return null;
  const want = settings.pick.order[inIce.length];
  if (want && cands.includes(want)) return want;
  return cands[Math.floor(Math.random() * cands.length)];
}
function randomCard() {
  const pool = settings.pick.pool;
  let sum = 0;
  for (const id of pool) sum += RARE_W[RARE[id]] || 1;
  let r = Math.random() * sum;
  for (const id of pool) { r -= RARE_W[RARE[id]] || 1; if (r <= 0) return id; }
  return pool[pool.length - 1];
}
const Reel = {
  N: 160, C: 80, el: null, win: null, track: null, ids: [], x: 80, drag: null, spin: null, result: null, pending: false,
  lastIdx: 80, lastTick: 0, timers: [],
  init() {
    this.el = $('#reel'); this.win = $('#reelWin'); this.track = $('#reelTrack');
    const el = this.win;
    el.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || this.spin || this.drag || !this.canSpin()) return;
      AudioEng.unlock(); Peek.touch();
      el.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, cx: e.clientX, x0: this.x, moved: false, s: [{ t: nowMs(), x: this.x }] };
      this.el.classList.add('grab');
    });
    el.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      const dir = settings.look.mirror ? -1 : 1;
      const dx = (e.clientX - d.cx) * dir / (HUD.k || 1);
      if (Math.abs(dx) > 6) d.moved = true;
      this.x = clamp(d.x0 - dx / this.pitch(), 12, this.N - 12);
      const t = nowMs();
      d.s.push({ t, x: this.x });
      while (d.s.length > 2 && t - d.s[0].t > 110) d.s.shift();
      this.render();
    });
    const up = (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      this.drag = null; this.el.classList.remove('grab');
      const a = d.s[0], b = d.s[d.s.length - 1], dt = (nowMs() - a.t) / 1000;
      // Schwung beim Loslassen (Karten pro Sekunde). Antippen = Standard-Schwung nach links
      const v = d.moved && dt > 0.01 ? (b.x - a.x) / Math.max(dt, 0.03) : 0;
      this.start(v);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  },
  // genauer Kartenabstand: über die ganze Leiste gemittelt (offsetLeft ist auf ganze Pixel gerundet –
  // bei 150 Karten würde sich dieser Rundungsfehler sonst zu einer halben Karte aufsummieren)
  pitch() {
    const c = this.track.children, n = c.length;
    return n > 1 ? (c[n - 1].offsetLeft - c[0].offsetLeft) / (n - 1) || 1 : 1;
  },
  cardW() {
    const c = this.track.children[0];
    return c ? parseFloat(getComputedStyle(c).width) || c.offsetWidth : 0;
  },
  // wo steht die Markierung auf Karte i? −1 = linker Rand, 0 = Mitte, +1 = rechter Rand (gemessen am Bildschirm)
  markOn(i) {
    const c = this.track.children[i], n = this.track.children[i + 1] || this.track.children[i - 1];
    if (!c || !n) return { f: 0, per: 0 };
    const m = $('.reel-mark', this.el).getBoundingClientRect(), r = c.getBoundingClientRect(), rn = n.getBoundingClientRect();
    const half = r.width / 2, d = (m.left + m.width / 2) - (r.left + half);
    const ps = (rn.left - r.left) * (n === this.track.children[i + 1] ? 1 : -1);   // Bildschirm-Pixel pro Karte
    return { f: d / half, per: half / ps };
  },
  cardHTML(id) {
    return `<div class="rc" style="--rc:${RARE[id] || '#4b69ff'}" data-id="${id}"><div class="rc-pic">${itemPic(id)}</div><span>${esc(itemLabel(id))}</span></div>`;
  },
  // neue Leiste; die Karten rund um die Markierung bleiben dabei, damit nichts springt
  build(keep) {
    const old = this.ids, ids = [];
    for (let i = 0; i < this.N; i++) ids.push(randomCard());
    let x = this.C;
    if (keep && old.length) {
      const c = Math.round(this.x), off = this.x - c;
      for (let k = -8; k <= 8; k++) if (old[c + k]) ids[this.C + k] = old[c + k];
      x = this.C + off;
    }
    this.ids = ids; this.x = x; this.lastIdx = Math.round(x);
    this.track.innerHTML = ids.map((id) => this.cardHTML(id)).join('');
    this.render();
  },
  refreshPics() { if (this.ids.length) { this.track.innerHTML = this.ids.map((id) => this.cardHTML(id)).join(''); this.render(); } },
  reset() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.spin = null; this.drag = null; this.result = null; this.pending = false;
    this.el.classList.remove('spinning', 'landed', 'away', 'grab');
    this.build(false);
  },
  render() {
    if (!this.track || !this.ids.length) return;
    const P = this.pitch(), cw = this.cardW();
    const tx = this.win.clientWidth / 2 - (this.x * P + cw / 2);
    this.track.style.transform = `translate3d(${tx.toFixed(1)}px,0,0)`;
  },
  canAdd() {
    if (!spinMode() || !Stage.ok) return false;
    const e = Stage.eng;
    return e.items.length < MAX_ITEMS && settings.pick.pool.some((id) => !e.items.includes(id));
  },
  canSpin() {
    if (!spinMode() || Demo.on || this.pending) return false;
    if (!Live.active) return false;
    const st = Session.state;
    if (st === 'idle') return true;
    return st === 'running' && Peek.on && this.canAdd() && !Stage.eng.busy;
  },
  busy() { return !!(this.drag || this.spin || this.pending); },
  // per Taste oder Antippen: Standard-Schwung
  kick() { if (!this.spin && !this.drag && this.canSpin()) { AudioEng.unlock(); this.start(0); } },
  start(v, cb) {
    const id = pickResult();
    if (!id) { toast('Alles aus der Leiste steckt schon im Eis.'); return false; }
    const sign = v ? Math.sign(v) : 1;
    let sp = Math.abs(v);
    if (sp < 7) sp = rand(14, 18);
    sp = Math.min(sp, 46);
    const dist = clamp(sp * 2.1, 28, 62);
    const D = clamp(3 * dist / sp, 4.8, 7.6);                 // Startgeschwindigkeit ≈ Schwung beim Loslassen
    const ti = clamp(Math.round(this.x + sign * dist), 6, this.N - 6);
    this.ids[ti] = id;
    const card = this.track.children[ti];
    card.outerHTML = this.cardHTML(id);
    // Landepunkt: irgendwo auf der Karte (nicht immer mittig), aber mit sicherem Abstand zum Rahmen.
    // Die Karte ist ±0,47 Kartenabstände breit; ±0,32 lässt rundum gut 2 Einheiten Luft.
    this.spin = { t0: nowMs(), D: D * 1000, x0: this.x, x1: ti + rand(-0.32, 0.32), ti, id, cb };
    this.el.classList.add('spinning');
    this.el.classList.remove('landed', 'away');
    Peek.touch();
    return true;
  },
  update(t) {
    const s = this.spin;
    if (!s) return;
    const p = clamp((t - s.t0) / s.D, 0, 1);
    const e = 1 - Math.pow(1 - p, 3);
    this.x = s.x0 + (s.x1 - s.x0) * e;
    this.render();
    // leises Klicken, wenn eine Karte über die Markierung läuft
    const idx = Math.round(this.x);
    if (idx !== this.lastIdx) {
      this.lastIdx = idx;
      if (t - this.lastTick > 30) { this.lastTick = t; Synth.click(0.12 + 0.06 * (1 - e)); }
    }
    if (p >= 1) this.land();
  },
  land() {
    const s = this.spin;
    // Sicherheitsprüfung am echten Bild: steht die Markierung klar im Rahmen der Karte?
    // Falls nicht (sollte nicht vorkommen), rutscht die Leiste kurz ein Stück nach.
    if (!s.settle) {
      const { f, per } = this.markOn(s.ti);
      if (per && Math.abs(f) > 0.72) {
        const goal = clamp(f, -0.6, 0.6);
        this.spin = { t0: nowMs(), D: 380, x0: this.x, x1: this.x + (goal - f) * per, ti: s.ti, id: s.id, cb: s.cb, settle: true };
        return;
      }
    }
    this.spin = null;
    this.pending = true;
    this.el.classList.remove('spinning');
    this.el.classList.add('landed');
    const c = this.track.children[s.ti];
    if (c) c.classList.add('win');
    Synth.chime(0.045);
    Peek.touch();
    if (s.cb) { s.cb(s.id); return; }
    this.later(850, () => this.use(s.id));
  },
  later(ms, fn) { this.timers.push(setTimeout(fn, ms)); },
  // nach einem Dreh während der Session: Leiste für den nächsten Dreh bereitmachen
  rearm() {
    if (!this.el.classList.contains('landed') || this.busy()) return;
    this.el.classList.remove('landed', 'away');
    this.build(true);
  },
  // Ergebnis verwenden: vor dem Start → in den Lichtkegel und einfrieren; während der Session → dazulegen
  use(id) {
    const e = Stage.eng;
    this.el.classList.add('away');
    if (Session.state === 'idle') {
      this.result = id;
      e.setItems([id]);
      Synth.swell(0.7, 0.045);
      HUD.prompt(); renderItemGrid();
      this.later(1500, () => {
        this.pending = false;
        if (Session.state === 'idle' && this.result === id) Session.start([id]);
      });
    } else if (Session.state === 'running') {
      const r = e.addItem(id);
      if (r === 'ok') { Session.added++; Tray.sync(); Session.persist(); }
      else toast('Einen Moment – das Eis friert noch.');
      this.later(900, () => { this.pending = false; Peek.later(1400); });
    } else this.pending = false;
  },
};

// Antippen während der Session: Bedienelemente kurz einblenden (sonst nur Eis & Timer)
const Peek = {
  on: false, t: 0,
  show() {
    if (Session.state !== 'running' || Demo.on) return;
    this.on = true;
    Reel.rearm();
    HUD.show('running');
    this.later(5000);
  },
  touch() { if (this.on) this.later(5000); },
  later(ms) { clearTimeout(this.t); this.t = setTimeout(() => this.hide(), ms); },
  hide() {
    if (!this.on) return;
    if (Hold.active || Reel.busy()) { this.later(1500); return; }
    this.on = false;
    HUD.show(HUD.el.dataset.state);
  },
  reset() { clearTimeout(this.t); this.on = false; },
};

// Knöpfe in den Ecken: blenden sich während der Session aus
const Corners = {
  t: 0,
  should() { return settings.look.autoHide && (Session.state === 'running' || Session.state === 'freezing'); },
  show() {
    if (!Live.el) return;
    Live.el.classList.remove('ui-hidden');
    clearTimeout(this.t);
    if (this.should()) this.t = setTimeout(() => Live.el.classList.add('ui-hidden'), 2800);
  },
  update() { if (this.should()) this.show(); else { clearTimeout(this.t); if (Live.el) Live.el.classList.remove('ui-hidden'); } },
};

// ---------- Session: einfrieren → Timer → schmelzen → frei -------------------
const Session = {
  state: 'idle', dur: 0, speed: 1, startAt: 0, notes: 0, nextNote: 0, added: 0, early: false, done: 0, resumeAt: null,
  start(ids) {
    if (this.state !== 'idle' || Demo.on || !Stage.ok) return false;
    const e = Stage.eng;
    ids = ids || settings.items;
    if (!ids.length) { toast(spinMode() ? 'Zieh zuerst unten an der Leiste.' : 'Wähle unten aus, was eingefroren wird.'); return false; }
    e.setItems(ids);
    if (!e.freeze()) return false;
    this.dur = settings.session.minutes * 60000; this.speed = settings.session.speed;
    this.notes = 0; this.added = 0; this.early = false; this.done = 0;
    e.setNotes(0);
    this.state = 'freezing';
    HUD.setState('freezing');
    return true;
  },
  onEvent(name, d) {
    if (name === 'frozen' && this.state === 'freezing') {
      this.startAt = this.resumeAt != null ? this.resumeAt : Date.now();
      this.resumeAt = null;
      if (!this.nextNote) this.nextNote = rand(40, 90) * 1000;
      this.state = 'running';
      this.persist();
      HUD.setState('running');
    } else if (name === 'free' && this.state === 'ending') {
      this.state = 'done';
      Store.del(RUN_KEY);
      showDone(this.early);
      HUD.setState('done');
    } else if (name === 'add-in') { Tray.sync(); HUD.show(HUD.el.dataset.state); }
  },
  elapsed() { return clamp((Date.now() - this.startAt) * this.speed, 0, this.dur); },
  update() {
    const st = this.state;
    if (st === 'idle') { Timer.show(settings.session.minutes * 60000, 1); return; }
    if (st === 'freezing') { Timer.show(this.dur, 1); return; }
    if (st !== 'running') return;
    const el = this.elapsed(), e = Stage.eng;
    e.setMelt(el / this.dur);
    Timer.show(this.dur - el, 1 - el / this.dur);
    // neue Mitteilungen auf dem Handy (es liegt ja im Eis …)
    if (settings.session.notes && e.items.includes('phone') && el >= this.nextNote) {
      this.notes++;
      this.nextNote = el + rand(90, 240) * 1000;
      e.setNotes(this.notes); e.notify();
      if (this.speed <= 10) Synth.buzz();
      this.persist();
    }
    if (el >= this.dur) {
      this.state = 'ending'; this.done = this.dur;
      Store.del(RUN_KEY);
      e.finish();
      HUD.setState('ending');
    }
  },
  end() {
    if (this.state !== 'running') return;
    this.early = true; this.done = this.elapsed();
    this.state = 'ending';
    Store.del(RUN_KEY);
    Stage.eng.shatter();
    HUD.setState('ending');
  },
  fresh() {
    if (this.state !== 'done' && this.state !== 'ending') return;
    const e = Stage.eng;
    // Antippen: was zuletzt im Eis war, ist beim nächsten Mal wieder dabei. Drehen: Lichtkegel wird leer
    if (!spinMode() && e.items.length) settings.items = e.items.slice(0, MAX_ITEMS);
    save();
    e.reset();
    this.state = 'idle'; this.early = false; this.nextNote = 0;
    Slide.set(0);
    Reel.reset();
    HUD.setState('idle');
    afterItems();
    if (spinMode()) whenIdle(() => { if (this.state === 'idle' && !Reel.result && !Demo.on) Stage.eng.setItems([]); });
  },
  persist() {
    if (this.state !== 'running') return;
    Store.set(RUN_KEY, { startAt: this.startAt, dur: this.dur, speed: this.speed, items: Stage.eng.items, notes: this.notes, nextNote: this.nextNote, added: this.added });
  },
  // nach dem Neuladen: Eis sofort wieder einfrieren (ohne Töne) und weiterlaufen lassen
  resume(s) {
    const e = Stage.eng;
    const ids = s.items.filter((id) => ITEM_IDS.includes(id)).slice(0, MAX_ITEMS);
    if (!ids.length) return false;
    if (!spinMode()) settings.items = ids;
    e.hardReset(); e.setItems(ids);
    AudioEng.mute++;
    try {
      for (let i = 0; i < 6; i++) e.tick(0.05);
      e.freeze();
      this.dur = s.dur; this.speed = s.speed; this.added = s.added || 0; this.early = false;
      this.state = 'freezing'; this.resumeAt = s.startAt; this.nextNote = s.nextNote || 0;
      for (let i = 0; i < 200 && e.mode === 'freeze'; i++) e.tick(0.05);
    } finally { AudioEng.mute--; }
    this.notes = s.notes || 0; e.setNotes(this.notes);
    e.setMelt(this.elapsed() / this.dur);
    for (let i = 0; i < 30; i++) e.tick(0.05);
    Tray.sync(); renderItemGrid();
    return true;
  },
};
function addStats(ms) {
  const day = new Date().toISOString().slice(0, 10);
  let st = Store.get(STATS_KEY);
  if (!st || st.day !== day) st = { day, ms: 0, n: 0 };
  st.ms += ms; st.n += 1;
  Store.set(STATS_KEY, st);
  return st;
}
function fmtDur(ms) {
  const m = Math.round(ms / 60000), h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim() : `${m} min`;
}
function showDone(early) {
  const S = Session, mins = Math.max(0, Math.floor(S.done / 60000));
  const tot = Math.round(S.dur / 60000);
  $('#doneTitle').textContent = early ? 'Session beendet' : '🎉 Geschafft!';
  const chips = [];
  chips.push(early ? `⏱ <b>${mins}</b> von ${tot} Min.` : `⏱ <b>${tot}</b> Min. Fokus`);
  if (S.notes > 0) chips.push(`🔕 <b>${S.notes}</b> ${S.notes === 1 ? 'Mitteilung' : 'Mitteilungen'} ignoriert`);
  const n = Stage.eng.items.length;
  chips.push(`❄️ <b>${n}</b> ${n === 1 ? 'Sache' : 'Sachen'} ${early ? 'befreit' : 'aufgetaut'}`);
  if (S.speed === 1 && S.done >= 60000) { const st = addStats(S.done); chips.push(`Heute: <b>${fmtDur(st.ms)}</b>`); }
  $('#doneStats').innerHTML = chips.map((c) => `<span>${c}</span>`).join('');
}

// ---------- Vorschau: Ablauf im Zeitraffer -----------------------------------
const Demo = {
  on: false, tok: 0, melt: null,
  async run(kind) {
    if (Session.state !== 'idle') { toast('Gerade läuft eine Session.'); return; }
    if (this.on) { this.stop(); return; }
    const spin = spinMode();
    if (!spin && !settings.items.length) { toast('Wähle zuerst aus, was eingefroren wird.'); return; }
    AudioEng.unlock();
    const e = Stage.eng, tok = ++this.tok;
    const alive = () => tok === this.tok;
    this.on = true; this.syncBtns();
    try {
      let ids = settings.items;
      if (spin) {
        // Vorschau der Dreh-Leiste: dreht von selbst und bleibt auf dem Ergebnis stehen
        Reel.reset(); e.setItems([]); HUD.show('idle');
        if (kind === 'shatter') ids = [pickResult()];
        else {
          await sleep(500);
          if (!alive()) return;
          const id = await new Promise((res) => { if (!Reel.start(rand(16, 22), res)) res(null); });
          if (!alive() || !id) return;
          await sleep(650);
          if (!alive()) return;
          Reel.el.classList.add('away');
          Reel.result = id; HUD.prompt();
          Synth.swell(0.7, 0.045);
          ids = [id];
        }
      }
      e.setItems(ids);
      await sleep(spin && kind !== 'shatter' ? 1300 : 80);
      if (!alive() || !e.freeze()) return;
      HUD.show('freezing');
      if (!(await waitEvent('frozen')) || !alive()) return;
      await sleep(kind === 'shatter' ? 1300 : 700);
      if (!alive()) return;
      if (kind === 'shatter') { e.shatter(); }
      else {
        this.melt = { t0: nowMs(), dur: 9000 };
        while (alive() && this.melt) await sleep(100);
        if (!alive()) return;
        e.finish();
      }
      await waitEvent('free');
      if (!alive()) return;
      await sleep(2600);
      if (!alive()) return;
      e.reset();
      await sleep(1400);
    } finally {
      if (alive()) { this.on = false; this.melt = null; Reel.reset(); this.syncBtns(); afterItems(); }
    }
  },
  update(t) {
    if (!this.melt) return;
    const p = clamp((t - this.melt.t0) / this.melt.dur, 0, 1);
    Stage.eng.setMelt(p);
    if (Stage.eng.mode === 'frozen') { Timer.show((1 - p) * settings.session.minutes * 60000, 1 - p); HUD.show('running'); }
    if (p >= 1) { this.melt = null; HUD.show('ending'); }
  },
  stop() {
    this.tok++; this.on = false; this.melt = null;
    AudioEng.stopAll();
    for (const w of waiters.splice(0)) w.res(false);
    if (Stage.ok) { Stage.eng.hardReset(); }
    Reel.reset();
    this.syncBtns(); afterItems();
  },
  syncBtns() {
    const run = Session.state !== 'idle';
    $('#pvDemo').textContent = this.on ? '■ Stopp' : '▶ Ablauf im Zeitraffer';
    $('#pvDemo').disabled = run;
    $('#pvShatter').disabled = run || this.on;
    if (HUD.el && !this.on) HUD.show(Session.state);
  },
};

// ---------- Vorführ-Modus (Vollbild) -----------------------------------------
const WakeLock = {
  lock: null, wanted: false,
  async on() { this.wanted = true; try { if ('wakeLock' in navigator && !this.lock) { this.lock = await navigator.wakeLock.request('screen'); this.lock.addEventListener('release', () => { this.lock = null; }); } } catch (e) { /* egal */ } },
  off() { this.wanted = false; if (this.lock) { this.lock.release().catch(() => {}); this.lock = null; } },
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && WakeLock.wanted) WakeLock.on(); });
const isFS = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function canFS() { const el = document.documentElement; return !!(el.requestFullscreen || el.webkitRequestFullscreen); }
function requestFS() {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (fn && !isFS()) { try { const p = fn.call(el); if (p && p.catch) p.catch(() => {}); } catch (e) { /* egal */ } }
}
function exitFS() {
  const fn = document.exitFullscreen || document.webkitExitFullscreen;
  if (fn && isFS()) { try { const p = fn.call(document); if (p && p.catch) p.catch(() => {}); } catch (e) { /* egal */ } }
}
const Live = {
  active: false, cursorT: 0, el: null,
  enter() {
    if (Demo.on) Demo.stop();
    this.active = true;
    if (settings.look.fullscreen) requestFS();
    $('#setup').hidden = true; this.el.hidden = false;
    Stage.mount($('#stageWrap'));
    HUD.place(this.el, false);
    WakeLock.on();
    this.applyLook();
    if (Session.state === 'idle' && !Reel.busy()) Reel.reset();
    HUD.setState(Session.state);
    Stage.fit();
    setTimeout(() => { if (this.active) Stage.fit(); }, 600);
  },
  exit() {
    if (Hold.active) Hold.up();
    Peek.reset();
    this.active = false;
    this.el.classList.remove('clean');
    this.el.hidden = true; $('#setup').hidden = false;
    Stage.mount($('#pvFrame'));
    HUD.place($('#pvFrame'), true);
    exitFS(); WakeLock.off();
    setTimeout(fitPreview, 60);
    HUD.setState(Session.state);
  },
  applyLook() {
    this.el.classList.toggle('mirrored', !!settings.look.mirror);
    $('#vSound').textContent = settings.sound.on ? '🔊' : '🔇';
  },
};

// ---------- Dialog & Hinweis -------------------------------------------------
let toastT = 0;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}
function openModal(title, text, buttons) {
  $('#modalTitle').textContent = title; $('#modalText').textContent = text;
  const box = $('#modalBtns'); box.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '');
    el.textContent = b.label;
    el.addEventListener('click', () => { if (b.close !== false) closeModal(); if (b.fn) b.fn(); });
    box.appendChild(el);
  }
  $('#modal').hidden = false;
}
function closeModal() { $('#modal').hidden = true; }
function confirmBox(title, text, okLabel) {
  return new Promise((res) => openModal(title, text, [
    { label: okLabel, danger: true, fn: () => res(true) },
    { label: 'Abbrechen', fn: () => res(false) },
  ]));
}

// ---------- Einstellungen-Oberfläche ----------------------------------------
function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) { const ks = p.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) a = a[ks[i]]; a[ks[ks.length - 1]] = v; }

// Vorschau so groß wie möglich, im selben Seitenverhältnis wie später im Vollbild
function fitPreview() {
  if (Live.active) return;
  const side = $('.s-side'), pv = $('#pvFrame');
  if (!side || !pv) return;
  const { w: lw, h: lh } = liveSize(), asp = lw / lh, wide = window.innerWidth >= 820;
  const availW = side.clientWidth || window.innerWidth - 32;
  const availH = Math.max(260, (wide ? window.innerHeight - 150 : window.innerHeight * 0.62));
  const w = Math.min(availW, availH * asp), h = w / asp;
  pv.style.width = Math.round(w) + 'px'; pv.style.height = Math.round(h) + 'px';
  Stage.fit();
}
function renderItemGrid() {
  const run = Session.state !== 'idle', P = settings.pick, spin = P.mode === 'spin';
  $('#itemGrid').innerHTML = ITEMS.map((d) => {
    const i = settings.items.indexOf(d.id);
    return `<button type="button" class="item${i >= 0 ? ' on' : ''}" data-id="${d.id}" ${run ? 'disabled' : ''}>${itemPic(d.id)}<span>${esc(itemLabel(d.id))}</span><b class="num">${i + 1}</b></button>`;
  }).join('');
  // Drehen: was in der Leiste mitläuft (an/aus) …
  $('#poolGrid').innerHTML = ITEMS.map((d) => {
    const on = P.pool.includes(d.id);
    return `<button type="button" class="item rare${on ? ' on' : ''}" data-id="${d.id}" style="--rc:${RARE[d.id]}">${itemPic(d.id)}<span>${esc(itemLabel(d.id))}</span><b class="num">✓</b></button>`;
  }).join('');
  // … und was herauskommt: Zufall oder feste Reihenfolge (1. Dreh, 2. Dreh, …)
  $('#resultGrid').innerHTML = `<button type="button" class="item dice${P.order.length ? '' : ' on'}" data-id="random"><i class="emo">🎲</i><span>Zufall</span><b class="num">✓</b></button>` +
    P.pool.map((id) => {
      const i = P.order.indexOf(id);
      return `<button type="button" class="item${i >= 0 ? ' on' : ''}" data-id="${id}">${itemPic(id)}<span>${esc(itemLabel(id))}</span><b class="num">${i + 1}</b></button>`;
    }).join('');
  const names = P.order.map((id, i) => `${i + 1}. Dreh: <b>${esc(itemLabel(id))}</b>`);
  $('#resultHint').innerHTML = P.order.length
    ? names.join(' · ') + (P.order.length < MAX_ITEMS ? ' · danach Zufall' : '')
    : 'Die Leiste bleibt zufällig auf einer Sache aus der Leiste stehen.';
  $('#pickSpin').hidden = !spin; $('#pickManual').hidden = spin;
  const has = (id) => (spin ? P.pool.includes(id) : settings.items.includes(id));
  $('#phoneColorField').style.display = has('phone') ? '' : 'none';
  $('#customField').style.display = has('custom') ? '' : 'none';
}
function togglePool(id) {
  const P = settings.pick, i = P.pool.indexOf(id);
  if (i >= 0) {
    if (P.pool.length <= 1) { toast('Mindestens eine Sache muss in der Leiste sein.'); return; }
    P.pool.splice(i, 1);
    P.order = P.order.filter((x) => x !== id);
  } else P.pool = ITEM_IDS.filter((x) => x === id || P.pool.includes(x));
  save(); Synth.tick(); afterPick();
}
function toggleOrder(id) {
  const P = settings.pick;
  if (id === 'random') P.order = [];
  else {
    const i = P.order.indexOf(id);
    if (i >= 0) P.order.splice(i, 1);
    else if (P.order.length >= MAX_ITEMS) { toast(`Höchstens ${MAX_ITEMS} Drehs lassen sich festlegen.`); return; }
    else P.order.push(id);
  }
  save(); Synth.tick(); renderItemGrid();
}
// Leiste neu mischen, wenn sich Modus oder Inhalt ändern (nur vor dem Start)
function afterPick() {
  if (Session.state === 'idle' && !Demo.on && !Reel.busy()) Reel.reset();
  afterItems();
}
function renderSwatches() {
  $('#phoneSw').innerHTML = Object.entries(Ice3D.PHONE_COLORS).map(([id, c]) =>
    `<button type="button" class="swatch${settings.look.phoneColor === id ? ' on' : ''}" data-c="${id}" style="background:linear-gradient(150deg, ${c.frame}, ${c.back})" aria-label="${PHONE_NAMES[id] || id}" title="${PHONE_NAMES[id] || id}"></button>`).join('');
  $('#themeSw').innerHTML = Object.entries(THEMES).map(([id, t]) =>
    `<button type="button" class="theme${settings.look.theme === id ? ' on' : ''}" data-t="${id}" style="--a:${t.accent}"><i style="background:radial-gradient(120% 100% at 50% 20%, ${t.bg0}, ${t.bg1} 55%, ${t.bg2})"></i><b>${THEME_NAMES[id] || id}</b></button>`).join('');
}
function syncPlaceholders() {
  const ins = $$('[data-setting^="text."]');
  for (const el of ins) { const k = el.dataset.setting.split('.')[1]; if (AUTO_TEXT[k]) el.placeholder = AUTO_TEXT[k](); }
}
function syncControls() {
  for (const el of $$('[data-setting]')) {
    const v = getPath(settings, el.dataset.setting);
    if (el.classList.contains('seg')) $$('button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
    else if (el.type === 'checkbox') el.checked = !!v;
    else if (el.type === 'range') el.value = v;
    else if (document.activeElement !== el) el.value = v == null ? '' : v;
  }
  const mc = $('#minCustom');
  if (document.activeElement !== mc) mc.value = settings.session.minutes;
  $('#volOut').textContent = Math.round(settings.sound.volume * 100) + ' %';
  syncPlaceholders();
}
function syncSetupLocks() {
  const run = Session.state !== 'idle';
  $('#runNote').hidden = !run;
  $$('#itemGrid .item').forEach((b) => { b.disabled = run; });
  Demo.syncBtns();
}
function applyTheme() {
  const th = THEMES[settings.look.theme];
  Stage.eng.setTheme(settings.look.theme);
  Stage.eng.setOptions({ accent: th.timer });
  HUD.theme();
}
function applyAll() {
  const e = Stage.eng, L = settings.look;
  e.setOptions({ phoneColor: L.phoneColor, customText: L.customText || '✨', drift: L.drift ? 1 : 0 });
  applyTheme();
  HUD.el.classList.toggle('no-timer', !L.timer);
  Live.applyLook();
  HUD.prompt();
}
function afterChange(path) {
  save(); syncControls();
  const e = Stage.eng, L = settings.look;
  if (path.startsWith('sound')) { AudioEng.apply(); Live.applyLook(); }
  if (path === 'look.quality') Stage.setLevel(L.quality === 'auto' ? 0 : QUALITY.indexOf(L.quality));
  if (path === 'look.fullscreen') fitPreview();
  if (path === 'look.drift') e.setOptions({ drift: L.drift ? 1 : 0 });
  if (path === 'look.mirror') Live.applyLook();
  if (path === 'look.timer') HUD.el.classList.toggle('no-timer', !L.timer);
  if (path === 'look.customText') { e.setOptions({ customText: L.customText || '✨' }); Thumbs.later(['custom']); HUD.prompt(); renderItemGrid(); }
  if (path.startsWith('text.')) HUD.prompt();
  if (path === 'pick.mode') afterPick();
}
function bindUI() {
  for (const el of $$('[data-setting]')) {
    const path = el.dataset.setting, num = el.hasAttribute('data-num');
    if (el.classList.contains('seg')) {
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('button'); if (!b) return;
        setPath(settings, path, num ? Number(b.dataset.v) : b.dataset.v); afterChange(path);
      });
    } else if (el.type === 'checkbox') el.addEventListener('change', () => { setPath(settings, path, el.checked); afterChange(path); });
    else if (el.type === 'range') el.addEventListener('input', () => { setPath(settings, path, Number(el.value)); afterChange(path); });
    else el.addEventListener('input', () => { setPath(settings, path, el.value); afterChange(path); });
  }
  $('#minCustom').addEventListener('input', (ev) => {
    const v = Math.round(Number(ev.target.value));
    if (!v || v < 1) return;
    settings.session.minutes = clamp(v, 1, 240); save(); syncControls();
  });
  $('#minCustom').addEventListener('blur', () => syncControls());
  $('#itemGrid').addEventListener('click', (ev) => { const b = ev.target.closest('.item'); if (b && !b.disabled) toggleItem(b.dataset.id); });
  $('#poolGrid').addEventListener('click', (ev) => { const b = ev.target.closest('.item'); if (b) togglePool(b.dataset.id); });
  $('#resultGrid').addEventListener('click', (ev) => { const b = ev.target.closest('.item'); if (b) toggleOrder(b.dataset.id); });
  $('#phoneSw').addEventListener('click', (ev) => {
    const b = ev.target.closest('.swatch'); if (!b) return;
    settings.look.phoneColor = b.dataset.c; save(); renderSwatches();
    Stage.eng.setOptions({ phoneColor: settings.look.phoneColor });
    Thumbs.later(['phone']);
  });
  $('#themeSw').addEventListener('click', (ev) => {
    const b = ev.target.closest('.theme'); if (!b) return;
    settings.look.theme = b.dataset.t; save(); renderSwatches();
    applyTheme();
    Thumbs.later(['watch', 'can', 'keys']);
  });
  $('#pvDemo').addEventListener('click', () => Demo.run('melt'));
  $('#pvShatter').addEventListener('click', () => Demo.run('shatter'));
  $('#goLive').addEventListener('click', () => Live.enter());
  $('#resetAll').addEventListener('click', async () => {
    const ok = await confirmBox('Alles zurücksetzen?', 'Lernzeit, Gegenstände, Texte und alle Einstellungen gehen zurück auf den Anfang.', 'Zurücksetzen');
    if (!ok) return;
    settings = defaults(); Store.set(STORE_KEY, settings);
    renderSwatches(); syncControls(); AudioEng.apply(); applyAll();
    Stage.setLevel(0); fitPreview(); afterPick(); Thumbs.later();
    toast('Zurückgesetzt');
  });
  $('#sndTest').addEventListener('click', async () => {
    AudioEng.unlock();
    if (!settings.sound.on) { toast('Sound ist ausgeschaltet'); return; }
    await Snd.load();
    await sleep(60);
    SFX.crack({ gain: 0.9, pan: -0.2 });
    setTimeout(() => SFX.drip({ gain: 0.9, pan: 0.25 }), 700);
    setTimeout(() => SFX.drip({ gain: 0.7, pan: -0.1 }), 1500);
  });
  // Vorführ-Modus
  $('#tray').addEventListener('click', (ev) => { const t = ev.target.closest('.tile'); if (t) Tray.tap(t.dataset.id); });
  $('#tMinus').addEventListener('click', () => { if (Session.state === 'idle') stepMinutes(-1); });
  $('#tPlus').addEventListener('click', () => { if (Session.state === 'idle') stepMinutes(1); });
  $('#dNew').addEventListener('click', () => Session.fresh());
  $('#dSet').addEventListener('click', () => { Session.fresh(); Live.exit(); });
  $('#gear').addEventListener('click', () => Live.exit());
  $('#vFull').addEventListener('click', () => { if (isFS()) exitFS(); else requestFS(); });
  $('#vSound').addEventListener('click', () => { settings.sound.on = !settings.sound.on; save(); syncControls(); AudioEng.apply(); Live.applyLook(); toast(settings.sound.on ? 'Ton an' : 'Ton aus'); });
  Slide.init(); Hold.init(); Reel.init();
  const live = $('#live');
  live.addEventListener('pointerdown', (ev) => {
    Corners.show();
    // im Fokus: irgendwo antippen → Bedienelemente kurz zurück
    if (Session.state === 'running') { if (!Peek.on) { if (!ev.target.closest('button')) Peek.show(); } else Peek.touch(); }
  });
  live.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) b.blur(); });
  live.addEventListener('touchmove', (ev) => { if (!ev.target.closest('.tray')) ev.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', (ev) => { if (Live.active) ev.preventDefault(); });
  let rzT = 0;
  const onResize = () => { clearTimeout(rzT); rzT = setTimeout(() => { if (Live.active) Stage.fit(); else fitPreview(); }, 80); };
  window.addEventListener('resize', onResize);
  document.addEventListener('fullscreenchange', onResize);
  document.addEventListener('webkitfullscreenchange', onResize);
  document.addEventListener('mousemove', () => {
    if (!Live.active) return;
    Live.el.classList.remove('hide-cursor');
    Corners.show();
    clearTimeout(Live.cursorT); Live.cursorT = setTimeout(() => Live.el.classList.add('hide-cursor'), 1800);
  });
  document.addEventListener('keydown', (ev) => {
    if (!$('#modal').hidden) { if (ev.key === 'Escape') closeModal(); return; }
    if (!Live.active || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.target && ev.target.matches && ev.target.matches('input, textarea')) return;
    const k = ev.key.toLowerCase(), st = Session.state;
    if (k === ' ' || k === 'enter') {
      ev.preventDefault();
      if (st === 'idle') { if (spinMode()) Reel.kick(); else Slide.auto(); }
      else if (st === 'running') { if (Peek.on) Peek.hide(); else Peek.show(); }
      else if (st === 'done') Session.fresh();
    }
    else if (k === 'n') { if (st === 'running' && spinMode()) { Peek.show(); Reel.kick(); } } else if (k === '+' || k === '=' || k === 'arrowup') { if (st === 'idle') stepMinutes(1); }
    else if (k === '-' || k === 'arrowdown') { if (st === 'idle') stepMinutes(-1); }
    else if (/^[1-9]$/.test(k)) { const d = ITEMS[Number(k) - 1]; if (d && !spinMode()) Tray.tap(d.id); }
    else if (k === 'x') { if (!ev.repeat) { Peek.show(); Hold.down(); } }
    else if (k === 'r') { if (st === 'done') Session.fresh(); }
    else if (k === 'escape') { if (!isFS()) Live.exit(); }
    else if (k === 'm') { $('#vSound').click(); }
    else if (k === 'f') { if (isFS()) exitFS(); else requestFS(); }
    else if (k === 'h') Live.el.classList.toggle('clean');
    else if (k === 's') { settings.look.mirror = !settings.look.mirror; save(); syncControls(); Live.applyLook(); }
  });
  document.addEventListener('keyup', (ev) => { if (ev.key.toLowerCase() === 'x') Hold.up(); });
}

// ---------- Prüf-Modus (Werkzeuge aus lemo-opuscar) --------------------------
// ?review=1&items=phone,headphones&q=high  →  window.render(t), window.DUR, window.READY
async function reviewMode(q) {
  Live.active = true;
  $('#setup').hidden = true; Live.el.hidden = false; Live.el.classList.add('review');
  Stage.mount($('#stageWrap'));
  HUD.place(Live.el, false);
  if (QUALITY.includes(q.get('q'))) { settings.look.quality = q.get('q'); Stage.setLevel(QUALITY.indexOf(q.get('q'))); }
  const ids = (q.get('items') || 'phone').split(',').filter((id) => ITEM_IDS.includes(id)).slice(0, MAX_ITEMS);
  settings.items = ids.length ? ids : ['phone'];
  settings.sound.on = false; settings.pick.mode = 'manual';
  applyAll(); Tray.build();
  const e = Stage.eng, DT = 1 / 60, MIN = settings.session.minutes * 60000;
  let simT = 0, fz = false;
  const plan = (t) => {
    if (t >= 0.6 && !fz) { fz = true; e.freeze(); }
    if (e.mode === 'frozen') e.setMelt(clamp((t - 5.5) / 5, 0, 1));
    if (t >= 10.7 && e.mode === 'frozen') e.finish();
  };
  const hudAt = (t) => {
    const st = t < 0.6 ? 'idle' : t < 4.6 ? 'freezing' : t < 10.7 ? 'running' : 'done';
    Session.state = st === 'done' ? 'ending' : st;
    HUD.show(st === 'done' ? 'ending' : st);
    const p = clamp((t - 5.5) / 5, 0, 1);
    Timer.show(st === 'running' ? MIN * (1 - p) : st === 'done' ? 0 : MIN, 1 - p);
  };
  window.render = (t) => {
    if (t < simT - 1e-6) { e.hardReset(); e.setItems(settings.items); simT = 0; fz = false; }
    while (simT + DT <= t + 1e-9) { plan(simT); e.tick(DT); simT += DT; }
    hudAt(t);
    e.render();
  };
  e.setItems(settings.items);
  window.DUR = 14;
  window.render(0);
  window.READY = true;
}

// ---------- Start ------------------------------------------------------------
function checkResume() {
  const s = Store.get(RUN_KEY);
  if (!s || !s.startAt || !s.dur || !Array.isArray(s.items)) return;
  const left = s.dur - (Date.now() - s.startAt) * (s.speed || 1);
  if (left <= 0) {
    Store.del(RUN_KEY);
    toast('Deine letzte Session ist in der Zwischenzeit fertig geworden. 🎉');
    if ((s.speed || 1) === 1) addStats(s.dur);
    return;
  }
  openModal('Deine Session läuft noch', `Noch ${fmtTime(left)} – das Eis wartet auf dich.`, [
    { label: '▶ Weiter', primary: true, fn: () => { if (Session.resume(s)) { Live.enter(); HUD.setState('running'); } } },
    { label: 'Session beenden', danger: true, fn: () => { Store.del(RUN_KEY); toast('Session beendet'); } },
  ]);
}
async function boot() {
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  Live.el = $('#live'); HUD.el = $('#hud');
  try { Stage.init(); } catch (e) {
    console.error(e);
    $('#boot p').textContent = 'Dieser Browser kann leider kein 3D (WebGL) anzeigen.';
    return;
  }
  const q = new URLSearchParams(location.search);
  if (q.has('review')) { await reviewMode(q); $('#boot').remove(); return; }
  renderSwatches(); renderItemGrid(); Tray.build(); syncControls(); bindUI();
  Reel.reset();
  Stage.mount($('#pvFrame'));
  HUD.place($('#pvFrame'), true);
  applyAll();
  HUD.setState('idle');
  fitPreview();
  Stage.eng.setItems(idleItems());
  try { if (!Stage.eng.selfTest()) { console.warn('Nachbearbeitung liefert kein Bild – einfache Darstellung'); settings.look.quality = 'low'; Stage.setLevel(2); syncControls(); } } catch (e) { console.warn(e); }
  try { Stage.eng.warm(); } catch (e) { console.warn(e); }
  requestAnimationFrame(loop);
  const b = $('#boot'); b.classList.add('out'); setTimeout(() => b.remove(), 450);
  // nebenbei: Vorschaubilder, restliche Shader, Töne entpacken
  setTimeout(() => {
    Thumbs.make();
    setTimeout(() => { try { Stage.eng.warmItems(); } catch (e) { /* egal */ } }, 200);
    if (AudioEng.ensure()) Snd.load();
  }, 250);
  checkResume();
}
boot();
