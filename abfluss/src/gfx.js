// ============================================================================
//  gfx.js – Grafik: Waschbecken (pro Pixel beleuchtet), Bälle, Wasserhahn,
//  Marker-Schrift ("Tinte") und Einblendungen im TikTok-Stil.
// ============================================================================

const LIGHT = (() => { const l = Math.hypot(-0.22, -0.2, 1); return [-0.22 / l, -0.2 / l, 1 / l]; })();
const WALL_Y = 168;                       // Fliesen-Rückwand oben (Pixel)
const FAUCET = { x: 540, y: 318, end: 548 };
const UI_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", "Helvetica Neue", Arial, sans-serif';
const INK_FONT = '"Abfluss Marker", "Marker Felt", "Comic Sans MS", cursive';

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function hexRgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgba(rgb, a) { return `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${a})`; }

// Spiegelungen der Umgebung (Decke hell, Lampe, Fenster rechts)
function envLight(rx, ry, rz) {
  if (rz < 0) return 0.16;
  let v = 0.36 + 0.5 * rz;
  const d1 = rx * LIGHT[0] + ry * LIGHT[1] + rz * LIGHT[2];
  v += smooth(0.962, 0.994, d1) * 2.2 + smooth(0.8, 0.975, d1) * 0.3;
  const d2 = rx * 0.66 + ry * 0.2 + rz * 0.72;
  v += smooth(0.935, 0.985, d2) * 1.0;
  const d3 = rx * -0.55 + ry * 0.62 + rz * 0.56;
  v += smooth(0.95, 0.99, d3) * 0.45;
  return v;
}

// Höhe für Licht/Schatten-Berechnung (cm, 0 = Arbeitsplatte)
function renderHeight(x, y) {
  if (y * S < WALL_Y) return 60;
  const rho = rhoAt(x, y);
  if (rho >= 1) return 0;
  const dx = x - DR.x, dy = y - DR.y;
  if (dx * dx + dy * dy < DR.rh * DR.rh) return Z_RING - 3;
  return profileZ(rho);
}

function computeLightGrid() {
  const cell = 8, gw = Math.ceil(W / cell) + 2, gh = Math.ceil(H / cell) + 2;
  const ao = new Float32Array(gw * gh).fill(1), sh = new Float32Array(gw * gh).fill(1);
  const steps = [0.5, 1.1, 1.9, 3, 4.6, 6.8, 9.8, 14, 19];
  const NA = 12, dirs = [];
  for (let k = 0; k < NA; k++) { const a = (k + 0.5) / NA * Math.PI * 2; dirs.push([Math.cos(a), Math.sin(a)]); }
  const Ls = [];
  const jit = [[0, 0], [0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07], [0.05, 0.05], [-0.05, -0.05]];
  for (const [jx, jy] of jit) { const l = Math.hypot(LIGHT[0] + jx, LIGHT[1] + jy, LIGHT[2]); Ls.push([(LIGHT[0] + jx) / l, (LIGHT[1] + jy) / l, LIGHT[2] / l]); }
  const o = [0, 0, 0];
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const x = gx * cell / S, y = gy * cell / S;
      if (y * S < WALL_Y - 8) continue;
      const rho = rhoAt(x, y);
      const z0 = renderHeight(x, y);
      if (rho > 1 + BAS.lip && y * S > WALL_Y + 80) continue;
      let gxs = 0, gys = 0;
      if (rho <= 1) { surfaceAt(x, y, o); gxs = o[1]; gys = o[2]; }
      let vis = 0;
      for (const [dx, dy] of dirs) {
        const tan0 = gxs * dx + gys * dy;
        let maxS = -1e9;
        for (const st of steps) { const s = (renderHeight(x + dx * st, y + dy * st) - z0) / st; if (s > maxS) maxS = s; }
        let a = Math.atan(maxS) - Math.atan(tan0);
        if (a < 0) a = 0;
        const sa = Math.sin(a);
        vis += 1 - sa * sa;
      }
      ao[gy * gw + gx] = vis / NA;
      let lit = 0;
      for (const L of Ls) {
        let blocked = false;
        for (let t = 0.4; t < 40; t *= 1.25) {
          const zx = z0 + L[2] * t;
          if (zx > 1.5) break;
          if (renderHeight(x + L[0] * t, y + L[1] * t) > zx + 0.05) { blocked = true; break; }
        }
        if (!blocked) lit++;
      }
      sh[gy * gw + gx] = lit / Ls.length;
    }
  }
  return { cell, gw, gh, ao, sh };
}
function gridSample(G, arr, px, py) {
  const fx = px / G.cell, fy = py / G.cell;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
  const i = y0 * G.gw + x0;
  return (arr[i] * (1 - ax) + arr[i + 1] * ax) * (1 - ay) + (arr[i + G.gw] * (1 - ax) + arr[i + G.gw + 1] * ax) * ay;
}

