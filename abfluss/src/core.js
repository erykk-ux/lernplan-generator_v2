// ============================================================================
//  core.js – reine Logik ohne Bildschirm: Becken-Geometrie, Ball-Physik und
//  Ton (echte Aufnahmen, passend zur Physik abgespielt). Wird beim Bauen in beide HTML-Dateien eingesetzt.
//  Einheiten der Physik: Zentimeter, Sekunden.
// ============================================================================
'use strict';

// ---------- Becken -----------------------------------------------------------
// Ovales Becken (Superellipse), tiefster Punkt ist der Abfluss in der Mitte.
// a = halbe Breite (x, links-rechts), b = halbe Tiefe (y), beides in cm.
// Die Form passt sich dem Bildschirm an (quer auf dem MacBook, hoch auf dem iPad): setBasin().
const BAS = { cx: 0, cy: 0, a: 30, b: 23.5, p: 2.4, D: 14, C: 1.6, lip: 0.036 };
const DR = { x: 0, y: 0, rh: 1.65, rf: 3.4 };     // Abfluss: Loch-Radius, Chromring-Radius
const BALL_R = 2.0;                               // Tischtennisball (40 mm)
let WALL_K = 4 * BAS.D - 4 * BAS.C;               // Steigung hinter dem Rand (unsichtbare Wand)
let BP = BAS.p, BIP = 1 / BAS.p;
let Z_RING = 0, Z_SEAT = 0, Z_REST = 0;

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
// Beckenform setzen (a, b in cm) und abgeleitete Höhen neu berechnen
function setBasin(a, b) {
  BAS.a = a; BAS.b = b;
  WALL_K = 4 * BAS.D - 4 * BAS.C; BP = BAS.p; BIP = 1 / BAS.p;
  const o = [0, 0, 0]; let z = 0;
  for (let i = 0; i < 16; i++) { const w = i / 16 * Math.PI * 2; surfaceAt(DR.x + Math.cos(w) * DR.rh, DR.y + Math.sin(w) * DR.rh, o); z += o[0]; }
  Z_RING = z / 16;                                                     // Höhe der Lochkante (gemittelt)
  Z_SEAT = Z_RING + Math.sqrt(BALL_R * BALL_R - DR.rh * DR.rh);        // Ballmitte, wenn er im Abfluss sitzt
  Z_REST = profileZ(0.06) + BALL_R;                                    // Ballmitte auf dem Beckenboden
  return BAS;
}
// Passende Beckenform zum Seitenverhältnis des Bildschirms (Breite / Höhe)
function basinFor(aspect) {
  if (aspect >= 1) return [clamp(23.5 * Math.min(aspect, 1.6) * 0.82, 23.5, 30), 23.5];
  return [23.5, clamp(23.5 / Math.max(aspect, 0.5) * 0.82, 23.5, 30)];
}
setBasin(BAS.a, BAS.b);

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
// Wunsch-Dauer in Sekunden (bis der erste Ball im Abfluss ist) -> Wurf-Art.
// Kurze Würfe: nah am Abfluss, wenig Schwung. Lange: weit außen, viel Schwung, wenig Bremsen.
const DUR_MIN = 2.5, DUR_MAX = 12;
function lengthFor(T) {
  T = clamp(Number(T) || 5, DUR_MIN, DUR_MAX);
  const tol = 0.35 + 0.05 * T;
  const win = [T - tol, T + tol];
  if (T < 3) return { win, crr: 0.018, r0: [0.12, 0.4], swirl: [0, 20], tries: 90 };
  if (T < 4.2) return { win, crr: 0.013, r0: [0.22, 0.55], swirl: [10, 45], tries: 90 };
  if (T < 6) return { win, crr: 0.009, r0: [0.35, 0.7], swirl: [25, 70], tries: 90 };
  if (T < 8.5) return { win, crr: 0.004, r0: [0.45, 0.8], swirl: [35, 60], tries: 120 };
  return { win, crr: 0.0014, r0: [0.55, 0.9], swirl: [45, 70], tries: T < 10.5 ? 160 : 220 };
}

