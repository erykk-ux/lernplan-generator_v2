// ============================================================================
//  core.js – reine Logik ohne Bildschirm: Becken-Geometrie, Ball-Physik und
//  Klang-Synthese. Wird beim Bauen in beide HTML-Dateien eingesetzt.
//  Einheiten der Physik: Zentimeter, Sekunden.
// ============================================================================
'use strict';

// ---------- Bühne (Pixel) ----------------------------------------------------
const W = 1080, H = 1920;          // TikTok-Format 9:16
const S = 20;                      // Pixel pro Zentimeter

// ---------- Becken -----------------------------------------------------------
// Ovales Becken (Superellipse), tiefster Punkt ist der Abfluss in der Mitte.
const BAS = { cx: 27, cy: 55, a: 23.5, b: 30, p: 2.4, D: 14, C: 1.6, lip: 0.036 };
const DR = { x: 27, y: 55, rh: 1.65, rf: 3.4 };   // Abfluss: Loch-Radius, Chromring-Radius
const BALL_R = 2.0;                               // Tischtennisball (40 mm)
const WALL_K = 4 * BAS.D - 4 * BAS.C;             // Steigung hinter dem Rand (unsichtbare Wand)
const BP = BAS.p, BIP = 1 / BAS.p;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function smooth(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Höhenprofil entlang des "Superellipsen-Radius" rho (0 = Abfluss, 1 = Rand)
function profileZ(rho) {
  if (rho <= 1) {
    const r3 = rho * rho * rho, r4 = r3 * rho;
    return -BAS.D + BAS.D * r4 + BAS.C * rho * (1 - r4);
  }
  return (rho - 1) * WALL_K;
}
function profileDZ(rho) {
  if (rho <= 1) {
    const r3 = rho * rho * rho, r4 = r3 * rho;
    return 4 * BAS.D * r3 + BAS.C * (1 - 5 * r4);
  }
  return WALL_K;
}

// Oberfläche: out = [z, dz/dx, dz/dy]; Rückgabe: rho
function surfaceAt(x, y, out) {
  const u = (x - BAS.cx) / BAS.a, v = (y - BAS.cy) / BAS.b;
  const au = Math.abs(u), av = Math.abs(v);
  const pu = au > 1e-9 ? Math.pow(au, BP) : 0, pv = av > 1e-9 ? Math.pow(av, BP) : 0;
  const s = pu + pv;
  if (s < 1e-14) { out[0] = -BAS.D; out[1] = 0; out[2] = 0; return 0; }
  const rho = Math.pow(s, BIP);
  const k = rho / s;
  const drx = au > 1e-9 ? k * (pu / au) * (u < 0 ? -1 : 1) / BAS.a : 0;
  const dry = av > 1e-9 ? k * (pv / av) * (v < 0 ? -1 : 1) / BAS.b : 0;
  const dz = profileDZ(rho);
  out[0] = profileZ(rho); out[1] = dz * drx; out[2] = dz * dry;
  return rho;
}
function rhoAt(x, y) {
  const u = Math.abs((x - BAS.cx) / BAS.a), v = Math.abs((y - BAS.cy) / BAS.b);
  return Math.pow(Math.pow(u, BP) + Math.pow(v, BP), BIP);
}
const Z_RING = (() => {             // Höhe der Lochkante (gemittelt)
  const o = [0, 0, 0]; let z = 0;
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; surfaceAt(DR.x + Math.cos(a) * DR.rh, DR.y + Math.sin(a) * DR.rh, o); z += o[0]; }
  return z / 16;
})();
const Z_SEAT = Z_RING + Math.sqrt(BALL_R * BALL_R - DR.rh * DR.rh);   // Ballmitte, wenn er im Abfluss sitzt
const Z_REST = profileZ(0.06) + BALL_R;                                // Ballmitte auf dem Beckenboden

// ---------- Physik -----------------------------------------------------------
const PHYS = {
  dt: 1 / 360, sub: 3,            // 360 Schritte/s, jeder 3. Schritt wird gespeichert (120 Bilder/s)
  g: 981,
  mu: 0.45, muMetal: 0.3, muBall: 0.12,
  drag: 0.0012,                   // Luftwiderstand (leichter Hohlball)
  crr: 0.009,                     // Rollwiderstand
  spinDamp: 1.6,
  eBall: 0.86,
};
const SNAP_HZ = 120;
const FR = 10;                    // Werte pro Ball und Bild: x y z qw qx qy qz rollV typ kontakt

function restitution(vn) {
  if (vn < 5.5) return 0;
  if (vn < 16) return 0.86 * (vn - 5.5) / 10.5;
  return Math.max(0.74, 0.885 - 0.0004 * vn);
}

function randomQuat(rnd) {
  const u1 = rnd(), u2 = rnd() * Math.PI * 2, u3 = rnd() * Math.PI * 2;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
}

