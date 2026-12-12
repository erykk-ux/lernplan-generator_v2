// ============================================================================
//  main.js – die 3D-Bühne des Eisblock-Generators (window.Ice3D).
//  Abläufe: schweben im Lichtkegel → einfrieren → schmelzen (passend zum Timer)
//  → Ende (Eis fällt zusammen, Gegenstand liegt frei in der Pfütze) – oder vorzeitig
//  zerspringen. Während der Block steht, kann man Gegenstände nachlegen.
//  Die App bekommt Ereignisse (z. B. 'crack', 'drip', 'land') und spielt dazu Töne.
// ============================================================================
import * as THREE from 'three';
import { makeStudio } from './studio.js';
import { IceShape, makeSurfaceTextures, makeIceMaterials, makeBubbles, makeCracks, makeSpikes, makeShards, rng, clamp, smooth } from './ice.js';
import { ITEMS, makeItem, PHONE_COLORS } from './items.js';
import { makeDrops, makeMotes, makeBeam, makeWaves } from './fx.js';
import { makePost } from '../vendor/lemo-post.js';

const lerp = (a, b, t) => a + (b - a) * t;
const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const E_ = {
  out3: (t) => 1 - Math.pow(1 - t, 3),
  out2: (t) => 1 - (1 - t) * (1 - t),
  in2: (t) => t * t,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};

const YAW = 0.2;          // Gegenstände leicht zur Kamera gedreht
const LIFT = 2.6;         // so hoch schwebt der Gegenstand vor dem Einfrieren (cm)
const GAP = 1.5;          // Abstand zwischen Gegenständen (cm)
const MAX_ITEMS = 3;

export const THEMES = {
  nacht: { bg0: '#1a3f9e', bg1: '#0c2160', bg2: '#040b26', floor: '#0b1a45', accent: '#4fe3ff', bokeh: '#4fb6ff', timer: '#3df5c8' },
  polar: { bg0: '#2c6f8f', bg1: '#123c55', bg2: '#06192a', floor: '#0d2c40', accent: '#7ff3ff', bokeh: '#8fe6ff', timer: '#9cffe9' },
  mitternacht: { bg0: '#1b2342', bg1: '#0d1229', bg2: '#04060f', floor: '#0c1124', accent: '#8fb4ff', bokeh: '#6f8dff', timer: '#b7c8ff' },
  violett: { bg0: '#4b2a9e', bg1: '#241460', bg2: '#0b0626', floor: '#1c1045', accent: '#b78bff', bokeh: '#a77bff', timer: '#ffb3f0' },
};

// ---------- Aufteilung: Gegenstände nebeneinander, Eis drumherum ----------
function contentOf(list) {
  let W = 0, H = 0, D = 0;
  list.forEach((e, i) => { W += e.it.size.x + (i ? GAP : 0); H = Math.max(H, e.it.size.y); D = Math.max(D, e.it.size.z); });
  if (!list.length) { W = 7; H = 14; D = 1; }
  let x = -W / 2;
  const xs = list.map((e) => { const c = x + e.it.size.x / 2; x += e.it.size.x + GAP; return c; });
  return { W, H, D, xs };
}
// Maße des Eisblocks bei Schmelz-Fortschritt p (0 = frisch, 1 = Zeit um)
function dimsAt(c, p) {
  const k = 1 - p;
  const mX0 = 2.6, mT0 = 3.0, mB0 = 1.7, mZ0 = 2.4;
  let mX = mX0 * Math.pow(k, 0.8) + 0.25 * k;
  let mT = mT0 * Math.pow(k, 0.75) - c.H * 0.55 * smooth(0.55, 1, p);
  let mB = mB0 * Math.pow(k, 0.7) + 0.12 * k;
  let mZ = mZ0 * Math.pow(k, 0.8) + 0.2 * k;
  // kleine Gegenstände bekommen trotzdem einen ordentlichen Block
  const hx0 = Math.max(c.W / 2 + mX0, 5.4), hT0 = Math.max(c.H + mT0 + mB0, 14);
  mX += (hx0 - (c.W / 2 + mX0)) * k;
  const exY = hT0 - (c.H + mT0 + mB0);
  mT += exY * 0.55 * k; mB += exY * 0.45 * k;
  const hz0 = Math.max(c.D / 2 + mZ0, 0.72 * Math.min(hx0, hT0 / 2));
  mZ += (hz0 - (c.D / 2 + mZ0)) * k;
  const hx = c.W / 2 + mX, hT = Math.max(c.H + mT + mB, 1.2), hz = c.D / 2 + mZ;
  const r = Math.min(0.55 + 2.6 * Math.pow(p, 0.85), Math.min(hx, hT / 2, hz) * 0.92);
  return { hx, hy: hT / 2, hz, r, contentY: mB + c.H / 2, sag: p * 1.3, groove: smooth(0.12, 0.75, p) * 0.32, wob: 0.12 + p * 0.45 };
}
function hugDims(c) { return { hx: c.W / 2 + 0.4, hy: (c.H + 0.8) / 2, hz: c.D / 2 + 0.4, r: 0.35, contentY: 0.4 + c.H / 2, sag: 0, groove: 0, wob: 0.05 }; }
function lerpDims(a, b, t) { const o = {}; for (const k in b) o[k] = lerp(a[k] ?? b[k], b[k], t); return o; }