// Sucht eine Simulation mit passender Dauer und möglichst viel Spannung
function* findSim(opt) {
  const L = opt.target != null ? lengthFor(opt.target) : LENGTHS[opt.length] || LENGTHS.normal;
  const rnd = mulberry32(opt.seed >>> 0);
  const want = opt.drama ? (L.tries > 120 ? 3 : 5) : 1;
  let best = null, bestScore = -1e9, fallback = null, fbDist = 1e9, valid = 0;
  const maxTries = opt.maxTries || L.tries || 90;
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
//  Ton: echte Aufnahmen von Tischtennisbällen (CC0), passend zur Physik abgespielt
//  Jeder Aufprall der Simulation spielt einen echten Aufprall-Schnipsel, das Rollen
//  ist eine Körnung (Granular) aus einer echten Roll-Aufnahme. Kein Rauschgenerator.
// ============================================================================
const SND = { hit: 0.85, metal: 0.8, ball: 0.55, roll: 0.075, master: 1.0, rate: 32000 };

let SMP = null;
function samples() {
  if (SMP) return SMP;
  if (typeof SAMPLES === 'undefined') return null;
  const bin = atob(SAMPLES.pcm), n = bin.length >> 1, d = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 32768) v -= 65536; d[i] = v / 32768; }
  const pick = (arr) => arr.map(([o, len, lv]) => ({ o, len, lv }));
  SMP = { rate: SAMPLES.rate, d, hits: pick(SAMPLES.hits), ticks: pick(SAMPLES.ticks), roll: { o: SAMPLES.roll[0], len: SAMPLES.roll[1] } };
  return SMP;
}

// Schnipsel g (aus SMP.d) mit Tonhöhen-Faktor rate und Lautstärke amp ab Sample n in y addieren
function addGrain(y, n, src, o, len, rate, amp) {
  const step = rate * src.rate / SND.rate, d = src.d;
  for (let k = 0, p = 0; p < len - 1; k++, p += step) {
    const m = n + k;
    if (m >= y.length) break;
    if (m < 0) continue;
    const i = p | 0, f = p - i;
    y[m] += (d[o + i] + (d[o + i + 1] - d[o + i]) * f) * amp;
  }
}

// passenden Aufprall wählen: leise Stöße klingen anders als harte, nie zweimal derselbe hintereinander
function chooseGrain(list, level, rnd, last) {
  let best = null, bd = 1e9;
  for (let t = 0; t < 5; t++) {
    const g = list[(rnd() * list.length) | 0];
    if (g === last && list.length > 1) continue;
    const dd = Math.abs(Math.log((g.lv + 0.04) / (level + 0.04))) + rnd() * 0.25;
    if (dd < bd) { bd = dd; best = g; }
  }
  return best || list[0];
}