function makeSim(seed, opts) {
  opts = opts || {};
  const rnd = mulberry32((seed >>> 0) || 1);
  const maxT = opts.maxT || 16;
  // Abwurf: beide Bälle zusammen aus der Hand, etwas neben dem Abfluss, mit leichtem Schwung
  const ia = rnd() * Math.PI * 2, ir = (opts.r0 || [0.22, 0.55]);
  const rr = ir[0] + rnd() * (ir[1] - ir[0]);
  const ccx = BAS.cx + Math.cos(ia) * rr * BAS.a, ccy = BAS.cy + Math.sin(ia) * rr * BAS.b;
  const sw = (opts.swirl || [10, 45]), sv = (sw[0] + rnd() * (sw[1] - sw[0])) * (rnd() < 0.5 ? -1 : 1);
  const rv = (rnd() * 2 - 1) * 18;
  const cvx = -Math.sin(ia) * sv + Math.cos(ia) * rv, cvy = Math.cos(ia) * sv + Math.sin(ia) * rv;
  const ang = rnd() * Math.PI * 2, sep = 4.25 + rnd() * 1.8;
  const z0 = 23 + rnd() * 7;
  const balls = [];
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, q = randomQuat(rnd);
    balls.push({
      i, x: ccx + Math.cos(ang) * sep * 0.5 * s, y: ccy + Math.sin(ang) * sep * 0.5 * s,
      z: z0 + (rnd() * 2 - 1) * 2.5,
      vx: cvx + (rnd() * 2 - 1) * 12, vy: cvy + (rnd() * 2 - 1) * 12, vz: -rnd() * 35,
      wx: (rnd() * 2 - 1) * 25, wy: (rnd() * 2 - 1) * 25, wz: (rnd() * 2 - 1) * 12,
      qw: q[0], qx: q[1], qy: q[2], qz: q[3],
      touch: 0, contact: 0, ctype: 0, nx: 0, ny: 0, nz: 1, rollV: 0,
      inSince: -1, wasOver: false, maxRho: 0,
    });
  }
  const sim = {
    seed, t: 0, step: 0, balls, maxT, post: opts.post == null ? 3.2 : opts.post,
    crr: opts.crr || PHYS.crr,
    winner: -1, tWin: 0, invalid: '', done: false,
    nearMiss: [], ringHits: [0, 0], loserDist: 99,
    rec: null,
  };
  if (opts.record) {
    const n = Math.ceil((maxT + 1) * SNAP_HZ) + 4;
    sim.rec = { n: 0, frames: new Float32Array(n * 2 * FR), events: [] };
    recordFrame(sim);
  }
  return sim;
}

function integrateQuat(b, dt) {
  const h = 0.5 * dt;
  const qw = b.qw, qx = b.qx, qy = b.qy, qz = b.qz;
  b.qw += h * (-b.wx * qx - b.wy * qy - b.wz * qz);
  b.qx += h * (b.wx * qw + b.wy * qz - b.wz * qy);
  b.qy += h * (b.wy * qw + b.wz * qx - b.wx * qz);
  b.qz += h * (b.wz * qw + b.wx * qy - b.wy * qx);
  const n = 1 / Math.sqrt(b.qw * b.qw + b.qx * b.qx + b.qy * b.qy + b.qz * b.qz);
  b.qw *= n; b.qx *= n; b.qy *= n; b.qz *= n;
}

// Kontakt auflösen: Normale n (zeigt vom Hindernis zur Ballmitte), Eindringtiefe pen
function resolveContact(sim, b, nx, ny, nz, pen, type) {
  b.x += nx * pen; b.y += ny * pen; b.z += nz * pen;
  b.touch = type; b.nx = nx; b.ny = ny; b.nz = nz;
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  if (vn >= 0) return;
  const e = restitution(-vn);
  const jn = -(1 + e) * vn;
  b.vx += nx * jn; b.vy += ny * jn; b.vz += nz * jn;
  // Reibung am Kontaktpunkt (Hohlkugel: I = 2/3 m r²)
  const R = BALL_R, rcx = -R * nx, rcy = -R * ny, rcz = -R * nz;
  const cvx = b.vx + (b.wy * rcz - b.wz * rcy);
  const cvy = b.vy + (b.wz * rcx - b.wx * rcz);
  const cvz = b.vz + (b.wx * rcy - b.wy * rcx);
  const cvn = cvx * nx + cvy * ny + cvz * nz;
  let tx = cvx - cvn * nx, ty = cvy - cvn * ny, tz = cvz - cvn * nz;
  const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
  if (vt > 1e-7) {
    tx /= vt; ty /= vt; tz /= vt;
    const K2 = (2 / 3) * R * R;
    const mu = type === 1 ? PHYS.mu : PHYS.muMetal;
    const jt = Math.min(vt / (1 + R * R / K2), mu * jn);
    const fx = -tx * jt, fy = -ty * jt, fz = -tz * jt;
    b.vx += fx; b.vy += fy; b.vz += fz;
    b.wx += (rcy * fz - rcz * fy) / K2;
    b.wy += (rcz * fx - rcx * fz) / K2;
    b.wz += (rcx * fy - rcy * fx) / K2;
  }
  if (type === 3 && -vn > 4) sim.ringHits[b.i]++;
  if (sim.rec && -vn > (type === 1 ? 7 : 4.5)) {
    sim.rec.events.push({ t: sim.t, i: b.i, type, vn: -vn, vt, x: b.x, y: b.y });
  }
}

