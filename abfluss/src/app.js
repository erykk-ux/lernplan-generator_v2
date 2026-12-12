// ============================================================================
//  app.js – Einstellungen, Ton-Wiedergabe, Ablauf der Runden, Bedienung.
//  Gezeichnet wird in 3D (render3d.js), die Physik kommt aus core.js.
// ============================================================================
const DEVICE = document.documentElement.dataset.device || 'ipad';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nowMs = () => performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const easeIn = (t) => t * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lin = (t) => t;

// ---------- Einstellungen ----------------------------------------------------
const COLORS = [
  { id: 'green', name: 'Grün', ball: '#3fd88f', ink: '#119a58', print: '#0b5a33' },
  { id: 'orange', name: 'Orange', ball: '#ff8a1f', ink: '#f06400', print: '#8a3a00' },
  { id: 'red', name: 'Rot', ball: '#f2453f', ink: '#d01f1a', print: '#7a0d0a' },
  { id: 'pink', name: 'Pink', ball: '#ff72b6', ink: '#de2f86', print: '#8a1450' },
  { id: 'blue', name: 'Blau', ball: '#3f9cff', ink: '#1565d6', print: '#0a3a80' },
  { id: 'purple', name: 'Lila', ball: '#9d6dff', ink: '#6c3be0', print: '#3a1a8a' },
  { id: 'yellow', name: 'Gelb', ball: '#ffd53d', ink: '#c99600', print: '#7a5a00' },
  { id: 'white', name: 'Weiß', ball: '#f6f4ee', ink: '#3a3f47', print: '#2a2d33' },
];
const MAX_ROUNDS = 5;
const STORE_KEY = 'abfluss-generator-v2';
const OLD_KEY = 'abfluss-generator-v1';

function defaults() {
  return {
    rounds: [
      { name: 'Fach', left: 'Englisch', right: 'Mathe', win: 'random', dur: 4 },
      { name: 'Menge', left: '10 Seiten', right: '50 Seiten', win: 'random', dur: 5 },
      { name: 'Lernzeit', left: '30 Minuten', right: '3 Stunden', win: 'random', dur: 7 },
    ],
    colors: { left: 'green', right: 'orange' },
    flow: { drop: 'auto', change: 'fast', nearMiss: true },
    look: { roundName: true, results: false, quality: 'auto', fullscreen: true, autoHide: true, mirror: false },
    sound: { on: true, volume: 0.9, room: false },
    music: { on: true, volume: 0.45 },
  };
}
function str(v, d, max) { return typeof v === 'string' ? v.slice(0, max) : d; }
// Dauer einer Runde in Sekunden (auf halbe Sekunden gerundet, im machbaren Bereich)
function durOf(v, d) { const n = Number(v); return Number.isFinite(n) ? clamp(Math.round(n * 2) / 2, DUR_MIN, DUR_MAX) : d; }
const OLD_LEN = { short: 3, normal: 5, long: 7.5 };
function normalize(raw) {
  const out = defaults();
  if (!raw || typeof raw !== 'object') return out;
  // ältere Versionen hatten nur eine Dauer für alle Runden
  const oldDur = raw.flow && OLD_LEN[raw.flow.length];
  if (Array.isArray(raw.rounds) && raw.rounds.length) {
    out.rounds = raw.rounds.slice(0, MAX_ROUNDS).map((r, i) => ({
      name: str(r && r.name, `Runde ${i + 1}`, 24),
      left: str(r && r.left, '', 40),
      right: str(r && r.right, '', 40),
      win: r && ['random', 'left', 'right'].includes(r.win) ? r.win : 'random',
      dur: durOf(r && r.dur, oldDur || 5),
    }));
  }
  for (const sec of ['colors', 'flow', 'look', 'sound', 'music']) {
    const src = raw[sec];
    if (!src || typeof src !== 'object') continue;
    for (const k of Object.keys(out[sec])) {
      const dv = out[sec][k], v = src[k];
      if (typeof dv === typeof v) out[sec][k] = typeof v === 'string' ? v.slice(0, 40) : v;
    }
  }
  const ids = COLORS.map((c) => c.id);
  if (!ids.includes(out.colors.left)) out.colors.left = 'green';
  if (!ids.includes(out.colors.right) || out.colors.right === out.colors.left) out.colors.right = out.colors.left === 'orange' ? 'green' : 'orange';
  if (!['auto', 'tap'].includes(out.flow.drop)) out.flow.drop = 'auto';
  if (!['cut', 'fast', 'real'].includes(out.flow.change)) out.flow.change = 'fast';
  if (!['auto', 'high', 'medium', 'low'].includes(out.look.quality)) out.look.quality = 'auto';
  out.sound.volume = clamp(Number(out.sound.volume) || 0, 0, 1);
  out.music.volume = clamp(Number(out.music.volume) || 0, 0, 1);
  return out;
}
const Store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k || STORE_KEY) || 'null'); } catch (e) { return null; } },
  set(v) { try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (e) { /* privat-Modus */ } },
};
function loadSettings() {
  const v2 = Store.get();
  if (v2) return normalize(v2);
  // Runden, Farben und Ablauf aus der ersten Version übernehmen
  const v1 = Store.get(OLD_KEY);
  return normalize(v1 ? { rounds: v1.rounds, colors: v1.colors, flow: v1.flow } : null);
}
let settings = loadSettings();
let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => Store.set(settings), 250); }
window.addEventListener('pagehide', () => Store.set(settings));
function colorOf(side) { const id = settings.colors[side ? 'right' : 'left']; return COLORS.find((c) => c.id === id) || COLORS[0]; }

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
const AudioEng = {
  ctx: null, bus: null, dry: null, wet: null, conv: null, master: null, comp: null,
  sources: new Set(), primed: false, silentEl: null,
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { this.ctx = new AC(); } catch (e2) { return null; } }
    const c = this.ctx;
    this.bus = c.createGain(); this.dry = c.createGain(); this.wet = c.createGain(); this.master = c.createGain();
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -4; this.comp.knee.value = 6; this.comp.ratio.value = 4;
    this.comp.attack.value = 0.002; this.comp.release.value = 0.12;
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
    this.master.gain.setTargetAtTime(settings.sound.on ? settings.sound.volume * 1.1 : 0, t, 0.02);
    this.wet.gain.setTargetAtTime(settings.sound.room ? 0.16 : 0, t, 0.02);
  },
  unlock() {
    const c = this.ensure();
    if (!c) return;
    if (c.state !== 'running') c.resume().catch(() => {});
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
  ready() { return !!this.ctx && this.ctx.state === 'running'; },
  latency() { const c = this.ctx; return c ? (c.outputLatency || 0) + (c.baseLatency || 0) : 0; },
  stereo(L, R, sr) {
    const b = this.ctx.createBuffer(2, L.length, sr);
    b.getChannelData(0).set(L); b.getChannelData(1).set(R);
    return b;
  },
  mono(arr, sr) { const b = this.ctx.createBuffer(1, arr.length, sr); b.getChannelData(0).set(arr); return b; },
  play(buf, when, gain, swap) {
    if (!this.ctx || !buf) return null;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = buf; g.gain.value = gain == null ? 1 : gain;
    if (swap && buf.numberOfChannels === 2) {        // spiegelverkehrt: links und rechts tauschen
      const sp = c.createChannelSplitter(2), mg = c.createChannelMerger(2);
      s.connect(sp); sp.connect(mg, 0, 1); sp.connect(mg, 1, 0); mg.connect(g);
    } else s.connect(g);
    g.connect(this.bus);
    s.start(Math.max(c.currentTime, when || c.currentTime));
    this.sources.add(s);
    s.onended = () => this.sources.delete(s);
    return s;
  },
  stopAll() { for (const s of this.sources) { try { s.stop(); } catch (e) { /* schon aus */ } } this.sources.clear(); },
};
['pointerdown', 'touchend', 'keydown', 'click'].forEach((ev) => document.addEventListener(ev, () => AudioEng.unlock(), { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && AudioEng.silentEl) AudioEng.silentEl.pause();
});
const Sfx = {
  pickup() {
    if (!settings.sound.on || !AudioEng.ready()) return;
    AudioEng.play(AudioEng.mono(synthPickup(SND.rate, (Math.random() * 1e9) | 0), SND.rate), AudioEng.ctx.currentTime + 0.015, 1);
  },
};

