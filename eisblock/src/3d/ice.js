// ============================================================================
//  ice.js – der Eisblock: Form (schmilzt, rundet sich, bekommt Rinnen), Material
//  (klares Eis mit Brechung, Frost, Nässe), Luftbläschen, Risse, Eisnadeln beim
//  Einfrieren und Splitter beim Zerspringen.
//  Materialregeln aus lemo-opuscar „Glass Product Render“: alles, was im Eis
//  sichtbar sein soll, ist undurchsichtig (nur das erreicht den Transmissions-Puffer).
// ============================================================================
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- kleine Rausch-Funktionen (deterministisch) ----------
function hash3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const h = hash3(xi + dx, yi + dy, zi + dz);
    r += h * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return r * 2 - 1;
}
export function rng(seed) { let s = (seed >>> 0) || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

// ---------- Textur: feine Oberfläche (Normalen) + Frost-Flecken (Rauheit) ----------
export function makeSurfaceTextures() {
  const N = 512;
  const h = new Float32Array(N * N), fr = new Float32Array(N * N);
  // Höhenfeld: weiche Schmelzmulden + feine Kratzer
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    let a = 0, amp = 1, f = 4;
    for (let o = 0; o < 4; o++) {
      // kachelbar: Rauschen auf einem Torus
      const ang1 = u * Math.PI * 2, ang2 = v * Math.PI * 2;
      a += vnoise(Math.cos(ang1) * f / 6.28 + 10, Math.sin(ang1) * f / 6.28, Math.cos(ang2) * f / 6.28 + Math.sin(ang2) * f / 6.28 * 1.3) * amp;
      amp *= 0.5; f *= 2.1;
    }
    h[y * N + x] = a;
    const ang1 = u * Math.PI * 2, ang2 = v * Math.PI * 2;
    fr[y * N + x] = vnoise(Math.cos(ang1) * 2.2 + 3, Math.sin(ang1) * 2.2, Math.cos(ang2) * 1.6 + Math.sin(ang2) * 2.1);
  }
  // Kratzer: kurze gerade Linien
  const r = rng(77);
  for (let k = 0; k < 60; k++) {
    let x = r() * N, y = r() * N; const a = r() * Math.PI, len = 10 + r() * 50, dep = 0.12 + r() * 0.28;
    for (let i = 0; i < len; i++) { x += Math.cos(a); y += Math.sin(a); const xi = ((x | 0) % N + N) % N, yi = ((y | 0) % N + N) % N; h[yi * N + xi] -= dep; }
  }
  const nc = document.createElement('canvas'); nc.width = nc.height = N;
  const nx = nc.getContext('2d'), nd = nx.createImageData(N, N);
  const rc = document.createElement('canvas'); rc.width = rc.height = N;
  const rx = rc.getContext('2d'), rd = rx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const dx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N];
    const dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    const s = 1.6, nz = 1 / Math.hypot(dx * s, dy * s, 1);
    nd.data[i * 4] = (-dx * s * nz * 0.5 + 0.5) * 255;
    nd.data[i * 4 + 1] = (-dy * s * nz * 0.5 + 0.5) * 255;
    nd.data[i * 4 + 2] = (nz * 0.5 + 0.5) * 255;
    nd.data[i * 4 + 3] = 255;
    // Rauheit: meist glatt, ein paar milchige Flecken
    const f = clamp((fr[i] - 0.05) * 1.6, 0, 1);
    const v = 0.35 + f * 0.65;
    rd.data[i * 4] = rd.data[i * 4 + 1] = rd.data[i * 4 + 2] = v * 255; rd.data[i * 4 + 3] = 255;
  }
  nx.putImageData(nd, 0, 0); rx.putImageData(rd, 0, 0);
  const normal = new THREE.CanvasTexture(nc); normal.wrapS = normal.wrapT = THREE.RepeatWrapping; normal.colorSpace = THREE.NoColorSpace;
  const rough = new THREE.CanvasTexture(rc); rough.wrapS = rough.wrapT = THREE.RepeatWrapping; rough.colorSpace = THREE.NoColorSpace;
  return { normal, rough };
}

// ---------- Form des Eisblocks ----------
// Gitter auf der Würfeloberfläche (gemeinsame Kanten-Punkte), zu einer abgerundeten Box geformt.
const GN = 30;
function warp(u) { const a = Math.abs(u); return Math.sign(u) * (0.45 * a + 0.55 * (1 - (1 - a) * (1 - a))); }

