// ============================================================================
//  items.js – die Gegenstände, die eingefroren werden (alle im Code gebaut, in cm).
//  Jeder Gegenstand bekommt eigene Frost-Regler (uFrost), damit er beim Einfrieren
//  von Raureif überzogen werden kann und danach wieder klar wird.
//  Alle Materialien sind undurchsichtig (sonst wären sie hinter dem Eis unsichtbar).
// ============================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;

// ---------- Liste der Gegenstände (für Leiste, Texte und Aufbau) ----------
export const ITEMS = [
  { id: 'phone', name: 'Handy', acc: 'dein Handy', emoji: '📱' },
  { id: 'controller', name: 'Controller', acc: 'deinen Controller', emoji: '🎮' },
  { id: 'headphones', name: 'Kopfhörer', acc: 'deine Kopfhörer', emoji: '🎧' },
  { id: 'remote', name: 'Fernbedienung', acc: 'deine Fernbedienung', emoji: '📺' },
  { id: 'watch', name: 'Smartwatch', acc: 'deine Smartwatch', emoji: '⌚' },
  { id: 'choco', name: 'Schokolade', acc: 'deine Schokolade', emoji: '🍫' },
  { id: 'can', name: 'Energy-Dose', acc: 'deine Dose', emoji: '🥤' },
  { id: 'keys', name: 'Schlüssel', acc: 'deinen Schlüssel', emoji: '🔑' },
  { id: 'custom', name: 'Eigenes', acc: 'es', emoji: '✨' },
];
export const PHONE_COLORS = {
  graphit: { frame: '#5b5f66', back: '#2b2e33' },
  silber: { frame: '#d4d6da', back: '#e6e7e9' },
  blau: { frame: '#5c7598', back: '#3b5476' },
  rosa: { frame: '#e3c3bd', back: '#efd6d1' },
  mint: { frame: '#9fd3c4', back: '#bfe6da' },
};