// ---------- Hintergrundmusik -------------------------------------------------
// Lo-fi-Schleife aus music.js (48 s). Eigener Lautstärkeregler, läuft am Ball-Sound vorbei
// direkt zum Ausgang und wird leiser, solange die Bälle rollen.
const Music = {
  buf: null, loading: null, cur: null, out: null, duckG: null, tok: 0,
  available() { return typeof MUSIC !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext); },
  load() {
    if (this.buf) return Promise.resolve(this.buf);
    if (this.loading) return this.loading;
    const c = AudioEng.ensure();
    if (!c || !this.available()) return Promise.resolve(null);
    this.loading = new Promise((res, rej) => {
      const bin = atob(MUSIC.mp3.slice(MUSIC.mp3.indexOf(',') + 1)), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const p = c.decodeAudioData(u.buffer, res, rej);
      if (p && p.then) p.then(res, rej);
    }).then((buf) => {
      // Schleifennaht glätten: die letzten 20 ms vor dem Ende gehen in das über, was vor dem Anfang steht
      const sr = buf.sampleRate, ls = Math.round(MUSIC.start * sr), le = Math.round((MUSIC.start + MUSIC.len) * sr), n = Math.round(0.02 * sr);
      if (le <= buf.length && ls >= n) {
        for (let ch = 0; ch < buf.numberOfChannels; ch++) {
          const d = buf.getChannelData(ch);
          for (let i = 0; i < n; i++) { const w = (i + 1) / n; d[le - n + i] = d[le - n + i] * (1 - w) + d[ls - n + i] * w; }
        }
      }
      this.buf = buf;
      return buf;
    }).catch(() => { this.loading = null; return null; });
    return this.loading;
  },
  nodes() {
    if (this.out) return;
    const c = AudioEng.ctx;
    this.out = c.createGain(); this.duckG = c.createGain();
    this.out.gain.value = this.level();
    this.duckG.connect(this.out); this.out.connect(c.destination);
  },
  level() { return settings.music.on ? settings.music.volume * 0.8 : 0; },
  playing() { return !!this.cur; },
  // von vorne starten (eine laufende Musik wird kurz ausgeblendet)
  async play() {
    if (!settings.music.on || !this.available()) return false;
    const tok = ++this.tok;
    const buf = await this.load();
    const c = AudioEng.ctx;
    if (!buf || !c || tok !== this.tok || !settings.music.on) return false;
    this.nodes();
    this.fadeOut(0.3);
    const s = c.createBufferSource(), f = c.createGain(), t = c.currentTime + 0.03;
    s.buffer = buf; s.loop = true; s.loopStart = MUSIC.start; s.loopEnd = MUSIC.start + MUSIC.len;
    f.gain.setValueAtTime(0, t); f.gain.linearRampToValueAtTime(1, t + 0.5);
    s.connect(f); f.connect(this.duckG);
    s.start(t, MUSIC.start);
    this.cur = { s, f };
    this.apply();
    return true;
  },
  fadeOut(sec) {
    const cur = this.cur; if (!cur) return;
    this.cur = null;
    const t = AudioEng.ctx.currentTime, g = cur.f.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + sec);
    try { cur.s.stop(t + sec + 0.05); } catch (e) { /* schon aus */ }
  },
  stop(sec) { this.tok++; this.fadeOut(sec == null ? 0.8 : sec); },
  apply() {
    if (!this.out) return;
    const t = AudioEng.ctx.currentTime;
    this.out.gain.setTargetAtTime(this.level(), t, 0.06);
    if (!settings.music.on && this.cur) this.stop(0.5);
  },
  // während die Bälle rollen leiser (Ball-Sound bleibt vorne), danach langsam wieder hoch
  duck(sec) {
    if (!this.duckG) return;
    const t = AudioEng.ctx.currentTime, g = this.duckG.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.setTargetAtTime(0.25, t, 0.12);
    g.setTargetAtTime(1, t + Math.max(0.5, sec), 0.6);
  },
  // Taste B / ♪-Knopf
  toggle() {
    settings.music.on = !settings.music.on;
    save(); syncControls();
    if (settings.music.on) { AudioEng.unlock(); this.apply(); if (Live.active) this.play(); } else this.apply();
    toast(settings.music.on ? 'Musik an ♪' : 'Musik aus');
  },
};

