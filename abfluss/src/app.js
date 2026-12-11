// ============================================================================
//  app.js – Einstellungen, Ton-Wiedergabe, Szene, Ablauf, Bedienung, Aufnahme
// ============================================================================
const DEVICE = document.documentElement.dataset.device || 'ipad';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nowMs = () => performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const lin = (t) => t;

// ---------- Einstellungen ----------------------------------------------------
const COLORS = [
  { id: 'green', name: 'Grün', ball: '#3fd88f', ink: '#119a58' },
  { id: 'orange', name: 'Orange', ball: '#ff8a1f', ink: '#f06400' },
  { id: 'red', name: 'Rot', ball: '#f2453f', ink: '#d01f1a' },
  { id: 'pink', name: 'Pink', ball: '#ff72b6', ink: '#de2f86' },
  { id: 'blue', name: 'Blau', ball: '#3f9cff', ink: '#1565d6' },
  { id: 'purple', name: 'Lila', ball: '#9d6dff', ink: '#6c3be0' },
  { id: 'yellow', name: 'Gelb', ball: '#ffd53d', ink: '#c99600' },
  { id: 'white', name: 'Weiß', ball: '#f6f4ee', ink: '#3a3f47' },
];
const MAX_ROUNDS = 5;
const STORE_KEY = 'abfluss-generator-v1';

function defaults() {
  return {
    rounds: [
      { name: 'Fach', left: 'Englisch', right: 'Mathe', win: 'random' },
      { name: 'Menge', left: '10 Seiten', right: '50 Seiten', win: 'random' },
      { name: 'Lernzeit', left: '30 Minuten', right: '3 Stunden', win: 'random' },
    ],
    colors: { left: 'green', right: 'orange' },
    flow: { drop: 'auto', length: 'normal', change: 'fast', nearMiss: true },
    text: {
      hook: true, hookText: 'Der Abfluss entscheidet, was ich heute lerne, wie viel und wie lange.',
      chip: true, result: true, resultTitle: 'Meine Lernsession:', emojis: ['😎', '😅', '😬', '💀'],
      cta: true, ctaText: 'Welche Optionen soll ich morgen draufschreiben?',
    },
    look: { handheld: true, grain: true, safeFrame: false, autoHide: true, fullscreen: DEVICE === 'ipad' },
    sound: { on: true, volume: 0.9, room: true, marker: true, fx: true, ding: false },
  };
}
function str(v, d, max) { return typeof v === 'string' ? v.slice(0, max) : d; }
function normalize(raw) {
  const out = defaults();
  if (!raw || typeof raw !== 'object') return out;
  if (Array.isArray(raw.rounds) && raw.rounds.length) {
    out.rounds = raw.rounds.slice(0, MAX_ROUNDS).map((r, i) => ({
      name: str(r && r.name, `Runde ${i + 1}`, 24),
      left: str(r && r.left, '', 40),
      right: str(r && r.right, '', 40),
      win: r && ['random', 'left', 'right'].includes(r.win) ? r.win : 'random',
    }));
  }
  for (const sec of ['colors', 'flow', 'text', 'look', 'sound']) {
    const src = raw[sec];
    if (!src || typeof src !== 'object') continue;
    for (const k of Object.keys(out[sec])) {
      const dv = out[sec][k], v = src[k];
      if (Array.isArray(dv)) { if (Array.isArray(v)) out[sec][k] = dv.map((x, i) => (typeof v[i] === 'string' ? v[i].slice(0, 8) : x)); }
      else if (typeof dv === typeof v) out[sec][k] = typeof v === 'string' ? v.slice(0, 160) : v;
    }
  }
  const ids = COLORS.map((c) => c.id);
  if (!ids.includes(out.colors.left)) out.colors.left = 'green';
  if (!ids.includes(out.colors.right) || out.colors.right === out.colors.left) out.colors.right = out.colors.left === 'orange' ? 'green' : 'orange';
  if (!['auto', 'tap'].includes(out.flow.drop)) out.flow.drop = 'auto';
  if (!LENGTHS[out.flow.length]) out.flow.length = 'normal';
  if (!['cut', 'fast', 'real'].includes(out.flow.change)) out.flow.change = 'fast';
  out.sound.volume = clamp(Number(out.sound.volume) || 0, 0, 1);
  return out;
}
const Store = {
  get() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { return null; } },
  set(v) { try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (e) { /* privat-Modus */ } },
};
let settings = normalize(Store.get());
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
  ctx: null, bus: null, dry: null, wet: null, conv: null, master: null, comp: null, recDest: null,
  sources: new Set(), primed: false, silentEl: null,
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { this.ctx = new AC(); } catch (e2) { return null; } }
    const c = this.ctx;
    this.bus = c.createGain(); this.dry = c.createGain(); this.wet = c.createGain(); this.master = c.createGain();
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -5; this.comp.knee.value = 6; this.comp.ratio.value = 5;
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
    this.wet.gain.setTargetAtTime(settings.sound.room ? 0.3 : 0, t, 0.02);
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
  play(buf, when, gain) {
    if (!this.ctx || !buf) return null;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = buf; g.gain.value = gain == null ? 1 : gain;
    s.connect(g); g.connect(this.bus);
    s.start(Math.max(c.currentTime, when || c.currentTime));
    this.sources.add(s);
    s.onended = () => this.sources.delete(s);
    return s;
  },
  stopAll() { for (const s of this.sources) { try { s.stop(); } catch (e) { /* schon aus */ } } this.sources.clear(); },
  recordDest() {
    if (!this.ensure()) return null;
    if (!this.recDest && this.ctx.createMediaStreamDestination) { this.recDest = this.ctx.createMediaStreamDestination(); this.comp.connect(this.recDest); }
    return this.recDest;
  },
};
['pointerdown', 'touchend', 'keydown', 'click'].forEach((ev) => document.addEventListener(ev, () => AudioEng.unlock(), { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && AudioEng.silentEl) AudioEng.silentEl.pause();
});