// ---------- Frost-Einspritzung in ein Standard-/Physical-Material ----------
function frostify(mat, U) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFrost = U.uFrost; sh.uniforms.uFrostSeed = U.uFrostSeed; sh.uniforms.uDim = U.uDim;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFrostP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFrostP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFrostP; uniform float uFrost, uFrostSeed, uDim;
        float fH(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float fN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(fH(i), fH(i+vec3(1,0,0)), f.x), mix(fH(i+vec3(0,1,0)), fH(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(fH(i+vec3(0,0,1)), fH(i+vec3(1,0,1)), f.x), mix(fH(i+vec3(0,1,1)), fH(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fNoise = fN(vFrostP * 0.9 + uFrostSeed) * 0.62 + fN(vFrostP * 3.1 - uFrostSeed) * 0.38;
        float frA = smoothstep(0.0, 0.16, uFrost * 1.32 - fNoise);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.96, 1.0), frA * 0.86);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.78, frA);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.0, frA);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance *= (1.0 - frA * 0.93) * uDim;
        float frS = step(0.985, fH(floor(vFrostP * 14.0))) * frA;
        totalEmissiveRadiance += vec3(0.75, 0.92, 1.0) * (frS * 0.9 + frA * 0.13);`);
  };
  mat.customProgramCacheKey = () => 'frost-' + mat.type;
  return mat;
}

// ---------- kleine Bau-Helfer ----------
function rrShape(w, h, r, cx = 0, cy = 0) {
  const s = new THREE.Shape(), x = cx - w / 2, y = cy - h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -PI / 2, 0);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, PI / 2, PI);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, PI, PI * 1.5);
  return s;
}
function circlePath(r, cx, cy) { const p = new THREE.Path(); p.absarc(cx, cy, r, 0, PI * 2, true); return p; }
// flache Fläche mit UV 0..1 über die Ausdehnung
function shapePlane(shape, segs = 12) {
  const g = new THREE.ShapeGeometry(shape, segs);
  g.computeBoundingBox();
  const b = g.boundingBox, uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - b.min.x) / (b.max.x - b.min.x), (p.getY(i) - b.min.y) / (b.max.y - b.min.y));
  return g;
}
// Platte mit runden Ecken und weicher Kante, mittig um den Ursprung
function slab(w, h, d, r, bevel, curve = 10) {
  const b = Math.min(bevel, d / 2 - 0.01);
  const g = new THREE.ExtrudeGeometry(rrShape(w - 2 * b, h - 2 * b, Math.max(r - b, 0.02)), {
    depth: Math.max(d - 2 * b, 0.01), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: curve,
  });
  g.translate(0, 0, -(d - 2 * b) / 2);
  return g;
}
// flaches Band entlang einer Kurve in der y-z-Ebene (für Armband)
function ribbon(pts, width, thick) {
  const n = pts.length, pos = [], idx = [];
  const nrm = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    const ty = b.y - a.y, tz = b.z - a.z, l = Math.hypot(ty, tz) || 1;
    nrm.push([-tz / l, ty / l]);   // Normale in der y-z-Ebene
  }
  for (let i = 0; i < n; i++) {
    const p = pts[i], [ny, nz] = nrm[i];
    for (const [sx, sn] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(sx * width / 2, p.y + ny * sn * thick / 2, p.z + nz * sn * thick / 2);
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + (k + 1) % 4, c = (i + 1) * 4 + (k + 1) % 4, d = (i + 1) * 4 + k;
    idx.push(a, b, c, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const ng = g.toNonIndexed(); ng.computeVertexNormals();
  return ng;
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function tex(c, aniso = 4) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; }
const FONT = 'ui-rounded, "SF Pro Rounded", "Nunito", system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT_UI = 'system-ui, -apple-system, "SF Pro Text", "Segoe UI", Roboto, sans-serif';

// ---------- Sperrbildschirm des Handys ----------
const NOTES = [
  ['Nachrichten', 'Lena', 'Bist du noch wach? 👀', '#34c759'],
  ['Gruppe „10b“', 'Max', 'Hat jemand die Lösungen?', '#34c759'],
  ['Social', 'jonas.k', 'hat eine neue Story gepostet', '#ff5f8a'],
  ['Spiele', 'Daily Bonus', 'Deine Energie ist wieder voll ⚡', '#ff9f0a'],
  ['Videos', 'Für dich', 'Neue Clips von Leuten, denen du folgst', '#1c1c1e'],
  ['Mail', 'Paketdienst', 'Dein Paket kommt morgen', '#0a84ff'],
  ['Kalender', 'Mathe-Klausur', 'Morgen um 8:00', '#ff453a'],
  ['Musik', 'Wochen-Mix', 'Deine neuen Lieblingssongs sind da', '#bf5af2'],
  ['Nachrichten', 'Mama', 'Essen ist fertig 🍝', '#34c759'],
  ['Social', '12 neue Likes', 'auf deinen Beitrag', '#ff5f8a'],
];
const DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
function drawLock(ctx, W, H, o) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const bz = W * 0.03;
  ctx.save(); rr(ctx, bz, bz, W - 2 * bz, H - 2 * bz, W * 0.13); ctx.clip();
  // Hintergrundbild: tiefer Verlauf mit weichen Lichtflecken
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, '#13245e'); g.addColorStop(0.55, '#1d1450'); g.addColorStop(1, '#070a22');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const blob = (x, y, r, c) => { const rg = ctx.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, c); rg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H); };
  blob(W * 0.2, H * 0.78, W * 0.9, 'rgba(79,227,255,0.35)'); blob(W * 0.95, H * 0.42, W * 0.7, 'rgba(160,90,255,0.32)'); blob(W * 0.5, H * 1.05, W * 0.8, 'rgba(61,245,200,0.18)');
  // Statusleiste
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `600 ${W * 0.042}px ${FONT_UI}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('Fokus', W * 0.1, H * 0.042);
  for (let i = 0; i < 4; i++) { const bh = W * (0.012 + i * 0.007); ctx.fillRect(W * (0.71 + i * 0.022), H * 0.05 - bh, W * 0.014, bh); }
  rr(ctx, W * 0.81, H * 0.034, W * 0.075, W * 0.036, W * 0.01); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = W * 0.004; ctx.stroke();
  ctx.fillRect(W * 0.817, H * 0.034 + W * 0.007, W * 0.05 * (o.battery ?? 0.8), W * 0.022);
  // Dynamic-Island-artige Pille
  ctx.fillStyle = '#000'; rr(ctx, W * 0.36, H * 0.022, W * 0.28, W * 0.085, W * 0.0425); ctx.fill();
  // Schloss
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = W * 0.008;
  ctx.beginPath(); ctx.arc(W / 2, H * 0.098, W * 0.018, PI, 0); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; rr(ctx, W / 2 - W * 0.03, H * 0.098, W * 0.06, W * 0.045, W * 0.01); ctx.fill();
  // Datum und Uhrzeit
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.86)'; ctx.font = `600 ${W * 0.056}px ${FONT_UI}`;
  ctx.fillText(o.date, W / 2, H * 0.158);
  ctx.fillStyle = 'rgba(255,255,255,0.97)'; ctx.font = `700 ${W * 0.255}px ${FONT}`;
  ctx.fillText(o.time, W / 2, H * 0.262);
  // Mitteilungen (stapeln sich, während du lernst)
  const n = Math.min(o.notes || 0, NOTES.length * 9);
  const show = Math.min(n, 4);
  let y = H * 0.37;
  for (let i = 0; i < show; i++) {
    const nt = NOTES[(n - 1 - i) % NOTES.length];
    const ch = H * 0.083, cw = W * 0.88, cx = (W - cw) / 2;
    ctx.fillStyle = 'rgba(235,240,255,0.2)'; rr(ctx, cx, y, cw, ch, W * 0.05); ctx.fill();
    ctx.fillStyle = nt[3]; rr(ctx, cx + W * 0.035, y + ch / 2 - W * 0.05, W * 0.1, W * 0.1, W * 0.025); ctx.fill();
    ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.font = `700 ${W * 0.04}px ${FONT_UI}`;
    ctx.fillText(nt[1], cx + W * 0.165, y + ch * 0.36);
    ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.font = `500 ${W * 0.036}px ${FONT_UI}`;
    let txt = nt[2]; while (ctx.measureText(txt).width > cw * 0.72 && txt.length > 4) txt = txt.slice(0, -2) + '…';
    ctx.fillText(txt, cx + W * 0.165, y + ch * 0.68);
    ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `500 ${W * 0.032}px ${FONT_UI}`;
    ctx.fillText(i === 0 ? 'jetzt' : `vor ${i * 4 + 2} Min.`, cx + cw - W * 0.04, y + ch * 0.36);
    y += ch + H * 0.012;
  }
  if (n > show) {
    ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(235,240,255,0.18)';
    const t = `+ ${n - show} weitere Mitteilungen`; ctx.font = `600 ${W * 0.036}px ${FONT_UI}`;
    const tw = ctx.measureText(t).width + W * 0.08;
    rr(ctx, (W - tw) / 2, y + H * 0.004, tw, H * 0.04, H * 0.02); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillText(t, W / 2, y + H * 0.024);
  }
  // Taschenlampe, Kamera, Home-Balken
  for (const x of [W * 0.17, W * 0.83]) { ctx.fillStyle = 'rgba(20,24,40,0.45)'; ctx.beginPath(); ctx.arc(x, H * 0.9, W * 0.065, 0, PI * 2); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; rr(ctx, W * 0.155, H * 0.885, W * 0.03, W * 0.06, W * 0.008); ctx.fill();
  rr(ctx, W * 0.805, H * 0.893, W * 0.05, W * 0.035, W * 0.008); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; rr(ctx, W * 0.33, H * 0.965, W * 0.34, W * 0.012, W * 0.006); ctx.fill();
  ctx.restore();
}
function fmtTime(d) { return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }
function fmtDate(d) { return `${DAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`; }