// ---------- kleine Animationen ----------------------------------------------
const Tweens = {
  list: [],
  add(dur, fn, ease) {
    return new Promise((resolve) => { this.list.push({ t0: nowMs(), dur: Math.max(1, dur), fn, ease: ease || lin, resolve }); Stage.wake(); });
  },
  update(t) {
    if (!this.list.length) return;
    const keep = [];
    for (const tw of this.list) {
      const p = clamp((t - tw.t0) / tw.dur, 0, 1);
      tw.fn(tw.ease(p));
      if (p >= 1) tw.resolve(true); else keep.push(tw);
    }
    this.list = keep;
  },
  clear() { for (const tw of this.list) tw.resolve(false); this.list = []; },
};

// ---------- Bälle ------------------------------------------------------------
const Scene = {
  balls: null,
  reset() { this.balls = null; Stage.wake(); },
  drop(prep) {
    let t0 = nowMs() + 40;
    if (prep.buf && settings.sound.on && AudioEng.ready()) {
      AudioEng.play(prep.buf, AudioEng.ctx.currentTime + 0.05, 1, settings.look.mirror);
      t0 = nowMs() + 50 + AudioEng.latency() * 1000;
    }
    this.balls = { kind: 'sim', sim: prep.sim, t0 };
    Music.duck(prep.sim.tEnd + 0.2);
    Stage.keepAlive(t0 + (prep.sim.tEnd + 0.4) * 1000);
    return t0;
  },
  lift(t, dur) {
    const cur = this.ballStates(t);
    if (!cur.length) { this.balls = null; return; }
    this.balls = { kind: 'lift', from: cur.map((s) => Object.assign({}, s)), t0: t, dur };
    Stage.keepAlive(t + dur + 200);
  },
  ballStates(t) {
    const B = this.balls;
    if (!B) return [];
    const out = [];
    if (B.kind === 'sim') {
      const ts = (t - B.t0) / 1000;
      if (ts < 0) return out;
      for (let k = 0; k < 2; k++) {
        const s = simState(B.sim, ts, k, { k });
        s.alpha = clamp(ts / 0.06, 0, 1);
        s.trail = [];
        if (ts < B.sim.tEnd) for (let j = 1; j <= 4; j++) s.trail.push(simState(B.sim, ts - j * 0.0021, k, {}));
        out.push(s);
      }
    } else if (B.kind === 'lift') {
      for (const f of B.from) {
        const p = clamp((t - B.t0 - f.k * 70) / B.dur, 0, 1), e = easeIn(p);
        out.push({ k: f.k, x: f.x + (f.x - BAS.cx) * 0.15 * e, y: f.y - 16 * e, z: f.z + 40 * e,
          qw: f.qw, qx: f.qx, qy: f.qy, qz: f.qz, alpha: 1 - smooth(0.55, 1, p), trail: [] });
      }
      if (t > B.t0 + B.dur + 200) this.balls = null;
    }
    return out;
  },
};

// ---------- Bühne: 3D-Waschbecken --------------------------------------------
const QUALITY = ['high', 'medium', 'low'];
const MAX_PX = { high: 3.8e6, medium: 2.6e6, low: 1.5e6 };
const Stage = {
  canvas: null, sink: null, host: null, need: true, aliveUntil: 0, ok: false,
  level: 0, perf: [], skip: 30, lastT: 0, basinKey: '',
  init() {
    if (!window.Sink3D) throw new Error('3D-Teil fehlt');
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'gl';
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); toast('Grafik wurde zurückgesetzt – bitte Seite neu laden.'); });
    this.sink = Sink3D.create(this.canvas, { BAS, DR, BALL_R, surfaceAt, Z: () => ({ Z_RING, Z_SEAT, Z_REST }) },
      { env: typeof ENV_HDR !== 'undefined' ? ENV_HDR : null, keep: /[?&]review=/.test(location.search) });
    Ink.setArea(BAS);
    this.sink.setInk(Ink.canvas, Ink.area);
    this.sink.rebuild();
    this.setColors();
    this.level = settings.look.quality === 'auto' ? 0 : QUALITY.indexOf(settings.look.quality);
    this.sink.setQuality(QUALITY[this.level]);
    this.applyMirror();
    this.ok = true;
  },
  setColors() { if (this.sink) { this.sink.setColors([colorOf(0), colorOf(1)]); this.wake(); } },
  // spiegelverkehrt: nur das Bild wird gespiegelt (für die Frontkamera)
  applyMirror() { if (this.canvas) this.canvas.classList.toggle('mirror', !!settings.look.mirror); },
  mount(host) { this.host = host; host.appendChild(this.canvas); this.fit(); },
  // Beckenform an das Seitenverhältnis anpassen (nur wenn gerade keine Runde läuft)
  shapeFor(aspect, force) {
    const [a, b] = basinFor(aspect), key = a.toFixed(1) + 'x' + b.toFixed(1);
    if (key === this.basinKey) return false;
    if (!force && Show.busy()) return false;
    this.basinKey = key;
    setBasin(a, b);
    Ink.setArea(BAS);
    this.sink.setInk(Ink.canvas, Ink.area);
    this.sink.rebuild();
    Show.relayout();
    return true;
  },
  fit(force) {
    if (!this.host || !this.ok) return;
    const r = this.host.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    this.shapeFor(r.width / r.height, force);
    const q = QUALITY[this.level], dprMax = Math.min(window.devicePixelRatio || 1, 2);
    const dpr = Math.min(dprMax, Math.sqrt(MAX_PX[q] / (r.width * r.height)));
    this.sink.resize(r.width, r.height, Math.max(0.5, dpr));
    this.skip = 12;
    this.wake();
  },
  setLevel(l) {
    this.level = clamp(l, 0, QUALITY.length - 1);
    this.sink.setQuality(QUALITY[this.level]);
    this.fit();
  },
  wake() { this.need = true; },
  keepAlive(until) { this.aliveUntil = Math.max(this.aliveUntil, until); },
  renderAt(t) {
    Tweens.update(t);
    this.sink.setBalls(Scene.ballStates(t));
    if (Ink.pending()) this.sink.inkChanged(Ink.render());
    this.sink.render();
  },
  frame(t) {
    const moving = t < this.aliveUntil || Tweens.list.length > 0;
    if (!this.ok || !(moving || this.need)) { this.lastT = 0; return false; }
    this.need = false;
    this.renderAt(t);
    // automatische Qualität: wird es beim Rollen der Bälle ruckelig, wird die Bildberechnung
    // leichter (nur dann messen – nie während der Zwischen-Animationen umschalten)
    const rolling = Scene.balls && Scene.balls.kind === 'sim' && t >= Scene.balls.t0;
    if (rolling && settings.look.quality === 'auto' && this.lastT) {
      if (this.skip > 0) this.skip--;
      else {
        this.perf.push(t - this.lastT);
        if (this.perf.length >= 30) {
          const s = this.perf.slice().sort((x, y) => x - y), med = s[s.length >> 1];
          this.perf = [];
          if (med > 21 && this.level < QUALITY.length - 1) this.setLevel(this.level + 1);
        }
      }
    }
    this.lastT = rolling ? t : 0;
    return moving;
  },
};
// Bild-Schleife: erst zeichnen, dann in der übrigen Zeit des Bildes ein Häppchen
// Hintergrund-Arbeit (nächste Runden vorbereiten), damit nichts ruckelt
let frameDt = 16.7, lastLoop = 0;
function loop(t) {
  let moving = false;
  try { moving = Stage.frame(t); } catch (e) { console.error(e); }
  if (lastLoop) frameDt = frameDt * 0.9 + clamp(t - lastLoop, 4, 50) * 0.1;
  lastLoop = t;
  try { Work.frame(moving ? clamp(frameDt * 0.25, 1.5, 4) : 10); } catch (e) { console.error(e); }
  requestAnimationFrame(loop);
}