const _surf = [0, 0, 0];
function collideSurface(sim, b) {
  surfaceAt(b.x, b.y, _surf);
  const gx = _surf[1], gy = _surf[2];
  const inv = 1 / Math.sqrt(1 + gx * gx + gy * gy);
  const dist = (b.z - _surf[0]) * inv;
  if (dist >= BALL_R) return;
  const nx = -gx * inv, ny = -gy * inv, nz = inv;
  const px = b.x - nx * BALL_R - DR.x, py = b.y - ny * BALL_R - DR.y;
  const dd = Math.sqrt(px * px + py * py);
  if (dd < DR.rh) return;                       // unter dem Ball ist das Loch
  resolveContact(sim, b, nx, ny, nz, BALL_R - dist, dd < DR.rf ? 2 : 1);
}

function collideRing(sim, b) {
  const dx = b.x - DR.x, dy = b.y - DR.y, q = Math.sqrt(dx * dx + dy * dy);
  if (q > DR.rh + BALL_R) return;
  let ux = 1, uy = 0;
  if (q > 1e-6) { ux = dx / q; uy = dy / q; }
  for (let s = 1; s >= -1; s -= 2) {
    const cx = DR.x + ux * DR.rh * s, cy = DR.y + uy * DR.rh * s;
    const ex = b.x - cx, ey = b.y - cy, ez = b.z - Z_RING;
    const L = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (L < BALL_R && L > 1e-6) resolveContact(sim, b, ex / L, ey / L, ez / L, BALL_R - L, 3);
  }
}

