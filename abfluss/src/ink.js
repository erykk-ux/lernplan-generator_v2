// ============================================================================
//  ink.js – Filzstift-Schrift auf dem Porzellan. Wird auf ein durchsichtiges Bild
//  gemalt, das im 3D-Waschbecken über dem Porzellan liegt (Positionen in cm).
//  Damit Animationen flüssig bleiben, wird pro Bild nur der schmale Streifen neu
//  gemalt (und zur Grafikkarte geschickt), in dem sich wirklich etwas geändert hat
//  – z. B. nur die nächsten Buchstaben beim Schreiben.
// ============================================================================
const INK_FONT = '"Abfluss Marker", "Marker Felt", "Comic Sans MS", cursive';
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

const Ink = {
  PX: 24,                                   // Bildpunkte pro Zentimeter
  area: null, canvas: null, ctx: null,
  items: new Map(), streak: null, pattern: null, measure: null,
  full: true, touched: new Set(), rects: [],
  init() {
    this.measure = makeCanvas(8, 8).getContext('2d');
    const sc = makeCanvas(512, 512), sx = sc.getContext('2d', { willReadFrequently: true }), rnd = mulberry32(77);
    for (let i = 0; i < 900; i++) {
      const y = rnd() * 512, x0 = rnd() * 512, len = 20 + rnd() * 160;
      sx.strokeStyle = `rgba(0,0,0,${0.08 + rnd() * 0.45})`; sx.lineWidth = 0.6 + rnd() * 1.6;
      sx.beginPath(); sx.moveTo(x0, y); sx.lineTo(x0 + len, y + (rnd() - 0.5) * 6); sx.stroke();
    }
    for (let i = 0; i < 2500; i++) { sx.fillStyle = `rgba(0,0,0,${rnd() * 0.5})`; sx.fillRect(rnd() * 512, rnd() * 512, 1.2, 1.2); }
    this.streak = sc; this.pattern = null;
    // Leinwand im Arbeitsspeicher (nicht auf der Grafikkarte): kleine Ausschnitte neu
    // zu malen und hochzuladen geht so schnell und gleichmäßig
    this.canvas = makeCanvas(16, 16);
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  },
  // Bereich des Beckens (in cm), der bemalt werden kann
  setArea(B) {
    const m = 4;
    this.area = { x0: B.cx - B.a - m, y0: B.cy - B.b - m, w: 2 * (B.a + m), h: 2 * (B.b + m) };
    this.canvas.width = Math.ceil(this.area.w * this.PX);
    this.canvas.height = Math.ceil(this.area.h * this.PX);
    this.pattern = null;
    this.full = true;
  },
  // Welt (cm) -> Bildpunkt auf dem Tinten-Bild (y zeigt im Bild nach unten)
  px(x, y) { const A = this.area; return [(x - A.x0) * this.PX, (A.y0 + A.h - y) * this.PX]; },
  cm(v) { return v * this.PX; },

  // ---------- Einträge -------------------------------------------------------
  set(key, it) {
    const old = this.items.get(key);
    if (old && old !== it) { this.touched.delete(old); if (old._bb) this.rects.push(old._bb); }
    if (old !== it) { it._bb = null; it._st = null; }
    it.key = key; this.items.set(key, it); this.touched.add(it);
    return it;
  },
  get(key) { return this.items.get(key); },
  // Eintrag hat sich verändert (Fortschritt, Wischen …): beim nächsten Bild neu malen
  touch(it) { if (it) this.touched.add(it); },
  del(key) {
    const it = this.items.get(key);
    if (!it) return;
    this.items.delete(key); this.touched.delete(it);
    if (it._bb) this.rects.push(it._bb);
  },
  clear() { this.items.clear(); this.touched.clear(); this.rects = []; this.full = true; },
  pending() { return this.full || this.touched.size > 0 || this.rects.length > 0; },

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
  // Zeilen eines Textes in seinen eigenen (ungedrehten) Koordinaten
  textGeo(it) {
    this.layout(it);
    const n = it.lines.length, pad = it.size * 0.25, u = it.size / 100;
    let c = 0;
    const lines = it.lines.map((ln, i) => {
      const L = { t: ln.t, w: ln.w, x0: -ln.w / 2, y: (i - (n - 1) / 2) * it.lh + it.size * 0.04, c };
      c += ln.w + pad;
      return L;
    });
    return { n, pad, u, total: c, lines };
  },
  // Punkte des Kreises (einmal berechnet)
  circlePts(it) {
    const sig = `${it.seed}|${it.rx}|${it.ry}|${it.a0}`;
    if (it._pts && it._ptsSig === sig) return it._pts;
    const rnd = mulberry32(it.seed || 3), pts = [], M = 90, turns = 1.1;
    const p1 = rnd() * 6, p2 = rnd() * 6;
    for (let k = 0; k <= M; k++) {
      const t = k / M, a = (it.a0 || -2.3) + t * Math.PI * 2 * turns;
      const wob = 1 + 0.035 * Math.sin(3 * a + p1) + 0.018 * Math.sin(7 * a + p2) + 0.05 * t;
      pts.push([Math.cos(a) * it.rx * wob, Math.sin(a) * it.ry * wob]);
    }
    it._pts = pts; it._ptsSig = sig;
    return pts;
  },

  // ---------- welche Bildpunkte betrifft eine Änderung? -----------------------
  // Rechteck [x0, y0, x1, y1] (Bildpunkte), das ein Eintrag höchstens bemalt
  bbox(it) {
    if (it.kind === 'text') {
      this.layout(it);
      const w = Math.max(...it.lines.map((l) => l.w));
      const hw = w / 2 + it.size * 0.6, hh = (it.lines.length - 1) / 2 * it.lh + it.lh + it.size * 0.05;
      return this.localBox(it, -hw, -hh, hw, hh);
    }
    if (it.kind === 'circle') {
      const c = Math.abs(Math.cos(it.rot || 0)), sn = Math.abs(Math.sin(it.rot || 0)), m = (it.width || 10) / 2;
      const ex = Math.hypot(it.rx * c, it.ry * sn) * 1.11 + m, ey = Math.hypot(it.rx * sn, it.ry * c) * 1.11 + m;
      return this.snap(it.cx - ex, it.cy - ey, it.cx + ex, it.cy + ey);
    }
    const hw = it.w / 2 + (it.width || 5), hh = (it.width || 5) * 1.4;
    return this.localBox(it, -hw, -hh, hw, hh);
  },
  // Rechteck in den (gedrehten) Koordinaten eines Eintrags -> Bildpunkte
  localBox(it, xa, ya, xb, yb) {
    const c = Math.cos(it.rot || 0), s = Math.sin(it.rot || 0);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of [[xa, ya], [xb, ya], [xa, yb], [xb, yb]]) {
      const px = it.cx + c * x - s * y, py = it.cy + s * x + c * y;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    return this.snap(x0, y0, x1, y1);
  },
  snap(x0, y0, x1, y1) {
    const W = this.canvas.width, H = this.canvas.height;
    return [Math.max(0, Math.floor(x0 - 3)), Math.max(0, Math.floor(y0 - 3)), Math.min(W, Math.ceil(x1 + 3)), Math.min(H, Math.ceil(y1 + 3))];
  },
  snapshot(it) {
    return { kind: it.kind, cx: it.cx, cy: it.cy, rot: it.rot || 0, alpha: it.alpha, color: it.color, width: it.width,
      sig: it._sig, size: it.size, smudge: it.smudge || 0, reveal: it.reveal == null ? 1 : it.reveal, wipe: it.wipe || 0,
      progress: it.progress, rx: it.rx, ry: it.ry, seed: it.seed, a0: it.a0, w: it.w };
  },
  // Nur der Teil, der sich seit dem letzten Malen geändert hat (Liste von Rechtecken);
  // null = lieber den ganzen Eintrag neu malen
  delta(it, s) {
    if (s.kind !== it.kind || s.cx !== it.cx || s.cy !== it.cy || s.rot !== (it.rot || 0) ||
        s.alpha !== it.alpha || s.color !== it.color || s.width !== it.width) return null;
    if (it.kind === 'text') {
      this.layout(it);
      if (s.sig !== it._sig || s.size !== it.size || s.smudge !== (it.smudge || 0)) return null;
      const rv = it.reveal == null ? 1 : it.reveal, wp = it.wipe || 0;
      if (rv === s.reveal && wp === s.wipe) return [];
      if (rv !== s.reveal && wp !== s.wipe) return null;
      const g = this.textGeo(it), u = g.u, out = [];
      if (rv !== s.reveal) {                            // Schreiben: nur die neuen Buchstaben
        if (wp > 0) return null;
        const a = Math.min(rv, s.reveal) * g.total, b = Math.max(rv, s.reveal) * g.total;
        for (const L of g.lines) {
          const end = L.c + L.w + g.pad;
          if (b <= L.c || a >= end) continue;
          const va = Math.max(0, a - L.c), vb = Math.min(L.w + g.pad, b - L.c);
          const xa = va <= 0 ? L.x0 - 26 * u : L.x0 + va - 2;
          const xb = L.x0 + vb + (vb >= L.w + g.pad ? 42 * u : 2);
          out.push(this.localBox(it, xa, L.y - it.lh, xb, L.y + it.lh));
        }
        return out;
      }
      const lo = Math.min(wp, s.wipe), hi = Math.max(wp, s.wipe);  // Wegwischen: nur der Streifen unter dem Lappen
      if (lo <= 0) return null;
      for (const L of g.lines) {
        if (rv * g.total <= L.c) continue;
        const xa = L.x0 - 40 * u + lo * (L.w + 90 * u) - 2, xb = L.x0 - 40 * u + hi * (L.w + 90 * u) + 2;
        out.push(this.localBox(it, xa, L.y - it.lh, xb, L.y + it.lh));
      }
      return out;
    }
    if (it.kind === 'circle') {                         // Kreis: nur das neue Stück der Linie
      if (s.rx !== it.rx || s.ry !== it.ry || s.seed !== it.seed || s.a0 !== it.a0) return null;
      if (s.progress === it.progress) return [];
      const pts = this.circlePts(it), M = pts.length - 1;
      const e0 = Math.max(1, Math.floor(clamp(s.progress, 0, 1) * M)), e1 = Math.max(1, Math.floor(clamp(it.progress, 0, 1) * M));
      if (e0 === e1) return [];
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let k = Math.max(0, Math.min(e0, e1) - 1); k <= Math.max(e0, e1); k++) {
        const [x, y] = pts[k];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const m = (it.width || 10) / 2 + 2;
      return [this.localBox(it, x0 - m, y0 - m, x1 + m, y1 + m)];
    }
    return null;
  },

  // ---------- Malen ------------------------------------------------------------
  // Malt alles Geänderte neu. Rückgabe: null = ganzes Bild neu, sonst Liste der
  // geänderten Rechtecke [x0, y0, x1, y1] (nur die müssen zur Grafikkarte).
  render() {
    const W = this.canvas.width, H = this.canvas.height;
    if (!this.pattern) this.pattern = this.ctx.createPattern(this.streak, 'repeat');
    let rects = null;
    if (!this.full) {
      const list = this.rects;
      for (const it of this.touched) {
        if (this.items.get(it.key) !== it) continue;
        const nb = it.alpha > 0 ? this.bbox(it) : null;
        const d = it._bb && nb && it._st ? this.delta(it, it._st) : null;
        if (d) { for (const r of d) list.push(r); } else { if (it._bb) list.push(it._bb); if (nb) list.push(nb); }
        it._bb = nb; it._st = this.snapshot(it);
      }
      rects = this.merge(list);
      let area = 0;
      for (const r of rects) area += (r[2] - r[0]) * (r[3] - r[1]);
      if (area > W * H * 0.6) rects = null;
    }
    this.touched.clear(); this.rects = [];
    if (!rects) {
      for (const it of this.items.values()) { it._bb = it.alpha > 0 ? this.bbox(it) : null; it._st = this.snapshot(it); }
      this.paint(0, 0, W, H);
      this.full = false;
      return null;
    }
    for (const r of rects) this.paint(r[0], r[1], r[2] - r[0], r[3] - r[1]);
    return rects;
  },
  // überlappende Rechtecke zusammenfassen
  merge(list) {
    const out = [];
    for (const r0 of list) {
      if (!r0 || r0[2] <= r0[0] || r0[3] <= r0[1]) continue;
      let r = r0.slice(), hit = true;
      while (hit) {
        hit = false;
        for (let i = 0; i < out.length; i++) {
          const o = out[i];
          if (o[0] <= r[2] && r[0] <= o[2] && o[1] <= r[3] && r[1] <= o[3]) {
            r = [Math.min(r[0], o[0]), Math.min(r[1], o[1]), Math.max(r[2], o[2]), Math.max(r[3], o[3])];
            out.splice(i, 1); hit = true; break;
          }
        }
      }
      out.push(r);
    }
    return out;
  },
  // Ausschnitt (x, y, w, h) neu malen (durchsichtig – das Porzellan kommt im 3D-Bild dazu)
  paint(rx, ry, rw, rh) {
    if (rw <= 0 || rh <= 0) return;
    const x = this.ctx;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.save();
    x.beginPath(); x.rect(rx, ry, rw, rh); x.clip();
    x.clearRect(rx, ry, rw, rh);
    for (const it of this.items.values()) {
      const b = it._bb;
      if (it.alpha <= 0 || !b || b[0] >= rx + rw || b[2] <= rx || b[1] >= ry + rh || b[3] <= ry) continue;
      if (it.kind === 'text') this.drawText(x, it);
      else if (it.kind === 'circle') this.drawCircle(x, it);
      else if (it.kind === 'line') this.drawLine(x, it);
    }
    // Filzstift-Struktur: feine hellere Streifen in der Farbe
    x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = 0.3;
    x.fillStyle = this.pattern;
    x.fillRect(rx, ry, rw, rh);
    x.restore();
  },
  drawText(x, it) {
    const g = this.textGeo(it), u = g.u, col = it.color;
    let remain = (it.reveal == null ? 1 : it.reveal) * g.total;
    x.save();
    x.translate(it.cx, it.cy); x.rotate(it.rot || 0);
    x.font = `${it.size}px ${INK_FONT}`; x.textBaseline = 'middle'; x.textAlign = 'left';
    for (const L of g.lines) {
      if (remain <= 0) break;
      const vis = Math.min(L.w + g.pad, remain);
      remain -= L.w + g.pad;
      x.save();
      let left = L.x0 - 24 * u;
      const right = L.x0 + vis;
      let wipeX = null;
      if (it.wipe > 0) { wipeX = L.x0 - 40 * u + it.wipe * (L.w + 90 * u); left = Math.max(left, wipeX); }
      if (right > left) {
        x.beginPath(); x.rect(left, L.y - it.lh, right - left + (vis >= L.w + g.pad ? 40 * u : 0), it.lh * 2); x.clip();
        x.globalAlpha = it.alpha; x.fillStyle = col;
        x.fillText(L.t, L.x0, L.y);
      }
      x.restore();
      if (wipeX != null && it.smudge > 0) {
        x.save();
        x.beginPath(); x.rect(L.x0 - 40 * u, L.y - it.lh, Math.max(0, wipeX - L.x0 + 40 * u), it.lh * 2); x.clip();
        x.fillStyle = col;
        for (let k = 0; k < 4; k++) { x.globalAlpha = it.smudge * 0.05; x.fillText(L.t, L.x0 + (k - 1.5) * 9 * u, L.y + (k % 2 ? 4 : -3) * u); }
        x.restore();
      }
    }
    x.restore();
  },
  drawCircle(x, it) {
    const pts = this.circlePts(it), M = pts.length - 1;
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