// Erzeugt den kompletten Ton einer Runde (Stereo) passend zur Simulation
function* synthSim(sim, sr) {
  const S = samples();
  const tail = 0.6;
  const N = Math.ceil((sim.tEnd + tail) * sr);
  const rnd = mulberry32((sim.seed ^ 0x5bd1e995) >>> 0);
  const Y = [new Float32Array(N), new Float32Array(N)], Yc = new Float32Array(N);
  if (!S) return { L: new Float32Array(N), R: new Float32Array(N), sr };
  const last = [null, null, null];
  for (const ev of sim.rec.events) {
    const n = Math.round(ev.t * sr);
    if (ev.type === 4) {                               // Ball trifft Ball: helles, kurzes Klicken
      const lv = clamp(ev.vn / 220, 0.03, 1);
      const g = chooseGrain(S.ticks, lv, rnd, last[2]); last[2] = g;
      addGrain(Yc, n, S, g.o, g.len, 1.12 + rnd() * 0.18, SND.ball * Math.pow(lv, 1.05));
      continue;
    }
    const metal = ev.type >= 2;
    const lv = clamp(ev.vn / 300, 0.02, 1);
    const g = chooseGrain(S.hits, Math.pow(lv, 0.8), rnd, last[ev.i]); last[ev.i] = g;
    const rate = metal ? 1.08 + rnd() * 0.1 : 0.95 + rnd() * 0.1;
    addGrain(Y[ev.i], n, S, g.o, g.len, rate, (metal ? SND.metal : SND.hit) * Math.pow(lv, 1.1) * (0.9 + rnd() * 0.2));
    if (metal && lv > 0.05) {                          // Chromring: ein kurzer, leiser metallischer Nachklang
      const t1 = 2380 + rnd() * 300, t2 = 5500 + rnd() * 500, a = 0.05 * Math.pow(lv, 1.1);
      for (let k = 0; k < sr * 0.03 && n + k < N; k++) {
        const t = k / sr;
        Y[ev.i][n + k] += a * (Math.sin(2 * Math.PI * t1 * t) * Math.exp(-t / 0.009) + 0.6 * Math.sin(2 * Math.PI * t2 * t) * Math.exp(-t / 0.005));
      }
    }
  }
  yield 1;
  // Rollen: Körnung aus der echten Roll-Aufnahme, Lautstärke und Tonhöhe folgen der Geschwindigkeit
  // (in kleinen Häppchen, damit die Animation nebenher flüssig weiterläuft)
  const f = sim.rec.frames, nf = sim.rec.n, R0 = S.roll;
  const hop = Math.round(0.012 * sr), glen = Math.round(0.048 * S.rate);
  const han = new Float32Array(glen);
  for (let i = 0; i < glen; i++) han[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / glen);
  const d = S.d;
  for (let k = 0; k < 2; k++) {
    const out = Y[k];
    let grains = 0;
    for (let n = 0; n < N; n += hop) {
      const p = Math.min(nf - 1, Math.round(n / sr * SNAP_HZ)), o = p * 2 * FR + k * FR;
      if (f[o + 9] < 0.5) continue;
      const v = f[o + 7];
      if (v < 2) continue;
      const amp = 0.5 * SND.roll * Math.pow(Math.min(v, 220) / 100, 1.3) * (f[o + 8] >= 2 ? 0.7 : 1);
      const rate = 0.78 + 0.4 * Math.min(1, v / 160);
      const src = R0.o + ((rnd() * (R0.len - glen * 2)) | 0);
      const step = rate * S.rate / sr, end = Math.min(N - n, Math.ceil((glen - 1) / step));
      for (let j = 0, q = 0; j < end; j++, q += step) {
        const i = q | 0;
        out[n + j] += d[src + i] * han[i] * amp;
      }
      if (++grains % 40 === 0) yield 1;
    }
    yield 1;
  }
  // Stereo: jeder Ball dort, wo er im Becken ist (Richtung je Physik-Bild, nicht je Sample)
  const L = new Float32Array(N), R = new Float32Array(N);
  for (let k = 0; k < 2; k++) {
    const y = Y[k];
    let n = 0;
    for (let p = 0; n < N; p++) {
      const pe = p >= nf - 1 ? N : Math.min(N, Math.ceil((p + 1) * sr / SNAP_HZ));
      const x = f[Math.min(p, nf - 1) * 2 * FR + k * FR];
      const ang = (clamp((x - BAS.cx) / BAS.a, -1, 1) * 0.5 + 1) * Math.PI / 4;
      const gl = Math.cos(ang) * 1.414, gr = Math.sin(ang) * 1.414;
      for (; n < pe; n++) { const v = y[n]; if (v !== 0) { L[n] += v * gl; R[n] += v * gr; } }
      if (p % 200 === 199) yield 1;
    }
    yield 1;
  }
  for (let n = 0; n < N; n++) { L[n] += Yc[n]; R[n] += Yc[n]; }
  yield 1;
  const st = { pl: 0, pr: 0 };
  for (let a = 0; a < N; a += 8192) { finishStereo(L, R, SND.master, st, a, Math.min(N, a + 8192)); yield 1; }
  return { L, R, sr };
}