function collideBalls(sim, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const L = Math.sqrt(dx * dx + dy * dy + dz * dz), R2 = BALL_R * 2;
  if (L >= R2 || L < 1e-6) return;
  const nx = dx / L, ny = dy / L, nz = dz / L, pen = (R2 - L) * 0.5;
  a.x -= nx * pen; a.y -= ny * pen; a.z -= nz * pen;
  b.x += nx * pen; b.y += ny * pen; b.z += nz * pen;
  const vrel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
  if (vrel >= 0) return;
  const e = -vrel < 4 ? 0 : PHYS.eBall;
  const j = -(1 + e) * vrel * 0.5;
  a.vx -= nx * j; a.vy -= ny * j; a.vz -= nz * j;
  b.vx += nx * j; b.vy += ny * j; b.vz += nz * j;
  // etwas Reibung zwischen den Bällen (überträgt Drall)
  const R = BALL_R;
  const tvx = (b.vx - a.vx) - R * ((a.wy + b.wy) * nz - (a.wz + b.wz) * ny);
  const tvy = (b.vy - a.vy) - R * ((a.wz + b.wz) * nx - (a.wx + b.wx) * nz);
  const tvz = (b.vz - a.vz) - R * ((a.wx + b.wx) * ny - (a.wy + b.wy) * nx);
  const tn = tvx * nx + tvy * ny + tvz * nz;
  let tx = tvx - tn * nx, ty = tvy - tn * ny, tz = tvz - tn * nz;
  const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
  if (vt > 1e-6) {
    tx /= vt; ty /= vt; tz /= vt;
    const jt = Math.min(vt * 0.2, PHYS.muBall * j);
    a.vx += tx * jt; a.vy += ty * jt; a.vz += tz * jt;
    b.vx -= tx * jt; b.vy -= ty * jt; b.vz -= tz * jt;
    const K2 = (2 / 3) * R * R, f = R * jt / K2;
    a.wx += (ny * tz - nz * ty) * f; a.wy += (nz * tx - nx * tz) * f; a.wz += (nx * ty - ny * tx) * f;
    b.wx += (ny * tz - nz * ty) * f; b.wy += (nz * tx - nx * tz) * f; b.wz += (nx * ty - ny * tx) * f;
  }
  if (sim.rec && -vrel > 5) {
    sim.rec.events.push({ t: sim.t, i: -1, type: 4, vn: -vrel, vt, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
}

function stepSim(sim) {
  const dt = PHYS.dt, B = sim.balls;
  for (let k = 0; k < 2; k++) {
    const b = B[k];
    b.vz -= PHYS.g * dt;
    const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
    const dk = 1 - PHYS.drag * sp * dt;
    b.vx *= dk; b.vy *= dk; b.vz *= dk;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    integrateQuat(b, dt);
    b.touch = 0;
  }
  for (let k = 0; k < 2; k++) { collideSurface(sim, B[k]); collideRing(sim, B[k]); }
  collideBalls(sim, B[0], B[1]);
  for (let k = 0; k < 2; k++) {
    const b = B[k];
    if (b.touch) {
      const vn = b.vx * b.nx + b.vy * b.ny + b.vz * b.nz;
      const tx = b.vx - vn * b.nx, ty = b.vy - vn * b.ny, tz = b.vz - vn * b.nz;
      const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (vt > 1e-6) {
        const dec = Math.min(vt, sim.crr * PHYS.g * b.nz * dt + 0.08 * vt * dt);
        const f = (vt - dec) / vt;
        b.vx = vn * b.nx + tx * f; b.vy = vn * b.ny + ty * f; b.vz = vn * b.nz + tz * f;
        b.wx *= f; b.wy *= f; b.wz *= f;
      }
      // Drehung um die Hochachse klingt schnell ab
      const wn = b.wx * b.nx + b.wy * b.ny + b.wz * b.nz, d = wn * PHYS.spinDamp * dt;
      b.wx -= b.nx * d; b.wy -= b.ny * d; b.wz -= b.nz * d;
      b.rollV = vt; b.ctype = b.touch; b.contact = 4;
    } else if (b.contact > 0) {
      b.contact--;
      if (!b.contact) b.rollV = 0;
    }
  }
  sim.t += dt; sim.step++;
  trackSim(sim);
  if (sim.rec && sim.step % PHYS.sub === 0) recordFrame(sim);
}

function recordFrame(sim) {
  const r = sim.rec, o = r.n * 2 * FR;
  if (o + 2 * FR > r.frames.length) return;
  for (let k = 0; k < 2; k++) {
    const b = sim.balls[k], j = o + k * FR, f = r.frames;
    f[j] = b.x; f[j + 1] = b.y; f[j + 2] = b.z;
    f[j + 3] = b.qw; f[j + 4] = b.qx; f[j + 5] = b.qy; f[j + 6] = b.qz;
    f[j + 7] = b.contact ? b.rollV : 0; f[j + 8] = b.contact ? b.ctype : 0; f[j + 9] = b.contact ? 1 : 0;
  }
  r.n++;
}

function trackSim(sim) {
  for (let k = 0; k < 2; k++) {
    const b = sim.balls[k];
    const dx = b.x - DR.x, dy = b.y - DR.y, q = Math.sqrt(dx * dx + dy * dy);
    const inHole = q < DR.rh && b.z < Z_SEAT + 1.0;
    if (inHole) { if (b.inSince < 0) b.inSince = sim.t; }
    else {
      if (sim.winner === b.i && !sim.invalid) sim.invalid = 'knocked';
      b.inSince = -1;
    }
    if (sim.winner < 0 && b.inSince >= 0 && sim.t - b.inSince > 0.6) {
      const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
      if (sp < 14) {
        sim.winner = b.i; sim.tWin = b.inSince;
        const o = sim.balls[1 - k];
        sim.loserDist = Math.hypot(o.x - DR.x, o.y - DR.y);
      }
    }
    const over = q < DR.rh + 0.35;
    if (!over && b.wasOver && sim.winner !== b.i) sim.nearMiss.push({ t: sim.t, i: b.i });
    b.wasOver = over;
    const rho = rhoAt(b.x, b.y);
    if (rho > b.maxRho) b.maxRho = rho;
    if (rho > 0.985 && b.z > -0.5 && !sim.invalid) sim.invalid = 'escape';
  }
  if (sim.winner >= 0 && sim.t >= sim.tWin + sim.post) sim.done = true;
  if (sim.t >= sim.maxT) { if (sim.winner < 0 && !sim.invalid) sim.invalid = 'timeout'; sim.done = true; }
  if (sim.invalid) sim.done = true;
}

function* runSim(sim) {
  let n = 0;
  while (!sim.done) {
    stepSim(sim);
    if (++n % 480 === 0) yield 1;
  }
  if (sim.rec) sim.tEnd = (sim.rec.n - 1) / SNAP_HZ;
  return sim;
}

function dramaScore(sim) {
  const w = sim.winner;
  let s = 0, last = -9;
  for (const m of sim.nearMiss) {
    if (m.t > sim.tWin + 0.25) continue;
    s += m.i === w ? 0.8 : 1.3;
    if (m.t > last) last = m.t;
  }
  s = Math.min(s, 6);
  if (last > sim.tWin - 2.2) s += 1.6;                   // knappes Rennen kurz vor Schluss
  s += Math.min(sim.ringHits[0] + sim.ringHits[1], 8) * 0.18;
  if (sim.loserDist < 7) s += 1;
  return s;
}

// Ball 0 und Ball 1 vertauschen (beide Bälle sind physikalisch gleich)
function swapBalls(sim) {
  const f = sim.rec.frames, n = sim.rec.n;
  for (let i = 0; i < n; i++) {
    const o = i * 2 * FR;
    for (let k = 0; k < FR; k++) { const t = f[o + k]; f[o + k] = f[o + FR + k]; f[o + FR + k] = t; }
  }
  for (const e of sim.rec.events) if (e.i >= 0) e.i = 1 - e.i;
  for (const m of sim.nearMiss) m.i = 1 - m.i;
  sim.winner = 1 - sim.winner;
  sim.ringHits.reverse();
}

const LENGTHS = {
  short: { win: [2.2, 4.2], crr: 0.013, r0: [0.22, 0.55], swirl: [10, 45] },
  normal: { win: [3.6, 6.5], crr: 0.009, r0: [0.35, 0.7], swirl: [25, 70] },
  long: { win: [5.8, 10], crr: 0.006, r0: [0.45, 0.8], swirl: [40, 95] },
};

// Sucht eine Simulation mit passender Dauer und möglichst viel Spannung
function* findSim(opt) {
  const L = LENGTHS[opt.length] || LENGTHS.normal;
  const rnd = mulberry32(opt.seed >>> 0);
  const want = opt.drama ? 5 : 1;
  let best = null, bestScore = -1e9, fallback = null, fbDist = 1e9, valid = 0;
  const maxTries = opt.maxTries || 90;
  for (let tries = 0; tries < maxTries; tries++) {
    const seed = (rnd() * 4294967295) >>> 0;
    const sim = makeSim(seed, { record: true, maxT: L.win[1] + 5, crr: L.crr * (0.9 + rnd() * 0.2), r0: L.r0, swirl: L.swirl });
    yield* runSim(sim);
    if (sim.invalid || sim.winner < 0) continue;
    if (sim.tWin < L.win[0] || sim.tWin > L.win[1]) {
      const d = sim.tWin < L.win[0] ? L.win[0] - sim.tWin : sim.tWin - L.win[1];
      if (d < fbDist) { fbDist = d; fallback = sim; }
      continue;
    }
    valid++;
    const sc = (opt.drama ? dramaScore(sim) : 0) + rnd() * 0.6;
    if (sc > bestScore) { bestScore = sc; best = sim; }
    if (valid >= want) break;
  }
  const sim = best || fallback;
  if (!sim) return null;
  if (opt.winner != null && sim.winner !== opt.winner) swapBalls(sim);
  sim.score = bestScore;
  return sim;
}

// Zustand eines Balls zur Zeit t (Sekunden) aus der Aufzeichnung lesen
function simState(sim, t, k, out) {
  const r = sim.rec, f = r.frames;
  let p = t * SNAP_HZ;
  if (p < 0) p = 0;
  if (p > r.n - 1) p = r.n - 1;
  const i0 = Math.floor(p), i1 = Math.min(r.n - 1, i0 + 1), a = p - i0;
  const o0 = i0 * 2 * FR + k * FR, o1 = i1 * 2 * FR + k * FR;
  out.x = f[o0] + (f[o1] - f[o0]) * a;
  out.y = f[o0 + 1] + (f[o1 + 1] - f[o0 + 1]) * a;
  out.z = f[o0 + 2] + (f[o1 + 2] - f[o0 + 2]) * a;
  let qw = f[o1 + 3], qx = f[o1 + 4], qy = f[o1 + 5], qz = f[o1 + 6];
  if (f[o0 + 3] * qw + f[o0 + 4] * qx + f[o0 + 5] * qy + f[o0 + 6] * qz < 0) { qw = -qw; qx = -qx; qy = -qy; qz = -qz; }
  qw = f[o0 + 3] + (qw - f[o0 + 3]) * a; qx = f[o0 + 4] + (qx - f[o0 + 4]) * a;
  qy = f[o0 + 5] + (qy - f[o0 + 5]) * a; qz = f[o0 + 6] + (qz - f[o0 + 6]) * a;
  const n = 1 / Math.sqrt(qw * qw + qx * qx + qy * qy + qz * qz);
  out.qw = qw * n; out.qx = qx * n; out.qy = qy * n; out.qz = qz * n;
  out.contact = f[o0 + 9];
  return out;
}

// ============================================================================
//  Klang-Synthese (modal): Anregung -> Resonatoren (Ball-Schale, Becken, Metall)
// ============================================================================
// Übertragung "Ball + Becken + Handy-Mikro", angepasst an das Spektrum des Beispielvideos:
// breiter Klick bis ~2 kHz, Senke um 5 kHz, helles Knistern bei 9–12 kHz, dazu Eigenklänge.
const BANKS = {
  ceramic: {
    filt: [['lp', 2200, 0.7, 1.0], ['bp', 9000, 2.0, 0.8], ['bp', 11800, 2.0, 1.0]],
    modes: [[158, 0.075, 0.0035], [251, 0.065, 0.006], [402, 0.048, 0.003], [1300, 0.013, 0.004], [1418, 0.011, 0.008],
      [2045, 0.007, 0.004], [3150, 0.0045, 0.0148]],
  },
  metal: {
    filt: [['lp', 2600, 0.7, 0.9], ['bp', 9000, 2.0, 0.5], ['bp', 11800, 2.0, 0.6]],
    modes: [[251, 0.05, 0.003], [1418, 0.011, 0.01], [3150, 0.0045, 0.012],
      [2382, 0.09, 0.016], [3967, 0.07, 0.013], [5531, 0.055, 0.006], [7123, 0.045, 0.006], [9852, 0.035, 0.012]],
  },
  ball: {
    filt: [['lp', 2600, 0.7, 0.65], ['bp', 9500, 1.6, 0.6], ['bp', 12000, 2.0, 0.7]],
    modes: [[1306, 0.012, 0.016], [1388, 0.012, 0.016], [2050, 0.0065, 0.007], [2930, 0.005, 0.007], [4250, 0.0032, 0.006]],
  },
};

function biquadCoefs(type, f, q, sr) {
  const w0 = 2 * Math.PI * f / sr, al = Math.sin(w0) / (2 * q), c = Math.cos(w0), a0 = 1 + al;
  let b0, b1, b2;
  if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
  else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  return [b0 / a0, b1 / a0, b2 / a0, -2 * c / a0, (1 - al) / a0];
}

// Anregung x durch Filter + Resonatoren schicken, Ergebnis zu y addieren.
// Generator (kleine Häppchen); stille Blöcke werden übersprungen.
const BS = 256;
function blockActivity(x) {
  const nb = Math.ceil(x.length / BS), act = new Uint8Array(nb);
  for (let b = 0; b < nb; b++) {
    const e = Math.min(x.length, (b + 1) * BS);
    for (let i = b * BS; i < e; i++) if (x[i] !== 0) { act[b] = 1; break; }
  }
  return act;
}
function* bankInto(x, y, bank, sr, gain) {
  const N = x.length, act = blockActivity(x), nb = act.length;
  for (const [type, f, q, g] of bank.filt) {
    const [B0, B1, B2, A1, A2] = biquadCoefs(type, f, q, sr), k = g * gain;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let bi = 0; bi < nb; bi++) {
      if (!act[bi] && Math.abs(y1) + Math.abs(y2) < 1e-8) { x1 = x2 = y1 = y2 = 0; continue; }
      const e = Math.min(N, (bi + 1) * BS);
      for (let n = bi * BS; n < e; n++) {
        const xn = x[n], v = B0 * xn + B1 * x1 + B2 * x2 - A1 * y1 - A2 * y2;
        x2 = x1; x1 = xn; y2 = y1; y1 = v; y[n] += v * k;
      }
    }
    yield 1;
  }
  for (const [f, tau, g] of bank.modes) {
    if (f >= sr * 0.45) continue;
    const w = 2 * Math.PI * f / sr, r = Math.exp(-1 / (tau * sr));
    const a1 = 2 * r * Math.cos(w), a2 = r * r, b0 = g * gain * Math.sin(w);
    let y1 = 0, y2 = 0;
    for (let bi = 0; bi < nb; bi++) {
      if (!act[bi] && Math.abs(y1) + Math.abs(y2) < 1e-8) { y1 = y2 = 0; continue; }
      const e = Math.min(N, (bi + 1) * BS);
      for (let n = bi * BS; n < e; n++) {
        const v = b0 * x[n] + a1 * y1 - a2 * y2;
        y2 = y1; y1 = v; y[n] += v;
      }
    }
    yield 1;
  }
}
function resonatorBank(x, bank, sr, gain) {
  const y = new Float32Array(x.length), g = bankInto(x, y, bank, sr, gain);
  while (!g.next().done) { /* sofort */ }
  return y;
}

function addPulse(E, n, a, rnd, tail) {
  if (n < 0 || n + 3 >= E.length) return;
  E[n] += a; E[n + 1] += a * 0.5; E[n + 2] -= a * 0.18;
  const T = tail | 0;
  for (let k = 3; k < T && n + k < E.length; k++) E[n + k] += a * 0.32 * (rnd() * 2 - 1) * Math.exp(-k / (T * 0.3));
}

const SND = { impact: 1.0, roll: 0.16, micro: 1.2, master: 1.25, rate: 32000 };

// Erzeugt den kompletten Ton einer Runde (Stereo) passend zur Simulation
function* synthSim(sim, sr) {
  const tail = 1.2;
  const N = Math.ceil((sim.tEnd + tail) * sr);
  const rnd = mulberry32((sim.seed ^ 0x5bd1e995) >>> 0);
  const E = [[new Float32Array(N), new Float32Array(N)], [new Float32Array(N), new Float32Array(N)]];
  const Ebb = new Float32Array(N);
  const tailN = Math.round(0.0013 * sr);
  for (const ev of sim.rec.events) {
    const n = Math.round(ev.t * sr) + Math.round(rnd() * 3);
    if (ev.type === 4) { addPulse(Ebb, n, SND.impact * 0.8 * Math.pow(ev.vn / 200, 1.1), rnd, tailN); continue; }
    const metal = ev.type >= 2;
    let a = SND.impact * Math.pow(ev.vn / 200, 1.15) * (0.85 + rnd() * 0.3);
    if (metal) a *= 0.9;
    addPulse(E[ev.i][metal ? 1 : 0], n, a, rnd, tailN);
    // schräger Aufprall: kurzes Kratzen
    if (ev.vt > 25 && !metal) {
      const len = Math.round(sr * 0.006), arr = E[ev.i][0];
      for (let k = 0; k < len && n + k < N; k++) arr[n + k] += a * 0.12 * (rnd() * 2 - 1) * (1 - k / len);
    }
  }
  yield 1;
  // Rollen: Rauschen + Mikro-Klicks, Lautstärke folgt der Rollgeschwindigkeit
  const f = sim.rec.frames, nf = sim.rec.n;
  for (let k = 0; k < 2; k++) {
    for (let n = 0; n < N; n++) {
      const p = n / sr * SNAP_HZ;
      const i0 = Math.min(nf - 1, Math.floor(p)), i1 = Math.min(nf - 1, i0 + 1), fa = p - Math.floor(p);
      const o0 = i0 * 2 * FR + k * FR, o1 = i1 * 2 * FR + k * FR;
      if (f[o0 + 9] < 0.5 && f[o1 + 9] < 0.5) continue;
      const v = f[o0 + 7] + (f[o1 + 7] - f[o0 + 7]) * fa;
      if (v < 0.6) continue;
      const typ = f[o0 + 8] || f[o1 + 8];
      const arr = E[k][typ >= 2 ? 1 : 0];
      const vv = v / 100;
      arr[n] += SND.roll * Math.pow(vv, 1.05) * (rnd() * 2 - 1);
      if (rnd() < (9 + 0.6 * v) / sr) addPulse(arr, n, SND.micro * Math.pow(vv, 1.3) * (0.15 + 0.85 * rnd() * rnd()), rnd, tailN);
    }
    yield 1;
  }
  const L = new Float32Array(N), R = new Float32Array(N);
  for (let k = 0; k < 2; k++) {
    const y = new Float32Array(N);
    yield* bankInto(E[k][0], y, BANKS.ceramic, sr, 1);
    yield* bankInto(E[k][1], y, BANKS.metal, sr, 1);
    // leichtes Stereo-Panorama nach Position des Balls
    for (let n = 0; n < N; n++) {
      const p = Math.min(nf - 1, Math.floor(n / sr * SNAP_HZ));
      const x = f[p * 2 * FR + k * FR];
      const ang = (clamp((x - BAS.cx) / BAS.a, -1, 1) * 0.45 + 1) * Math.PI / 4;
      L[n] += y[n] * Math.cos(ang) * 1.414; R[n] += y[n] * Math.sin(ang) * 1.414;
    }
    yield 1;
  }
  const yb = new Float32Array(N);
  yield* bankInto(Ebb, yb, BANKS.ball, sr, 1);
  for (let n = 0; n < N; n++) { L[n] += yb[n]; R[n] += yb[n]; }
  yield 1;
  finishStereo(L, R, SND.master);
  return { L, R, sr };
}

function finishStereo(L, R, gain) {
  // Gleichanteil entfernen + weiche Begrenzung
  let pl = 0, pr = 0;
  const k = 0.9995;
  for (let n = 0; n < L.length; n++) {
    const l = L[n] * gain, r = R[n] * gain;
    const hl = l - pl * (1 - k), hr = r - pr * (1 - k);
    pl = pl * k + l * (1 - k); pr = pr * k + r * (1 - k);
    L[n] = softClip(hl); R[n] = softClip(hr);
  }
}
function softClip(x) {
  const a = Math.abs(x);
  if (a < 0.7) return x;
  const s = x < 0 ? -1 : 1;
  return s * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3));
}