// ---------- Tinte für eine Runde (Positionen in cm, passend zur Beckenform) --
function inkSpot(x, y) { return Ink.px(BAS.cx + x, BAS.cy + y); }
function textItem(text, x, y, maxW, maxH, maxSize, rot, color, reveal) {
  const [cx, cy] = inkSpot(x, y);
  return { kind: 'text', text, cx, cy, maxW: Ink.cm(maxW), maxH: Ink.cm(maxH), maxSize: Ink.cm(maxSize), rot, color, alpha: 1, reveal };
}
function inkRound(i, reveal) {
  const r = settings.rounds[i] || { name: '', left: '', right: '' }, a = BAS.a, b = BAS.b;
  Ink.set('L', textItem(r.left || '?', -0.5 * a, 0.03 * b, 0.6 * a, 0.42 * b, 7.4, -0.05, colorOf(0).ink, reveal));
  Ink.set('R', textItem(r.right || '?', 0.5 * a, 0.03 * b, 0.6 * a, 0.42 * b, 7.4, 0.045, colorOf(1).ink, reveal));
  if (settings.look.roundName) Ink.set('label', textItem(r.name || `Runde ${i + 1}`, 0, -0.66 * b, 0.7 * a, 0.17 * b, 4.4, -0.025, '#2b2f36', reveal));
  else Ink.del('label');
}
function slotX(i, n) { const span = 1.1 * BAS.a; return n <= 1 ? 0 : -span / 2 + span * i / (n - 1); }
function slotW(n) { return n <= 1 ? 0.5 * BAS.a : Math.min(0.42 * BAS.a, 1.1 * BAS.a / (n - 1) * 0.92); }
function inkSlots(results) {
  for (let i = 0; i < MAX_ROUNDS; i++) { Ink.del('ul' + i); Ink.del('res' + i); }
  if (!settings.look.results) return;
  const n = settings.rounds.length, w = slotW(n), y = 0.66 * BAS.b;
  for (let i = 0; i < n; i++) {
    const [cx, cy] = inkSpot(slotX(i, n), y - 0.075 * BAS.b);
    Ink.set('ul' + i, { kind: 'line', cx, cy, w: Ink.cm(w * 0.84), color: '#9aa0a8', alpha: 0.65, width: Ink.cm(0.2), progress: 1, seed: i + 1, rot: -0.012 });
    if (results && results[i] != null) setResultInk(i, results[i], 1);
  }
}
function setResultInk(i, side, reveal) {
  const n = settings.rounds.length, r = settings.rounds[i];
  return Ink.set('res' + i, textItem((side ? r.right : r.left) || '?', slotX(i, n), 0.66 * BAS.b, slotW(n) * 0.94, 0.13 * BAS.b, 3.6,
    ((i * 37) % 7 - 3) * 0.012, colorOf(side).ink, reveal));
}
function writeDur(text) { return clamp(0.22 + 0.055 * String(text).length, 0.4, 1.2); }

async function prepRound(i) {
  const r = settings.rounds[i];
  const winner = r.win === 'left' ? 0 : r.win === 'right' ? 1 : Math.random() < 0.5 ? 0 : 1;
  let sim = null;
  for (let a = 0; a < 4 && !sim; a++) {
    sim = await runTask(findSim({ seed: (Math.random() * 4294967295) >>> 0, target: r.dur, drama: settings.flow.nearMiss, winner }));
  }
  let buf = null;
  if (settings.sound.on && AudioEng.ensure()) {
    const a = await runTask(synthSim(sim, SND.rate));
    buf = AudioEng.stereo(a.L, a.R, a.sr);
  }
  return { sim, buf };
}