function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0), b = hash2(x0 + 1, y0), c = hash2(x0, y0 + 1), d = hash2(x0 + 1, y0 + 1);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

// Erzeugt zwei Bilder: diffus (Grundfarbe+Licht) und Glanz (wird über die Tinte addiert)
function renderBackground() {
  const G = computeLightGrid();
  const cD = makeCanvas(W, H), cS = makeCanvas(W, H);
  const xD = cD.getContext('2d'), xS = cS.getContext('2d');
  const imD = xD.createImageData(W, H), imS = xS.createImageData(W, H);
  const D = imD.data, SP = imS.data;
  const powU = new Float32Array(W), dU = new Float32Array(W), powV = new Float32Array(H), dV = new Float32Array(H);
  for (let px = 0; px < W; px++) {
    const u = ((px + 0.5) / S - BAS.cx) / BAS.a, au = Math.abs(u);
    powU[px] = au > 1e-9 ? Math.pow(au, BP) : 0; dU[px] = au > 1e-9 ? (powU[px] / au) * (u < 0 ? -1 : 1) / BAS.a : 0;
  }
  for (let py = 0; py < H; py++) {
    const v = ((py + 0.5) / S - BAS.cy) / BAS.b, av = Math.abs(v);
    powV[py] = av > 1e-9 ? Math.pow(av, BP) : 0; dV[py] = av > 1e-9 ? (powV[py] / av) * (v < 0 ? -1 : 1) / BAS.b : 0;
  }
  const lipEnd = 1 + BAS.lip, dz1 = profileDZ(1);
  const [Lx, Ly, Lz] = LIGHT;
  const TILE = 132;
  for (let py = 0; py < H; py++) {
    const y = (py + 0.5) / S;
    for (let px = 0; px < W; px++) {
      const x = (px + 0.5) / S, i = (py * W + px) * 4;
      let r, g, b, sr = 0;
      const grain = (hash2(px, py) - 0.5) * 0.018;
      if (py < WALL_Y) {
        // glänzende Fliesen an der Wand
        const tx = (px + 40) % TILE, ty = (py + 52) % TILE;
        const grout = tx < 3 || ty < 3;
        let v = grout ? 0.7 : 0.905 - 0.03 * (ty / TILE) + 0.02 * (tx / TILE);
        if (!grout && (tx < 7 || ty < 7)) v += 0.035;
        if (!grout && (tx > TILE - 6 || ty > TILE - 6)) v -= 0.035;
        v *= 0.84 + 0.16 * (py / WALL_Y);
        v *= 1 - 0.3 * Math.exp(-(WALL_Y - py) / 10);
        r = v * 0.985; g = v * 0.99; b = v;
        if (!grout && ty > 18 && ty < 46 && tx > 24 && tx < 90) sr = 0.05;
      } else {
        const s = powU[px] + powV[py];
        const rho = s > 1e-14 ? Math.pow(s, BIP) : 0;
        const dx = x - DR.x, dy = y - DR.y, dr = Math.sqrt(dx * dx + dy * dy);
        // Porzellan bzw. Arbeitsplatte
        let nx = 0, ny = 0, nz = 1, isCounter = rho >= lipEnd, cov = 1;
        if (!isCounter) {
          const k = s > 1e-14 ? rho / s : 0, drx = k * dU[px], dry = k * dV[py];
          if (rho <= 1) {
            const dz = profileDZ(rho), gx = dz * drx, gy = dz * dry, inv = 1 / Math.sqrt(1 + gx * gx + gy * gy);
            nx = -gx * inv; ny = -gy * inv; nz = inv;
          } else {
            const gl = Math.hypot(drx, dry) || 1, t = (rho - 1) / BAS.lip;
            const th = Math.atan(dz1 * gl) * Math.pow(1 - t, 1.15);
            nx = -drx / gl * Math.sin(th); ny = -dry / gl * Math.sin(th); nz = Math.cos(th);
          }
          cov = clamp((lipEnd - rho) * 520, 0, 1);
        }
        const ao = gridSample(G, G.ao, px, py), sh = gridSample(G, G.sh, px, py);
        const ndl = Math.max(0, nx * Lx + ny * Ly + nz * Lz);
        // Arbeitsplatte (heller Quarz mit Sprenkeln)
        let cr, cg, cb;
        {
          const m = vnoise(px / 55, py / 55) * 0.6 + vnoise(px / 13, py / 13) * 0.4;
          let alb = 0.875 + (m - 0.5) * 0.04;
          const h = hash2(px * 3 + 7, py * 5 + 1);
          if (h < 0.006) alb -= 0.22 + h * 20; else if (h > 0.996) alb += 0.06;
          const lightC = 0.56 * Lz * sh + 0.5 * ao;
          const wallAO = 1 - 0.32 * Math.exp(-(py - WALL_Y) / 16);
          const v = alb * lightC * wallAO;
          cr = v * 0.995; cg = v * 0.99; cb = v * 0.975;
        }
        // Porzellan
        let pr, pg, pb, ps = 0;
        {
          const alb = 0.965;
          const amb = 0.5 * ao * (0.62 + 0.38 * nz) + 0.07 * (1 - nz);
          const v = alb * (0.56 * ndl * sh + amb);
          const cool = 1 - ao;
          pr = v * (1 - 0.03 * cool); pg = v * (1 - 0.012 * cool); pb = v * (1 + 0.025 * cool);
          const Rx = 2 * nz * nx, Ry = 2 * nz * ny, Rz = 2 * nz * nz - 1;
          const F = 0.045 + 0.955 * Math.pow(1 - nz, 5);
          const env = envLight(Rx, Ry, Rz);
          ps = F * (env * (0.45 + 0.55 * ao)) * (0.55 + 0.45 * sh) * 0.85 + 0.012 * nz;
        }
        r = pr * cov + cr * (1 - cov); g = pg * cov + cg * (1 - cov); b = pb * cov + cb * (1 - cov);
        sr = ps * cov;
        // Abfluss: Chromring und Loch
        if (dr < DR.rf + 0.08) {
          const ux = dr > 1e-6 ? dx / dr : 1, uy = dr > 1e-6 ? dy / dr : 0;
          // Loch
          let hr, hg, hb;
          {
            const t = dr / DR.rh;
            let v = 0.03 + 0.05 * t * t * t;
            const ca = Math.cos(0.35), sa = Math.sin(0.35);
            const lx = dx * ca - dy * sa, ly = dx * sa + dy * ca;
            if ((Math.abs(lx) < 0.12 || Math.abs(ly) < 0.12) && t < 0.93) v = 0.085 + 0.03 * (lx < 0 ? 1 : 0);
            if (dr < 0.34) v = 0.1 + 0.05 * (1 - dr / 0.34);
            const rim = smooth(0.78, 1, t) * Math.max(0, -(ux * Lx + uy * Ly) / Math.hypot(Lx, Ly)) * 0.16;
            v += rim;
            hr = v; hg = v; hb = v * 1.05;
          }
          // Chrom
          let mr, mg, mb;
          {
            const sN = (dr - DR.rh) / (DR.rf - DR.rh);
            let th;
            if (sN < 0.14) th = -0.95 + sN / 0.14 * 0.7;
            else if (sN < 0.9) th = -0.25 + (sN - 0.14) / 0.76 * 0.55;
            else th = 0.3 + (sN - 0.9) / 0.1 * 0.55;
            const snt = Math.sin(th), nnz = Math.cos(th), nnx = ux * snt, nny = uy * snt;
            const Rx = 2 * nnz * nnx, Ry = 2 * nnz * nny, Rz = 2 * nnz * nnz - 1;
            let c = 0.1 + 0.62 * smooth(0.05, 0.95, Rz) + 0.08 * vnoise(Math.atan2(dy, dx) * 9, dr * 3);
            const d1 = Rx * Lx + Ry * Ly + Rz * Lz;
            c += smooth(0.93, 0.99, d1) * 1.4;
            const d2 = Rx * 0.66 + Ry * 0.2 + Rz * 0.72;
            c += smooth(0.9, 0.98, d2) * 0.7;
            c *= 0.75 + 0.25 * ao;
            mr = c * 0.86; mg = c * 0.88; mb = c * 0.92;
            if (sN > 0.95) { const f = 1 - (sN - 0.95) / 0.05 * 0.35; mr *= f; mg *= f; mb *= f; }
          }
          const aIn = clamp((dr - DR.rh) * S + 0.5, 0, 1);       // Loch -> Ring
          const aOut = clamp((DR.rf - dr) * S + 0.5, 0, 1);      // Ring -> Porzellan
          const rr = hr * (1 - aIn) + mr * aIn, rg = hg * (1 - aIn) + mg * aIn, rb = hb * (1 - aIn) + mb * aIn;
          r = rr * aOut + r * (1 - aOut); g = rg * aOut + g * (1 - aOut); b = rb * aOut + b * (1 - aOut);
          sr *= 1 - aOut;
          // feine Fuge um den Ring
          const gap = Math.exp(-Math.pow((dr - DR.rf) * S / 1.3, 2)) * 0.22;
          r *= 1 - gap; g *= 1 - gap; b *= 1 - gap;
        }
      }
      // Vignette wie bei einer Handykamera
      const vx = (px - W / 2) / (W / 2), vy = (py - H * 0.55) / (H * 0.6);
      const vig = 1 - 0.13 * Math.pow(Math.min(1.6, vx * vx + vy * vy), 1.3);
      r = (r * vig + grain) * 255; g = (g * vig + grain) * 255; b = (b * vig + grain) * 255;
      D[i] = r > 255 ? 255 : r < 0 ? 0 : r; D[i + 1] = g > 255 ? 255 : g < 0 ? 0 : g; D[i + 2] = b > 255 ? 255 : b < 0 ? 0 : b; D[i + 3] = 255;
      const sv = Math.min(255, sr * vig * 255);
      SP[i] = sv; SP[i + 1] = sv; SP[i + 2] = sv * 1.02 > 255 ? 255 : sv * 1.02; SP[i + 3] = 255;
    }
  }
  xD.putImageData(imD, 0, 0); xS.putImageData(imS, 0, 0);
  drawDroplets(xD, xS);
  drawOverflow(xD);
  return { diffuse: cD, spec: cS };
}