export class IceShape {
  constructor() {
    const N = GN, key = (x, y, z) => (x * (N + 1) + y) * (N + 1) + z;
    const map = new Map(), lat = [];
    const idx = [];
    const vid = (x, y, z) => {
      const k = key(x, y, z);
      let i = map.get(k);
      if (i === undefined) { i = lat.length / 3; map.set(k, i); lat.push(warp(x / N * 2 - 1), warp(y / N * 2 - 1), warp(z / N * 2 - 1)); }
      return i;
    };
    const faces = [
      (a, b) => [N, a, b], (a, b) => [0, b, a], (a, b) => [b, N, a], (a, b) => [a, 0, b], (a, b) => [a, b, N], (a, b) => [b, a, 0],
    ];
    for (const F of faces) {
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const p00 = vid(...F(a, b)), p10 = vid(...F(a + 1, b)), p11 = vid(...F(a + 1, b + 1)), p01 = vid(...F(a, b + 1));
        idx.push(p00, p10, p11, p00, p11, p01);
      }
    }
    this.lat = new Float32Array(lat);
    const n = this.lat.length / 3;
    this.geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.uv = new THREE.BufferAttribute(new Float32Array(n * 2), 2);
    this.geo.setAttribute('position', this.pos);
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.geo.setAttribute('uv', this.uv);
    this.geo.setIndex(idx);
    // Orientierung prüfen: Dreiecke sollen nach außen zeigen
    this.n = n;
    this.params = null;
    this.set({ hx: 5, hy: 8, hz: 4, r: 0.8 });
    this.fixWinding();
    this.geo.computeBoundingSphere();
  }
  fixWinding() {
    const p = this.pos.array, ix = this.geo.index.array;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), ctr = new THREE.Vector3(0, this.params.hy, 0);
    let out = 0, inn = 0;
    for (let t = 0; t < ix.length; t += 3 * 97) {
      a.fromArray(p, ix[t] * 3); b.fromArray(p, ix[t + 1] * 3); c.fromArray(p, ix[t + 2] * 3);
      n.subVectors(b, a).cross(c.clone().sub(a));
      const m = a.clone().add(b).add(c).multiplyScalar(1 / 3).sub(ctr);
      if (n.dot(m) > 0) out++; else inn++;
    }
    if (inn > out) {
      for (let t = 0; t < ix.length; t += 3) { const tmp = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = tmp; }
      this.geo.index.needsUpdate = true;
    }
  }
  // o: hx, hy, hz (halbe Maße), r (Kantenradius), sag (Delle oben), wob (weiche Beulen), groove (Rinnen),
  //    spike (kristallines Wachsen), slump (Zusammensacken am Ende), seed
  set(o) {
    const P = Object.assign({ sag: 0, wob: 0, groove: 0, spike: 0, slump: 0, seed: 1 }, o);
    const B = P.base || P;                 // Rausch-Koordinaten hängen an der Ausgangsgröße (Muster bleibt beim Schmelzen stehen)
    this.params = P;
    const L = this.lat, out = this.pos.array, uv = this.uv.array;
    const { hx, hz, seed } = P;
    let hy = P.hy;
    const r = clamp(P.r, 0.05, Math.min(hx, hy, hz) * 0.98);
    const ix = hx - r, iy = hy - r, iz = hz - r;
    for (let i = 0; i < this.n; i++) {
      const ux = L[i * 3], uy = L[i * 3 + 1], uz = L[i * 3 + 2];
      const qx = ux * hx, qy = uy * hy, qz = uz * hz;
      const cx = clamp(qx, -ix, ix), cy = clamp(qy, -iy, iy), cz = clamp(qz, -iz, iz);
      let dx = qx - cx, dy = qy - cy, dz = qz - cz;
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      let x = cx + dx * r, y = cy + dy * r, z = cz + dz * r;
      // Höhe über dem Boden (0..1) – der Boden bleibt flach
      const hgt = (y + hy) / (2 * hy);
      const lift = smooth(0.0, 0.18, hgt);
      let disp = 0;
      const nx = ux * B.hx, ny = uy * B.hy, nz = uz * B.hz;
      if (P.wob > 0) disp += P.wob * vnoise(nx * 0.16 + seed, ny * 0.16, nz * 0.16 - seed) * lift;
      if (P.groove > 0 && Math.abs(dy) < 0.7) {
        const ang = Math.atan2(uz, ux);
        disp -= P.groove * Math.pow(Math.abs(Math.sin(ang * 7 + seed + vnoise(nx * 0.1, ny * 0.05, nz * 0.1) * 2)), 6) * lift * (0.4 + 0.6 * hgt);
      }
      if (P.spike > 0) {
        const s = vnoise(nx * 0.55 + seed * 3, ny * 0.55, nz * 0.55) * 0.7 + vnoise(nx * 1.4, ny * 1.4 + seed, nz * 1.4) * 0.3;
        disp += P.spike * (Math.abs(s) * 2 - 0.6);
      }
      x += dx * disp; y += dy * disp * lift; z += dz * disp;
      if (P.sag > 0 && dy > 0.05) {
        const fx = x / hx, fz = z / hz;
        y -= P.sag * clamp(1 - fx * fx, 0, 1) * clamp(1 - fz * fz, 0, 1) * smooth(0.05, 0.6, dy);
      }
      if (P.slump > 0) {
        // Rest-Eis sackt zusammen und läuft auseinander
        const k = P.slump;
        y = (y + hy) * (1 - k * 0.92) - hy;
        const spread = 1 + k * 0.5 * (1 - hgt);
        x *= spread; z *= spread;
      }
      out[i * 3] = x;
      out[i * 3 + 1] = y + hy;            // Boden auf y = 0
      out[i * 3 + 2] = z;
      // UV: je nach Hauptrichtung auf die Seitenfläche projiziert (Zentimeter / 22)
      const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
      if (ay >= ax && ay >= az) { uv[i * 2] = x / 22; uv[i * 2 + 1] = z / 22; }
      else if (ax >= az) { uv[i * 2] = z / 22 + 0.37; uv[i * 2 + 1] = y / 22; }
      else { uv[i * 2] = x / 22 + 0.61; uv[i * 2 + 1] = y / 22; }
    }
    if (P.slump > 0) {
      // nach dem Zusammensacken liegt der Boden weiter bei 0
      let mn = Infinity; for (let i = 1; i < out.length; i += 3) mn = Math.min(mn, out[i]);
      for (let i = 1; i < out.length; i += 3) out[i] -= mn;
    }
    this.pos.needsUpdate = true; this.uv.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.attributes.normal.needsUpdate = true;
    this.geo.computeBoundingSphere();
  }
}