// ---------- Ablauf -----------------------------------------------------------
const Show = {
  tok: 0, state: 'idle', results: [], waitRes: null, previewRound: 0, cur: 0, pre: null,
  busy() { return this.state === 'running' || this.state === 'test'; },
  cancel() {
    this.tok++;
    Tweens.clear();
    AudioEng.stopAll();
    if (this.waitRes) { const r = this.waitRes; this.waitRes = null; r(false); }
    Live.tapHint(false);
  },
  wait(ms, tok) { return sleep(ms).then(() => tok === this.tok); },
  until(t, tok) { return this.wait(Math.max(0, t - nowMs()), tok); },
  async tween(dur, fn, ease, tok) { await Tweens.add(dur, fn, ease); return tok === this.tok; },
  waitTap(tok) {
    Live.tapHint(true);
    return new Promise((res) => { this.waitRes = () => { Live.tapHint(false); res(tok === this.tok); }; });
  },
  tap() { if (this.waitRes) { const r = this.waitRes; this.waitRes = null; r(); return true; } return false; },
  // Schrift neu setzen (z. B. wenn sich die Beckenform geändert hat)
  relayout() {
    if (this.busy()) return;
    Ink.clear();
    inkRound(clamp(this.cur, 0, settings.rounds.length - 1), 1);
    inkSlots(this.results);
    if (this.state === 'done' && this.results[this.cur] != null) this.circleNow(this.results[this.cur]);
  },
  idle(i) {
    this.cancel();
    this.state = 'idle';
    this.previewRound = i == null ? this.previewRound : i;
    this.cur = Math.min(this.previewRound, settings.rounds.length - 1);
    this.results = settings.rounds.map(() => null);
    Stage.fit(true);
    Scene.reset(); Ink.clear();
    inkRound(this.cur, 1);
    inkSlots(this.results);
    Stage.wake();
  },
  // erste Runde schon vorbereiten, damit es nach „Start“ sofort losgeht
  sig() { return JSON.stringify([settings.rounds[0], settings.flow, settings.sound.on, BAS.a, BAS.b]); },
  preload() {
    const sig = this.sig();
    if (!this.pre || this.pre.sig !== sig) { const p = prepRound(0); p.catch(() => {}); this.pre = { sig, p }; }
  },
  takePre() {
    const pre = this.pre; this.pre = null;
    return pre && pre.sig === this.sig() ? pre.p : prepRound(0);
  },
  circleItem(side) {
    const it = Ink.get(side ? 'R' : 'L');
    Ink.layout(it);
    const w = Math.max(...it.lines.map((l) => l.w)), h = it.lines.length * it.lh;
    return Ink.set('circle', { kind: 'circle', cx: it.cx, cy: it.cy, rx: w / 2 + Ink.cm(1.4), ry: h / 2 + Ink.cm(1.05), rot: it.rot, color: it.color, alpha: 0.95, progress: 0, width: Ink.cm(0.42), seed: (Math.random() * 1e9) | 0, a0: -2.4 + Math.random() * 0.5 });
  },
  circleNow(side) { this.circleItem(side).progress = 1; },
  async circle(side, tok) {
    const c = this.circleItem(side);
    return this.tween(520, (p) => { c.progress = p; Ink.touch(c); }, easeInOut, tok);
  },
  async writeResult(i, side, tok) {
    if (!settings.look.results) return true;
    const it = setResultInk(i, side, 0), d = writeDur(it.text);
    return this.tween(d * 1000, (p) => { it.reveal = p; Ink.touch(it); }, lin, tok);
  },
  async changeRound(i, tok) {
    const mode = settings.flow.change;
    this.cur = i;
    if (mode === 'cut') { Scene.balls = null; Ink.del('circle'); inkRound(i, 1); Stage.wake(); return true; }
    const fast = mode === 'fast';
    Scene.lift(nowMs(), fast ? 420 : 620);
    Sfx.pickup();
    if (!(await this.wait(fast ? 300 : 560, tok))) return false;
    const wdur = fast ? 520 : 1150;
    const keys = ['L', 'R', 'label', 'circle'];
    if (!(await this.tween(wdur, (p) => {
      for (const k of keys) {
        const it = Ink.get(k);
        if (!it) continue;
        if (it.kind === 'circle') {                 // Kreis blasst in Stufen aus (weniger neu zu malen)
          const v = Math.round(0.95 * (1 - p) * 16) / 16;
          if (v !== it.alpha) { it.alpha = v; Ink.touch(it); }
        } else { it.wipe = p; it.smudge = 1; Ink.touch(it); }
      }
    }, easeInOut, tok))) return false;
    // verschmierte Reste verblassen langsam
    const ghosts = [];
    for (const k of ['L', 'R', 'label']) { const it = Ink.get(k); if (it) { Ink.del(k); ghosts.push(Ink.set('g' + k, Object.assign({}, it, { wipe: 1, smudge: 1 }))); } }
    Ink.del('circle');
    Tweens.add(1400, (p) => {
      // in feinen Stufen (nicht jedes Bild) und versetzt, damit nie alles gleichzeitig neu gemalt wird
      ghosts.forEach((g, j) => { const v = clamp(Math.round((1 - p) * 12 + j / 3) / 12, 0, 1); if (v !== g.smudge) { g.smudge = v; Ink.touch(g); } });
    }).then(() => { for (const g of ghosts) Ink.del(g.key); });
    inkRound(i, 0);
    for (const k of ['L', 'R', 'label']) {
      const it = Ink.get(k);
      if (!it) continue;
      const d = writeDur(it.text) * (fast ? 0.75 : 1.1);
      if (!(await this.tween(d * 1000, (p) => { it.reveal = p; Ink.touch(it); }, lin, tok))) return false;
      if (!(await this.wait(fast ? 70 : 180, tok))) return false;
    }
    return true;
  },
  async playRound(prep, tok) {
    const t0 = Scene.drop(prep);
    if (!(await this.until(t0 + (prep.sim.tWin + 0.32) * 1000, tok))) return false;
    return this.circle(prep.sim.winner, tok);
  },

  async run() {
    this.cancel();
    Stage.fit(true);
    const tok = this.tok;
    const R = settings.rounds;
    this.results = R.map(() => null);
    this.cur = 0;
    Scene.reset(); Ink.clear(); inkRound(0, 1); inkSlots(this.results);
    this.state = 'running';
    Live.onRun();
    const preps = [];
    let chain = this.takePre();
    preps.push(chain);
    for (let i = 1; i < R.length; i++) { const k = i; chain = chain.then(() => prepRound(k)); preps.push(chain); }
    chain.catch((e) => console.error(e));
    if (settings.flow.drop === 'tap') { if (!(await this.waitTap(tok))) return; }
    else if (!(await this.wait(500, tok))) return;
    for (let i = 0; i < R.length; i++) {
      if (i > 0 && !(await this.changeRound(i, tok))) return;
      let prep;
      try { prep = await preps[i]; } catch (e) { console.error(e); toast('Fehler bei der Berechnung – bitte nochmal starten.'); return; }
      if (tok !== this.tok) return;
      if (i > 0) {
        if (settings.flow.drop === 'tap') { if (!(await this.waitTap(tok))) return; }
        else if (!(await this.wait(420, tok))) return;
      }
      if (!(await this.playRound(prep, tok))) return;
      this.results[i] = prep.sim.winner;
      if (!(await this.writeResult(i, prep.sim.winner, tok))) return;
      if (!(await this.wait(650, tok))) return;
    }
    this.state = 'done';
    Live.onDone();
  },

  async testDrop(i) {
    this.cancel();
    const tok = this.tok;
    this.previewRound = i; this.cur = i;
    this.results = settings.rounds.map(() => null);
    Stage.fit(true);
    Scene.reset(); Ink.clear(); inkRound(i, 1); inkSlots(this.results);
    this.state = 'test';
    $('#pvDrop').disabled = true;
    try {
      const prep = await prepRound(i);
      if (tok !== this.tok) return;
      if (!(await this.playRound(prep, tok))) return;
      this.results[i] = prep.sim.winner;
      await this.writeResult(i, prep.sim.winner, tok);
    } finally {
      if (tok === this.tok) this.state = 'idle';
      $('#pvDrop').disabled = false;
    }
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
// Seitenverhältnis, das im Vorführ-Modus benutzt wird (für die Vorschau)
function liveAspect() {
  if (DEVICE === 'mac' && settings.look.fullscreen && canFS() && screen.width && screen.height) return screen.width / screen.height;
  return window.innerWidth / Math.max(1, window.innerHeight);
}

const Live = {
  active: false, cursorT: 0, el: null,
  enter() {
    this.el = $('#live');
    this.active = true;
    Show.cancel();
    if (settings.look.fullscreen) requestFS();
    $('#setup').hidden = true; this.el.hidden = false;
    Stage.mount($('#stageWrap'));
    WakeLock.on();
    this.el.classList.remove('ui-hidden');
    $('#vStart').textContent = '▶ Start';
    Show.idle(0);
    Show.preload();
    Music.stop(0.4);                               // Probehören aus den Einstellungen beenden
    if (settings.music.on) Music.load();           // schon entpacken, damit sie mit „Start“ sofort da ist
    setTimeout(() => { if (this.active && !Show.busy()) { Stage.fit(true); Show.relayout(); Show.preload(); } }, 800);
  },
  exit() {
    Show.cancel();
    Music.stop(0.8);
    this.active = false;
    this.el.hidden = true; $('#setup').hidden = false;
    Stage.mount($('#pvFrame'));
    exitFS(); WakeLock.off();
    setTimeout(fitPreview, 60);
    syncMusicTest();
    Show.idle(Show.previewRound);
  },
  start() { AudioEng.unlock(); Music.play(); Show.run(); },
  onRun() {
    if (!this.active) return;
    if (settings.look.autoHide) this.el.classList.add('ui-hidden');
  },
  onDone() {
    if (!this.active) return;
    $('#vStart').textContent = '↻ Nochmal';
    this.el.classList.remove('ui-hidden');
    Show.preload();
  },
  showUI() { if (this.el) this.el.classList.remove('ui-hidden'); },
  tapHint(on) {
    const h = $('#tapHint');
    if (h) h.hidden = !on || !this.active;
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
    el.addEventListener('click', () => { b.fn && b.fn(); if (b.close) closeModal(); });
    box.appendChild(el);
  }
  $('#modal').hidden = false;
}
function closeModal() { $('#modal').hidden = true; }
function confirmBox(title, text, okLabel) {
  return new Promise((res) => openModal(title, text, [
    { label: okLabel, danger: true, fn: () => res(true), close: true },
    { label: 'Abbrechen', fn: () => res(false), close: true },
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
  const asp = liveAspect(), wide = window.innerWidth >= 820;
  const availW = side.clientWidth || window.innerWidth - 32;
  const availH = Math.max(220, (wide ? window.innerHeight - 150 : window.innerHeight * 0.58));
  const w = Math.min(availW, availH * asp), h = w / asp;
  pv.style.width = Math.round(w) + 'px'; pv.style.height = Math.round(h) + 'px';
  Stage.fit();
}

let pvT = 0;
function refreshPreview(delay) {
  clearTimeout(pvT);
  pvT = setTimeout(() => { if (!Live.active && Show.state !== 'test') Show.idle(Math.min(Show.previewRound, settings.rounds.length - 1)); }, delay || 0);
}

function renderRounds() {
  const L = colorOf(0).ball, R = colorOf(1).ball, n = settings.rounds.length;
  $('#roundList').innerHTML = settings.rounds.map((r, i) => `
    <div class="round" data-i="${i}">
      <div class="round-head">
        <span class="badge">${i + 1}</span>
        <input type="text" data-f="name" maxlength="24" value="${esc(r.name)}" aria-label="Name der Runde ${i + 1}" placeholder="z. B. Fach">
        <button type="button" class="icon-btn danger" data-act="del" aria-label="Runde ${i + 1} löschen" ${n <= 1 ? 'disabled' : ''}>✕</button>
      </div>
      <div class="opt-row">
        <label class="opt"><span class="lbl"><span class="dot" style="--c:${L}"></span>Links · harmlos</span>
          <input type="text" data-f="left" maxlength="40" value="${esc(r.left)}" placeholder="z. B. Englisch"></label>
        <label class="opt"><span class="lbl"><span class="dot" style="--c:${R}"></span>Rechts · heftig</span>
          <input type="text" data-f="right" maxlength="40" value="${esc(r.right)}" placeholder="z. B. Mathe"></label>
      </div>
      <div class="seg small" data-f="win">
        <button type="button" data-v="random" class="${r.win === 'random' ? 'on' : ''}">🎲 Zufall</button>
        <button type="button" data-v="left" class="${r.win === 'left' ? 'on' : ''}">Links gewinnt</button>
        <button type="button" data-v="right" class="${r.win === 'right' ? 'on' : ''}">Rechts gewinnt</button>
      </div>
      <label class="dur-row"><span>⏱ Bälle rollen <output>${fmtDur(r.dur)}</output></span>
        <input type="range" data-f="dur" min="${DUR_MIN}" max="${DUR_MAX}" step="0.5" value="${r.dur}" aria-label="Dauer der Runde ${i + 1} in Sekunden"></label>
    </div>`).join('');
  $('#addRound').hidden = n >= MAX_ROUNDS;
  renderPvRounds();
}
function fmtDur(v) { return 'ca. ' + String(v).replace('.', ',') + ' s'; }
function renderPvRounds() {
  const n = settings.rounds.length;
  if (Show.previewRound >= n) Show.previewRound = n - 1;
  $('#pvRound').innerHTML = settings.rounds.map((r, i) => `<button type="button" data-v="${i}" class="${i === Show.previewRound ? 'on' : ''}">Runde ${i + 1}</button>`).join('');
}
function renderSwatches() {
  for (const box of $$('.swatches')) {
    const side = box.dataset.color, other = side === 'left' ? 'right' : 'left';
    box.innerHTML = COLORS.map((c) => `<button type="button" class="swatch${settings.colors[side] === c.id ? ' on' : ''}${settings.colors[other] === c.id ? ' taken' : ''}" data-c="${c.id}" style="background:${c.ball}" aria-label="${c.name}" title="${c.name}"></button>`).join('');
  }
}
function syncControls() {
  for (const el of $$('[data-setting]')) {
    const v = getPath(settings, el.dataset.setting);
    if (el.classList.contains('seg')) $$('button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
    else if (el.type === 'checkbox') el.checked = !!v;
    else if (el.type === 'range') el.value = v;
    else if (document.activeElement !== el) el.value = v == null ? '' : v;
  }
  $('#volOut').textContent = Math.round(settings.sound.volume * 100) + ' %';
  $('#musVolOut').textContent = Math.round(settings.music.volume * 100) + ' %';
  const vm = $('#vMusic');
  if (vm) { vm.classList.toggle('off', !settings.music.on); vm.setAttribute('aria-pressed', settings.music.on ? 'true' : 'false'); }
  syncMusicTest();
}
function syncMusicTest() {
  const b = $('#musTest');
  if (b) b.textContent = Music.playing() && !Live.active ? '■ Stopp' : '♪ Probehören';
}
function afterChange(path) {
  save(); syncControls();
  if (path.startsWith('sound')) AudioEng.apply();
  if (path.startsWith('music')) { Music.apply(); setTimeout(syncMusicTest, 600); }
  if (path === 'look.quality') Stage.setLevel(settings.look.quality === 'auto' ? 0 : QUALITY.indexOf(settings.look.quality));
  if (path === 'look.fullscreen') fitPreview();
  if (path === 'look.mirror') Stage.applyMirror();
  if (path === 'look.results' || path === 'look.roundName') refreshPreview(0);
}
function bindUI() {
  for (const el of $$('[data-setting]')) {
    const path = el.dataset.setting;
    if (el.classList.contains('seg')) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        setPath(settings, path, b.dataset.v); afterChange(path);
      });
    } else if (el.type === 'checkbox') el.addEventListener('change', () => { setPath(settings, path, el.checked); afterChange(path); });
    else if (el.type === 'range') el.addEventListener('input', () => { setPath(settings, path, Number(el.value)); afterChange(path); });
    else el.addEventListener('input', () => { setPath(settings, path, el.value); afterChange(path); });
  }
  const list = $('#roundList');
  list.addEventListener('input', (e) => {
    const f = e.target.dataset.f, card = e.target.closest('.round');
    if (!f || !card) return;
    const i = Number(card.dataset.i);
    if (f === 'dur') {                               // nur die Dauer: Schrift bleibt gleich
      settings.rounds[i].dur = durOf(e.target.value, 5);
      const o = e.target.parentElement.querySelector('output'); if (o) o.textContent = fmtDur(settings.rounds[i].dur);
      save();
      return;
    }
    settings.rounds[i][f] = e.target.value;
    save();
    Show.previewRound = i; renderPvRounds();
    refreshPreview(160);
  });
  list.addEventListener('click', async (e) => {
    const card = e.target.closest('.round'); if (!card) return;
    const i = Number(card.dataset.i);
    const del = e.target.closest('[data-act="del"]');
    if (del) {
      if (settings.rounds.length <= 1) return;
      const ok = await confirmBox('Runde löschen?', `Runde ${i + 1} („${settings.rounds[i].name}“) wird entfernt.`, 'Löschen');
      if (!ok) return;
      settings.rounds.splice(i, 1); save(); renderRounds(); refreshPreview(0); return;
    }
    const b = e.target.closest('.seg[data-f="win"] button');
    if (b) {
      settings.rounds[i].win = b.dataset.v; save();
      $$('button', b.parentElement).forEach((x) => x.classList.toggle('on', x === b));
    }
  });
  $('#addRound').addEventListener('click', () => {
    if (settings.rounds.length >= MAX_ROUNDS) return;
    const last = settings.rounds[settings.rounds.length - 1];
    settings.rounds.push({ name: `Runde ${settings.rounds.length + 1}`, left: '', right: '', win: 'random', dur: last ? last.dur : 5 });
    save(); Show.previewRound = settings.rounds.length - 1; renderRounds(); refreshPreview(0);
    const inp = $$('.round')[settings.rounds.length - 1].querySelector('[data-f="name"]'); if (inp) inp.focus();
  });
  for (const b of $$('[data-alldur]')) {
    b.addEventListener('click', () => {
      const d = durOf(b.dataset.alldur, 5);
      for (const r of settings.rounds) r.dur = d;
      save(); renderRounds();
      toast(`Alle Runden: Bälle rollen ${fmtDur(d)}`);
    });
  }
  for (const b of $$('[data-quick]')) {
    b.addEventListener('click', () => {
      for (const r of settings.rounds) r.win = b.dataset.quick;
      save(); renderRounds();
      toast(b.dataset.quick === 'right' ? 'Worst Case: rechts gewinnt jede Runde 💀' : b.dataset.quick === 'left' ? 'Best Case: links gewinnt jede Runde 😎' : 'Alle Runden: Zufall 🎲');
    });
  }
  for (const box of $$('.swatches')) {
    box.addEventListener('click', (e) => {
      const b = e.target.closest('.swatch'); if (!b) return;
      const side = box.dataset.color, other = side === 'left' ? 'right' : 'left';
      if (settings.colors[other] === b.dataset.c) settings.colors[other] = settings.colors[side];
      settings.colors[side] = b.dataset.c;
      save(); renderSwatches(); renderRounds(); Stage.setColors(); refreshPreview(0);
    });
  }
  $('#pvRound').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    Show.previewRound = Number(b.dataset.v); renderPvRounds(); Show.idle(Show.previewRound);
  });
  $('#pvDrop').addEventListener('click', () => { AudioEng.unlock(); Show.testDrop(Math.min(Show.previewRound, settings.rounds.length - 1)); });
  $('#goLive').addEventListener('click', () => Live.enter());
  $('#resetAll').addEventListener('click', async () => {
    const ok = await confirmBox('Alles zurücksetzen?', 'Runden, Farben und alle Einstellungen gehen zurück auf den Anfang.', 'Zurücksetzen');
    if (!ok) return;
    settings = defaults(); Store.set(settings);
    renderRounds(); renderSwatches(); syncControls(); Stage.setColors(); Stage.applyMirror(); AudioEng.apply(); Music.apply();
    Stage.setLevel(0); fitPreview(); Show.idle(0);
    toast('Zurückgesetzt');
  });
  $('#sndTest').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    AudioEng.unlock();
    if (!settings.sound.on) { toast('Sound ist ausgeschaltet'); return; }
    b.disabled = true;
    try {
      const sim = await runTask(findSim({ seed: (Math.random() * 1e9) >>> 0, length: 'short', drama: false, winner: 0 }));
      const a = await runTask(synthSim(sim, SND.rate));
      AudioEng.play(AudioEng.stereo(a.L, a.R, a.sr), AudioEng.ctx.currentTime + 0.03, 1);
    } finally { b.disabled = false; }
  });
  $('#musTest').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    AudioEng.unlock();
    if (Music.playing()) { Music.stop(0.5); syncMusicTest(); return; }
    if (!settings.music.on) { toast('Musik ist ausgeschaltet'); return; }
    b.disabled = true;
    try { if (!(await Music.play())) toast('Musik konnte nicht geladen werden'); } finally { b.disabled = false; syncMusicTest(); }
  });
  // Vorführ-Modus
  $('#gear').addEventListener('click', () => Live.exit());
  $('#vMusic').addEventListener('click', () => Music.toggle());
  $('#vStart').addEventListener('click', () => Live.start());
  $('#vFull').addEventListener('click', () => { if (isFS()) exitFS(); else requestFS(); });
  const stage = $('#stageWrap');
  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    if (Show.tap()) return;
    Live.showUI();
  });
  $('#live').addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => { if (Live.active) e.preventDefault(); });
  let rzT = 0;
  const onResize = () => { clearTimeout(rzT); rzT = setTimeout(() => { if (Live.active) Stage.fit(); else fitPreview(); }, 80); };
  window.addEventListener('resize', onResize);
  document.addEventListener('fullscreenchange', onResize);
  document.addEventListener('webkitfullscreenchange', onResize);
  document.addEventListener('mousemove', () => {
    if (!Live.active) return;
    Live.el.classList.remove('hide-cursor');
    clearTimeout(Live.cursorT); Live.cursorT = setTimeout(() => Live.el.classList.add('hide-cursor'), 1600);
  });
  document.addEventListener('keydown', (e) => {
    if (!$('#modal').hidden) { if (e.key === 'Escape') closeModal(); return; }
    if (!Live.active) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'enter' || k === 'arrowright') {
      e.preventDefault();
      if (Show.tap()) return;
      if (Show.state === 'idle' || Show.state === 'done') Live.start();
    } else if (k === 'r') Live.start();
    else if (k === 'escape') { if (!isFS()) Live.exit(); }
    else if (k === 'm') { settings.sound.on = !settings.sound.on; AudioEng.apply(); save(); syncControls(); toast(settings.sound.on ? 'Ton an' : 'Ton aus'); }
    else if (k === 'b') Music.toggle();
    else if (k === 'f') { if (isFS()) exitFS(); else requestFS(); }
    else if (k === 'h') Live.el.classList.toggle('ui-hidden');
    else if (k === 's') { settings.look.mirror = !settings.look.mirror; Stage.applyMirror(); save(); syncControls(); toast(settings.look.mirror ? 'Spiegelverkehrt an' : 'Spiegelverkehrt aus'); }
  });
}