// ein paar Wassertropfen im Becken
function drawDroplets(xD, xS) {
  const rnd = mulberry32(4242);
  let n = 0, guard = 0;
  while (n < 22 && guard++ < 500) {
    const x = BAS.cx + (rnd() * 2 - 1) * BAS.a, y = BAS.cy + (rnd() * 2 - 1) * BAS.b;
    const rho = rhoAt(x, y);
    if (rho > 0.9 || rho < 0.12) continue;
    if (Math.abs(y - BAS.cy) < 6 && Math.abs(x - BAS.cx) > 4) { if (rnd() < 0.7) continue; }
    n++;
    const px = x * S, py = y * S, r = 2.5 + rnd() * 5.5, el = 1 + rnd() * 0.8;
    const ang = Math.atan2(BAS.cy - y, BAS.cx - x);
    xD.save(); xD.translate(px, py); xD.rotate(ang); xD.scale(el, 1);
    let gr = xD.createRadialGradient(-r * 0.25, -r * 0.25, 0, 0, 0, r);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.7, 'rgba(60,70,80,0.06)'); gr.addColorStop(0.95, 'rgba(40,50,60,0.2)'); gr.addColorStop(1, 'rgba(40,50,60,0)');
    xD.fillStyle = gr; xD.beginPath(); xD.arc(0, 0, r, 0, Math.PI * 2); xD.fill();
    xD.restore();
    xS.save(); xS.translate(px, py); xS.rotate(ang); xS.scale(el, 1);
    gr = xS.createRadialGradient(-r * 0.35, -r * 0.35, 0, -r * 0.35, -r * 0.35, r * 0.45);
    gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    xS.fillStyle = gr; xS.beginPath(); xS.arc(-r * 0.35, -r * 0.35, r * 0.45, 0, Math.PI * 2); xS.fill();
    gr = xS.createRadialGradient(r * 0.35, r * 0.35, 0, r * 0.35, r * 0.35, r * 0.5);
    gr.addColorStop(0, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    xS.fillStyle = gr; xS.beginPath(); xS.arc(r * 0.35, r * 0.35, r * 0.5, 0, Math.PI * 2); xS.fill();
    xS.restore();
  }
}