// ---------- Material: klares Eis mit Frost, Nässe und Kantenlicht ----------
export function makeIceMaterials(tex) {
  const U = {
    uSweep: { value: -99 },      // Lichtstreifen, der einmal über das Eis wandert
    uSweepI: { value: 0 },
    uFrost: { value: 0 },        // 0 = klar, 1 = ganz bereift (milchig, rau)
    uFrostSeed: { value: 0 },
    uWet: { value: 0 },          // nasse, glänzende Oberfläche beim Schmelzen
    uGlow: { value: 0.1 },       // Kantenleuchten in der Akzentfarbe
    uAcc: { value: new THREE.Color('#4fe3ff') },
    uFlow: { value: 0 },         // Wasserfilm läuft nach unten
    uTime: { value: 0 },
    uIceH: { value: 20 },        // Oberkante des Eises (Welt-y), damit der Frost von oben her aufklart
    uDims: { value: new THREE.Vector3(6, 14, 4) },   // halbe Breite, Höhe, halbe Tiefe (für milchige Kanten)
    uHaze: { value: 0.18 },       // leichter milchiger Schleier im Eis: hebt den Block vom Hintergrund ab
    uRim: { value: 0.28 },       // helle Kontur an den Rändern (Blickwinkel)
    uEdge: { value: 1.05 },         // Stärke der weißen Kanten
  };
  const mk = (transparent) => {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#f4fbff', metalness: 0, roughness: 0.055, transmission: 1, thickness: 8, ior: 1.31,
    attenuationColor: new THREE.Color('#d2eeff'), attenuationDistance: 60, dispersion: 0.35,
    specularIntensity: 1, envMapIntensity: 1.35,
    normalMap: tex.normal, normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: tex.rough,
    clearcoat: 0.0, clearcoatRoughness: 0.03, transparent,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIcePos; varying vec3 vIceLoc;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvIcePos = (modelMatrix * vec4(transformed, 1.0)).xyz; vIceLoc = transformed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vIcePos; varying vec3 vIceLoc; uniform float uFrost, uFrostSeed, uWet, uGlow, uFlow, uSweep, uSweepI, uTime, uIceH; uniform vec3 uAcc, uDims; uniform float uHaze, uRim, uEdge;
        vec3 iceSafe(vec3 c){ highp uvec3 e = floatBitsToUint(c) & 0x7f800000u; return any(equal(e, uvec3(0x7f800000u))) ? vec3(0.0) : c; }
        float iceHash(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float iceNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(iceHash(i), iceHash(i+vec3(1,0,0)), f.x), mix(iceHash(i+vec3(0,1,0)), iceHash(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(iceHash(i+vec3(0,0,1)), iceHash(i+vec3(1,0,1)), f.x), mix(iceHash(i+vec3(0,1,1)), iceHash(i+vec3(1,1,1)), f.x), f.y), f.z); }
        float iceFbm(vec3 p){ float a = 0.0, w = 0.5; mat3 m = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
          for (int i = 0; i < 4; i++) { a += w * iceNoise(p); p = m * p * 2.03 + 1.7; w *= 0.5; } return a; }
        float frostMask(){ float n = iceFbm(vIcePos * 0.22 + uFrostSeed);
          float h = clamp(vIcePos.y / max(uIceH, 1.0), 0.0, 1.0);
          return smoothstep(-0.14, 0.14, uFrost * 1.7 - 0.35 - n * 0.55 - h * 0.6); }
        // Kanten und Ecken von Eis sind milchig-weiß (dort treffen zwei Flächen aufeinander)
        float edgeMask(){ vec3 q = max(vec3(uDims.x - abs(vIceLoc.x), min(vIceLoc.y, uDims.y - vIceLoc.y), uDims.z - abs(vIceLoc.z)), 0.0);
          float a = min(q.x, min(q.y, q.z)), c = max(q.x, max(q.y, q.z)), b = q.x + q.y + q.z - a - c;
          float n = iceNoise(vIceLoc * 0.9 + uFrostSeed * 3.0);
          return clamp((1.0 - smoothstep(0.15, 1.35 + n * 0.8, b)) * (0.55 + 0.45 * n) * (1.0 - 0.45 * uWet) * uEdge, 0.0, 1.0); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float fm = frostMask();
        roughnessFactor = mix(roughnessFactor, 0.5, max(fm, edgeMask() * 0.6));
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.35, uWet);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), frostMask() * 0.4);`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP
          vec2 flowUv = vNormalMapUv + vec2(0.0, uFlow);
          vec3 mapN = texture2D( normalMap, flowUv ).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale * (1.0 + frostMask() * 3.0);
          normal = normalize( tbn * mapN );
        #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float fres = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 5.0);
          float fm2 = frostMask();
          // Raureif glitzert: winzige helle Punkte
          vec3 gc = floor(vIcePos * 5.0); float gh = iceHash(gc);
          float gl = step(0.982, gh) * fm2 * (0.45 + 0.55 * sin(uTime * 5.0 + gh * 60.0));
          totalEmissiveRadiance += uAcc * fres * uGlow * 0.5 + mix(vec3(0.8, 0.92, 1.0), uAcc, 0.25) * (fm2 * (0.07 + 0.3 * fres) + max(gl, 0.0) * 1.4);
          // x*x statt pow(x, 2.0): pow mit negativer Basis ist auf echten Grafikkarten (Mac/iPad) ungültig (NaN → schwarze Fläche)
          float swq = (vIcePos.x * 0.6 + vIcePos.y * 0.8 - uSweep) / 2.2;
          float sw = exp(-swq * swq) * uSweepI;
          totalEmissiveRadiance += vec3(0.75, 0.93, 1.0) * sw * (0.25 + fres * 1.4);
          // helle Kontur: an flachen Blickwinkeln leuchtet Eis weißlich (hebt es vom Hintergrund ab)
          float rim = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += vec3(0.82, 0.93, 1.0) * rim * uRim; }`)
      .replace('#include <transmission_fragment>', `#include <transmission_fragment>
        { float fv = 1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0);
          vec3 frostCol = mix(vec3(0.78, 0.9, 1.0), uAcc, 0.22) * 0.42;
          totalDiffuse = mix(totalDiffuse, totalDiffuse * 0.4 + frostCol, frostMask() * (0.42 + 0.45 * fv));
          // Licht, das im Eis gestreut wird: kühles Weiß, an den Kanten kräftiger
          float em = edgeMask();
          totalDiffuse = mix(totalDiffuse, totalDiffuse * 0.55 + vec3(0.66, 0.82, 0.96) * 0.42, em * 0.62);
          // milchiger Schleier: das Eis wirkt heller und kühler als der Hintergrund dahinter
          float hz = clamp(uHaze * (0.3 + 1.6 * fv * fv), 0.0, 0.6);
          totalDiffuse = totalDiffuse * (1.0 - hz) + vec3(0.6, 0.76, 0.92) * hz * 0.85; }`)
      .replace('#include <opaque_fragment>', `outgoingLight = iceSafe(outgoingLight);
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'ice-v6' + (transparent ? 't' : '');
  return mat;
  };
  const mat = mk(false), fadeMat = mk(true);
  // Ersatz für die Spiegelung im Boden (ohne teure Transmission)
  const reflMat = new THREE.MeshPhysicalMaterial({ color: '#dff2ff', roughness: 0.12, metalness: 0, transparent: true, opacity: 0.3, envMapIntensity: 1.5, depthWrite: false });
  return { mat, fadeMat, reflMat, U };
}

// ---------- Luftbläschen (undurchsichtige kleine Kugeln, durch das Eis gebrochen) ----------
export function makeBubbles(max = 180) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#bcd9ea').multiplyScalar(0.62) });
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.count = 0; mesh.frustumCulled = false;
  const list = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  // boxes: Gegenstände, in denen keine Bläschen sein dürfen [{min,max}]
  function scatter(dims, boxes, seed) {
    const R = rng(seed * 31 + 7);
    list.length = 0;
    const inside = (x, y, z, pad) => boxes.some((b) => x > b.min.x - pad && x < b.max.x + pad && y > b.min.y - pad && y < b.max.y + pad && z > b.min.z - pad && z < b.max.z + pad);
    const { hx, hy, hz } = dims;
    // a) milchiger Kern: viele winzige Bläschen in der Mitte (typisch für gefrorenes Wasser)
    for (let i = 0; i < 55 && list.length < max; i++) {
      const x = (R() - 0.5) * hx * 0.9, y = hy * (0.4 + R() * 1.15), z = (R() - 0.5) * hz * 0.7;
      if (inside(x, y, z, 0.35)) continue;
      list.push({ x, y, z, r: 0.025 + R() * 0.035 });
    }
    // b) senkrechte Ketten
    for (let c = 0; c < 3; c++) {
      let x = (R() - 0.5) * hx * 1.6, z = (R() - 0.5) * hz * 1.4, y = hy * (0.2 + R() * 0.6);
      const n = 4 + (R() * 6 | 0);
      for (let j = 0; j < n && list.length < max; j++) {
        x += (R() - 0.5) * 0.3; z += (R() - 0.5) * 0.3; y += 0.25 + R() * 0.7;
        if (y > hy * 1.85 || inside(x, y, z, 0.3)) continue;
        list.push({ x, y, z, r: 0.03 + R() * 0.05 * (1 - j / n) });
      }
    }
    // c) verstreute größere
    for (let i = 0; i < 22 && list.length < max; i++) {
      const x = (R() - 0.5) * hx * 1.7, y = hy * (0.15 + R() * 1.7), z = (R() - 0.5) * hz * 1.7;
      if (inside(x, y, z, 0.45)) continue;
      list.push({ x, y, z, r: 0.05 + R() * R() * 0.14 });
    }
    mesh.count = list.length;
  }
  // nur Bläschen zeigen, die noch im (geschrumpften) Block liegen.
  // bOff: Bläschen sinken mit dem Eis ab, iOff: Unterkante des Eises (Block-Raum)
  function update(cur, alpha = 1, bOff = 0, iOff = 0) {
    const { hx, hy, hz, r } = cur;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const y = b.y + bOff;
      const dx = Math.max(Math.abs(b.x) - (hx - r), 0), dy = Math.max(Math.abs(y - iOff - hy) - (hy - r), 0), dz = Math.max(Math.abs(b.z) - (hz - r), 0);
      const d = Math.hypot(dx, dy, dz) - r;           // Abstand zur Oberfläche (negativ = innen)
      const k = clamp(-d / 0.4, 0, 1) * alpha;
      p.set(b.x, y, b.z); s.setScalar(b.r * k + 1e-5);
      m4.compose(p, q, s);
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, scatter, update, list };
}

// ---------- Risse im Eis (wachsen von einem Punkt aus; Alpha = Reihenfolge) ----------
function crackTexture(seed) {
  const W = 512, c = document.createElement('canvas'); c.width = c.height = W;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, W, W);
  const R = rng(seed);
  // Linien werden in Farbe (Helligkeit) und Alpha (= 1 - Abstand vom Ursprung) gezeichnet
  const segs = [];
  function branch(x0, y0, ang, len, w, d0, depth) {
    let px = x0, py = y0, d = d0;
    const steps = 6 + (R() * 6 | 0);
    for (let i = 0; i < steps; i++) {
      ang += (R() - 0.5) * 0.9;
      const l = len / steps * (0.7 + R() * 0.6);
      const nx = px + Math.cos(ang) * l, ny = py + Math.sin(ang) * l;
      segs.push([px, py, nx, ny, w, d, d + l]);
      d += l; px = nx; py = ny;
      if (depth < 3 && R() < 0.33) branch(px, py, ang + (R() < 0.5 ? -1 : 1) * (0.5 + R() * 0.8), len * 0.5, w * 0.6, d, depth + 1);
      w *= 0.88;
    }
  }
  const n = 3 + (R() * 3 | 0);
  for (let k = 0; k < n; k++) branch(W / 2, W / 2, k / n * Math.PI * 2 + R() * 0.8, W * (0.32 + R() * 0.16), 3.2, 0, 0);
  const maxD = Math.max(...segs.map((s) => s[6]));
  // erst ein weicher Schleier (Bruchfläche), dann die hellen Linien
  for (const pass of [0, 1]) {
    for (const [ax, ay, bx, by, w, d0] of segs) {
      const a = 1 - (d0 / maxD) * 0.96;
      x.lineCap = 'round';
      if (pass === 0) { x.strokeStyle = `rgba(150,170,190,${a})`; x.lineWidth = w * 7; }
      else { x.strokeStyle = `rgba(255,255,255,${a})`; x.lineWidth = w; }
      x.globalCompositeOperation = 'lighten';
      x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function makeCracks(n = 4) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshBasicMaterial({ map: crackTexture(101 + i * 17), color: new THREE.Color('#e8f6ff').multiplyScalar(0.8), alphaTest: 0.999, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    m.visible = false; m.frustumCulled = false;
    list.push({ mesh: m, reveal: 0, on: false });
  }
  // Riss an einer Stelle im Block platzieren (Größe in cm)
  function place(i, pos, size, rot) {
    const c = list[i]; c.on = true; c.mesh.visible = true;
    c.mesh.position.copy(pos); c.mesh.rotation.set(rot.x, rot.y, rot.z); c.mesh.scale.setScalar(size);
    c.base = { pos: pos.clone(), size };
  }
  function setReveal(i, v) {
    const c = list[i]; c.reveal = v;
    c.mesh.material.alphaTest = clamp(1 - v, 0.02, 0.999);
    c.mesh.visible = c.on && v > 0.001;
  }
  function clear() { for (const c of list) { c.on = false; c.reveal = 0; c.mesh.visible = false; c.mesh.material.alphaTest = 0.999; } }
  return { list, place, setReveal, clear };
}

// ---------- Eisnadeln, die beim Einfrieren aus dem Gegenstand wachsen ----------
export function makeSpikes(max = 160) {
  const geo = new THREE.ConeGeometry(0.16, 1, 6, 1); geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshPhysicalMaterial({ color: '#f2fbff', roughness: 0.12, metalness: 0, emissive: '#9fe6ff', emissiveIntensity: 0.55, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 2.0, flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.count = 0; mesh.frustumCulled = false;
  let list = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  function setup(boxes, seed) {
    const R = rng(seed * 13 + 3);
    list = [];
    for (const b of boxes) {
      const sz = b.max.clone().sub(b.min), area = [sz.y * sz.z, sz.x * sz.z, sz.x * sz.y];
      const per = Math.round(max / boxes.length);
      for (let i = 0; i < per; i++) {
        // Punkt auf der Oberfläche der Box, bevorzugt an Kanten
        const ax = R() < area[0] / (area[0] + area[1] + area[2]) ? 0 : R() < area[1] / (area[1] + area[2]) ? 1 : 2;
        const side = R() < 0.5 ? -1 : 1;
        const u = R(), v = R();
        const e = (t) => (t < 0.5 ? Math.pow(t * 2, 0.6) / 2 : 1 - Math.pow((1 - t) * 2, 0.6) / 2);
        const pt = new THREE.Vector3(b.min.x + sz.x * e(u), b.min.y + sz.y * e(v), b.min.z + sz.z * e(R()));
        const nrm = new THREE.Vector3();
        if (ax === 0) { pt.x = side > 0 ? b.max.x : b.min.x; nrm.x = side; }
        else if (ax === 1) { pt.y = side > 0 ? b.max.y : b.min.y; nrm.y = side; }
        else { pt.z = side > 0 ? b.max.z : b.min.z; nrm.z = side; }
        nrm.x += (R() - 0.5) * 1.1; nrm.y += (R() - 0.5) * 1.1; nrm.z += (R() - 0.5) * 1.1; nrm.normalize();
        list.push({ p: pt, d: nrm, len: 0.3 + R() * R() * 1.25, w: 0.7 + R() * 1.1, t0: R() * 0.5 });
      }
    }
    mesh.count = Math.min(max, list.length);
  }
  // g: 0..1 Wachstum, a: 0..1 Sichtbarkeit
  function update(g, a) {
    for (let i = 0; i < mesh.count; i++) {
      const sp = list[i];
      const k = clamp((g - sp.t0) / (1 - sp.t0 + 1e-6), 0, 1);
      const L = sp.len * k * (k * (3 - 2 * k)) * a + 1e-5;
      q.setFromUnitVectors(up, sp.d);
      s.set(sp.w * a + 1e-5, L, sp.w * a + 1e-5);
      p.copy(sp.p);
      m4.compose(p, q, s); mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = a > 0.001 && g > 0.001;
  }
  return { mesh, setup, update };
}

// ---------- Splitter beim Zerspringen ----------
// Der Block wird in konvexe Stücke zerlegt (Punkte nach dem nächsten Keim gruppiert).
export function makeShards(dims, seed, mat) {
  const R = rng(seed * 7 + 11);
  const { hx, hy, hz } = dims;
  const K = 24, seeds = [];
  for (let i = 0; i < K; i++) seeds.push(new THREE.Vector3((R() - 0.5) * 2 * hx * 0.85, R() * 2 * hy * 0.9 + hy * 0.05, (R() - 0.5) * 2 * hz * 0.85));
  const groups = seeds.map(() => []);
  const n = 9;
  for (let a = 0; a <= n; a++) for (let b = 0; b <= n + 3; b++) for (let c = 0; c <= n - 2; c++) {
    const p = new THREE.Vector3((a / n - 0.5) * 2 * hx, b / (n + 3) * 2 * hy, (c / (n - 2) - 0.5) * 2 * hz);
    p.x += (R() - 0.5) * 0.3; p.z += (R() - 0.5) * 0.3; p.y = clamp(p.y + (R() - 0.5) * 0.3, 0, 2 * hy);
    let best = 0, bd = Infinity;
    seeds.forEach((s, i) => { const d = s.distanceToSquared(p); if (d < bd) { bd = d; best = i; } });
    groups[best].push(p);
  }
  const out = [];
  groups.forEach((pts, i) => {
    if (pts.length < 5) return;
    const ctr = new THREE.Vector3(); pts.forEach((p) => ctr.add(p)); ctr.multiplyScalar(1 / pts.length);
    // ein wenig schrumpfen: kleine Fugen zwischen den Stücken
    const local = pts.map((p) => p.clone().sub(ctr).multiplyScalar(0.9));
    let g;
    try { g = new ConvexGeometry(local); } catch (e) { return; }
    g.computeVertexNormals();
    const uvs = new Float32Array(g.attributes.position.count * 2);
    for (let k = 0; k < g.attributes.position.count; k++) { uvs[k * 2] = (g.attributes.position.getX(k) + ctr.x) / 22; uvs[k * 2 + 1] = (g.attributes.position.getY(k) + ctr.y) / 22; }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const m = new THREE.Mesh(g, mat);
    m.position.copy(ctr);
    const size = new THREE.Box3().setFromBufferAttribute(g.attributes.position).getSize(new THREE.Vector3());
    out.push({ mesh: m, home: ctr.clone(), size, v: new THREE.Vector3(), w: new THREE.Vector3(), rest: false });
  });
  return out;
}

export { clamp, smooth, vnoise };
