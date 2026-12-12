// ============================================================================
//  ink.js – Filzstift-Schrift auf dem Porzellan. Wird auf ein Bild gemalt, das
//  im 3D-Waschbecken als Oberfläche liegt (Positionen in Zentimetern).
// ============================================================================
const INK_FONT = '"Abfluss Marker", "Marker Felt", "Comic Sans MS", cursive';
const PORCELAIN = '#f9f9f7';
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

const Ink = {
  PX: 24,                                   // Bildpunkte pro Zentimeter
  area: null, canvas: null, ctx: null, layer: null, lctx: null,
  items: new Map(), dirty: true, streak: null, measure: null,
  init() {
    this.measure = makeCanvas(8, 8).getContext('2d');
    const sc = makeCanvas(512, 512), sx = sc.getContext('2d'), rnd = mulberry32(77);
    for (let i = 0; i < 900; i++) {
      const y = rnd() * 512, x0 = rnd() * 512, len = 20 + rnd() * 160;
      sx.strokeStyle = `rgba(0,0,0,${0.08 + rnd() * 0.45})`; sx.lineWidth = 0.6 + rnd() * 1.6;
      sx.beginPath(); sx.moveTo(x0, y); sx.lineTo(x0 + len, y + (rnd() - 0.5) * 6); sx.stroke();
    }
    for (let i = 0; i < 2500; i++) { sx.fillStyle = `rgba(0,0,0,${rnd() * 0.5})`; sx.fillRect(rnd() * 512, rnd() * 512, 1.2, 1.2); }
    this.streak = sc;
    this.canvas = makeCanvas(16, 16); this.ctx = this.canvas.getContext('2d');
    this.layer = makeCanvas(16, 16); this.lctx = this.layer.getContext('2d');
  },
  // Bereich des Beckens (in cm), der bemalt werden kann
  setArea(B) {
    const m = 4;
    this.area = { x0: B.cx - B.a - m, y0: B.cy - B.b - m, w: 2 * (B.a + m), h: 2 * (B.b + m) };
    const w = Math.ceil(this.area.w * this.PX), h = Math.ceil(this.area.h * this.PX);
    this.canvas.width = this.layer.width = w; this.canvas.height = this.layer.height = h;
    this.dirty = true;
  },
  // Welt (cm) -> Bildpunkt auf dem Tinten-Bild (y zeigt im Bild nach unten)
  px(x, y) { const A = this.area; return [(x - A.x0) * this.PX, (A.y0 + A.h - y) * this.PX]; },
  cm(v) { return v * this.PX; },
  set(key, it) { it.key = key; this.items.set(key, it); this.dirty = true; return it; },
  get(key) { return this.items.get(key); },
  del(key) { if (this.items.delete(key)) this.dirty = true; },
  clear() { this.items.clear(); this.dirty = true; },
  layout(it) {
    const sig = `${it.text}|${it.maxW}|${it.maxH}|${it.maxSize}`;
    if (it._sig === sig) return;
    it._sig = sig;
    const m = this.measure, base = 100;
    m.font = `${base}px ${INK_FONT}`;
    const words = String(it.text || '').trim().split(/\s+/).filter(Boolean);
    const lh = 1.02;
    const fit1 = () => {
      const w = m.measureText(words.join(' ')).width || 1;
      return Math.min(it.maxSize, base * it.maxW / w, it.maxH / lh);
    };
    let best = { size: fit1(), lines: [words.join(' ')] };
    if (words.length > 1 && best.size < it.maxSize * 0.82) {
      for (let k = 1; k < words.length; k++) {
        const l1 = words.slice(0, k).join(' '), l2 = words.slice(k).join(' ');
        const w = Math.max(m.measureText(l1).width, m.measureText(l2).width) || 1;
        const size = Math.min(it.maxSize * 0.9, base * it.maxW / w, it.maxH / (2 * lh));
        if (size > best.size * 1.06) best = { size, lines: [l1, l2] };
      }
    }
    it.size = Math.max(10, best.size);
    m.font = `${it.size}px ${INK_FONT}`;
    it.lines = best.lines.map(t => ({ t, w: m.measureText(t).width }));
    it.lh = it.size * lh;
  },
  render() {
    const x = this.lctx, W = this.layer.width, H = this.layer.height;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    for (const it of this.items.values()) {
      if (it.alpha <= 0) continue;
      if (it.kind === 'text') this.drawText(x, it);
      else if (it.kind === 'circle') this.drawCircle(x, it);
      else if (it.kind === 'line') this.drawLine(x, it);
    }
    // Filzstift-Struktur: feine hellere Streifen in der Farbe
    x.save();
    x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = 0.3;
    x.fillStyle = x.createPattern(this.streak, 'repeat');
    x.fillRect(0, 0, W, H);
    x.restore();
    const f = this.ctx;
    f.fillStyle = PORCELAIN; f.fillRect(0, 0, W, H);
    f.drawImage(this.layer, 0, 0);
    this.dirty = false;
  },
  drawText(x, it) {
    this.layout(it);
    const n = it.lines.length, pad = it.size * 0.25;
    const total = it.lines.reduce((s, l) => s + l.w + pad, 0);
    let remain = (it.reveal == null ? 1 : it.reveal) * total;
    x.save();
    x.translate(it.cx, it.cy); x.rotate(it.rot || 0);
    x.font = `${it.size}px ${INK_FONT}`; x.textBaseline = 'middle'; x.textAlign = 'left';
    const col = it.color, u = it.size / 100;
    for (let i = 0; i < n; i++) {
      const ln = it.lines[i], y = (i - (n - 1) / 2) * it.lh + it.size * 0.04, x0 = -ln.w / 2;
      if (remain <= 0) break;
      const vis = Math.min(ln.w + pad, remain);
      remain -= ln.w + pad;
      x.save();
      let left = x0 - 24 * u, right = x0 + vis;
      let wipeX = null;
      if (it.wipe > 0) { wipeX = x0 - 40 * u + it.wipe * (ln.w + 90 * u); left = Math.max(left, wipeX); }
      if (right > left) {
        x.beginPath(); x.rect(left, y - it.lh, right - left + (vis >= ln.w + pad ? 40 * u : 0), it.lh * 2); x.clip();
        x.globalAlpha = it.alpha; x.fillStyle = col;
        x.fillText(ln.t, x0, y);
      }
      x.restore();
      if (wipeX != null && it.smudge > 0) {
        x.save();
        x.beginPath(); x.rect(x0 - 40 * u, y - it.lh, Math.max(0, wipeX - x0 + 40 * u), it.lh * 2); x.clip();
        x.fillStyle = col;
        for (let k = 0; k < 4; k++) { x.globalAlpha = it.smudge * 0.05; x.fillText(ln.t, x0 + (k - 1.5) * 9 * u, y + (k % 2 ? 4 : -3) * u); }
        x.restore();
      }
    }
    x.restore();
  },
  drawCircle(x, it) {
    const rnd = mulberry32(it.seed || 3), pts = [], M = 90, turns = 1.1;
    const p1 = rnd() * 6, p2 = rnd() * 6;
    for (let k = 0; k <= M; k++) {
      const t = k / M, a = (it.a0 || -2.3) + t * Math.PI * 2 * turns;
      const wob = 1 + 0.035 * Math.sin(3 * a + p1) + 0.018 * Math.sin(7 * a + p2) + 0.05 * t;
      pts.push([Math.cos(a) * it.rx * wob, Math.sin(a) * it.ry * wob]);
    }
    const end = Math.max(1, Math.floor(clamp(it.progress, 0, 1) * M));
    x.save(); x.translate(it.cx, it.cy); x.rotate(it.rot || 0);
    x.strokeStyle = it.color; x.globalAlpha = it.alpha; x.lineWidth = it.width || 10; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k <= end; k++) x.lineTo(pts[k][0], pts[k][1]);
    x.stroke(); x.restore();
  },
  drawLine(x, it) {
    const rnd = mulberry32(it.seed || 5);
    x.save(); x.translate(it.cx, it.cy); x.rotate(it.rot || 0);
    x.strokeStyle = it.color; x.globalAlpha = it.alpha; x.lineWidth = it.width || 5; x.lineCap = 'round';
    x.beginPath();
    const w = it.w * clamp(it.progress == null ? 1 : it.progress, 0, 1);
    for (let k = 0; k <= 12; k++) { const px = -it.w / 2 + w * k / 12, py = Math.sin(k * 0.9 + rnd() * 2) * it.width * 0.3; k ? x.lineTo(px, py) : x.moveTo(px, py); }
    x.stroke(); x.restore();
  },
};