// ---------- Ziffernblatt der Smartwatch (Ring = verbleibende Zeit) ----------
function drawWatch(ctx, W, H, o, acc) {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H * 0.5, R = W * 0.36;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = W * 0.07; ctx.beginPath(); ctx.arc(cx, cy, R, 0, PI * 2); ctx.stroke();
  const p = o.progress ?? 1;
  ctx.strokeStyle = acc; ctx.beginPath(); ctx.arc(cx, cy, R, -PI / 2, -PI / 2 + PI * 2 * Math.max(0.002, p)); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${W * 0.2}px ${FONT}`; ctx.fillText(o.time, cx, cy - H * 0.01);
  ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `600 ${W * 0.07}px ${FONT_UI}`; ctx.fillText(o.label || 'FOKUS', cx, cy + H * 0.12);
}

// ============================================================================
//  Bau der einzelnen Gegenstände
// ============================================================================
function M(o) { return new THREE.MeshPhysicalMaterial(Object.assign({ roughness: 0.5, metalness: 0, envMapIntensity: 1.1 }, o)); }

const BUILD = {
  phone(G, mat, o) {
    const col = PHONE_COLORS[o.phoneColor] || PHONE_COLORS.graphit;
    const W = 7.15, H = 14.7, D = 0.82;
    const frame = mat(M({ color: col.frame, metalness: 1, roughness: 0.26, clearcoat: 0.3 }));
    G.add(new THREE.Mesh(slab(W, H, D, 1.12, 0.3, 16), frame));
    const glass = mat(M({ color: '#050608', roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02 }));
    const front = new THREE.Mesh(shapePlane(rrShape(W - 0.36, H - 0.36, 0.98), 16), glass);
    front.position.z = D / 2 + 0.003; G.add(front);
    // Bildschirm (leuchtet)
    const c = canvas(560, 1152), ctx = c.getContext('2d');
    const t = tex(c, 8);
    const scr = mat(M({ color: '#000', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.95 }));
    const screen = new THREE.Mesh(shapePlane(rrShape(W - 0.5, H - 0.5, 0.92), 16), scr);
    screen.position.z = D / 2 + 0.006; G.add(screen);
    const back = new THREE.Mesh(shapePlane(rrShape(W - 0.36, H - 0.36, 0.98), 16), mat(M({ color: col.back, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.35 })));
    back.position.z = -D / 2 - 0.003; back.rotation.y = PI; G.add(back);
    // Kamera hinten
    const bump = new THREE.Mesh(new RoundedBoxGeometry(2.9, 2.9, 0.22, 3, 0.7), mat(M({ color: col.back, roughness: 0.3, clearcoat: 1 })));
    bump.position.set(-W / 2 + 1.95, H / 2 - 1.95, -D / 2 - 0.1); G.add(bump);
    const lensM = mat(M({ color: '#0c0d10', roughness: 0.05, clearcoat: 1, metalness: 0.2 }));
    const ringM = mat(M({ color: col.frame, metalness: 1, roughness: 0.2 }));
    for (const [x, y] of [[-0.62, 0.62], [0.62, -0.05], [-0.62, -0.72]]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.2, 28), ringM); ring.rotation.x = PI / 2;
      ring.position.set(-W / 2 + 1.95 + x, H / 2 - 1.95 + y, -D / 2 - 0.27); G.add(ring);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.42, 28), lensM); lens.rotation.y = PI;
      lens.position.set(ring.position.x, ring.position.y, -D / 2 - 0.375); G.add(lens);
    }
    // Tasten an der Seite
    for (const [x, y, h] of [[-W / 2 - 0.04, 3.4, 0.8], [-W / 2 - 0.04, 2.1, 1.3], [-W / 2 - 0.04, 0.5, 1.3], [W / 2 + 0.04, 2.2, 2.0]]) {
      const b = new THREE.Mesh(new RoundedBoxGeometry(0.16, h, 0.34, 2, 0.07), frame); b.position.set(x, y, 0); G.add(b);
    }
    let last = '';
    const st = { notes: 0, now: new Date() };
    const redraw = () => {
      const k = fmtTime(st.now) + '|' + st.notes;
      if (k === last) return; last = k;
      drawLock(ctx, c.width, c.height, { time: fmtTime(st.now), date: fmtDate(st.now), notes: st.notes, battery: 0.78 });
      t.needsUpdate = true;
    };
    redraw();
    return { size: [W, H, D], pose: [-0.05, -0.18, 0.03], update(s) { if (s.now) st.now = s.now; if (s.notes != null) st.notes = s.notes; redraw(); } };
  },

  controller(G, mat) {
    const s = new THREE.Shape();
    const seg = [[0, 3.1], [2.0, 3.1, 3.6, 3.6, 5.0, 3.5], [6.6, 3.4, 7.5, 2.4, 7.8, 0.6], [8.1, -1.4, 8.0, -3.6, 7.0, -4.8], [6.2, -5.7, 4.7, -5.6, 4.2, -4.6], [3.7, -3.6, 3.2, -2.6, 2.2, -2.5], [1.2, -2.4, 0.6, -2.4, 0, -2.4]];
    const k = 0.9;
    s.moveTo(0, 3.1 * k);
    for (let i = 1; i < seg.length; i++) s.bezierCurveTo(...seg[i].map((v) => v * k));
    for (let i = seg.length - 1; i >= 1; i--) {
      const [c1x, c1y, c2x, c2y] = seg[i]; const prev = i > 1 ? seg[i - 1].slice(-2) : seg[0];
      s.bezierCurveTo(-c2x * k, c2y * k, -c1x * k, c1y * k, -prev[0] * k, prev[1] * k);
    }
    const depth = 1.5, bev = 0.85;
    const body = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: 0.62, bevelSegments: 6, curveSegments: 18 });
    body.translate(0, 0, -depth / 2);
    const bodyM = mat(M({ color: '#2a2e36', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 }));
    G.add(new THREE.Mesh(body, bodyM));
    const zf = depth / 2 + bev - 0.08;
    const dark = mat(M({ color: '#16181d', roughness: 0.6 }));
    const rubber = mat(M({ color: '#3a3f49', roughness: 0.7 }));
    const stick = (x, y) => {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.3, 32), dark); base.rotation.x = PI / 2; base.position.set(x, y, zf + 0.1); G.add(base);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.6, 16), dark); col.rotation.x = PI / 2; col.position.set(x, y, zf + 0.5); G.add(col);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.95, 0.32, 32), rubber); cap.rotation.x = PI / 2; cap.position.set(x, y, zf + 0.85); G.add(cap);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.14, 10, 36), rubber); rim.position.set(x, y, zf + 1.0); G.add(rim);
    };
    stick(-4.2, 0.9); stick(2.1, -1.3);
    // Steuerkreuz
    const dp = mat(M({ color: '#1d2026', roughness: 0.45, clearcoat: 0.4 }));
    for (const r of [0, PI / 2]) { const b = new THREE.Mesh(new RoundedBoxGeometry(2.1, 0.68, 0.36, 2, 0.12), dp); b.rotation.z = r; b.position.set(-2.1, -1.3, zf + 0.12); G.add(b); }
    // Aktionstasten
    const cols = ['#ff8a80', '#ffd36e', '#6fe3c1', '#7cc4ff'];
    [[0, 0.95], [0.95, 0], [0, -0.95], [-0.95, 0]].forEach(([dx, dy], i) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.34, 24), mat(M({ color: cols[i], roughness: 0.25, clearcoat: 1, emissive: cols[i], emissiveIntensity: 0.12 })));
      b.rotation.x = PI / 2; b.position.set(4.2 + dx, 0.9 + dy, zf + 0.12); G.add(b);
    });
    // Mitteltaste mit Leuchtring
    const home = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.2, 28), dark); home.rotation.x = PI / 2; home.position.set(0, 1.55, zf + 0.06); G.add(home);
    const glow = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.07, 8, 32), mat(M({ color: '#9ff', emissive: '#4fe3ff', emissiveIntensity: 1.1, roughness: 0.3 })));
    glow.position.set(0, 1.55, zf + 0.12); G.add(glow);
    for (const x of [-1.2, 1.2]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 16), dark); b.rotation.x = PI / 2; b.position.set(x, 0.55, zf + 0.05); G.add(b); }
    // Schultertasten
    for (const sx of [-1, 1]) {
      const b = new THREE.Mesh(new RoundedBoxGeometry(3.0, 0.8, 1.7, 3, 0.3), dark);
      b.position.set(sx * 4.6, 3.15, -0.1); b.rotation.z = -sx * 0.1; G.add(b);
    }
    return { size: null, pose: [-0.32, 0.1, 0] };
  },

  headphones(G, mat) {
    const shell = mat(M({ color: '#ece8e1', roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.3 }));
    const soft = mat(M({ color: '#5d5a56', roughness: 0.85, sheen: 1, sheenColor: '#8d8a86', sheenRoughness: 0.6 }));
    const metal = mat(M({ color: '#c9ccd2', metalness: 1, roughness: 0.22 }));
    // Bügel
    const pts = [], inner = [];
    for (let i = 0; i <= 24; i++) { const a = PI * (0.06 + 0.88 * i / 24); pts.push(new THREE.Vector3(Math.cos(a) * 7.3, 2.2 + Math.sin(a) * 7.4, 0)); inner.push(new THREE.Vector3(Math.cos(a) * 6.75, 2.2 + Math.sin(a) * 6.85, 0)); }
    G.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.55, 14), shell));
    const pad = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(inner.slice(5, 20)), 40, 0.48, 12), soft); pad.scale.z = 1.5; G.add(pad);
    for (const sx of [-1, 1]) {
      // Schiebe-Stange und Gelenk
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 2.6, 12), metal); rod.position.set(sx * 7.15, 1.85, 0); G.add(rod);
      const hinge = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.7, 1.1, 2, 0.25), shell); hinge.position.set(sx * 7.15, 0.75, 0); G.add(hinge);
      // Ohrmuschel
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 1.7, 48), shell); cup.rotation.z = PI / 2; cup.position.set(sx * 7.75, -2.7, 0); G.add(cup);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(3.4, 48, 16, 0, PI * 2, 0, 0.42), shell); cap.rotation.z = -sx * PI / 2; cap.position.set(sx * (7.75 + 0.85 - 3.4 * Math.cos(0.42)), -2.7, 0); G.add(cap);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.42, 0.08, 8, 64), metal); ring.rotation.y = PI / 2; ring.position.set(sx * 8.62, -2.7, 0); G.add(ring);
      const cush = new THREE.Mesh(new THREE.TorusGeometry(2.75, 0.85, 16, 48), soft); cush.rotation.y = PI / 2; cush.scale.z = 0.8; cush.position.set(sx * 6.55, -2.7, 0); G.add(cush);
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(2.4, 40), mat(M({ color: '#2b2a29', roughness: 0.95 }))); mesh.rotation.y = -sx * PI / 2; mesh.position.set(sx * 6.75, -2.7, 0); G.add(mesh);
    }
    return { size: null, pose: [0, -0.5, 0] };
  },

  remote(G, mat) {
    const body = mat(M({ color: '#1f2228', roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.5 }));
    G.add(new THREE.Mesh(new RoundedBoxGeometry(4.6, 17.5, 1.9, 4, 0.75), body));
    const z = 0.95;
    const btn = mat(M({ color: '#3a3f49', roughness: 0.45, clearcoat: 0.5 }));
    const light = mat(M({ color: '#d7dbe2', roughness: 0.4 }));
    const red = mat(M({ color: '#ff4d4f', roughness: 0.35, clearcoat: 1, emissive: '#ff4d4f', emissiveIntensity: 0.2 }));
    const accent = mat(M({ color: '#4fe3ff', roughness: 0.3, emissive: '#4fe3ff', emissiveIntensity: 0.55 }));
    const cyl = (r, h, m, x, y) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), m); c.rotation.x = PI / 2; c.position.set(x, y, z + h / 2 - 0.05); G.add(c); return c; };
    cyl(0.38, 0.25, red, 1.3, 7.6); cyl(0.3, 0.2, btn, -1.3, 7.6);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) { const b = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.6, 0.28, 2, 0.12), r === 3 && c !== 1 ? btn : light); b.position.set((c - 1) * 1.28, 5.9 - r * 0.95, z + 0.08); G.add(b); }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.38, 14, 40), btn); ring.position.set(0, -0.6, z + 0.12); ring.scale.z = 0.6; G.add(ring);
    cyl(0.72, 0.28, light, 0, -0.6);
    for (const x of [-1.2, 1.2]) { const b = new THREE.Mesh(new RoundedBoxGeometry(0.9, 2.6, 0.32, 2, 0.4), btn); b.position.set(x, -4.3, z + 0.1); G.add(b); }
    cyl(0.32, 0.2, btn, 0, -3.6); cyl(0.32, 0.2, accent, 0, -5.0);
    for (const x of [-1.2, 0, 1.2]) cyl(0.3, 0.2, btn, x, -6.9);
    return { size: null, pose: [-0.12, -0.32, 0.2] };
  },

  watch(G, mat, o) {
    const alu = mat(M({ color: '#cfd2d7', metalness: 1, roughness: 0.3 }));
    G.add(new THREE.Mesh(new RoundedBoxGeometry(4.1, 4.8, 1.15, 5, 0.55), alu));
    const c = canvas(400, 480), ctx = c.getContext('2d'), t = tex(c, 8);
    const scr = mat(M({ color: '#000', roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, emissive: '#fff', emissiveMap: t, emissiveIntensity: 1.0 }));
    const glass = new THREE.Mesh(shapePlane(rrShape(3.85, 4.55, 0.95), 14), mat(M({ color: '#050507', roughness: 0.05, clearcoat: 1 })));
    glass.position.z = 0.578; G.add(glass);
    const screen = new THREE.Mesh(shapePlane(rrShape(3.45, 4.15, 0.8), 14), scr); screen.position.z = 0.582; G.add(screen);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.38, 24), alu); crown.rotation.z = PI / 2; crown.position.set(2.18, 0.8, 0); G.add(crown);
    const side = new THREE.Mesh(new RoundedBoxGeometry(0.16, 1.2, 0.4, 2, 0.07), alu); side.position.set(2.08, -0.7, 0); G.add(side);
    // Armband als geschlossene Schlaufe nach hinten
    const band = mat(M({ color: o.watchBand || '#e8735f', roughness: 0.62, sheen: 0.6, sheenColor: '#ffd2c8' }));
    const pts = [];
    const a0 = PI / 2 - 0.5, a1 = -PI * 1.5 + 0.5;
    for (let i = 0; i <= 64; i++) { const a = a0 + (a1 - a0) * i / 64; pts.push({ y: 4.6 * Math.cos(a), z: -2.75 + 2.9 * Math.sin(a) }); }
    G.add(new THREE.Mesh(ribbon(pts, 2.25, 0.34), band));
    let last = '';
    const st = { now: new Date(), progress: 1, label: 'FOKUS' };
    const redraw = () => { const k = fmtTime(st.now) + '|' + Math.round(st.progress * 200); if (k === last) return; last = k; drawWatch(ctx, c.width, c.height, { time: fmtTime(st.now), progress: st.progress }, o.accent || '#3df5c8'); t.needsUpdate = true; };
    redraw();
    return { size: null, pose: [0, -0.55, 0], scale: 1.32, update(s) { if (s.now) st.now = s.now; if (s.progress != null) st.progress = s.progress; redraw(); } };
  },

  choco(G, mat) {
    const choc = mat(M({ color: '#4a2a1c', roughness: 0.4, clearcoat: 0.25, clearcoatRoughness: 0.35 }));
    const parts = [new RoundedBoxGeometry(7.6, 15.2, 0.42, 2, 0.12).translate(0, 0, -0.12)];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) {
      if (r === 0 && c === 2) continue;      // ein Stück ist schon abgebrochen
      parts.push(new RoundedBoxGeometry(2.3, 2.3, 0.46, 2, 0.16).translate((c - 1) * 2.48, 6.2 - r * 2.48, 0.2));
    }
    const geo = mergeGeometries(parts);
    const bar = new THREE.Mesh(geo, choc); G.add(bar);
    // Bruchkante oben rechts (Basis fehlt dort)
    const cut = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, 0.6), mat(M({ color: '#000', roughness: 1 })));
    cut.visible = false; G.add(cut);
    // Papierhülle mit Etikett
    const c = canvas(512, 600), ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 600); g.addColorStop(0, '#a3264a'); g.addColorStop(1, '#6e1430');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 600);
    ctx.strokeStyle = 'rgba(255,214,140,0.85)'; ctx.lineWidth = 6; ctx.strokeRect(26, 26, 460, 548);
    ctx.lineWidth = 2; ctx.strokeRect(40, 40, 432, 520);
    ctx.fillStyle = '#ffd68c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 46px ${FONT_UI}`; ctx.fillText('SCHOKOLADE', 256, 140);
    ctx.font = `800 120px ${FONT}`; ctx.fillText('70%', 256, 290);
    ctx.font = `600 44px ${FONT_UI}`; ctx.fillText('Zartbitter', 256, 410);
    ctx.globalAlpha = 0.5; ctx.font = `500 26px ${FONT_UI}`; ctx.fillText('Nervennahrung · 100 g', 256, 495); ctx.globalAlpha = 1;
    const sleeveM = mat(M({ color: '#7d1a36', roughness: 0.55 }));
    const sleeve = new THREE.Mesh(new RoundedBoxGeometry(8.15, 9.0, 1.3, 3, 0.28), sleeveM); sleeve.position.set(0, -3.4, 0); G.add(sleeve);
    const label = new THREE.Mesh(shapePlane(rrShape(7.7, 8.6, 0.2), 4), mat(M({ map: tex(c), roughness: 0.5, clearcoat: 0.3 })));
    label.position.set(0, -3.4, 0.652); G.add(label);
    // Goldfolie, die oben aus der Hülle schaut
    const fg = new THREE.BoxGeometry(7.95, 1.8, 1.08, 32, 6, 4);
    const p = fg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), zz = p.getZ(i);
      const n = Math.sin(x * 5.1 + y * 3.3) * 0.5 + Math.sin(x * 11.7 - zz * 7.0) * 0.3 + Math.sin(y * 9.0 + x * 2.0) * 0.2;
      p.setXYZ(i, x * (1 + n * 0.006), y > 0.8 ? y + Math.sin(x * 4.3) * 0.25 + Math.sin(x * 9.7) * 0.12 : y, zz * (1 + n * 0.08));
    }
    fg.computeVertexNormals();
    const foil = new THREE.Mesh(fg, mat(M({ color: '#d9c27c', metalness: 1, roughness: 0.28 }))); foil.position.set(0, 1.85, -0.05); G.add(foil);
    return { size: null, pose: [0, 0.36, -0.1] };
  },

  can(G, mat, o) {
    const R = 3.3, H = 16.0;
    // Etikett
    const c = canvas(1024, 512), ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#0e1d45'); g.addColorStop(1, '#081233'); ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 512);
    const acc = o.accent || '#3df5c8';
    for (let i = 0; i < 6; i++) {
      ctx.save(); ctx.translate(i * 180 - 60, 0); ctx.rotate(-0.42);
      ctx.fillStyle = i % 2 ? 'rgba(79,227,255,0.85)' : acc; ctx.fillRect(0, -100, 26, 800);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(40, -100, 8, 800);
      ctx.restore();
    }
    for (const u of [256, 768]) {
      ctx.save(); ctx.translate(u, 256); ctx.rotate(-PI / 2);
      ctx.fillStyle = 'rgba(4,10,30,0.55)'; rr(ctx, -200, -78, 400, 156, 30); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `900 112px ${FONT}`; ctx.fillText('FOKUS', 0, -8);
      ctx.fillStyle = acc; ctx.font = `700 30px ${FONT_UI}`; ctx.fillText('ENERGY · 500 ml', 0, 56);
      ctx.restore();
    }
    const label = tex(c, 8); label.wrapS = THREE.RepeatWrapping;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 13.4, 64, 1, true), mat(M({ map: label, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 })));
    body.position.y = 0.8 + 6.7; G.add(body);
    const alu = mat(M({ color: '#d5d8dd', metalness: 1, roughness: 0.25, side: THREE.DoubleSide }));
    const bot = [[0.01, 0.55], [2.0, 0.32], [2.7, 0.02], [3.0, 0.1], [3.3, 0.8]].map(([x, y]) => new THREE.Vector2(x, y));
    G.add(new THREE.Mesh(new THREE.LatheGeometry(bot, 64), alu));
    const top = [[R, 14.2], [3.05, 14.95], [2.72, 15.55], [2.76, 15.82], [2.62, 15.96], [2.46, 15.8], [2.42, 15.62], [0.01, 15.62]].map(([x, y]) => new THREE.Vector2(x, y));
    G.add(new THREE.Mesh(new THREE.LatheGeometry(top, 64), alu));
    // Verschluss-Lasche
    const tab = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.2, 8, 28), alu); tab.rotation.x = PI / 2; tab.scale.set(1, 1.5, 0.45); tab.position.set(0, 15.72, 0.55); G.add(tab);
    const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 16), alu); rivet.position.set(0, 15.68, 0); G.add(rivet);
    G.children.forEach((m) => { m.position.y -= H / 2; });
    return { size: null, pose: [0, -0.45, 0.08] };
  },

  keys(G, mat, o) {
    const nickel = mat(M({ color: '#c7cbd1', metalness: 1, roughness: 0.24 }));
    const brass = mat(M({ color: '#cfa752', metalness: 1, roughness: 0.3 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.11, 10, 48), nickel); ring.rotation.y = 1.0; G.add(ring);
    const ext = (shape, d) => { const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 18 }); g.translate(0, 0, -d / 2); return g; };
    const blade = (len, w, teeth) => {
      const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(-w / 2, -len + 0.3); s.lineTo(-w / 2 + 0.3, -len); s.lineTo(w / 2, -len + 0.25);
      let y = -len + 0.6; for (const t of teeth) { s.lineTo(w / 2, y); s.lineTo(w / 2 + t, y + 0.2); s.lineTo(w / 2, y + 0.42); y += 0.55; }
      s.lineTo(w / 2, 0); s.lineTo(-w / 2, 0); return s;
    };
    const key = (headShape, len, w, teeth, m, holeY) => {
      const k = new THREE.Group();
      k.add(new THREE.Mesh(ext(headShape, 0.24), m));
      const b = new THREE.Mesh(ext(blade(len, w, teeth), 0.2), m); b.position.y = -0.9; k.add(b);
      k.children.forEach((c) => { c.position.y -= holeY; });
      return k;
    };
    const h1 = new THREE.Shape(); h1.absarc(0, 0, 1.25, 0, PI * 2); h1.holes.push(circlePath(0.32, 0, 0.62));
    const k1 = key(h1, 4.4, 0.82, [0.22, 0.12, 0.26, 0.1, 0.2, 0.16], nickel, 0.62);
    const h2 = rrShape(2.5, 2.1, 0.75); h2.holes.push(circlePath(0.32, 0, 0.6));
    const k2 = key(h2, 4.9, 0.95, [0.16, 0.26, 0.12, 0.24, 0.14, 0.22, 0.18], brass, 0.6);
    k1.position.set(-0.55, -1.38, 0.1); k1.rotation.z = 0.38;
    k2.position.set(0.45, -1.42, -0.12); k2.rotation.z = -0.3;
    G.add(k1, k2);
    // Anhänger
    const tag = rrShape(2.3, 3.2, 0.9); tag.holes.push(circlePath(0.3, 0, 1.15));
    const tagM = mat(M({ color: o.accent || '#3df5c8', roughness: 0.3, clearcoat: 1, emissive: o.accent || '#3df5c8', emissiveIntensity: 0.12 }));
    const tg = new THREE.Mesh(ext(tag, 0.34), tagM); tg.position.set(0.05, -1.5 - 1.15, 0.32); tg.rotation.z = 0.05;
    tg.geometry.translate(0, 0, 0); G.add(tg);
    return { size: null, pose: [0, 0.45, 0], scale: 1.4 };
  },

  custom(G, mat, o) {
    const tile = mat(M({ color: '#f3f6fb', roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2 }));
    G.add(new THREE.Mesh(new RoundedBoxGeometry(9, 9, 2.4, 5, 0.9), tile));
    const c = canvas(512, 512), ctx = c.getContext('2d'), t = tex(c, 8);
    const face = new THREE.Mesh(shapePlane(rrShape(7.7, 7.7, 1.15), 12), mat(M({ map: t, roughness: 0.3, clearcoat: 0.8, emissive: '#fff', emissiveMap: t, emissiveIntensity: 0.12 })));
    face.position.z = 1.203; G.add(face);
    const draw = (txt) => {
      txt = (txt || '✨').trim() || '✨';
      const g = ctx.createLinearGradient(0, 0, 512, 512); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#dff6ff');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const chars = Array.from(txt);
      const emojiOnly = chars.length <= 3 && !/[a-zA-Z0-9äöüÄÖÜß]/.test(txt);
      if (emojiOnly) {
        ctx.font = `${chars.length === 1 ? 300 : 190}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        ctx.fillText(txt, 256, 275);
      } else {
        ctx.fillStyle = '#0c2160';
        const words = txt.split(/\s+/); const lines = []; let size = 120;
        for (; size > 40; size -= 6) {
          ctx.font = `800 ${size}px ${FONT}`; lines.length = 0; let cur = '';
          for (const w of words) { const tst = cur ? cur + ' ' + w : w; if (ctx.measureText(tst).width > 430 && cur) { lines.push(cur); cur = w; } else cur = tst; }
          if (cur) lines.push(cur);
          if (lines.length * size * 1.1 < 420 && lines.every((l) => ctx.measureText(l).width < 450)) break;
        }
        lines.forEach((l, i) => ctx.fillText(l, 256, 256 + (i - (lines.length - 1) / 2) * size * 1.08));
      }
      t.needsUpdate = true;
    };
    draw(o.customText);
    return { size: null, pose: [-0.06, -0.3, 0], update(s) { if (s.customText != null) draw(s.customText); } };
  },
};

// ---------- Gegenstand erzeugen ----------
// Rückgabe: { id, root (Gruppe zum Bewegen), size (Vector3, nach Pose), U (Frost-Regler), update(), dispose() }
export function makeItem(id, o = {}) {
  const U = { uFrost: { value: 0 }, uFrostSeed: { value: Math.random() * 10 }, uDim: { value: 1 } };
  const mats = [];
  const mat = (m) => { frostify(m, U); mats.push(m); return m; };
  const inner = new THREE.Group();
  const def = (BUILD[id] || BUILD.custom)(inner, mat, o);
  const [rx, ry, rz] = def.pose || [0, 0, 0];
  const s = def.scale || 1;
  inner.scale.setScalar(s);
  inner.rotation.set(rx, ry, rz, 'YXZ');
  // mittig ausrichten (Mitte der Hülle in den Ursprung)
  const root = new THREE.Group();
  root.add(inner);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const ctr = box.getCenter(new THREE.Vector3());
  inner.position.sub(ctr);
  const size = box.getSize(new THREE.Vector3());
  root.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; } });
  return {
    id, root, inner, size, U, mats,
    update: def.update || (() => {}),
    dispose() {
      root.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); } });
      for (const m of mats) { for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].dispose(); m.dispose(); }
    },
  };
}