// Überlauf-Öffnung vorne im Becken
function drawOverflow(x) {
  const cx = BAS.cx * S, cy = (BAS.cy + BAS.b * 0.9) * S;
  x.save(); x.translate(cx, cy);
  let g = x.createLinearGradient(0, -14, 0, 14);
  g.addColorStop(0, '#f4f6f8'); g.addColorStop(0.45, '#8e959e'); g.addColorStop(0.55, '#c9ced4'); g.addColorStop(1, '#5c636b');
  x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, 44, 14, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#16181b'; x.beginPath(); x.ellipse(0, 1, 34, 7, 0, 0, Math.PI * 2); x.fill();
  x.restore();
}

// Wasserhahn (Chrom), von oben gesehen
function makeFaucet() {
  const c = makeCanvas(W, 640), x = c.getContext('2d');
  const { x: fx, y: fy, end } = FAUCET;
  // Hebel
  x.save(); x.translate(fx, fy); x.rotate(-0.14);
  let g = x.createLinearGradient(-15, 0, 15, 0);
  g.addColorStop(0, '#5d646c'); g.addColorStop(0.3, '#f7f9fb'); g.addColorStop(0.55, '#aab1b9'); g.addColorStop(0.8, '#e9edf1'); g.addColorStop(1, '#4b5158');
  x.fillStyle = g; roundRect(x, -15, -122, 30, 120, 15); x.fill();
  x.restore();
  // Auslauf
  g = x.createLinearGradient(fx - 30, 0, fx + 30, 0);
  g.addColorStop(0, '#3f454c'); g.addColorStop(0.18, '#9aa2aa'); g.addColorStop(0.34, '#fbfcfd'); g.addColorStop(0.5, '#b8bfc6');
  g.addColorStop(0.68, '#e6eaee'); g.addColorStop(0.86, '#7c848c'); g.addColorStop(1, '#353a40');
  x.fillStyle = g; roundRect(x, fx - 30, fy, 60, end - fy, 30); x.fill();
  // Strahlregler
  g = x.createRadialGradient(fx - 6, end - 36, 2, fx, end - 30, 25);
  g.addColorStop(0, '#d6dbe0'); g.addColorStop(0.65, '#8b939b'); g.addColorStop(1, '#4a5057');
  x.fillStyle = g; x.beginPath(); x.arc(fx, end - 30, 24, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#2b2f33'; x.beginPath(); x.arc(fx, end - 30, 17, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(160,168,176,0.55)';
  for (let a = 0; a < 6; a++) for (let r = 4; r < 15; r += 5) { const t = a / 6 * Math.PI * 2 + r; x.beginPath(); x.arc(fx + Math.cos(t) * r, end - 30 + Math.sin(t) * r, 1.4, 0, Math.PI * 2); x.fill(); }
  // Sockel
  g = x.createRadialGradient(fx - 22, fy - 24, 4, fx, fy, 66);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#c9cfd5'); g.addColorStop(0.7, '#6f777f'); g.addColorStop(0.9, '#aab2ba'); g.addColorStop(1, '#4a5057');
  x.fillStyle = g; x.beginPath(); x.arc(fx, fy, 64, 0, Math.PI * 2); x.fill();
  g = x.createRadialGradient(fx - 14, fy - 16, 2, fx, fy, 46);
  g.addColorStop(0, '#fdfdfe'); g.addColorStop(0.5, '#b4bbc2'); g.addColorStop(1, '#646c74');
  x.fillStyle = g; x.beginPath(); x.arc(fx, fy, 46, 0, Math.PI * 2); x.fill();
  // Glanzstreifen
  x.strokeStyle = 'rgba(255,255,255,0.75)'; x.lineWidth = 4; x.beginPath(); x.arc(fx, fy, 56, Math.PI * 1.05, Math.PI * 1.45); x.stroke();
  return c;
}
function drawFaucetShadow(x) {
  const { x: fx, y: fy, end } = FAUCET;
  x.save();
  x.filter = 'none';
  x.shadowColor = 'rgba(20,26,34,0.32)'; x.shadowBlur = 26; x.shadowOffsetX = 2000 + 34; x.shadowOffsetY = 30;
  x.fillStyle = '#000';
  x.beginPath(); x.arc(fx - 2000, fy, 62, 0, Math.PI * 2); x.fill();
  roundRect(x, fx - 2000 - 28, fy, 56, end - fy + 26, 28); x.fill();
  x.restore();
}

function roundRect(x, l, t, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r);
  x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath();
}