function finishStereo(L, R, gain, st, a, b) {
  // Gleichanteil entfernen + weiche Begrenzung (optional nur von a bis b, Zustand in st)
  st = st || { pl: 0, pr: 0 };
  let pl = st.pl, pr = st.pr;
  const k = 0.9995, end = b == null ? L.length : b;
  for (let n = a || 0; n < end; n++) {
    const l = L[n] * gain, r = R[n] * gain;
    const hl = l - pl * (1 - k), hr = r - pr * (1 - k);
    pl = pl * k + l * (1 - k); pr = pr * k + r * (1 - k);
    L[n] = softClip(hl); R[n] = softClip(hr);
  }
  st.pl = pl; st.pr = pr;
}
function softClip(x) {
  const a = Math.abs(x);
  if (a < 0.7) return x;
  const s = x < 0 ? -1 : 1;
  return s * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3));
}

// zwei Bälle klicken beim Herausnehmen leise aneinander (echte Klicks)
function synthPickup(sr, seed) {
  const S = samples(), N = Math.ceil(0.3 * sr), y = new Float32Array(N), rnd = mulberry32(seed >>> 0);
  if (!S) return y;
  const g1 = S.ticks[(rnd() * S.ticks.length) | 0], g2 = S.ticks[(rnd() * S.ticks.length) | 0];
  addGrain(y, Math.round(0.02 * sr), S, g1.o, g1.len, 1.2, 0.22);
  addGrain(y, Math.round((0.08 + rnd() * 0.04) * sr), S, g2.o, g2.len, 1.25, 0.12);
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
// Hintergrund-Arbeit (Physik + Ton der nächsten Runden) in kleinen Häppchen.
// Die Bild-Schleife ruft Work.frame(ms) nach jedem gezeichneten Bild auf und gibt
// dabei nur so viel Zeit frei, dass die Animation flüssig bleibt. Ohne Bild-Schleife
// (z. B. Tab im Hintergrund) springt ein Zeitgeber ein.
const Work = {
  q: [], lastFrame: 0, timer: 0,
  now() { return (typeof performance !== 'undefined' ? performance : Date).now(); },
  add(gen) {
    return new Promise((resolve, reject) => { this.q.push({ gen, resolve, reject }); this.arm(); });
  },
  pump(budget) {
    const t0 = this.now();
    while (this.q.length) {
      const job = this.q[0];
      try {
        const r = job.gen.next();
        if (r.done) { this.q.shift(); job.resolve(r.value); }
      } catch (e) { this.q.shift(); job.reject(e); }
      if (this.now() - t0 > budget) break;
    }
  },
  frame(budget) { this.lastFrame = this.now(); if (this.q.length) this.pump(budget); },
  arm() {
    if (this.timer || !this.q.length) return;
    this.timer = setTimeout(() => {
      this.timer = 0;
      if (this.now() - this.lastFrame > 120) this.pump(8);
      this.arm();
    }, this.now() - this.lastFrame > 120 ? 0 : 60);
  },
};
function runTask(gen) { return Work.add(gen); }

if (typeof module !== 'undefined') {
  module.exports = { BAS, DR, BALL_R, PHYS, basinFor, Z: () => ({ Z_RING, Z_SEAT, Z_REST }), LENGTHS, SNAP_HZ, FR, surfaceAt, rhoAt, profileZ, profileDZ,
    makeSim, stepSim, runSim, findSim, lengthFor, DUR_MIN, DUR_MAX, simState, swapBalls, dramaScore, synthSim, synthPickup, makeRoomIR, runTask, Work, mulberry32, SND,
    setBasin, samples };
}