// --- Biquad-Helfer für die kleinen Effektklänge ---
function biquad(type, f, q, sr) {
  const w0 = 2 * Math.PI * f / sr, al = Math.sin(w0) / (2 * q), c = Math.cos(w0), a0 = 1 + al;
  let b0, b1, b2;
  if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
  else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  const B0 = b0 / a0, B1 = b1 / a0, B2 = b2 / a0, A1 = -2 * c / a0, A2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = B0 * x + B1 * x1 + B2 * x2 - A1 * y1 - A2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

// Whiteboard-Marker auf Porzellan: kurze Striche mit Filz-Rauschen und gelegentlichem Quietschen
function synthMarker(dur, sr, seed, continuous) {
  const N = Math.ceil((dur + 0.08) * sr), out = new Float32Array(N), rnd = mulberry32(seed >>> 0);
  const bp1 = biquad('bp', 2500, 0.8, sr), bp2 = biquad('bp', 5600, 1.3, sr), lp = biquad('lp', 1100, 0.7, sr);
  const strokes = [];
  let t = 0.01;
  if (continuous) strokes.push({ a: 0.01, b: dur, g: 0.8, sq: rnd() < 0.5, f: 2300 + rnd() * 1500, wob: 4 + rnd() * 3 });
  while (!continuous && t < dur) {
    const len = 0.045 + rnd() * 0.12;
    strokes.push({ a: t, b: Math.min(dur, t + len), g: 0.45 + rnd() * 0.55, sq: rnd() < 0.32, f: 2100 + rnd() * 1900, wob: 7 + rnd() * 8 });
    t += len + 0.01 + rnd() * 0.045;
  }
  let si = 0, ph = 0;
  for (let n = 0; n < N; n++) {
    const tt = n / sr;
    while (si < strokes.length && tt > strokes[si].b + 0.02) si++;
    let env = 0, st = null;
    if (si < strokes.length) {
      st = strokes[si];
      if (tt >= st.a) {
        const x = tt - st.a, d = st.b - st.a;
        env = Math.min(1, x / 0.006) * (x > d ? Math.max(0, 1 - (x - d) / 0.018) : 1) * st.g;
        env *= 0.7 + 0.3 * Math.sin(2 * Math.PI * st.wob * x);
      }
    }
    const nz = rnd() * 2 - 1;
    let v = bp1(nz) * 0.55 + bp2(nz) * 0.3 + lp(nz) * 0.25;
    v *= env;
    if (st && st.sq && env > 0) {
      const vib = 1 + 0.025 * Math.sin(2 * Math.PI * 31 * tt);
      ph += 2 * Math.PI * st.f * vib / sr;
      const trem = 0.5 + 0.5 * Math.sin(2 * Math.PI * 47 * tt);
      v += (Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.15 * Math.sin(3 * ph)) * 0.07 * env * trem;
    }
    out[n] = v * 0.55;
  }
  return out;
}

// Schwamm/Tuch wischt über nasses Porzellan
function synthWipe(dur, sr, seed) {
  const N = Math.ceil((dur + 0.1) * sr), out = new Float32Array(N), rnd = mulberry32(seed >>> 0);
  const bp = biquad('bp', 1150, 0.55, sr), hp = biquad('hp', 3800, 0.7, sr), lp = biquad('lp', 420, 0.7, sr);
  const swipes = 3, each = dur / swipes;
  for (let n = 0; n < N; n++) {
    const t = n / sr, k = Math.floor(t / each), x = (t - k * each) / each;
    let env = k < swipes ? Math.pow(Math.sin(Math.PI * clamp(x, 0, 1)), 1.6) : 0;
    env *= 0.8 + 0.2 * Math.sin(2 * Math.PI * (17 + k * 3) * t) + 0.1 * (rnd() - 0.5);
    const nz = rnd() * 2 - 1;
    out[n] = (bp(nz) * 0.5 + hp(nz) * 0.12 + lp(nz) * 0.3) * env * 0.5;
  }
  return out;
}

// zwei Bälle klicken beim Aufheben leise aneinander
function synthPickup(sr, seed) {
  const N = Math.ceil(0.35 * sr), E = new Float32Array(N), rnd = mulberry32(seed >>> 0);
  addPulse(E, Math.round(0.02 * sr), 0.16, rnd, 60);
  addPulse(E, Math.round((0.075 + rnd() * 0.03) * sr), 0.09, rnd, 60);
  const y = resonatorBank(E, BANKS.ball, sr, 1);
  for (let n = 0; n < N; n++) y[n] *= 0.6;
  return y;
}

function synthPop(sr) {
  const N = Math.ceil(0.18 * sr), y = new Float32Array(N);
  let ph = 0;
  for (let n = 0; n < N; n++) {
    const t = n / sr, f = 380 + 900 * (1 - Math.exp(-t / 0.03));
    ph += 2 * Math.PI * f / sr;
    y[n] = Math.sin(ph) * Math.exp(-t / 0.045) * 0.32 + (n < 40 ? (Math.random() * 2 - 1) * 0.05 * (1 - n / 40) : 0);
  }
  return y;
}
function synthDing(sr) {
  const N = Math.ceil(1.1 * sr), y = new Float32Array(N);
  const parts = [[1568, 0.55, 0.22], [3136, 0.32, 0.08], [4704, 0.2, 0.04], [2350, 0.4, 0.05]];
  for (let n = 0; n < N; n++) {
    const t = n / sr; let v = 0;
    for (const [f, d, a] of parts) v += Math.sin(2 * Math.PI * f * t) * a * Math.exp(-t / d);
    y[n] = v * Math.min(1, t / 0.002);
  }
  return y;
}
function synthStamp(sr) {
  const N = Math.ceil(0.5 * sr), y = new Float32Array(N), lp = biquad('lp', 900, 0.8, sr);
  let ph = 0;
  for (let n = 0; n < N; n++) {
    const t = n / sr, f = 70 + 90 * Math.exp(-t / 0.03);
    ph += 2 * Math.PI * f / sr;
    y[n] = Math.sin(ph) * Math.exp(-t / 0.12) * 0.55 + lp(Math.random() * 2 - 1) * Math.exp(-t / 0.025) * 0.5;
  }
  return y;
}

// Nachhall (Badezimmer, gefliest): kurze frühe Reflexionen + helle, kurze Fahne
function makeRoomIR(sr) {
  const len = Math.ceil(0.85 * sr), L = new Float32Array(len), R = new Float32Array(len), rnd = mulberry32(99);
  const taps = [[0.0031, 0.5], [0.0047, 0.42], [0.0068, 0.35], [0.0089, 0.3], [0.0113, 0.26], [0.0151, 0.2]];
  for (const [t, g] of taps) {
    L[Math.round(t * sr)] += g * (rnd() > 0.5 ? 1 : -1);
    R[Math.round((t + 0.0007 + rnd() * 0.001) * sr)] += g * (rnd() > 0.5 ? 1 : -1);
  }
  let sl = 0, sr2 = 0;
  for (let n = 0; n < len; n++) {
    const t = n / sr, env = Math.exp(-t * 6.9 / 0.55) * smooth(0.004, 0.02, t);
    const c = 0.25 + 0.6 * Math.min(1, t / 0.4);       // wird mit der Zeit dumpfer
    sl = sl * c + (rnd() * 2 - 1) * (1 - c); sr2 = sr2 * c + (rnd() * 2 - 1) * (1 - c);
    L[n] += sl * env * 0.7; R[n] += sr2 * env * 0.7;
  }
  return { L, R };
}

// Generator Schritt für Schritt ausführen (kleine Zeitscheiben, damit das Bild flüssig bleibt)
function runTask(gen, budget) {
  budget = budget || 7;
  return new Promise((resolve, reject) => {
    function tick() {
      const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
      try {
        for (;;) {
          const r = gen.next();
          if (r.done) { resolve(r.value); return; }
          if ((typeof performance !== 'undefined' ? performance : Date).now() - t0 > budget) break;
        }
      } catch (e) { reject(e); return; }
      setTimeout(tick, 0);
    }
    tick();
  });
}

if (typeof module !== 'undefined') {
  module.exports = { W, H, S, BAS, DR, BALL_R, Z_RING, Z_SEAT, Z_REST, PHYS, LENGTHS, SNAP_HZ, FR, surfaceAt, rhoAt, profileZ, profileDZ,
    makeSim, stepSim, runSim, findSim, simState, swapBalls, dramaScore, synthSim, synthMarker, synthWipe, synthPickup, synthPop,
    synthDing, synthStamp, makeRoomIR, runTask, mulberry32, BANKS, SND };
}