// Whiteboard-Marker, die auf der Ablage liegen
function drawMarker(x, cx, cy, ang, capHex, label) {
  x.save(); x.translate(cx, cy); x.rotate(ang);
  x.shadowColor = 'rgba(20,26,34,0.28)'; x.shadowBlur = 12; x.shadowOffsetX = 6; x.shadowOffsetY = 8;
  let g = x.createLinearGradient(0, -19, 0, 19);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#f1f2f4'); g.addColorStop(0.75, '#c9ccd1'); g.addColorStop(1, '#9ba0a6');
  x.fillStyle = g; roundRect(x, -110, -18, 175, 36, 9); x.fill();
  x.shadowColor = 'transparent';
  const cap = hexRgb(capHex);
  g = x.createLinearGradient(0, -21, 0, 21);
  g.addColorStop(0, rgba(cap.map(v => Math.min(255, v + 70)), 1)); g.addColorStop(0.4, rgba(cap, 1)); g.addColorStop(1, rgba(cap.map(v => v * 0.55), 1));
  x.fillStyle = g; roundRect(x, 58, -20, 70, 40, 10); x.fill();
  x.fillRect(118, -8, 22, 16);
  x.fillStyle = rgba(cap, 0.95); roundRect(x, -100, -11, 54, 22, 4); x.fill();
  x.fillStyle = rgba(cap, 1); x.fillRect(-118, -12, 10, 24);
  x.fillStyle = 'rgba(40,44,50,0.55)'; x.font = `700 15px ${UI_FONT}`; x.textBaseline = 'middle';
  x.fillText(label, -38, 1);
  x.fillStyle = 'rgba(255,255,255,0.55)'; x.fillRect(-104, -15, 150, 3);
  x.restore();
}