// ---------- Prüf-Modus für die Werkzeuge aus lemo-opuscar -------------------
// ?review=1&seed=5&round=0&len=normal&win=0  →  window.render(t), window.DUR, window.READY
async function reviewMode(q) {
  Live.active = true; Live.el = $('#live');
  $('#setup').hidden = true; Live.el.hidden = false; Live.el.classList.add('ui-hidden', 'review');
  Stage.mount($('#stageWrap'));
  if (QUALITY.includes(q.get('q'))) { settings.look.quality = q.get('q'); Stage.setLevel(QUALITY.indexOf(q.get('q'))); }
  const round = clamp(Number(q.get('round')) || 0, 0, settings.rounds.length - 1);
  Show.cur = round; Show.results = settings.rounds.map(() => null);
  Ink.clear(); inkRound(round, 1); inkSlots(Show.results);
  const len = q.get('len') || '5', lenOpt = LENGTHS[len] ? { length: len } : { target: Number(len) || 5 };
  const sim = await runTask(findSim(Object.assign({ seed: Number(q.get('seed')) || 1, drama: true, winner: q.get('win') === '1' ? 1 : 0 }, lenOpt)));
  let circle = null;
  window.DUR = sim.tEnd + 0.6;
  window.SIM = { tWin: sim.tWin, tEnd: sim.tEnd, winner: sim.winner, events: sim.rec.events.length, a: BAS.a, b: BAS.b };
  window.render = (t) => {
    Scene.balls = { kind: 'sim', sim, t0: 0 };
    const p = clamp((t - sim.tWin - 0.32) / 0.52, 0, 1);
    if (p > 0) { if (!circle) circle = Show.circleItem(sim.winner); circle.progress = easeInOut(p); Ink.touch(circle); }
    else if (circle) { Ink.del('circle'); circle = null; }
    Stage.renderAt(t * 1000);
  };
  await Stage.sink.ready;
  window.render(0);
  window.READY = true;
}