const Sfx = {
  ok() { return settings.sound.on && AudioEng.ready(); },
  mono(arr, gain) { if (!this.ok()) return; AudioEng.play(AudioEng.mono(arr, SND.rate), AudioEng.ctx.currentTime + 0.015, gain); },
  marker(dur, cont) { if (settings.sound.marker) this.mono(synthMarker(dur, SND.rate, (Math.random() * 1e9) | 0, cont), 0.85); },
  wipe(dur) { if (settings.sound.marker) this.mono(synthWipe(dur, SND.rate, (Math.random() * 1e9) | 0), 0.9); },
  pickup() { this.mono(synthPickup(SND.rate, (Math.random() * 1e9) | 0), 1); },
  pop() { if (settings.sound.fx) this.mono(synthPop(SND.rate), 0.55); },
  ding() { this.mono(synthDing(SND.rate), 0.6); },
  stamp() { if (settings.sound.fx) this.mono(synthStamp(SND.rate), 0.9); },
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

// ---------- Szene: Bälle und Einblendungen ----------------------------------
const Scene = {
  balls: null, hook: null, chip: null, card: null, cta: null, stamp: null,
  reset() { this.balls = null; this.hook = this.chip = this.card = this.cta = this.stamp = null; },
  drop(prep) {
    let t0 = nowMs() + 40;
    if (prep.buf && settings.sound.on && AudioEng.ready()) {
      AudioEng.play(prep.buf, AudioEng.ctx.currentTime + 0.05, 1);
      t0 = nowMs() + 50 + AudioEng.latency() * 1000;
    }
    this.balls = { kind: 'sim', sim: prep.sim, t0 };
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
        s.alpha = clamp(ts / 0.07, 0, 1);
        s.trail = [];
        if (ts < B.sim.tEnd) for (let j = 1; j <= 6; j++) { const p = simState(B.sim, ts - j * 0.0028, k, {}); s.trail.push(p); }
        out.push(s);
      }
    } else if (B.kind === 'lift') {
      for (const f of B.from) {
        const p = clamp((t - B.t0 - f.k * 70) / B.dur, 0, 1), e = easeIn(p);
        out.push({ k: f.k, x: f.x + (f.x - BAS.cx) * 0.25 * e, y: f.y - 22 * e, z: f.z + (40 - f.z) * e,
          qw: f.qw, qx: f.qx, qy: f.qy, qz: f.qz, alpha: 1 - smooth(0.7, 1, p), trail: [] });
      }
      if (t > B.t0 + B.dur + 200) this.balls = null;
    }
    return out;
  },
  ov(o, t) {
    if (!o) return 0;
    const a = clamp((t - o.t0) / 220, 0, 1), b = o.t1 ? 1 - clamp((t - o.t1) / 260, 0, 1) : 1;
    return Math.min(a, b);
  },
  showHook(text) { this.hook = { text, t0: nowMs() }; Stage.wake(); },
  hideHook() { if (this.hook && !this.hook.t1) this.hook.t1 = nowMs(); Stage.keepAlive(nowMs() + 400); },
  showChip(text) { this.chip = { text, t0: nowMs() }; Stage.wake(); },
  hideChip() { if (this.chip && !this.chip.t1) this.chip.t1 = nowMs(); Stage.keepAlive(nowMs() + 400); },
  showCard(card) { this.card = Object.assign({ t0: nowMs() }, card); Stage.keepAlive(nowMs() + 2500); },
  showCTA(text) { this.cta = { text, t0: nowMs() }; Stage.keepAlive(nowMs() + 800); },
  showStamp() { this.stamp = { t0: nowMs() }; Stage.keepAlive(nowMs() + 900); },

  drawOverlays(x, t) {
    const h = this.hook, ha = this.ov(h, t);
    if (ha > 0) {
      const p = easeBack(clamp((t - h.t0) / 380, 0, 1));
      x.save(); x.globalAlpha = ha; x.translate(540, 340); x.scale(0.9 + 0.1 * p, 0.9 + 0.1 * p);
      drawTikTokText(x, h.text, 0, 0, { style: 'box', size: 58, maxW: 860 });
      x.restore();
    } else if (h && h.t1 && t > h.t1 + 300) this.hook = null;
    const c = this.chip, ca = this.ov(c, t);
    if (ca > 0) {
      x.save(); x.globalAlpha = ca;
      x.font = `700 38px ${UI_FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      const w = x.measureText(c.text).width + 56, y = 236 - (1 - easeOut(clamp((t - c.t0) / 300, 0, 1))) * 20;
      x.fillStyle = 'rgba(12,14,18,0.62)'; roundRect(x, 540 - w / 2, y - 34, w, 68, 34); x.fill();
      x.fillStyle = '#fff'; x.fillText(c.text, 540, y + 1);
      x.restore();
    }
    if (this.card) this.drawCard(x, t, this.card);
    if (this.cta) this.drawCTA(x, t, this.cta);
    if (this.stamp) this.drawStamp(x, t, this.stamp);
  },
  drawCard(x, t, card) {
    const a = this.ov(card, t);
    if (a <= 0) return;
    const p = easeBack(clamp((t - card.t0) / 450, 0, 1));
    const rows = card.rows, rowH = 104, h = 150 + rows.length * rowH + 34;
    const cy = card.cy || 960;
    x.save(); x.globalAlpha = a; x.translate(540, cy); const sc = 0.82 + 0.18 * p; x.scale(sc, sc);
    x.shadowColor = 'rgba(0,0,0,0.33)'; x.shadowBlur = 46; x.shadowOffsetY = 16;
    x.fillStyle = 'rgba(255,255,255,0.97)'; roundRect(x, -425, -h / 2, 850, h, 44); x.fill();
    x.shadowColor = 'transparent';
    x.fillStyle = '#6b7280'; x.font = `700 40px ${UI_FONT}`; x.textAlign = 'left'; x.textBaseline = 'middle';
    x.fillText(card.title, -365, -h / 2 + 78);
    rows.forEach((r, i) => {
      const ra = clamp((t - card.t0 - 280 - i * 200) / 220, 0, 1);
      if (ra <= 0) return;
      const y = -h / 2 + 150 + i * rowH + rowH / 2, dx = (1 - easeOut(ra)) * 40;
      x.save(); x.globalAlpha = a * ra; x.translate(dx, 0);
      const g = x.createRadialGradient(-345, y - 10, 2, -338, y, 26);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, r.ball); g.addColorStop(1, rgba(hexRgb(r.ball).map((v) => v * 0.6), 1));
      x.fillStyle = g; x.beginPath(); x.arc(-338, y, 25, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#111318'; let fs = 66; x.font = `800 ${fs}px ${UI_FONT}`;
      while (x.measureText(r.text).width > 560 && fs > 30) { fs -= 3; x.font = `800 ${fs}px ${UI_FONT}`; }
      x.fillText(r.text, -292, y + 2);
      x.restore();
    });
    const ea = clamp((t - card.t0 - 300 - rows.length * 200) / 260, 0, 1);
    if (ea > 0) {
      const ep = easeBack(ea);
      x.save(); x.globalAlpha = a * ea; x.translate(318, -h / 2 + 80); x.scale(ep, ep); x.rotate(0.12 * (1 - ep));
      x.font = `120px ${UI_FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(card.emoji, 0, 6);
      x.restore();
    }
    x.restore();
  },
  drawCTA(x, t, o) {
    const a = this.ov(o, t);
    if (a <= 0) return;
    const p = easeBack(clamp((t - o.t0) / 420, 0, 1));
    x.save(); x.globalAlpha = a;
    x.font = `800 50px ${UI_FONT}`;
    const lines = wrapLines(x, o.text, 720), lh = 62, w = Math.min(860, Math.max(...lines.map((l) => x.measureText(l).width)) + 110);
    const h = 104 + lines.length * lh, cy = 1440, top = cy - h / 2;
    x.translate(540, cy); x.scale(0.85 + 0.15 * p, 0.85 + 0.15 * p); x.translate(-540, -cy);
    x.shadowColor = 'rgba(0,0,0,0.3)'; x.shadowBlur = 30; x.shadowOffsetY = 10;
    x.fillStyle = '#fff'; roundRect(x, 540 - w / 2, top, w, h, 36); x.fill();
    x.beginPath(); x.moveTo(540 - w / 2 + 70, top + h - 2); x.lineTo(540 - w / 2 + 64, top + h + 34); x.lineTo(540 - w / 2 + 118, top + h - 2); x.fill();
    x.shadowColor = 'transparent';
    x.fillStyle = '#8a8f98'; x.font = `700 32px ${UI_FONT}`; x.textAlign = 'left'; x.textBaseline = 'middle';
    x.fillText('💬 Frage an euch', 540 - w / 2 + 48, top + 48);
    x.fillStyle = '#111318'; x.font = `800 50px ${UI_FONT}`;
    lines.forEach((l, i) => x.fillText(l, 540 - w / 2 + 48, top + 104 + i * lh));
    x.restore();
  },
  drawStamp(x, t, o) {
    const p = clamp((t - o.t0) / 260, 0, 1);
    x.save();
    x.globalAlpha = Math.min(1, p * 2);
    x.translate(540, 1000); x.rotate(-0.13); const s = 1.7 - 0.7 * easeOut(p); x.scale(s, s);
    x.font = `900 104px ${UI_FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    const txt = 'GESCHAFFT ✅', w = x.measureText(txt).width + 90;
    x.lineWidth = 14; x.strokeStyle = 'rgba(22,163,96,0.95)'; x.fillStyle = 'rgba(255,255,255,0.88)';
    roundRect(x, -w / 2, -88, w, 176, 30); x.fill(); x.stroke();
    x.fillStyle = 'rgba(22,163,96,1)'; x.fillText(txt, 0, 6);
    x.restore();
  },
};

// ---------- Bühne (Canvas) ---------------------------------------------------
const Stage = {
  canvas: null, ctx: null, bg: null, decor: null, staticC: null, faucet: null, shadowSpr: null, sprites: [null, null],
  grain: null, decorDirty: true, staticDirty: true, aliveUntil: 0, dirty: true, mode: 'setup', lastDraw: 0, forceFrames: false,
  init() {
    this.canvas = makeCanvas(W, H);
    this.canvas.setAttribute('aria-label', 'Waschbecken mit zwei Bällen');
    this.ctx = this.canvas.getContext('2d');
    this.bg = renderBackground();
    this.decor = makeCanvas(W, H); this.staticC = makeCanvas(W, H);
    this.faucet = makeFaucet();
    this.shadowSpr = makeShadowSprite();
    const g = makeCanvas(256, 256), gx = g.getContext('2d'), im = gx.createImageData(256, 256);
    for (let i = 0; i < im.data.length; i += 4) { const v = 128 + (Math.random() - 0.5) * 120; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    gx.putImageData(im, 0, 0);
    this.grain = g;
    this.setColors();
  },
  setColors() {
    this.sprites = [makeBallSprites(colorOf(0).ball), makeBallSprites(colorOf(1).ball)];
    this.decorDirty = true; this.wake();
  },
  wake() { this.dirty = true; },
  keepAlive(until) { this.aliveUntil = Math.max(this.aliveUntil, until); },
  buildDecor() {
    const x = this.decor.getContext('2d');
    x.globalCompositeOperation = 'source-over';
    x.drawImage(this.bg.diffuse, 0, 0);
    drawFaucetShadow(x);
    drawMarker(x, 205, 372, -0.3, colorOf(0).ball, 'whiteboard');
    drawMarker(x, 878, 356, 2.9, colorOf(1).ball, 'whiteboard');
    drawMarker(x, 820, 470, 3.3, '#2a2d33', 'whiteboard');
    this.decorDirty = false; this.staticDirty = true;
  },
  buildStatic() {
    if (Ink.dirty) Ink.render();
    const x = this.staticC.getContext('2d');
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    x.drawImage(this.decor, 0, 0);
    x.globalCompositeOperation = 'multiply'; x.drawImage(Ink.canvas, 0, 0);
    x.globalCompositeOperation = 'lighter'; x.drawImage(this.bg.spec, 0, 0);
    x.globalCompositeOperation = 'source-over';
    this.staticDirty = false;
  },
  camera(t) {
    let sx = 0, sy = 0, r = 0, k = 1;
    if (settings.look.handheld) {
      const s = t / 1000;
      sx = 2.6 * Math.sin(s * 1.13 + 0.3) + 1.4 * Math.sin(s * 2.71 + 1.2) + 0.5 * Math.sin(s * 6.1);
      sy = 2.3 * Math.sin(s * 0.97 + 2.1) + 1.2 * Math.sin(s * 2.33 + 0.4) + 0.5 * Math.sin(s * 5.7 + 1);
      r = 0.0014 * Math.sin(s * 0.83 + 0.7) + 0.0007 * Math.sin(s * 2.1);
      k = 1.016;
    }
    const c = Math.cos(r) * k, si = Math.sin(r) * k;
    return [c, si, -si, c, W / 2 + sx - (c * W / 2 - si * H / 2), H / 2 + sy - (si * W / 2 + c * H / 2)];
  },
  frame(t) {
    Tweens.update(t);
    const anim = t < this.aliveUntil || Tweens.list.length > 0 || !!Scene.balls;
    const ambient = settings.look.handheld || settings.look.grain;
    let need = this.dirty || anim || Ink.dirty || this.decorDirty || this.forceFrames;
    if (!need && ambient && this.isVisible()) need = this.mode === 'video' || t - this.lastDraw > 50;
    if (!need) return;
    this.dirty = false; this.lastDraw = t;
    this.draw(t);
  },
  isVisible() { return document.visibilityState === 'visible' && this.canvas.isConnected; },
  draw(t) {
    if (this.decorDirty) this.buildDecor();
    if (Ink.dirty || this.staticDirty) this.buildStatic();
    const x = this.ctx;
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    const m = this.camera(t);
    x.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    x.drawImage(this.staticC, 0, 0);
    const st = Scene.ballStates(t).sort((a, b) => a.z - b.z);
    for (const s of st) this.drawShadow(x, s);
    for (const s of st) if (s.z < 7) this.drawBall(x, s);
    x.drawImage(this.faucet, 0, 0);
    for (const s of st) if (s.z >= 7) this.drawBall(x, s);
    x.setTransform(1, 0, 0, 1, 0, 0);
    if (settings.look.grain) {
      x.save(); x.globalCompositeOperation = 'overlay'; x.globalAlpha = 0.11;
      const ox = (Math.random() * 256) | 0, oy = (Math.random() * 256) | 0;
      x.translate(-ox, -oy); x.fillStyle = x.createPattern(this.grain, 'repeat'); x.fillRect(0, 0, W + 256, H + 256);
      x.restore();
    }
    Scene.drawOverlays(x, t);
    if (settings.look.safeFrame) this.drawSafe(x);
  },
  drawShadow(x, s) {
    const o = [0, 0, 0];
    surfaceAt(s.x, s.y, o);
    let zs = o[0];
    if (Math.hypot(s.x - DR.x, s.y - DR.y) < DR.rh) zs = Z_RING - 1.2;
    const hgt = Math.max(0, s.z - BALL_R - zs), d = Math.max(0, s.z - zs);
    const px = (s.x - LIGHT[0] / LIGHT[2] * d) * S, py = (s.y - LIGHT[1] / LIGHT[2] * d) * S;
    const r = BALL_R * S * (1.05 + 0.09 * hgt), a = (0.5 / (1 + 0.2 * hgt)) * (s.alpha == null ? 1 : s.alpha);
    x.save(); x.globalAlpha = a;
    x.drawImage(this.shadowSpr, px - r * 1.35, py - r * 1.35, r * 2.7, r * 2.7);
    if (hgt < 0.7) {
      const ca = (1 - hgt / 0.7) * 0.5 * (s.alpha == null ? 1 : s.alpha), cr = BALL_R * S * 0.62;
      x.globalAlpha = ca;
      x.drawImage(this.shadowSpr, s.x * S + 3 - cr, s.y * S + 3 - cr, cr * 2, cr * 2);
    }
    x.restore();
  },
  drawBall(x, s) {
    const sc = ballScale(s.z), R = BALL_R * S * sc;
    const blur = clamp((s.z - 7) * 0.085, 0, 3);
    const lvl = Math.min(3, Math.round(blur));
    const levels = this.sprites[s.k], spr = levels[lvl];
    const size = spr.width * R / SPR, alpha = s.alpha == null ? 1 : s.alpha;
    // Bewegungsunschärfe: frühere Positionen leicht durchscheinend
    if (s.trail && s.trail.length) {
      const last = s.trail[s.trail.length - 1];
      const dpx = Math.hypot(s.x - last.x, s.y - last.y) * S;
      if (dpx > 5) {
        for (let j = s.trail.length - 1; j >= 0; j--) {
          const p = s.trail[j], rr = BALL_R * S * ballScale(p.z), sz = spr.width * rr / SPR;
          x.globalAlpha = alpha * 0.3 * (1 - (j + 1) / (s.trail.length + 1)) * clamp((dpx - 5) / 12, 0, 1);
          x.drawImage(levels[Math.min(3, lvl + 1)], p.x * S - sz / 2, p.y * S - sz / 2, sz, sz);
        }
      }
    }
    x.globalAlpha = alpha;
    x.drawImage(spr, s.x * S - size / 2, s.y * S - size / 2, size, size);
    if (lvl < 2 && s.qw != null) {
      x.save(); x.translate(s.x * S, s.y * S);
      drawBallPrint(x, s, R, alpha * (lvl ? 0.45 : 1));
      x.restore();
    }
    x.globalAlpha = 1;
  },
  drawSafe(x) {
    x.save();
    x.fillStyle = 'rgba(120,120,120,0.42)';
    x.fillRect(0, 0, W, 190);
    x.fillRect(930, 760, 150, 820);
    x.fillRect(0, 1560, W, 360);
    x.strokeStyle = 'rgba(255,255,255,0.9)'; x.setLineDash([16, 12]); x.lineWidth = 4;
    x.strokeRect(40, 190, 890, 1370);
    x.restore();
  },
  mount(parent) { parent.appendChild(this.canvas); this.wake(); },
  fitVideo() {
    const wrap = $('#stageWrap'), vw = wrap.clientWidth, vh = wrap.clientHeight;
    const s = Math.min(vw / W, vh / H);
    this.canvas.style.width = Math.floor(W * s) + 'px';
    this.canvas.style.height = Math.floor(H * s) + 'px';
  },
  fitPreview() { this.canvas.style.width = '100%'; this.canvas.style.height = '100%'; },
};
function loop(t) { try { Stage.frame(t); } catch (e) { console.error(e); } requestAnimationFrame(loop); }

// ---------- Tinte für eine Runde --------------------------------------------
const POS = {
  L: { cx: 294, cy: 1078, maxW: 300, maxH: 200, maxSize: 118, rot: -0.05 },
  R: { cx: 784, cy: 1078, maxW: 300, maxH: 200, maxSize: 118, rot: 0.045 },
  label: { cx: 540, cy: 1292, maxW: 520, maxH: 118, maxSize: 104, rot: -0.025 },
  slotY: 700,
};
function slotCenters(n) {
  if (n <= 1) return [540];
  const step = Math.min(240, 640 / (n - 1));
  return Array.from({ length: n }, (_, i) => 540 + (i - (n - 1) / 2) * step);
}
function inkRound(i, reveal) {
  const r = settings.rounds[i] || { name: '', left: '', right: '' };
  Ink.set('L', Object.assign({ kind: 'text', text: r.left || '?', color: colorOf(0).ink, alpha: 1, reveal }, POS.L));
  Ink.set('R', Object.assign({ kind: 'text', text: r.right || '?', color: colorOf(1).ink, alpha: 1, reveal }, POS.R));
  Ink.set('label', Object.assign({ kind: 'text', text: r.name || `Runde ${i + 1}`, color: '#24272c', alpha: 1, reveal }, POS.label));
}
function inkSlots(results) {
  const n = settings.rounds.length, cs = slotCenters(n), sw = n <= 1 ? 300 : Math.min(230, (cs[1] - cs[0]) * 0.94);
  for (let i = 0; i < MAX_ROUNDS; i++) { Ink.del('sl' + i); Ink.del('ul' + i); Ink.del('res' + i); }
  cs.forEach((cx, i) => {
    Ink.set('sl' + i, { kind: 'text', text: settings.rounds[i].name || `Runde ${i + 1}`, cx, cy: POS.slotY - 62, maxW: sw * 0.9, maxH: 44, maxSize: 38, rot: 0, color: '#7e848d', alpha: 0.85, reveal: 1 });
    Ink.set('ul' + i, { kind: 'line', cx, cy: POS.slotY + 46, w: sw * 0.84, color: '#8e949c', alpha: 0.7, width: 5, progress: 1, seed: i + 1, rot: -0.012 });
    if (results && results[i] != null) setResultInk(i, results[i], 1);
  });
}
function setResultInk(i, side, reveal) {
  const n = settings.rounds.length, cs = slotCenters(n), sw = n <= 1 ? 300 : Math.min(230, (cs[1] - cs[0]) * 0.94);
  const r = settings.rounds[i];
  return Ink.set('res' + i, { kind: 'text', text: (side ? r.right : r.left) || '?', cx: cs[i], cy: POS.slotY, maxW: sw * 0.94, maxH: 92, maxSize: 70,
    rot: ((i * 37) % 7 - 3) * 0.012, color: colorOf(side).ink, alpha: 1, reveal });
}
function writeDur(text) { return clamp(0.22 + 0.055 * String(text).length, 0.4, 1.2); }

async function prepRound(i) {
  const r = settings.rounds[i];
  const winner = r.win === 'left' ? 0 : r.win === 'right' ? 1 : Math.random() < 0.5 ? 0 : 1;
  let sim = null;
  for (let a = 0; a < 4 && !sim; a++) {
    sim = await runTask(findSim({ seed: (Math.random() * 4294967295) >>> 0, length: settings.flow.length, drama: settings.flow.nearMiss, winner }));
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
  tok: 0, state: 'idle', results: [], waitRes: null, previewRound: 0,
  cancel() {
    this.tok++;
    Tweens.clear();
    AudioEng.stopAll();
    if (this.waitRes) { const r = this.waitRes; this.waitRes = null; r(false); }
    Video.tapHint(false);
  },
  wait(ms, tok) { return sleep(ms).then(() => tok === this.tok); },
  until(t, tok) { return this.wait(Math.max(0, t - nowMs()), tok); },
  async tween(dur, fn, ease, tok) { await Tweens.add(dur, fn, ease); return tok === this.tok; },
  waitTap(tok) {
    Video.tapHint(true);
    return new Promise((res) => { this.waitRes = () => { Video.tapHint(false); res(tok === this.tok); }; });
  },
  tap() { if (this.waitRes) { const r = this.waitRes; this.waitRes = null; r(); return true; } return false; },

  idle(i) {
    this.cancel();
    this.state = 'idle';
    this.previewRound = i == null ? this.previewRound : i;
    this.results = settings.rounds.map(() => null);
    Scene.reset(); Ink.clear();
    inkRound(Math.min(this.previewRound, settings.rounds.length - 1), 1);
    inkSlots(this.results);
    Stage.wake();
  },

  async circle(side, tok) {
    const it = Ink.get(side ? 'R' : 'L');
    Ink.layout(it);
    const w = Math.max(...it.lines.map((l) => l.w)), h = it.lines.length * it.lh;
    const c = Ink.set('circle', { kind: 'circle', cx: it.cx, cy: it.cy, rx: w / 2 + 34, ry: h / 2 + 26, rot: it.rot, color: it.color, alpha: 0.95, progress: 0, width: 10, seed: (Math.random() * 1e9) | 0, a0: -2.4 + Math.random() * 0.5 });
    Sfx.marker(0.5, true);
    return this.tween(520, (p) => { c.progress = p; Ink.dirty = true; }, easeInOut, tok);
  },
  async writeResult(i, side, tok) {
    const it = setResultInk(i, side, 0), d = writeDur(it.text);
    Sfx.marker(d);
    return this.tween(d * 1000, (p) => { it.reveal = p; Ink.dirty = true; }, lin, tok);
  },
  async changeRound(i, tok) {
    const mode = settings.flow.change;
    if (mode === 'cut') { Scene.balls = null; Ink.del('circle'); inkRound(i, 1); return true; }
    const fast = mode === 'fast';
    Scene.lift(nowMs(), fast ? 420 : 620);
    Sfx.pickup();
    if (!(await this.wait(fast ? 300 : 560, tok))) return false;
    const wdur = fast ? 520 : 1150;
    Sfx.wipe(wdur / 1000);
    const keys = ['L', 'R', 'label', 'circle'];
    if (!(await this.tween(wdur, (p) => {
      for (const k of keys) {
        const it = Ink.get(k);
        if (!it) continue;
        if (it.kind === 'circle') it.alpha = 0.95 * (1 - p); else { it.wipe = p; it.smudge = 1; }
      }
      Ink.dirty = true;
    }, easeInOut, tok))) return false;
    // verschmierte Reste verblassen langsam
    const ghosts = [];
    for (const k of ['L', 'R', 'label']) { const it = Ink.get(k); if (it) { Ink.del(k); ghosts.push(Ink.set('g' + k, Object.assign({}, it, { wipe: 1, smudge: 1 }))); } }
    Ink.del('circle');
    Tweens.add(1400, (p) => { for (const g of ghosts) g.smudge = 1 - p; Ink.dirty = true; }).then(() => { for (const g of ghosts) Ink.del(g.key); });
    inkRound(i, 0);
    for (const k of ['L', 'R', 'label']) {
      const it = Ink.get(k), d = writeDur(it.text) * (fast ? 0.75 : 1.1);
      Sfx.marker(d);
      if (!(await this.tween(d * 1000, (p) => { it.reveal = p; Ink.dirty = true; }, lin, tok))) return false;
      if (!(await this.wait(fast ? 70 : 180, tok))) return false;
    }
    return true;
  },
  async playRound(prep, tok) {
    const t0 = Scene.drop(prep);
    if (!(await this.until(t0 + (prep.sim.tWin + 0.32) * 1000, tok))) return false;
    if (settings.sound.ding) Sfx.ding();
    return this.circle(prep.sim.winner, tok);
  },

  async run() {
    this.cancel();
    const tok = this.tok;
    this.state = 'running';
    const R = settings.rounds;
    this.results = R.map(() => null);
    Scene.reset(); Ink.clear(); inkRound(0, 1); inkSlots(this.results);
    Video.onRun();
    const preps = [];
    let chain = Promise.resolve();
    for (let i = 0; i < R.length; i++) { chain = chain.then(() => prepRound(i)); preps.push(chain); }
    chain.catch((e) => console.error(e));
    const hook = settings.text.hook && settings.text.hookText.trim();
    if (hook) Scene.showHook(settings.text.hookText.trim());
    if (settings.flow.drop === 'tap') { if (!(await this.waitTap(tok))) return; }
    else if (!(await this.wait(hook ? 2300 : 600, tok))) return;
    for (let i = 0; i < R.length; i++) {
      if (i > 0 && !(await this.changeRound(i, tok))) return;
      let prep;
      try { prep = await preps[i]; } catch (e) { console.error(e); toast('Fehler bei der Berechnung – bitte nochmal starten.'); return; }
      if (tok !== this.tok) return;
      if (i > 0) {
        if (settings.text.chip) Scene.showChip(`Runde ${i + 1}/${R.length} · ${R[i].name}`);
        if (settings.flow.drop === 'tap') { if (!(await this.waitTap(tok))) return; }
        else if (!(await this.wait(420, tok))) return;
      } else {
        Scene.hideHook();
        if (settings.text.chip) setTimeout(() => { if (tok === this.tok) Scene.showChip(`Runde 1/${R.length} · ${R[0].name}`); }, 250);
      }
      if (!(await this.playRound(prep, tok))) return;
      this.results[i] = prep.sim.winner;
      if (!(await this.writeResult(i, prep.sim.winner, tok))) return;
      if (!(await this.wait(650, tok))) return;
    }
    Scene.hideChip();
    if (!(await this.wait(450, tok))) return;
    if (settings.text.result) {
      const heavy = this.results.filter((s) => s === 1).length;
      const idx = R.length === 3 ? heavy : Math.round(heavy / R.length * 3);
      Scene.showCard({
        title: settings.text.resultTitle,
        emoji: settings.text.emojis[clamp(idx, 0, 3)] || '',
        rows: this.results.map((s, i) => ({ text: (s ? R[i].right : R[i].left) || '?', ball: colorOf(s).ball })),
      });
      for (let i = 0; i <= R.length; i++) setTimeout(() => { if (tok === this.tok) Sfx.pop(); }, 280 + i * 200 + (i === R.length ? 100 : 0));
      if (!(await this.wait(3300 + R.length * 200, tok))) return;
    }
    if (settings.text.cta && settings.text.ctaText.trim()) {
      Scene.showCTA(settings.text.ctaText.trim());
      if (settings.text.result) Scene.card.cy = 860;
      if (!(await this.wait(2600, tok))) return;
    }
    this.state = 'done';
    Video.onDone();
  },

  async testDrop(i) {
    this.cancel();
    const tok = this.tok;
    this.state = 'test';
    this.previewRound = i;
    this.results = settings.rounds.map(() => null);
    Scene.reset(); Ink.clear(); inkRound(i, 1); inkSlots(this.results);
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

// ---------- Aufnahme als Videodatei -----------------------------------------
const Rec = {
  mr: null, chunks: [], active: false, mime: '',
  supported() { return !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream); },
  pickMime() {
    const list = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (const m of list) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) { /* weiter */ } }
    return '';
  },
  async start() {
    if (!this.supported()) { toast('Dieser Browser kann leider kein Video aufnehmen – nutze die Bildschirmaufnahme.'); return; }
    AudioEng.unlock();
    await sleep(60);
    const stream = Stage.canvas.captureStream(30);
    const dest = settings.sound.on ? AudioEng.recordDest() : null;
    if (dest) dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
    this.mime = this.pickMime();
    try {
      this.mr = new MediaRecorder(stream, this.mime ? { mimeType: this.mime, videoBitsPerSecond: 12000000, audioBitsPerSecond: 192000 } : undefined);
    } catch (e) {
      try { this.mr = new MediaRecorder(stream); } catch (e2) { toast('Aufnahme nicht möglich – nutze die Bildschirmaufnahme.'); return; }
    }
    this.chunks = [];
    this.mr.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.mr.start(500);
    this.active = true; Stage.forceFrames = true;
    $('#recDot').hidden = false; $('#vRec').classList.add('rec-on'); $('#vRec').textContent = '■ Aufnahme stoppen';
    await sleep(450);
    Show.run();
  },
  stop() {
    return new Promise((res) => {
      const mr = this.mr;
      this.active = false; Stage.forceFrames = false;
      $('#recDot').hidden = true; $('#vRec').classList.remove('rec-on'); $('#vRec').textContent = '⏺ Video aufnehmen';
      if (!mr || mr.state === 'inactive') { res(null); return; }
      mr.onstop = () => { const type = (mr.mimeType || this.mime || 'video/mp4').split(';')[0]; res(this.chunks.length ? new Blob(this.chunks, { type }) : null); };
      try { mr.stop(); } catch (e) { res(null); }
      this.mr = null;
    });
  },
  async finish() {
    const blob = await this.stop();
    if (!blob) { toast('Die Aufnahme ist leer – bitte nochmal versuchen.'); return; }
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const d = new Date(), pad = (n) => String(n).padStart(2, '0');
    const name = `abfluss-lernsession-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.${ext}`;
    const file = new File([blob], name, { type: blob.type });
    const url = URL.createObjectURL(blob);
    const btns = [];
    let canShare = false;
    try { canShare = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { canShare = false; }
    if (canShare) btns.push({ label: DEVICE === 'ipad' ? '📲 In Fotos sichern / Teilen' : '📤 Teilen', primary: true, fn: () => navigator.share({ files: [file] }).catch(() => {}) });
    btns.push({ label: '⬇︎ Herunterladen', primary: !canShare, fn: () => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); } });
    btns.push({ label: 'Schließen', fn: () => { closeModal(); setTimeout(() => URL.revokeObjectURL(url), 60000); }, close: true });
    openModal('Video ist fertig 🎉', `${(blob.size / 1048576).toFixed(1)} MB · ${ext.toUpperCase()} · 1080 × 1920`, btns, url);
  },
};

// ---------- Video-Modus ------------------------------------------------------
const WakeLock = {
  lock: null, wanted: false,
  async on() { this.wanted = true; try { if ('wakeLock' in navigator && !this.lock) { this.lock = await navigator.wakeLock.request('screen'); this.lock.addEventListener('release', () => { this.lock = null; }); } } catch (e) { /* egal */ } },
  off() { this.wanted = false; if (this.lock) { this.lock.release().catch(() => {}); this.lock = null; } },
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && WakeLock.wanted) WakeLock.on(); });
function requestFS() {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (fn && !(document.fullscreenElement || document.webkitFullscreenElement)) { try { const p = fn.call(el); if (p && p.catch) p.catch(() => {}); } catch (e) { /* egal */ } }
}
function exitFS() {
  const fn = document.exitFullscreen || document.webkitExitFullscreen;
  if (fn && (document.fullscreenElement || document.webkitFullscreenElement)) { try { const p = fn.call(document); if (p && p.catch) p.catch(() => {}); } catch (e) { /* egal */ } }
}

const Video = {
  active: false, cursorT: 0,
  el: null,
  enter() {
    this.el = $('#video');
    this.active = true;
    Show.cancel();
    $('#setup').hidden = true; this.el.hidden = false;
    Stage.mode = 'video';
    Stage.mount($('#stageWrap')); Stage.fitVideo();
    if (settings.look.fullscreen && DEVICE === 'ipad') requestFS();
    WakeLock.on();
    this.el.classList.remove('ui-hidden');
    $('#vStart').textContent = '▶ Start'; $('#vDone').hidden = true;
    $('#vRec').hidden = !Rec.supported();
    Show.idle(0);
    setTimeout(() => Stage.fitVideo(), 300);
  },
  async exit() {
    if (Rec.active) await Rec.stop();
    Show.cancel();
    this.active = false;
    this.el.hidden = true; $('#setup').hidden = false;
    Stage.mode = 'setup';
    Stage.mount($('#pvFrame')); Stage.fitPreview();
    exitFS(); WakeLock.off();
    Show.idle(Show.previewRound);
  },
  start() { if (Rec.active) return; Show.run(); },
  onRun() {
    if (!this.active) return;
    if (settings.look.autoHide) this.el.classList.add('ui-hidden');
    $('#vDone').hidden = true;
  },
  onDone() {
    if (!this.active) return;
    $('#vStart').textContent = '↻ Nochmal';
    $('#vDone').hidden = false;
    if (Rec.active) { setTimeout(() => { if (Rec.active) Rec.finish(); }, 1500); setTimeout(() => this.el.classList.remove('ui-hidden'), 1600); }
    else this.el.classList.remove('ui-hidden');
  },
  showUI() { this.el.classList.remove('ui-hidden'); },
  tapHint(on) {
    const h = $('#tapHint');
    if (!h) return;
    h.hidden = !on || !this.active || Rec.active;
  },
  stamp() { Scene.showStamp(); Sfx.stamp(); },
};

// ---------- Dialog & Hinweis -------------------------------------------------
let toastT = 0;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}
function openModal(title, text, buttons, videoUrl) {
  $('#modalTitle').textContent = title; $('#modalText').textContent = text;
  const v = $('#modalVideo');
  if (videoUrl) { v.src = videoUrl; v.hidden = false; } else { v.removeAttribute('src'); v.hidden = true; }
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
function closeModal() { const v = $('#modalVideo'); v.pause(); $('#modal').hidden = true; }
function confirmBox(title, text, okLabel) {
  return new Promise((res) => openModal(title, text, [
    { label: okLabel, danger: true, fn: () => res(true), close: true },
    { label: 'Abbrechen', fn: () => res(false), close: true },
  ]));
}

// ---------- Einstellungen-Oberfläche ----------------------------------------
function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) { const ks = p.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) a = a[ks[i]]; a[ks[ks.length - 1]] = v; }

let pvT = 0;
function refreshPreview(delay) {
  clearTimeout(pvT);
  pvT = setTimeout(() => { if (!Video.active && Show.state !== 'test') Show.idle(Math.min(Show.previewRound, settings.rounds.length - 1)); }, delay || 0);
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
    </div>`).join('');
  $('#addRound').hidden = n >= MAX_ROUNDS;
  renderPvRounds();
}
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
  for (const el of $$('[data-show-if]')) el.hidden = !getPath(settings, el.dataset.showIf);
  $('#volOut').textContent = Math.round(settings.sound.volume * 100) + ' %';
}
function afterChange(path) {
  save(); syncControls();
  if (path.startsWith('sound')) AudioEng.apply();
  if (path.startsWith('look')) Stage.wake();
  if (path.startsWith('text') || path.startsWith('look')) refreshPreview(150);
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
    settings.rounds.push({ name: `Runde ${settings.rounds.length + 1}`, left: '', right: '', win: 'random' });
    save(); Show.previewRound = settings.rounds.length - 1; renderRounds(); refreshPreview(0);
    const inp = $$('.round')[settings.rounds.length - 1].querySelector('[data-f="name"]'); if (inp) inp.focus();
  });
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
  $('#pvDrop').addEventListener('click', () => Show.testDrop(Math.min(Show.previewRound, settings.rounds.length - 1)));
  $('#goVideo').addEventListener('click', () => Video.enter());
  $('#resetAll').addEventListener('click', async () => {
    const ok = await confirmBox('Alles zurücksetzen?', 'Runden, Texte, Farben und alle Einstellungen gehen zurück auf den Anfang.', 'Zurücksetzen');
    if (!ok) return;
    settings = defaults(); Store.set(settings);
    renderRounds(); renderSwatches(); syncControls(); Stage.setColors(); AudioEng.apply(); Show.idle(0);
    toast('Zurückgesetzt');
  });
  for (const b of $$('[data-snd]')) {
    b.addEventListener('click', async () => {
      AudioEng.unlock();
      if (!settings.sound.on) { toast('Sound ist ausgeschaltet'); return; }
      const k = b.dataset.snd;
      if (k === 'drop') {
        b.disabled = true;
        try {
          const sim = await runTask(findSim({ seed: (Math.random() * 1e9) >>> 0, length: 'short', drama: false, winner: 0 }));
          const a = await runTask(synthSim(sim, SND.rate));
          AudioEng.play(AudioEng.stereo(a.L, a.R, a.sr), AudioEng.ctx.currentTime + 0.03, 1);
        } finally { b.disabled = false; }
      } else if (k === 'marker') Sfx.marker(0.9);
      else if (k === 'wipe') Sfx.wipe(0.8);
      else if (k === 'pop') { const fx = settings.sound.fx; settings.sound.fx = true; Sfx.pop(); settings.sound.fx = fx; }
    });
  }
  // Video-Modus
  $('#gear').addEventListener('click', () => Video.exit());
  $('#vStart').addEventListener('click', () => Video.start());
  $('#vDone').addEventListener('click', () => Video.stamp());
  $('#vRec').addEventListener('click', async () => {
    if (Rec.active) { Show.cancel(); await Rec.finish(); Video.showUI(); return; }
    Rec.start();
  });
  const stage = $('#stageWrap');
  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    if (Show.tap()) return;
    // Ecke oben links: Knöpfe zurückholen (zum Abbrechen)
    const r = stage.getBoundingClientRect();
    if (e.clientX - r.left < r.width * 0.2 && e.clientY - r.top < r.height * 0.15) Video.showUI();
    if (Show.state === 'idle' || Show.state === 'done') Video.showUI();
  });
  $('#video').addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => { if (Video.active) e.preventDefault(); });
  window.addEventListener('resize', () => { if (Video.active) Stage.fitVideo(); });
  document.addEventListener('mousemove', () => {
    if (!Video.active) return;
    Video.el.classList.remove('hide-cursor');
    clearTimeout(Video.cursorT); Video.cursorT = setTimeout(() => Video.el.classList.add('hide-cursor'), 1600);
  });
  document.addEventListener('keydown', (e) => {
    if (!$('#modal').hidden) { if (e.key === 'Escape') closeModal(); return; }
    if (!Video.active) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'enter' || k === 'arrowright') {
      e.preventDefault();
      if (Show.tap()) return;
      if (Show.state === 'idle' || Show.state === 'done') Video.start();
    } else if (k === 'r') { if (!Rec.active) Show.run(); }
    else if (k === 'escape') Video.exit();
    else if (k === 'g') { if (Show.state === 'done') Video.stamp(); }
    else if (k === 'm') { settings.sound.on = !settings.sound.on; AudioEng.apply(); save(); toast(settings.sound.on ? 'Ton an' : 'Ton aus'); }
    else if (k === 'f') { if (document.fullscreenElement || document.webkitFullscreenElement) exitFS(); else requestFS(); }
    else if (k === 'h') Video.el.classList.toggle('ui-hidden');
  });
}

// ---------- Start ------------------------------------------------------------
async function boot() {
  try { await Promise.race([document.fonts.load(`100px ${INK_FONT}`), sleep(2500)]); } catch (e) { /* Ersatzschrift */ }
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  Ink.init();
  Stage.init();
  Stage.mount($('#pvFrame')); Stage.fitPreview();
  renderRounds(); renderSwatches(); syncControls(); bindUI();
  Show.idle(0);
  requestAnimationFrame(loop);
  const b = $('#boot'); b.classList.add('out'); setTimeout(() => b.remove(), 400);
}
boot();