// ---------- Ball-Sprite (pro Pixel beleuchteter Tischtennisball) ----------
const SPR = 100;
function makeBallSprites(hex) {
  const size = SPR * 2 + 8, c = makeCanvas(size, size), x = c.getContext('2d'), im = x.createImageData(size, size), d = im.data;
  const base = hexRgb(hex).map(v => v / 255);
  const lum = 0.3 * base[0] + 0.59 * base[1] + 0.11 * base[2];
  const [Lx, Ly, Lz] = [-0.36, -0.34, 0.87];
  const hx = Lx, hy = Ly, hz = Lz + 1, hl = Math.hypot(hx, hy, hz);
  const H3 = [hx / hl, hy / hl, hz / hl];
  const c0 = size / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const nx = (px + 0.5 - c0) / SPR, ny = (py + 0.5 - c0) / SPR, r2 = nx * nx + ny * ny, r = Math.sqrt(r2);
      const a = clamp((1 - r) * SPR + 0.5, 0, 1);
      if (a <= 0) continue;
      const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, r2)));
      const ndl = nx * Lx + ny * Ly + nz * Lz;
      const wrap = Math.max(0, (ndl + 0.3) / 1.3);
      const amb = 0.36 + 0.2 * (1 - nz);
      const sss = 0.22 * Math.pow(1 - nz, 2) * (1 - Math.max(0, ndl));
      const ndh = Math.max(0, nx * H3[0] + ny * H3[1] + nz * H3[2]);
      const spec = 0.3 * Math.pow(ndh, 70) + 0.09 * Math.pow(ndh, 9);
      const rim = 0.07 * Math.pow(1 - nz, 3);
      const k = amb + 0.78 * Math.pow(wrap, 1.2);
      const o = (py * size + px) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const sat = base[ch] * (1 + 0.25 * (base[ch] - lum));
        let v = base[ch] * k + sat * sss + spec + rim;
        d[o + ch] = clamp(v, 0, 1) * 255;
      }
      d[o + 3] = a * 255;
    }
  }
  x.putImageData(im, 0, 0);
  const levels = [c];
  for (const rad of [3, 6, 11]) levels.push(blurCanvas(c, rad));
  return levels;
}
function blurCanvas(src, rad) {
  const w = src.width, h = src.height, c = makeCanvas(w, h), x = c.getContext('2d');
  const im = src.getContext('2d').getImageData(0, 0, w, h), d = im.data;
  const n = w * h, R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), A = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = d[i * 4 + 3] / 255; R[i] = d[i * 4] * a; G[i] = d[i * 4 + 1] * a; B[i] = d[i * 4 + 2] * a; A[i] = a; }
  const tmp = new Float32Array(n);
  const pass = (arr, horiz) => {
    const len = horiz ? w : h, lines = horiz ? h : w, r = Math.max(1, Math.round(rad / 1.7));
    for (let l = 0; l < lines; l++) {
      let acc = 0;
      const idx = (k) => horiz ? l * w + clamp(k, 0, w - 1) : clamp(k, 0, h - 1) * w + l;
      for (let k = -r; k <= r; k++) acc += arr[idx(k)];
      for (let k = 0; k < len; k++) {
        tmp[horiz ? l * w + k : k * w + l] = acc / (2 * r + 1);
        acc += arr[idx(k + r + 1)] - arr[idx(k - r)];
      }
    }
    arr.set(tmp);
  };
  for (const arr of [R, G, B, A]) for (let p = 0; p < 3; p++) { pass(arr, true); pass(arr, false); }
  for (let i = 0; i < n; i++) {
    const a = A[i];
    d[i * 4 + 3] = a * 255;
    if (a > 1e-4) { d[i * 4] = R[i] / a; d[i * 4 + 1] = G[i] / a; d[i * 4 + 2] = B[i] / a; }
  }
  x.putImageData(im, 0, 0);
  return c;
}
function makeShadowSprite() {
  const c = makeCanvas(128, 128), x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 10; i++) { const t = i / 10; g.addColorStop(t, `rgba(18,24,32,${(Math.exp(-t * t * 3.2) - Math.exp(-3.2)) / (1 - Math.exp(-3.2))})`); }
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return c;
}