// ---------- Start ------------------------------------------------------------
async function boot() {
  try { await Promise.race([document.fonts.load(`100px ${INK_FONT}`), sleep(2500)]); } catch (e) { /* Ersatzschrift */ }
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  Ink.init();
  try { Stage.init(); } catch (e) {
    console.error(e);
    $('#boot p').textContent = 'Dieser Browser kann leider kein 3D (WebGL) anzeigen.';
    return;
  }
  Live.el = $('#live');
  const q = new URLSearchParams(location.search);
  if (q.has('review')) { await reviewMode(q); $('#boot').remove(); return; }
  Stage.mount($('#pvFrame'));
  renderRounds(); renderSwatches(); syncControls(); bindUI();
  fitPreview();
  Show.idle(0);
  await Promise.race([Stage.sink.ready, sleep(1500)]);
  try { if (!Stage.sink.selfTest()) { console.warn('Nachbearbeitung liefert kein Bild – einfache Darstellung'); settings.look.quality = 'low'; Stage.setLevel(2); syncControls(); } } catch (e) { console.warn(e); }
  Stage.wake();
  requestAnimationFrame(loop);
  Stage.sink.ready.then(() => { try { Stage.sink.warm(); } catch (e) { console.warn(e); } Stage.wake(); });
  const b = $('#boot'); b.classList.add('out'); setTimeout(() => b.remove(), 400);
}
boot();