export function create(canvas, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.keep });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 3000);
  const studio = makeStudio(renderer, scene);
  studio.bakeEnv();
  const FU = studio.U;

  // ---------- Eisblock ----------
  const block = new THREE.Group(); scene.add(block);
  const shape = new IceShape();
  const ice = makeIceMaterials(makeSurfaceTextures());
  const iceMesh = new THREE.Mesh(shape.geo, ice.mat);
  iceMesh.frustumCulled = false; iceMesh.visible = false; iceMesh.renderOrder = 2;
  block.add(iceMesh);
  const bubbles = makeBubbles(180); block.add(bubbles.mesh); bubbles.mesh.visible = false;
  const cracks = makeCracks(4); const crackGroup = new THREE.Group(); block.add(crackGroup);
  for (const c of cracks.list) crackGroup.add(c.mesh);
  const spikes = makeSpikes(170); block.add(spikes.mesh); spikes.mesh.visible = false;
  const drops = makeDrops(90); block.add(drops.mesh);
  const motes = makeMotes(260); scene.add(motes.pts);
  const beam = makeBeam(); scene.add(beam.mesh);
  const waves = makeWaves(FU, studio.NW);
  let shards = [];

  // ---------- Zustand ----------
  let R = rng(1234);
  const S = {
    mode: 'idle', t: 0, time: 0,
    melt: 0, meltV: 0, lastGeo: -1, lastGeoT: 0,
    beamI: 1, bokehB: 0, shake: 0, glowPulse: 0,
    dims: null, dims0: null, content: null,
    pud: 0, pudSeed: 3.1, foot: 0, caus: 0,
    adding: null, nopeT: 9, dripAcc: 0, nextCrack: 12, nextRipple: 2, crackN: 0, lastDripSnd: -9, lastHitSnd: -9,
    final: null, restW: 14,
    theme: THEMES.nacht, drift: 1,
    frame: { yc: 0.42, fillH: 0.5, fillW: 0.8 }, frameGoal: { yc: 0.42, fillH: 0.5, fillW: 0.8 },
    cam: null,
  };
  const E = [];                      // Gegenstände: { id, it, x, y, s, ... }
  let itemOpts = { phoneColor: 'graphit', customText: '✨', accent: THEMES.nacht.timer };
  let listeners = [];
  const emit = (name, data) => { for (const fn of listeners) try { fn(name, data || {}); } catch (e) { console.warn(e); } };
  const alive = () => E.filter((e) => !e.dying);

  function newEntry(id) {
    const it = makeItem(id, itemOpts);
    it.root.rotation.set(0, YAW, 0, 'YXZ');
    block.add(it.root);
    return { id, it, x: 0, y: 0, z: 0, s: 0, pop: 0, dying: false, die: 0, ph: R() * 6, q0: null, rest: null };
  }
  function removeEntry(e) { block.remove(e.it.root); e.it.dispose(); E.splice(E.indexOf(e), 1); }

  // ---------- Gegenstände (vor dem Einfrieren frei wählbar) ----------
  function setItems(ids) {
    if (S.mode !== 'idle') return false;
    ids = ids.slice(0, MAX_ITEMS);
    for (const e of alive()) if (!ids.includes(e.id)) { e.dying = true; e.die = 0; }
    for (const id of ids) if (!alive().some((e) => e.id === id)) E.push(newEntry(id));
    // Reihenfolge wie gewünscht
    const order = (e) => (e.dying ? 99 : ids.indexOf(e.id));
    E.sort((a, b) => order(a) - order(b));
    relayout(true);
    return true;
  }
  function relayout() {
    S.content = contentOf(alive());
    S.dims0 = dimsAt(S.content, 0);
  }
  function setOptions(o) {
    const old = itemOpts;
    itemOpts = Object.assign({}, itemOpts, o);
    if (o.drift != null) S.drift = o.drift;
    // Gegenstände, deren Aussehen sich ändert, neu bauen (nur vor dem Einfrieren)
    const rebuild = [];
    if (o.phoneColor && o.phoneColor !== old.phoneColor) rebuild.push('phone');
    if (o.customText != null && o.customText !== old.customText) {
      for (const e of E) if (e.id === 'custom') e.it.update({ customText: o.customText });
    }
    if (o.accent && o.accent !== old.accent) rebuild.push('watch', 'can', 'keys');
    for (const e of E) if (rebuild.includes(e.id) && !e.dying) {
      const n = makeItem(e.id, itemOpts);
      n.root.rotation.copy(e.it.root.rotation); n.root.position.copy(e.it.root.position); n.root.scale.copy(e.it.root.scale);
      n.U.uFrost.value = e.it.U.uFrost.value;
      block.remove(e.it.root); e.it.dispose(); block.add(n.root); e.it = n;
    }
  }
  function setTheme(th) {
    S.theme = typeof th === 'string' ? (THEMES[th] || THEMES.nacht) : th;
    studio.setTheme(S.theme);
    beam.mat.uniforms.uCol.value.set(S.theme.accent);
    motes.mat.uniforms.uCol.value.set(S.theme.accent).lerp(new THREE.Color('#ffffff'), 0.55);
    ice.U.uAcc.value.set(S.theme.accent);
    studio.bakeEnv({ auraCol: new THREE.Color(S.theme.accent) });
  }

  // ---------- Bokeh-Lichter im Hintergrund ----------
  const bok = [];
  for (let i = 0; i < studio.NB; i++) bok.push({ x: R(), y: 0.08 + R() * 0.9, r: 0.03 + R() * R() * 0.11, I: 0.07 + R() * 0.1, sp: 0.2 + R() * 0.6, ph: R() * 6 });
  function updateBokeh() {
    const asp = studio.shared.uBgAsp.value, arr = studio.bgMat.uniforms.uBok.value, B = S.bokehB;
    bok.forEach((b, i) => {
      const x = (b.x * 1.2 - 0.1) * asp + Math.sin(S.time * 0.05 * b.sp + b.ph) * 0.04;
      const y = b.y + Math.cos(S.time * 0.04 * b.sp + b.ph * 1.3) * 0.03;
      arr[i].set(x, y, b.r * (1 + 0.35 * B), b.I * (1 + 3.6 * B) * (0.85 + 0.15 * Math.sin(S.time * 0.3 + b.ph)));
    });
  }

  // ---------- Einfrieren ----------
  function freeze() {
    if (S.mode !== 'idle' || !alive().length) return false;
    for (const e of E.filter((x) => x.dying)) removeEntry(e);
    relayout();
    S.mode = 'freeze'; S.t = 0; S.melt = 0; S.meltV = 0; S._landed = false; S._fired = {}; S.lastGeo = -1;
    R = rng(((Date.now() / 1000) | 0) + 7);
    if (opts.seed != null) R = rng(opts.seed);
    S.pudSeed = R() * 20;
    const c = S.content, d0 = S.dims0;
    const boxes = alive().map((e, i) => boxOf(e, c.xs[i], d0.contentY));
    spikes.setup(boxes, (R() * 1000) | 0);
    bubbles.scatter(d0, boxes, (R() * 1000) | 0);
    cracks.clear(); S.crackN = 0;
    ice.U.uFrostSeed.value = R() * 10;
    ice.U.uFrost.value = 1;
    iceMesh.material = ice.mat; ice.mat.opacity = 1; ice.fadeMat.opacity = 1; ice.reflMat.opacity = 0.38;
    S.nextCrack = 9 + R() * 8; S.nextRipple = 2;
    emit('charge');
    return true;
  }
  function boxOf(e, x, y) {
    const h = e.it.size.clone().multiplyScalar(0.5);
    return { min: new THREE.Vector3(x - h.x, y - h.y, -h.z), max: new THREE.Vector3(x + h.x, y + h.y, h.z) };
  }

  // ---------- Nachlegen (während der Block steht) ----------
  function addItem(id) {
    if (S.mode !== 'frozen' || S.adding) return 'busy';
    if (alive().length >= MAX_ITEMS) return 'full';
    if (alive().some((e) => e.id === id)) return 'dupe';
    const before = S.content;
    const e = newEntry(id); e.s = 0; E.push(e);
    S.content = contentOf(alive());
    S.dims0 = dimsAt(S.content, 0);
    const oldX = alive().filter((x) => x !== e).map((x) => x.x);
    S.adding = { e, t: 0, from: dimsAt(before, S.meltV), oldX, fired: false };
    const i = alive().indexOf(e);
    e.x = S.content.xs[i];
    const cy = dimsAt(S.content, S.meltV).contentY;
    spikes.setup([boxOf(e, e.x, cy)], (R() * 1000) | 0);
    emit('add', { id });
    return 'ok';
  }
  // Herausnehmen geht nicht: das Eis hält fest
  function nope() { S.nopeT = 0; emit('locked'); }

  // ---------- Schmelzen ----------
  function setMelt(p) {
    p = clamp(p, 0, 1);
    if (Math.abs(p - S.meltV) > 0.04) S.meltV = p;     // Sprung (z. B. nach dem Fortsetzen): sofort
    S.melt = p;
  }

  // ---------- Ende: Zeit um → Eis fällt zusammen ----------
  function finish() {
    if (S.mode !== 'frozen') return false;
    S.mode = 'final'; S.t = 0;
    S.final = { d: Object.assign({}, S.dims), pud0: S.pud, fired: {} };
    iceMesh.material = ice.fadeMat;
    prepareRest(0.45, 1.55);
    return true;
  }
  // ---------- Vorzeitig beenden: Eis zerspringt ----------
  function shatter() {
    if (S.mode !== 'frozen' && S.mode !== 'freeze') return false;
    const d = S.dims || S.dims0;
    S.mode = 'shatter'; S.t = 0;
    S.final = { d: Object.assign({}, d), pud0: S.pud, fired: {}, burst: false, y0: block.position.y };
    // erst springt das Eis an mehreren Stellen
    cracks.clear();
    for (let i = 0; i < 4; i++) {
      const off = iceMesh.position.y;
      cracks.place(i, new THREE.Vector3((R() - 0.5) * d.hx * 0.9, off + d.hy * (0.6 + (R() - 0.5) * 0.8), (R() - 0.5) * d.hz * 0.6),
        Math.max(d.hx, d.hy) * (1.3 + R() * 0.6), new THREE.Euler(R() * 6, R() * 6, R() * 6));
      cracks.setReveal(i, 0);
    }
    emit('shatter-crack');
    return true;
  }
  // Ruhelage der Gegenstände (liegen nach dem Ende in der Pfütze)
  function prepareRest(t0, t1) {
    const list = alive();
    const foot = list.map((e) => {
      const s = e.it.size;
      if (e.id === 'watch') return { mode: 'stand', w: s.x, d: s.z, h: s.y / 2 };
      if (e.id === 'can') return { mode: 'side', w: s.y, d: s.x, h: s.x / 2 };
      return { mode: 'back', w: s.x, d: s.y, h: s.z / 2 };
    });
    const W = foot.reduce((a, f) => a + f.w, 0) + 2.2 * (list.length - 1);
    let x = -W / 2;
    list.forEach((e, i) => {
      const f = foot[i];
      const yaw = YAW + (R() - 0.5) * 0.5;
      const q = new THREE.Quaternion();
      if (f.mode === 'back') q.setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.03, yaw, 0, 'YXZ'));
      else if (f.mode === 'side') q.setFromEuler(new THREE.Euler(0, yaw + 0.3, Math.PI / 2, 'YXZ'));
      else q.setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
      e.rest = { x: x + f.w / 2, y: f.h + 0.03, z: (i % 2 ? -1 : 1) * 0.8 * (list.length > 1 ? 1 : 0) + 0.6, q, t0: t0 + i * 0.12, t1: t1 + i * 0.12, landed: false };
      e.q0 = e.it.root.quaternion.clone();
      e.p0 = e.it.root.position.clone();
      x += f.w + 2.2;
    });
    S.restW = Math.max(W, 10);
  }
  function updateRest(dt, tt) {
    for (const e of alive()) {
      const r = e.rest; if (!r) continue;
      const k = seg(tt, r.t0, r.t1);
      const kp = E_.in2(k);                         // fällt (beschleunigt)
      const bounce = k >= 1 ? Math.max(0, Math.sin((tt - r.t1) * 14) * Math.exp(-(tt - r.t1) * 7)) * 0.35 : 0;
      e.it.root.position.set(lerp(e.p0.x, r.x, E_.out2(k)), lerp(e.p0.y, r.y, kp) + bounce, lerp(e.p0.z, r.z, E_.out2(k)));
      e.it.root.quaternion.slerpQuaternions(e.q0, r.q, E_.inOut(k));
      if (k >= 1 && !r.landed) {
        r.landed = true;
        waves.add(r.x, r.z, 1.1, 11); waves.add(r.x + 1, r.z - 0.5, 0.6, 8);
        for (let i = 0; i < 10; i++) drops.add({ kind: 'splash', x: r.x + (R() - 0.5) * 3, y: 0.3, z: r.z + (R() - 0.5) * 2, vx: (R() - 0.5) * 70, vy: 60 + R() * 110, vz: (R() - 0.5) * 70, r: 0.05 + R() * 0.07, life: 0.7 });
        emit('item-drop', { id: e.id });
      }
    }
  }

  // ---------- Zurück zum Anfang ----------
  function reset() {
    if (S.mode === 'idle') return;
    if (S.mode !== 'free' && S.mode !== 'shatter') { hardReset(); return; }
    S.mode = 'reset'; S.t = 0;
    S.final = { pud0: S.pud, beam0: S.beamI };
    for (const e of alive()) { e.q0 = e.it.root.quaternion.clone(); e.p0 = e.it.root.position.clone(); e.rest = null; }
    S.adding = null;
  }
  function hardReset() {
    S.mode = 'idle'; S.t = 0; S.melt = 0; S.meltV = 0; S.pud = 0; S.adding = null;
    for (const sh of shards) { block.remove(sh.mesh); sh.mesh.geometry.dispose(); }
    shards = [];
    iceMesh.visible = false; bubbles.mesh.visible = false; spikes.mesh.visible = false; cracks.clear(); drops.clear(); waves.clear();
    block.position.set(0, 0, 0); block.rotation.set(0, 0, 0);
    for (const e of alive()) { e.it.U.uFrost.value = 0; e.it.root.quaternion.setFromEuler(new THREE.Euler(0, YAW, 0, 'YXZ')); e.rest = null; }
    relayout();
  }

  // ---------- Hilfen fürs Bild ----------
  function setShape(d, extra = {}) {
    shape.set(Object.assign({ hx: d.hx, hy: d.hy, hz: d.hz, r: d.r, sag: d.sag, groove: d.groove, wob: d.wob, seed: S.pudSeed, base: S.dims0 }, extra));
    ice.U.uIceH.value = d.hy * 2 + iceMesh.position.y + block.position.y;
    ice.U.uDims.value.set(d.hx, d.hy * 2, d.hz);
    ice.mat.thickness = ice.fadeMat.thickness = Math.min(d.hx, d.hz) * 1.5;
  }
  function floorFor(d, I, yOff = 0) {
    // Kontaktschatten, Kaustik, Pfütze passend zum Block
    const base = S.dims0;
    const hard = clamp(1 - yOff / 6, 0, 1);
    FU.uFoot.value.set(d.hx * 0.9, d.hz * 0.9, Math.min(d.r + 0.6, Math.min(d.hx, d.hz)), (0.18 + 0.2 * hard) * I);
    FU.uFootC.value.set(0, 0);
    FU.uCaus.value.set(d.hx * 0.15, d.hz + 2.2, Math.max(base.hx, 6) * 1.15, S.caus);
    const k = Math.sqrt(base.hx / base.hz);
    FU.uPudK.value.set(Math.sqrt(k), 1 / Math.sqrt(k));
    FU.uPud.value.set(0, 0, S.pud, S.pudSeed);
  }

  // ---------- Kamera ----------
  function camTarget() {
    const d0 = S.dims0 || dimsAt(contentOf([]), 0);
    if (S.mode === 'final' || S.mode === 'shatter' || S.mode === 'free') {
      const pr = Math.sqrt(d0.hx * d0.hz) * 1.6;
      return { x: 0, y: 1.5, z: 0.6, bx: Math.max(S.restW / 2 + 2, pr * 0.7), by: 4.5, bz: pr * 0.6, az: 0.38, el: 0.47 };
    }
    if (S.mode === 'frozen' && S.dims && S.content) {
      const d = S.dims, c = S.content, k = 0.6;
      const top = Math.max(d.hy * 2, d.contentY + c.H / 2 + 0.4);
      const bx = Math.max(d.hx, c.W / 2 + 0.6), bz = Math.max(d.hz, c.D / 2 + 0.4);
      return { x: 0, y: lerp(d0.hy, top / 2, k), z: 0, bx: lerp(d0.hx, bx, k), by: lerp(d0.hy + 0.2, top / 2 + 0.3, k), bz: lerp(d0.hz, bz, k), az: 0.42, el: 0.24 };
    }
    const idle = S.mode === 'idle' || S.mode === 'reset';
    return { x: 0, y: d0.hy + (idle ? LIFT * 0.6 : 0), z: 0, bx: d0.hx, by: d0.hy + (idle ? LIFT * 0.6 : 0.2), bz: d0.hz, az: 0.42, el: 0.24 };
  }
  function fitDist(t, aspect) {
    const tn = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const hw = t.bx * Math.cos(t.az) + t.bz * Math.sin(t.az);
    const hh = t.by * Math.cos(t.el) + (t.bx * Math.sin(t.az) + t.bz * Math.cos(t.az)) * Math.sin(t.el);
    return Math.max(hh / (tn * S.frame.fillH), hw / (tn * aspect * S.frame.fillW)) + t.bz * 0.5;
  }
  const view = { w: 2, h: 2, aspect: 1 };
  function updateCamera(dt, instant) {
    const t = camTarget();
    const goal = { x: t.x, y: t.y, z: t.z, d: fitDist(t, view.aspect), az: t.az, el: t.el };
    if (!S.cam || instant) { S.cam = Object.assign({}, goal); Object.assign(S.frame, S.frameGoal); }
    else {
      const k = 1 - Math.exp(-dt * 1.8);
      for (const key in goal) S.cam[key] = lerp(S.cam[key], goal[key], k);
      for (const key in S.frameGoal) S.frame[key] = lerp(S.frame[key], S.frameGoal[key], k);
    }
    const c = S.cam;
    const az = c.az + S.drift * 0.09 * Math.sin(S.time * 2 * Math.PI / 41);
    const el = c.el + S.drift * 0.025 * Math.sin(S.time * 2 * Math.PI / 57 + 1);
    camera.position.set(c.x + Math.sin(az) * Math.cos(el) * c.d, c.y + Math.sin(el) * c.d, c.z + Math.cos(az) * Math.cos(el) * c.d);
    if (S.shake > 0.001) {
      const a = S.shake;
      camera.position.x += (Math.sin(S.time * 91) + Math.sin(S.time * 57)) * 0.06 * a * c.d / 60;
      camera.position.y += (Math.sin(S.time * 83 + 1) + Math.sin(S.time * 47)) * 0.06 * a * c.d / 60;
    }
    camera.lookAt(c.x, c.y, c.z);
    camera.near = Math.max(1, c.d * 0.2); camera.far = c.d * 12 + 600;
    const offY = (0.5 - S.frame.yc) * view.h;
    camera.setViewOffset(view.w, view.h, 0, offY, view.w, view.h);
    camera.updateProjectionMatrix();
    studio.shared.uBgC.value.set(0.5, 1 - S.frame.yc + 0.04);
    FU.uFade.value = Math.max(60, c.d * 1.25);
    motes.mat.uniforms.uScale.value = view.h * 0.9;
  }

  // ============================================================================
  //  Ablauf pro Bild
  // ============================================================================
  function tick(dt) {
    dt = Math.min(dt, 0.05);
    S.time += dt; S.t += dt;
    const tt = S.t;
    const now = new Date();
    S.shake *= Math.exp(-dt * 7);
    S.nopeT += dt;
    FU.uTime.value = S.time; ice.U.uTime.value = S.time;
    beam.mat.uniforms.uTime.value = S.time;

    // Gegenstände, die verschwinden sollen (nur vor dem Einfrieren)
    for (const e of E.slice()) if (e.dying) { e.die += dt * 4; e.it.root.scale.setScalar(Math.max(0.001, 1 - E_.in2(Math.min(e.die, 1)))); if (e.die >= 1) removeEntry(e); }
    const list = alive();
    const c = S.content || contentOf(list);

    if (S.mode === 'idle') idleStep(dt, list, c);
    else if (S.mode === 'freeze') freezeStep(dt, tt, list, c);
    else if (S.mode === 'frozen') frozenStep(dt, list, c);
    else if (S.mode === 'final') finalStep(dt, tt, list);
    else if (S.mode === 'shatter') shatterStep(dt, tt, list);
    else if (S.mode === 'free') freeStep(dt);
    else if (S.mode === 'reset') resetStep(dt, tt, list, c);

    // Wackeln, wenn man etwas herausnehmen will
    if (S.nopeT < 0.6) block.rotation.z = Math.sin(S.nopeT * 46) * 0.012 * Math.exp(-S.nopeT * 7);
    else block.rotation.z = 0;

    // Bildschirme der Geräte
    const prog = S.mode === 'frozen' ? 1 - S.meltV : S.mode === 'idle' || S.mode === 'freeze' ? 1 : 0;
    for (const e of list) e.it.update({ now, progress: prog });

    drops.update(dt, S.dims ? { hx: S.dims.hx, hz: S.dims.hz, r: S.dims.r } : null, onDropHit);
    motes.update(dt);
    waves.update(dt);
    updateBokeh();
    beam.mat.uniforms.uI.value = S.beamI * 0.16;
    beam.mesh.visible = S.beamI > 0.01;
    FU.uBeam.value.w = S.beamI * 0.4;
    updateCamera(dt);
  }
  function onDropHit(x, z, r) {
    if (S.pud > 0.5) waves.add(x, z, 0.35 + r * 4, 7);
    if (R() < 0.35) drops.add({ kind: 'splash', x, y: 0.15, z, vx: (R() - 0.5) * 30, vy: 40 + R() * 50, vz: (R() - 0.5) * 30, r: 0.03 + R() * 0.03, life: 0.45 });
    if (S.time - S.lastDripSnd > 0.85 && R() < 0.6) { S.lastDripSnd = S.time; emit('drip', { gain: 0.5 + R() * 0.5, pan: clamp(x / 20, -0.6, 0.6) }); }
  }

  // ----- schweben im Lichtkegel -----
  function idleStep(dt, list, c) {
    relayoutIfNeeded(c, list);
    const d0 = S.dims0;
    const Yf = d0.contentY + LIFT;
    list.forEach((e, i) => {
      e.pop = Math.min(1, e.pop + dt * 2.2);
      e.s = E_.outBack(e.pop);
      e.x = lerp(e.x || c.xs[i], c.xs[i], 1 - Math.exp(-dt * 6));
      const bob = Math.sin(S.time * 1.3 + e.ph) * 0.45;
      e.it.root.position.set(e.x, Yf + bob, 0);
      e.it.root.scale.setScalar(Math.max(0.001, e.s));
      // neu im Lichtkegel: kurzes Funkeln rundherum
      if (!e.sparked) {
        e.sparked = true;
        const sz = e.it.size;
        for (let k = 0; k < 34; k++) {
          const a = R() * Math.PI * 2, sp = 7 + R() * 12;
          motes.add({ x: e.x + Math.cos(a) * sz.x * 0.35, y: Yf + (R() - 0.5) * sz.y * 0.8, z: Math.sin(a) * 1.2, vx: Math.cos(a) * sp, vy: (R() - 0.35) * 7, vz: Math.sin(a) * sp * 0.6, drag: 2.6, life: 0.9 + R() * 0.9, s: 0.22 + R() * 0.4, a: 0.85 });
        }
      }
      e.it.root.rotation.set(Math.sin(S.time * 0.7 + e.ph) * 0.05, YAW + Math.sin(S.time * 0.45 + e.ph) * 0.3, Math.sin(S.time * 0.9 + e.ph) * 0.03, 'YXZ');
      e.it.U.uFrost.value = Math.max(0, e.it.U.uFrost.value - dt);
    });
    block.position.set(0, 0, 0);
    S.beamI = lerp(S.beamI, 1, 1 - Math.exp(-dt * 2));
    S.bokehB = lerp(S.bokehB, 0, 1 - Math.exp(-dt * 2));
    S.pud = lerp(S.pud, 0, 1 - Math.exp(-dt * 2));
    S.caus = lerp(S.caus, 0, 1 - Math.exp(-dt * 3));
    S.dims = null;
    FU.uSpot.value = 1;
    FU.uFoot.value.set(c.W / 2 * 0.8, Math.max(c.D, 2) / 2, 1, 0.1);
    FU.uFootC.value.set(0, 0);
    FU.uCaus.value.w = S.caus;
    FU.uPud.value.z = S.pud;
    // Lichtkegel
    const br = Math.max(c.W / 2 + 3.2, 6.5);
    beam.mesh.position.set(0, 0, 0);
    beam.mesh.scale.set(br, Yf + d0.hy * 2.6 + 14, br);
    beam.mat.uniforms.uTop.value = 0.55;
    FU.uBeam.value.set(0, 0, br * 0.9, FU.uBeam.value.w);
    // aufsteigende Lichtpünktchen
    if (R() < dt * 16) motes.add({ x: (R() - 0.5) * br * 1.4, y: R() * 3, z: (R() - 0.5) * br * 0.9, vy: 2.5 + R() * 4, vx: (R() - 0.5) * 0.6, life: 3 + R() * 2, s: 0.25 + R() * 0.45, a: 0.45, drag: 0.1 });
  }
  function relayoutIfNeeded(c, list) {
    const n = contentOf(list);
    if (!S.content || Math.abs(n.W - S.content.W) > 1e-3 || n.xs.length !== S.content.xs.length || Math.abs(n.H - S.content.H) > 1e-3) relayout();
  }

  // ----- einfrieren -----
  const T = { frost0: 0.2, frost1: 1.0, grow0: 1.05, grow1: 2.05, land: 2.38, clear0: 2.45, clear1: 3.7, end: 3.95 };
  function freezeStep(dt, tt, list, c) {
    const d0 = S.dims0, hug = hugDims(c);
    const cY0 = d0.contentY;
    // Gegenstände kommen zur Ruhe
    const calm = E_.out3(seg(tt, 0, 0.9));
    list.forEach((e, i) => {
      const bob = Math.sin(S.time * 1.3 + e.ph) * 0.45 * (1 - calm);
      e.x = lerp(e.x, c.xs[i], 1 - Math.exp(-dt * 8));
      e.it.root.position.set(e.x, cY0 + bob, 0);
      const ry = YAW + Math.sin(S.time * 0.45 + e.ph) * 0.3 * (1 - calm);
      e.it.root.rotation.set(Math.sin(S.time * 0.7 + e.ph) * 0.05 * (1 - calm), ry, 0, 'YXZ');
      e.it.root.scale.setScalar(1);
      // Frost kriecht über den Gegenstand – und verschwindet beim Klarwerden wieder
      const fUp = E_.inOut(seg(tt, T.frost0 + i * 0.08, T.frost1 + i * 0.08));
      const fDown = E_.inOut(seg(tt, T.clear0 + 0.2, T.clear1 + 0.15));
      e.it.U.uFrost.value = fUp * (1 - fDown);
    });
    // Lichtkegel blitzt kurz auf, dann aus
    S.beamI = tt < 0.35 ? lerp(1, 1.7, E_.out2(tt / 0.35)) : 1.7 * (1 - E_.inOut(seg(tt, 0.5, 1.5)));
    S.bokehB = Math.max(seg(tt, 0.8, 1.6) * (1 - seg(tt, 2.6, 3.8)), 0) + (tt > T.land ? Math.exp(-(tt - T.land) * 3) * 0.8 : 0);
    // Eisnadeln
    const g = E_.out3(seg(tt, T.frost0 + 0.05, 1.4));
    const sa = 1 - E_.inOut(seg(tt, 1.7, 2.3));
    spikes.mesh.visible = true; spikes.update(g, sa);
    // Block wächst kristallin um den Gegenstand
    const gk = E_.out3(seg(tt, T.grow0, T.grow1));
    const d = lerpDims(hug, d0, gk);
    const crumple = lerp(1.15, 0.22, E_.out2(seg(tt, T.grow0, T.grow1 + 0.2))) * (1 - E_.inOut(seg(tt, T.clear0, T.clear1)));
    iceMesh.visible = tt >= T.grow0;
    if (iceMesh.visible) {
      setShape(d, { spike: crumple * Math.min(1, (tt - T.grow0) * 6) });
      iceMesh.position.y = cY0 - d.contentY;
    }
    S.dims = d;
    bubbles.mesh.visible = iceMesh.visible;
    bubbles.update(d, 1, 0, cY0 - d.contentY);
    // Frost auf dem Eis: erst milchig, dann klar (von unten nach oben)
    ice.U.uFrost.value = 1 - E_.inOut(seg(tt, T.clear0, T.clear1));
    ice.U.uGlow.value = 0.35 + 1.2 * Math.exp(-Math.pow((tt - T.clear1 + 0.3) / 0.5, 2));
    ice.U.uWet.value = 0;
    // Lichtstreifen wandert einmal über das Eis
    const sw = seg(tt, 2.95, 3.75);
    ice.U.uSweep.value = lerp(-d0.hx - 4, d0.hx + d0.hy * 2 + 6, E_.inOut(sw));
    ice.U.uSweepI.value = sw > 0 && sw < 1 ? Math.sin(sw * Math.PI) * 0.9 : 0;
    // fällt auf den Boden
    const drop = E_.in2(seg(tt, T.grow1, T.land));
    block.position.y = LIFT * (1 - drop);
    if (tt >= T.land && !S._landed) {
      S._landed = true; S.shake = 1;
      waves.add(0, 0, 0.8, 14);
      emit('land');
      // Frost-Staub am Boden
      for (let i = 0; i < 46; i++) { const a = R() * Math.PI * 2, rr = 0.8 + R() * 0.3; motes.add({ x: Math.cos(a) * d0.hx * rr, y: 0.3 + R() * 1.2, z: Math.sin(a) * d0.hz * rr, vx: Math.cos(a) * (14 + R() * 26), vy: 2 + R() * 5, vz: Math.sin(a) * (14 + R() * 26), drag: 2.6, life: 1.2 + R() * 0.9, s: 0.3 + R() * 0.5, a: 0.75 }); }
    }
    // Funkeln, während das Eis wächst
    if (tt > T.grow0 && tt < T.grow1 + 0.3 && R() < dt * 40) {
      const a = R() * Math.PI * 2;
      motes.add({ x: Math.cos(a) * d.hx * 1.05, y: block.position.y + iceMesh.position.y + R() * d.hy * 2, z: Math.sin(a) * d.hz * 1.05, vx: Math.cos(a) * 3, vy: (R() - 0.3) * 3, vz: Math.sin(a) * 3, life: 0.8 + R() * 0.6, s: 0.25 + R() * 0.35, a: 0.9, drag: 1 });
    }
    // Ereignisse für die Töne
    fireOnce('frost', tt >= T.frost0);
    fireOnce('grow', tt >= T.grow0);
    fireOnce('clear', tt >= T.clear0 + 0.15);
    // Boden
    S.foot = gk; S.caus = 0.5 * seg(tt, T.land - 0.2, T.clear1);
    S.pud = lerp(0, Math.sqrt(d0.hx * d0.hz) * 1.12, seg(tt, T.land, T.end));
    FU.uSpot.value = lerp(1, 0.35, seg(tt, 1, 3));
    floorFor(d, gk, block.position.y);
    if (tt >= T.end) {
      S.mode = 'frozen'; S.t = 0; S._landed = false; S._fired = {};
      spikes.mesh.visible = false;
      ice.U.uSweepI.value = 0;
      iceMesh.position.y = 0;
      emit('frozen');
    }
  }
  S._fired = {};
  function fireOnce(name, cond, data) { if (cond && !S._fired[name]) { S._fired[name] = true; emit(name, data); } }

  // ----- steht und schmilzt -----
  function frozenStep(dt, list, c) {
    S.meltV = lerp(S.meltV, S.melt, 1 - Math.exp(-dt * 3));
    const p = S.meltV;
    let d = dimsAt(c, p);
    // Nachlegen: Block wächst auf die neue Größe
    const A = S.adding;
    if (A) {
      A.t += dt;
      const t = A.t;
      const gk = E_.out3(seg(t, 0.5, 1.5));
      d = lerpDims(A.from, d, gk);
      const e = A.e, i = list.indexOf(e);
      const top = d.hy * 2 + 6;
      e.pop = Math.min(1, t / 0.45);
      e.it.root.scale.setScalar(Math.max(0.001, E_.outBack(e.pop)));
      const fall = E_.in2(seg(t, 0.45, 0.85));
      e.it.root.position.set(c.xs[i], lerp(top, d.contentY, fall), 0);
      e.it.root.rotation.set(0, YAW + (1 - fall) * Math.sin(S.time * 2) * 0.3, 0, 'YXZ');
      e.it.U.uFrost.value = Math.min(seg(t, 0.2, 0.8), 1 - E_.inOut(seg(t, 1.4, 2.4)));
      spikes.mesh.visible = t > 0.5 && t < 1.7;
      spikes.update(E_.out3(seg(t, 0.55, 1.1)), 1 - E_.inOut(seg(t, 1.2, 1.65)));
      ice.U.uFrost.value = 0.8 * seg(t, 0.5, 0.8) * (1 - E_.inOut(seg(t, 1.3, 2.4)));
      if (t >= 0.72 && !A.scattered) {   // während das Eis milchig ist: Bläschen und Risse neu verteilen
        A.scattered = true;
        bubbles.scatter(S.dims0, list.map((x, k) => boxOf(x, c.xs[k], S.dims0.contentY)), (R() * 1000) | 0);
        cracks.clear(); S.lastGeo = -1;
      }
      if (t >= 0.85 && !A.fired) { A.fired = true; S.shake = 0.35; waves.add(c.xs[i] * 0.5, 0, 0.7, 10); emit('add-in', { id: e.id }); }
      // die anderen rücken auseinander
      list.forEach((o, k) => { if (o !== e) { o.x = lerp(o.x, c.xs[k], 1 - Math.exp(-dt * 4)); } });
      if (t > 2.45) { S.adding = null; spikes.mesh.visible = false; ice.U.uFrost.value = 0; }
    }
    S.dims = d;
    // Gegenstände sinken mit, wenn unten das Eis schmilzt
    const off = d.contentY - S.dims0.contentY;
    list.forEach((e, i) => {
      if (A && e === A.e) return;
      if (!A) e.x = lerp(e.x, c.xs[i], 1 - Math.exp(-dt * 4));
      e.it.root.position.set(e.x, d.contentY, 0);
      e.it.root.rotation.set(0, YAW, 0, 'YXZ');
      e.it.root.scale.setScalar(1);
    });
    // Form neu berechnen (beim gleichmäßigen Schmelzen nur ab und zu)
    if (A || Math.abs(p - S.lastGeo) > 0.0015 || S.time - S.lastGeoT > 0.6) {
      setShape(d); S.lastGeo = p; S.lastGeoT = S.time;
      bubbles.update(d, 1, off, 0);
    }
    iceMesh.visible = true; iceMesh.position.y = 0;
    bubbles.mesh.visible = true; bubbles.mesh.position.y = 0;
    block.position.y = 0;
    // nasse Oberfläche, Wasserfilm läuft
    ice.U.uWet.value = 0.25 + 0.75 * smooth(0, 0.3, p);
    ice.U.uFlow.value += dt * (0.004 + 0.02 * p);
    ice.U.uGlow.value = lerp(ice.U.uGlow.value, 0.35, 1 - Math.exp(-dt * 2));
    if (!A) ice.U.uFrost.value = Math.max(0, ice.U.uFrost.value - dt * 0.5);
    // Risse: wachsen ab und zu, schrumpfen mit dem Block
    S.nextCrack -= dt;
    if (S.nextCrack <= 0 && !A && p < 0.9) {
      S.nextCrack = 28 + R() * 55;
      const i = S.crackN % 4; S.crackN++;
      const cr = cracks.list[i];
      cr.rel = new THREE.Vector3((R() - 0.5) * 1.2, 0.35 + R() * 0.5, (R() - 0.5) * 0.9);
      cr.relSize = 0.7 + R() * 0.6;
      cr.t = 0;
      cracks.place(i, new THREE.Vector3(), 1, new THREE.Euler(R() * 6, R() * 6, R() * 6));
      cracks.setReveal(i, 0.001);
      emit('crack', { gain: 0.55 + R() * 0.45, pan: clamp(cr.rel.x, -0.6, 0.6) });
    }
    for (const cr of cracks.list) if (cr.on && cr.rel) {
      cr.t += dt;
      const sizeK = Math.min(d.hx / S.dims0.hx, d.hy / S.dims0.hy);
      cr.mesh.position.set(cr.rel.x * d.hx, cr.rel.y * d.hy * 2, cr.rel.z * d.hz);
      cr.mesh.scale.setScalar(Math.max(0.01, cr.relSize * Math.min(d.hx, d.hy) * 1.6 * sizeK));
      cracks.setReveal(cracks.list.indexOf(cr), E_.out3(seg(cr.t, 0, 0.35)) * (1 - smooth(0.75, 0.95, p)));
    }
    // Tropfen laufen herunter
    S.dripAcc += dt * (0.18 + 1.25 * p) * (A ? 0.3 : 1);
    while (S.dripAcc > 1) { S.dripAcc -= 1; spawnDrip(d); }
    // kleine Wellen am Rand
    S.nextRipple -= dt;
    if (S.nextRipple <= 0 && p > 0.03) {
      S.nextRipple = 1.2 + R() * 2.5;
      const a = R() * Math.PI * 2;
      waves.add(Math.cos(a) * d.hx * 1.02, Math.sin(a) * d.hz * 1.02, 0.25 + p * 0.3, 5);
    }
    // kalte Luft sinkt am Block herab
    if (R() < dt * 2.2) {
      const sx = R() < 0.5 ? -1 : 1;
      motes.add({ x: sx * d.hx * (0.6 + R() * 0.5), y: d.hy * 2 * (0.7 + R() * 0.3), z: (R() - 0.2) * d.hz * 1.4, vx: sx * 0.5, vy: -1.5 - R(), vz: 0.4, life: 3 + R() * 2, s: 0.5 + R() * 0.6, a: 0.16, drag: 0.2 });
    }
    // Boden: Pfütze wächst mit dem geschmolzenen Wasser
    const b = S.dims0, base = Math.sqrt(b.hx * b.hz);
    const pudGoal = base * (1.12 + 0.6 * Math.pow(p, 0.8));
    S.pud = lerp(S.pud, pudGoal, 1 - Math.exp(-dt * 2));
    S.caus = lerp(S.caus, 0.5 * (1 - p * 0.5), 1 - Math.exp(-dt * 2));
    FU.uSpot.value = 0.35;
    floorFor(d, 1);
  }
  function spawnDrip(d) {
    const face = R() < 0.62 ? 'z' : 'x';
    const y = d.hy * 2 * (0.5 + R() * 0.42);
    if (face === 'z') drops.add({ kind: 'slide', face, x: (R() - 0.5) * 2 * (d.hx - d.r * 0.8), y, z: (R() < 0.75 ? 1 : -1) * d.hz, r: 0.08 + R() * 0.08, seed: R() * 6, v: 0.3 });
    else drops.add({ kind: 'slide', face, x: (R() < 0.7 ? 1 : -1) * d.hx, y, z: (R() - 0.5) * 2 * (d.hz - d.r * 0.8), r: 0.08 + R() * 0.08, seed: R() * 6, v: 0.3 });
  }

  // ----- Ende: Eis fällt zusammen -----
  function finalStep(dt, tt, list) {
    const F = S.final, d = F.d;
    const sl = E_.inOut(seg(tt, 0.0, 1.5));
    const shrink = { hx: d.hx * (1 - 0.2 * sl), hy: d.hy * (1 - 0.4 * sl), hz: d.hz * (1 - 0.2 * sl), r: Math.min(d.r + sl * 1.5, Math.min(d.hx, d.hy, d.hz) * 0.9), sag: d.sag + sl, groove: d.groove * (1 - sl), wob: d.wob + sl * 0.4, contentY: d.contentY };
    setShape(shrink, { slump: sl * 0.9 });
    S.dims = shrink;
    const fade = 1 - E_.inOut(seg(tt, 0.55, 1.55));
    ice.fadeMat.opacity = fade;
    ice.reflMat.opacity = 0.38 * fade;
    iceMesh.visible = fade > 0.01;
    bubbles.update(shrink, 1 - seg(tt, 0.05, 0.6), shrink.contentY - S.dims0.contentY, 0);
    cracks.clear();
    ice.U.uWet.value = 1;
    // Gegenstände kippen in die Pfütze
    updateRest(dt, tt);
    // Wasser schwappt
    if (tt < 0.9 && R() < dt * 30) {
      const a = R() * Math.PI * 2;
      drops.add({ kind: 'fall', x: Math.cos(a) * d.hx * 0.9, y: 0.6 + R() * d.hy, z: Math.sin(a) * d.hz * 0.9, vx: Math.cos(a) * (8 + R() * 18), vy: R() * 20, vz: Math.sin(a) * (8 + R() * 18), r: 0.07 + R() * 0.08, life: 2 });
    }
    if (tt > 0.2 && !F.fired.w1) { F.fired.w1 = true; waves.add(0, 0, 1.2, 12); emit('collapse'); }
    if (tt > 0.7 && !F.fired.w2) { F.fired.w2 = true; waves.add(0.5, 0.3, 0.9, 10); }
    if (tt > 1.2 && !F.fired.w3) { F.fired.w3 = true; waves.add(-0.4, -0.2, 0.7, 9); }
    const base = Math.sqrt(S.dims0.hx * S.dims0.hz);
    S.pud = lerp(F.pud0, base * 1.95, E_.out3(seg(tt, 0, 1.8)));
    S.caus = lerp(S.caus, 0, 1 - Math.exp(-dt * 2));
    floorFor(shrink, fade);
    if (tt > 1.9 && !F.fired.free) { F.fired.free = true; emit('free', { early: false }); }
    if (tt > 1.4) freeLight(dt, 1);
    if (tt > 2.6) { S.mode = 'free'; S.t = 0; iceMesh.visible = false; bubbles.mesh.visible = false; }
  }

  // ----- vorzeitig: Eis zerspringt -----
  function shatterStep(dt, tt, list) {
    const F = S.final, d = F.d;
    const B = 0.3;
    if (tt < B) {
      for (let i = 0; i < 4; i++) cracks.setReveal(i, E_.out3(seg(tt, i * 0.04, B)));
      block.position.x = Math.sin(tt * 80) * 0.05 * (tt / B);
    }
    if (tt >= B && !F.burst) {
      F.burst = true;
      block.position.x = 0;
      // Block in Stücke teilen (Stücke sitzen an der Stelle des Blocks)
      const by = block.position.y, yb = by + iceMesh.position.y;
      shards = makeShards(d, (R() * 1000) | 0, ice.mat);
      block.position.y = 0;
      for (const e of list) e.it.root.position.y += by;
      for (const sh of shards) {
        sh.mesh.position.y += yb;
        block.add(sh.mesh);
        const dir = sh.home.clone().sub(new THREE.Vector3(0, d.hy, 0)); dir.y *= 0.5; dir.normalize();
        sh.v.copy(dir.multiplyScalar(26 + R() * 44)).add(new THREE.Vector3(0, 40 + R() * 70, 2 + R() * 6));
        sh.w.set((R() - 0.5) * 9, (R() - 0.5) * 9, (R() - 0.5) * 9);
        sh.melt = 1.4 + R() * 0.9;
      }
      iceMesh.visible = false; bubbles.mesh.visible = false; cracks.clear(); spikes.mesh.visible = false;
      ice.U.uFrost.value = 0.3; ice.U.uIceH.value = 400; ice.U.uDims.value.set(999, 9999, 999);     // Bruchstücke wirken milchig-splittrig
      S.shake = 1.3;
      for (const e of list) { e.it.U.uFrost.value = 0; }
      prepareRest(B + 0.05, B + 0.75);
      waves.add(0, 0, 1.0, 13);
      for (let i = 0; i < 90; i++) {
        const a = R() * Math.PI * 2, el = R() * 1.2;
        motes.add({ x: (R() - 0.5) * d.hx, y: yb + R() * d.hy * 2, z: (R() - 0.5) * d.hz, vx: Math.cos(a) * Math.cos(el) * (25 + R() * 60), vy: Math.sin(el) * (20 + R() * 50), vz: Math.sin(a) * Math.cos(el) * (25 + R() * 60), drag: 2.2, g: 8, life: 1.0 + R() * 1.2, s: 0.25 + R() * 0.5, a: 0.9 });
      }
      emit('shatter');
    }
    if (F.burst) {
      const g = 680;
      const q = new THREE.Quaternion(), ax = new THREE.Vector3();
      for (const sh of shards) {
        if (!sh.rest) {
          sh.v.y -= g * dt;
          sh.mesh.position.addScaledVector(sh.v, dt);
          const hh = Math.max(sh.size.y, sh.size.x, sh.size.z) * 0.3;
          if (sh.mesh.position.y < hh) {
            sh.mesh.position.y = hh;
            if (Math.abs(sh.v.y) > 60 && S.time - S.lastHitSnd > 0.07) { S.lastHitSnd = S.time; emit('shard-hit', { gain: clamp(Math.abs(sh.v.y) / 300, 0.15, 0.7), pan: clamp(sh.mesh.position.x / 25, -0.7, 0.7) }); }
            sh.v.y = -sh.v.y * 0.22; sh.v.x *= 0.55; sh.v.z *= 0.55; sh.w.multiplyScalar(0.5);
            if (Math.abs(sh.v.y) < 25) { sh.v.y = 0; sh.slide = true; }
          }
          if (sh.slide) { sh.v.x *= Math.exp(-dt * 4); sh.v.z *= Math.exp(-dt * 4); sh.w.multiplyScalar(Math.exp(-dt * 6)); if (sh.v.length() < 1) sh.rest = true; }
          const wl = sh.w.length();
          if (wl > 1e-3) { ax.copy(sh.w).multiplyScalar(1 / wl); q.setFromAxisAngle(ax, wl * dt); sh.mesh.quaternion.premultiply(q); }
        }
        // Stücke schmelzen weg
        const m = seg(tt, B + sh.melt, B + sh.melt + 1.4);
        sh.mesh.scale.setScalar(Math.max(0.001, 1 - E_.in2(m)));
        sh.mesh.visible = m < 1;
      }
      updateRest(dt, tt);
    }
    const base = Math.sqrt(S.dims0.hx * S.dims0.hz);
    S.pud = lerp(F.pud0, base * (1.3 + 0.35 * seg(tt, 1.5, 4)), E_.out3(seg(tt, B, 4)));
    S.caus = lerp(S.caus, 0, 1 - Math.exp(-dt * 3));
    FU.uFoot.value.w = lerp(FU.uFoot.value.w, 0.08, 1 - Math.exp(-dt * 3));
    FU.uPud.value.z = S.pud;
    FU.uCaus.value.w = S.caus;
    S.dims = null;
    if (tt > 1.6 && !F.fired.free) { F.fired.free = true; emit('free', { early: true }); }
    if (tt > 1.6) freeLight(dt, 1);
    if (tt > B + 3.2) {
      for (const sh of shards) { block.remove(sh.mesh); sh.mesh.geometry.dispose(); }
      shards = [];
      S.mode = 'free'; S.t = 0;
    }
  }

  // ----- frei: Gegenstand liegt in der Pfütze -----
  // Licht kommt zurück und fällt auf die befreiten Gegenstände
  function freeLight(dt, k) {
    const br = Math.max(S.restW / 2 + 3, 7);
    S.beamI = lerp(S.beamI, 0.55 * k, 1 - Math.exp(-dt * 1.4));
    beam.mesh.position.set(0, 0, 0.6);
    beam.mesh.scale.set(br, 34, br);
    beam.mat.uniforms.uTop.value = 0.55;
    FU.uBeam.value.set(0, 0.6, br * 0.9, FU.uBeam.value.w);
    FU.uSpot.value = lerp(FU.uSpot.value, 0.35 + 0.65 * k, 1 - Math.exp(-dt * 1.4));
    if (k > 0.5 && R() < dt * 7) motes.add({ x: (R() - 0.5) * br * 1.3, y: R() * 2, z: 0.6 + (R() - 0.5) * br * 0.8, vy: 2 + R() * 3.5, vx: (R() - 0.5) * 0.6, life: 3 + R() * 2, s: 0.25 + R() * 0.4, a: 0.4, drag: 0.1 });
  }
  function freeStep(dt) {
    freeLight(dt, 1);
    S.nextRipple -= dt;
    if (S.nextRipple <= 0) {
      S.nextRipple = 2.5 + R() * 3.5;
      const e = alive()[(R() * alive().length) | 0];
      if (e && e.rest) waves.add(e.rest.x + (R() - 0.5) * 3, e.rest.z + (R() - 0.5) * 2, 0.25, 5);
    }
    FU.uFoot.value.w = lerp(FU.uFoot.value.w, 0.06, 1 - Math.exp(-dt * 2));
    FU.uPud.value.z = S.pud;
    S.dims = null;
  }

  // ----- zurück: Pfütze trocknet, Gegenstand schwebt wieder -----
  function resetStep(dt, tt, list, c) {
    if (tt < 0.02) { relayout(); }
    const k = E_.inOut(seg(tt, 0, 1.3));
    const d0 = S.dims0, cc = S.content;
    const Yf = d0.contentY + LIFT;
    const qT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, YAW, 0, 'YXZ'));
    list.forEach((e, i) => {
      if (!e.p0) return;
      e.it.root.position.set(lerp(e.p0.x, cc.xs[i], k), lerp(e.p0.y, Yf, k), lerp(e.p0.z, 0, k));
      e.it.root.quaternion.slerpQuaternions(e.q0, qT, k);
      e.x = e.it.root.position.x; e.it.U.uFrost.value = 0;
    });
    S.pud = lerp(S.final.pud0, 0, k);
    FU.uPud.value.z = S.pud;
    FU.uFoot.value.w = lerp(FU.uFoot.value.w, 0.1, 1 - Math.exp(-dt * 3));
    S.beamI = lerp(S.final.beam0 || 0, 1, k);
    if (tt > 1.35) { hardReset(); for (const e of alive()) { e.pop = 1; e.p0 = null; } }
  }

  // ============================================================================
  //  Qualität, Größe, Zeichnen
  // ============================================================================
  let post = null, quality = 'high', scale = 1, built = '';
  function disposePost() {
    if (!post) return;
    const d = post.dof; d.rt.dispose(); d.rtC.dispose(); post.bloom.dispose(); post.composer.dispose(); post = null;
  }
  function buildPost() {
    disposePost();
    const w = Math.max(2, Math.round(view.w * scale)), h = Math.max(2, Math.round(view.h * scale));
    studio.setReflection(quality !== 'low', quality === 'high' ? 512 : 256, quality === 'high' ? 512 : 256);
    if (quality === 'low') return;
    post = makePost(renderer, scene, camera, w, h, { ssaa: 1, ao: false });
    post.dof.maxCoc = 0;
    post.bloom.strength = 0.24; post.bloom.threshold = 1.05; post.bloom.radius = 0.5;
    const u = post.vig.uniforms; u.amt.value = 0.3; u.warm.value = 0; u.contrast.value = 0.05; u.sat.value = 1.04;
  }
  function resize(cssW, cssH, dpr) {
    view.w = Math.max(2, Math.round(cssW * dpr)); view.h = Math.max(2, Math.round(cssH * dpr));
    view.aspect = cssW / Math.max(1, cssH);
    const key = view.w + 'x' + view.h + quality + scale;
    applySize();
    updateCamera(0, !S.cam);
    if (key === built) return;
    built = key; buildPost();
  }
  function applySize() {
    const w = Math.max(2, Math.round(view.w * scale)), h = Math.max(2, Math.round(view.h * scale));
    renderer.setSize(w, h, false);
    studio.setSize(w, h, view.aspect);
  }
  function setQuality(q, s) {
    quality = q; scale = s || 1;
    built = view.w + 'x' + view.h + quality + scale;
    applySize(); buildPost();
  }
  // Bildausschnitt (Lage/Größe des Blocks auf dem Bildschirm) – Wechsel werden weich überblendet
  function setFrame(f, instant) {
    Object.assign(S.frameGoal, f);
    if (instant) { Object.assign(S.frame, S.frameGoal); if (S.cam) S.cam.d = fitDist(camTarget(), view.aspect); }
  }
  const hideInRefl = [studio.backdrop, beam.mesh, motes.pts, bubbles.mesh, crackGroup, spikes.mesh];
  function render() {
    // Kamera-Ausschnitt in Render-Pixeln (bei Teilauflösung)
    scene.updateMatrixWorld(); camera.updateMatrixWorld();   // Spiegelung braucht die aktuelle Kamera-Lage
    const swap = [[iceMesh, ice.reflMat]];
    for (const sh of shards) swap.push([sh.mesh, ice.reflMat]);
    studio.reflect(camera, swap, hideInRefl);
    if (post) post.composer.render();
    else renderer.render(scene, camera);
  }
  function selfTest() {
    if (!post) return true;
    render();
    const gl = renderer.getContext(), px = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let best = 0;
    for (const [fx, fy] of [[0.08, 0.08], [0.92, 0.92], [0.5, 0.5], [0.5, 0.8], [0.3, 0.35]]) {
      gl.readPixels(Math.floor(gl.drawingBufferWidth * fx), Math.floor(gl.drawingBufferHeight * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      best = Math.max(best, px[0] + px[1] + px[2]);
    }
    return best > 24;
  }
  // Alle Shader einmal übersetzen, damit es beim ersten Einfrieren nicht hakt
  function warm() {
    const vis = [iceMesh, bubbles.mesh, spikes.mesh, drops.mesh, motes.pts, crackGroup].map((o) => o.visible);
    iceMesh.visible = bubbles.mesh.visible = spikes.mesh.visible = drops.mesh.visible = motes.pts.visible = crackGroup.visible = true;
    for (const c of cracks.list) c.mesh.visible = true;
    setShape(S.dims0 || dimsAt(contentOf([]), 0));
    try {
      renderer.compile(scene, camera);
      iceMesh.material = ice.fadeMat; renderer.compile(scene, camera); iceMesh.material = ice.mat;
      const m = iceMesh.material; iceMesh.material = ice.reflMat; renderer.compile(scene, camera); iceMesh.material = m;
    } catch (e) { console.warn(e); }
    [iceMesh, bubbles.mesh, spikes.mesh, drops.mesh, motes.pts, crackGroup].forEach((o, i) => { o.visible = vis[i]; });
    for (const c of cracks.list) c.mesh.visible = false;
  }
  // Shader aller Gegenstände vorab übersetzen (nach dem Start, nebenbei)
  function warmItems() {
    const tmp = ITEMS.map((d) => makeItem(d.id, itemOpts));
    const g = new THREE.Group(); tmp.forEach((t, i) => { t.root.position.set(i * 30 - 120, -500, 0); g.add(t.root); });
    scene.add(g);
    try { renderer.compile(scene, camera); } catch (e) { /* egal */ }
    scene.remove(g); tmp.forEach((t) => t.dispose());
  }

  // ---------- Vorschaubilder der Gegenstände (für die Leiste) ----------
  function thumbs(ids, o = {}) {
    const N = o.size || 160;
    const cv = document.createElement('canvas'); cv.width = cv.height = N;
    let r2;
    try { r2 = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch (e) { return {}; }
    r2.setPixelRatio(1); r2.setSize(N, N, false);
    r2.toneMapping = THREE.NeutralToneMapping; r2.outputColorSpace = THREE.SRGBColorSpace;
    r2.setClearColor(0x000000, 0);
    const sc = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r2);
    const envRT = pm.fromScene(studio.env, 0, 1, 1000);
    sc.environment = envRT.texture;
    const cam = new THREE.PerspectiveCamera(24, 1, 1, 1000);
    const out = {};
    for (const id of ids) {
      const it = makeItem(id, itemOpts);
      it.root.rotation.set(0, 0.25, 0);
      sc.add(it.root);
      const rad = it.size.length() / 2;
      const dist = rad / Math.sin(THREE.MathUtils.degToRad(12)) * 0.98;
      cam.position.set(Math.sin(0.3) * dist, Math.sin(0.16) * dist, Math.cos(0.3) * dist); cam.lookAt(0, 0, 0);
      r2.render(sc, cam);
      out[id] = cv.toDataURL('image/png');
      sc.remove(it.root); it.dispose();
    }
    envRT.dispose(); pm.dispose(); r2.dispose();
    try { r2.forceContextLoss(); } catch (e) { /* egal */ }
    return out;
  }

  function project(x, y, z) { const v = new THREE.Vector3(x, y, z).project(camera); return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 }; }
  // Bildschirm-Lage des Blocks (oben/unten, 0..1) – für Texte darüber/darunter
  function anchors() {
    const d0 = S.dims0 || dimsAt(contentOf([]), 0);
    const top = project(0, d0.hy * 2 + (S.mode === 'idle' ? LIFT : 0), d0.hz), bot = project(0, 0, d0.hz);
    return { top: top.y, bottom: bot.y };
  }
  function notify() { const e = alive().find((x) => x.id === 'phone'); if (e) e.it.U.uDim.value = 1.6; }
  function setNotes(n) { const e = alive().find((x) => x.id === 'phone'); if (e) e.it.update({ notes: n }); }
  function decayDim(dt) { for (const e of alive()) e.it.U.uDim.value = lerp(e.it.U.uDim.value, 1, 1 - Math.exp(-dt * 2.5)); }

  setTheme('nacht');
  relayout();

  return {
    renderer, scene, camera, THREE,
    setItems, addItem, nope, freeze, setMelt, finish, shatter, reset, hardReset,
    setOptions, setTheme, setFrame, resize, setQuality, render, selfTest, warm, warmItems, thumbs, project, anchors,
    setNotes, notify,
    tick(dt) { tick(dt); decayDim(dt); },
    on(fn) { listeners.push(fn); return () => { listeners = listeners.filter((f) => f !== fn); }; },
    get mode() { return S.mode; }, get items() { return alive().map((e) => e.id); }, get melt() { return S.meltV; },
    get quality() { return quality; }, get scale() { return scale; }, get busy() { return !!S.adding; },
    ITEMS, THEMES, PHONE_COLORS, MAX_ITEMS,
    _S: S, _ice: ice, _studio: studio,
  };
}

if (typeof window !== 'undefined') window.Ice3D = { create, ITEMS, THEMES, PHONE_COLORS, MAX_ITEMS };