function qrot(q, vx, vy, vz, out) {
  const { qw: w, qx: x, qy: y, qz: z } = q;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
  return out;
}

const CAM = { H: 75, ref: Z_REST };
function ballScale(z) { return clamp((CAM.H - CAM.ref) / (CAM.H - z), 0.8, 3.2); }

// Aufdruck (Sterne + Naht) dreht sich mit dem Ball
const _v = [0, 0, 0], _e1 = [0, 0, 0], _e2 = [0, 0, 0];
function drawBallPrint(x, st, R, alpha) {
  x.save();
  x.beginPath(); x.arc(0, 0, R * 0.985, 0, Math.PI * 2); x.clip();
  // Naht
  x.lineWidth = Math.max(1, R * 0.045); x.lineCap = 'round';
  let prev = null;
  for (let k = 0; k <= 48; k++) {
    const a = k / 48 * Math.PI * 2;
    qrot(st, Math.cos(a), Math.sin(a), 0, _v);
    const p = [_v[0] * R, _v[1] * R, _v[2]];
    if (prev && p[2] > 0.02 && prev[2] > 0.02) {
      x.strokeStyle = `rgba(0,0,0,${0.13 * alpha * Math.min(1, (p[2] + prev[2]) * 1.5)})`;
      x.beginPath(); x.moveTo(prev[0], prev[1]); x.lineTo(p[0], p[1]); x.stroke();
    }
    prev = p;
  }
  // Logo-Aufdrucke
  const marks = [[1, '★★★', 0.34], [-1, '40+', 0.3]];
  for (const [sgn, txt, sz] of marks) {
    qrot(st, sgn, 0, 0, _v);
    if (_v[2] < 0.12) continue;
    qrot(st, 0, sgn, 0, _e1); qrot(st, 0, 0, 1, _e2);
    const s = R * sz / 40;
    x.save();
    x.transform(_e1[0] * s, _e1[1] * s, _e2[0] * s, _e2[1] * s, _v[0] * R * 0.97, _v[1] * R * 0.97);
    x.fillStyle = `rgba(22,22,28,${0.62 * alpha * Math.min(1, (_v[2] - 0.12) * 3)})`;
    x.font = `800 30px ${UI_FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(txt, 0, 0);
    x.restore();
  }
  x.restore();
}

// ---------- Tinte (Marker-Schrift auf dem Porzellan) ----------
const Ink = {
  canvas: null, ctx: null, items: new Map(), dirty: true, streak: null, measure: null,
  init() {
    this.canvas = makeCanvas(W, H); this.ctx = this.canvas.getContext('2d');
    this.measure = makeCanvas(8, 8).getContext('2d');
    const sc = makeCanvas(512, 512), sx = sc.getContext('2d'), rnd = mulberry32(77);
    for (let i = 0; i < 900; i++) {
      const y = rnd() * 512, x0 = rnd() * 512, len = 20 + rnd() * 160;
      sx.strokeStyle = `rgba(0,0,0,${0.08 + rnd() * 0.45})`; sx.lineWidth = 0.6 + rnd() * 1.6;
      sx.beginPath(); sx.moveTo(x0, y); sx.lineTo(x0 + len, y + (rnd() - 0.5) * 6); sx.stroke();
    }
    for (let i = 0; i < 2500; i++) { sx.fillStyle = `rgba(0,0,0,${rnd() * 0.5})`; sx.fillRect(rnd() * 512, rnd() * 512, 1.2, 1.2); }
    this.streak = sc;
  },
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
    const x = this.ctx;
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
    x.globalAlpha = 0.32;
    x.fillStyle = x.createPattern(this.streak, 'repeat');
    x.fillRect(0, 0, W, H);
    x.restore();
    this.dirty = false;
  },
  drawText(x, it) {
    this.layout(it);
    const n = it.lines.length, pad = 26;
    const total = it.lines.reduce((s, l) => s + l.w + pad, 0);
    let remain = (it.reveal == null ? 1 : it.reveal) * total;
    x.save();
    x.translate(it.cx, it.cy); x.rotate(it.rot || 0);
    x.font = `${it.size}px ${INK_FONT}`; x.textBaseline = 'middle'; x.textAlign = 'left';
    const col = it.color;
    for (let i = 0; i < n; i++) {
      const ln = it.lines[i], y = (i - (n - 1) / 2) * it.lh + it.size * 0.04, x0 = -ln.w / 2 + (i ? (it.indent || 0) : 0);
      if (remain <= 0) break;
      const vis = Math.min(ln.w + pad, remain);
      remain -= ln.w + pad;
      x.save();
      let left = x0 - 24, right = x0 + vis;
      let wipeX = null;
      if (it.wipe > 0) { wipeX = x0 - 40 + it.wipe * (ln.w + 90); left = Math.max(left, wipeX); }
      if (right > left) {
        x.beginPath(); x.rect(left, y - it.lh, right - left + (vis >= ln.w + pad ? 40 : 0), it.lh * 2); x.clip();
        x.globalAlpha = it.alpha; x.fillStyle = col;
        x.fillText(ln.t, x0, y);
      }
      x.restore();
      if (wipeX != null && it.smudge > 0) {
        x.save();
        x.beginPath(); x.rect(x0 - 40, y - it.lh, Math.max(0, wipeX - x0 + 40), it.lh * 2); x.clip();
        x.fillStyle = col;
        for (let k = 0; k < 4; k++) { x.globalAlpha = it.smudge * 0.05; x.fillText(ln.t, x0 + (k - 1.5) * 9, y + (k % 2 ? 4 : -3)); }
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
    for (let k = 0; k <= 12; k++) { const px = -it.w / 2 + w * k / 12, py = Math.sin(k * 0.9 + rnd() * 2) * 1.6; k ? x.lineTo(px, py) : x.moveTo(px, py); }
    x.stroke(); x.restore();
  },
};

// ---------- Einblendungen (TikTok-Stil) ----------
function wrapLines(x, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}
function drawTikTokText(x, text, cx, cy, opt) {
  const size = opt.size || 60, maxW = opt.maxW || 880;
  x.save();
  x.font = `800 ${size}px ${UI_FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  let lines = wrapLines(x, text, maxW);
  let fs = size;
  while (lines.length > 4 && fs > 36) { fs -= 4; x.font = `800 ${fs}px ${UI_FONT}`; lines = wrapLines(x, text, maxW); }
  const lh = fs * 1.22, top = cy - (lines.length - 1) * lh / 2;
  if (opt.style === 'box') {
    x.fillStyle = opt.bg || '#fff';
    for (let i = 0; i < lines.length; i++) {
      const w = x.measureText(lines[i]).width + fs * 0.6;
      roundRect(x, cx - w / 2, top + i * lh - lh / 2 - 1, w, lh + 2, fs * 0.24); x.fill();
    }
    x.fillStyle = opt.fg || '#111';
    for (let i = 0; i < lines.length; i++) x.fillText(lines[i], cx, top + i * lh + fs * 0.03);
  } else {
    x.lineJoin = 'round'; x.lineWidth = fs * 0.16; x.strokeStyle = 'rgba(0,0,0,0.9)';
    x.shadowColor = 'rgba(0,0,0,0.35)'; x.shadowBlur = 12; x.shadowOffsetY = 3;
    for (let i = 0; i < lines.length; i++) x.strokeText(lines[i], cx, top + i * lh);
    x.shadowColor = 'transparent'; x.fillStyle = '#fff';
    for (let i = 0; i < lines.length; i++) x.fillText(lines[i], cx, top + i * lh);
  }
  x.restore();
  return lines.length * lh;
}
