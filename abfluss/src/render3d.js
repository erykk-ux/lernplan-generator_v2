// ============================================================================
//  render3d.js – das Waschbecken in 3D (three.js) mit der Bild-Nachbearbeitung
//  aus lemo-opuscar (GTAO-Verdeckung, Bloom, Farbabstimmung, Tone-Mapping).
//  Wird beim Bauen mit esbuild zu einem Skript gebündelt (window.Sink3D).
//  Welt-Einheiten = Zentimeter, z zeigt nach oben – genau wie in der Physik.
// ============================================================================
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makePost } from './vendor/lemo-post.js';

const TAU = Math.PI * 2;

// HDR-Panorama aus dem PNG (logarithmisch gepackt) entpacken
function decodeEnv(img, spec) {
  const c = document.createElement('canvas');
  c.width = spec.w; c.height = spec.h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, spec.w, spec.h);
  const px = x.getImageData(0, 0, spec.w, spec.h).data;
  const n = spec.w * spec.h, out = new Uint16Array(n * 4), k = (spec.hi - spec.lo) / 255;
  const one = THREE.DataUtils.toHalfFloat(1);
  // Farbstich des Raums zur Hälfte herausnehmen: neutrales, weißes Porzellan
  const lin = new Float32Array(256);
  for (let v = 0; v < 256; v++) lin[v] = Math.pow(2, spec.lo + v * k);
  const sat = spec.sat == null ? 0.5 : spec.sat, H = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < n; i++) {
    const r = lin[px[i * 4]], g = lin[px[i * 4 + 1]], b = lin[px[i * 4 + 2]], l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    out[i * 4] = H(l + (r - l) * sat); out[i * 4 + 1] = H(l + (g - l) * sat); out[i * 4 + 2] = H(l + (b - l) * sat); out[i * 4 + 3] = one;
  }
  const tex = new THREE.DataTexture(out, spec.w, spec.h, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

// Aufdruck des Tischtennisballs (Rundum-Bild für die Kugel)
function ballTexture(hex, inkHex) {
  const W = 1024, H = 512, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = hex; x.fillRect(0, 0, W, H);
  // ganz feine Unregelmäßigkeit der Oberfläche
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,0.05)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.04)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // Naht der zwei Halbschalen (am Äquator)
  x.fillStyle = 'rgba(0,0,0,0.10)'; x.fillRect(0, H / 2 - 1.5, W, 3);
  x.fillStyle = 'rgba(255,255,255,0.10)'; x.fillRect(0, H / 2 + 1.5, W, 1.5);
  // Logo: drei Sterne + Schriftzug (wegen der Kugel-Abbildung breit gezogen)
  x.save();
  x.translate(W * 0.25, H * 0.36); x.scale(1, 1.6);
  x.fillStyle = inkHex; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 40px "Helvetica Neue", Arial, sans-serif';
  x.fillText('★★★', 0, 0);
  x.font = 'bold 22px "Helvetica Neue", Arial, sans-serif';
  x.fillText('40+', 0, 30);
  x.restore();
  x.save();
  x.translate(W * 0.75, H * 0.62); x.scale(1, 1.6);
  x.fillStyle = inkHex; x.globalAlpha = 0.8; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 20px "Helvetica Neue", Arial, sans-serif';
  x.fillText('TRAINING', 0, 0);
  x.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function create(canvas, C, opts) {
  opts = opts || {};
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.keep });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe9e7e2);
  scene.environmentRotation.set(Math.PI / 2, 0, 4.4);   // Panorama: „oben“ (y) wird zur Decke (z)
  scene.environmentIntensity = 0.72;
  const pmrem = new THREE.PMREMGenerator(renderer);
  {
    const rt = pmrem.fromScene(new RoomEnvironment(), 0.03);
    scene.environment = rt.texture;
  }
  const ready = (async () => {
    if (!opts.env) return;
    try {
      const img = await loadImage(opts.env.png);
      const eq = decodeEnv(img, opts.env);
      const rt = pmrem.fromEquirectangular(eq);
      eq.dispose();
      scene.environment = rt.texture;
    } catch (e) { console.warn('Umgebungslicht: Ersatz wird benutzt', e); }
  })();

  const camera = new THREE.PerspectiveCamera(40, 1, 10, 600);
  camera.up.set(0, 1, 0);

  // ---------- Licht --------------------------------------------------------
  const sun = new THREE.DirectionalLight(0xfffaf4, 1.45);
  sun.position.set(-28, 46, 150);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 6;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const fill = new THREE.HemisphereLight(0xffffff, 0xd8d4cc, 0.18);
  fill.position.set(0, 0, 1);
  scene.add(fill);

  // ---------- Materialien --------------------------------------------------
  const ink = { tex: null };
  const porcelain = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.34, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.07, specularIntensity: 0.6,
  });
  // Die Tinte liegt als durchsichtiges Bild (vormultipliziertes Alpha) über dem Porzellan
  // und wird erst hier gemischt – genau wie auf einer Leinwand, nur ohne jedes Bild neu
  // zusammenzusetzen. Porzellanfarbe #f9f9f7.
  porcelain.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
#ifdef USE_MAP
  vec4 inkTex = texture2D( map, vMapUv );
  vec3 inkMix = vec3( 0.97647, 0.97647, 0.96863 ) * ( 1.0 - inkTex.a ) + inkTex.rgb;
  diffuseColor.rgb *= sRGBTransferEOTF( vec4( inkMix, 1.0 ) ).rgb;
#endif`);
  };
  porcelain.customProgramCacheKey = () => 'porcelain-ink-1';
  const chrome = new THREE.MeshPhysicalMaterial({ color: 0xe4e8ee, metalness: 1, roughness: 0.13, clearcoat: 0.4, clearcoatRoughness: 0.08 });
  const holeMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.55, metalness: 0.4, side: THREE.BackSide });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9 });

  const sinkGroup = new THREE.Group();
  scene.add(sinkGroup);

  // ---------- Geometrie des Beckens (aus derselben Höhenformel wie die Physik) ----------
  let rimPts = [];
  function buildSink() {
    for (const m of [...sinkGroup.children]) { sinkGroup.remove(m); m.geometry.dispose(); }
    const B = C.BAS, D = C.DR, Z = C.Z();
    const NT = 288;                         // Strahlen rundherum
    const surf = [0, 0, 0];
    // Superellipsen-Richtung zu einem Winkel
    const dirPt = (t) => {
      const c = Math.cos(t), s = Math.sin(t);
      const e = 2 / B.p;
      return [B.a * Math.sign(c) * Math.pow(Math.abs(c), e), B.b * Math.sign(s) * Math.pow(Math.abs(s), e)];
    };
    // Profil entlang eines Strahls: Liste [r (cm), z, tag]
    const rows = [];
    const rStart = D.rf - 0.05;
    rimPts = [];
    const pos = [], uv = [], idx = [];
    const ui = ink.area;
    for (let k = 0; k < NT; k++) {
      const t = k / NT * TAU;
      const p1 = dirPt(t), R1 = Math.hypot(p1[0], p1[1]), ux = p1[0] / R1, uy = p1[1] / R1;
      rimPts.push([p1[0], p1[1]]);
      const prof = [];
      // Becken: dichter am Abfluss und am Rand
      const NB = 70;
      for (let j = 0; j <= NB; j++) {
        const s = j / NB, w = s * s * (3 - 2 * s) * 0.6 + s * 0.4;     // mehr Punkte an beiden Enden
        const r = rStart + (R1 * 0.975 - rStart) * w;
        C.surfaceAt(B.cx + ux * r, B.cy + uy * r, surf);
        prof.push([r, surf[0]]);
      }
      // abgerundete Kante (Bézier vom Hang auf die flache Ablage)
      const rW = R1 * 0.975;
      C.surfaceAt(B.cx + ux * rW, B.cy + uy * rW, surf);
      const zW = surf[0], P0 = [rW, zW], P1 = [R1 + 0.15, 0], P2 = [R1 + 1.4, 0];
      for (let j = 1; j <= 10; j++) {
        const s = j / 10, a = (1 - s) * (1 - s), b = 2 * (1 - s) * s, c2 = s * s;
        prof.push([a * P0[0] + b * P1[0] + c2 * P2[0], a * P0[1] + b * P1[1] + c2 * P2[1]]);
      }
      // flache Ablage rundherum
      for (const f of [2.2, 3.5, 5.5, 9, 15, 24, 40, 70, 110]) prof.push([R1 + f, 0]);
      for (const [r, z] of prof) {
        const x = B.cx + ux * r, y = B.cy + uy * r;
        pos.push(x, y, z);
        uv.push((x - ui.x0) / ui.w, (y - ui.y0) / ui.h);
      }
      rows.push(prof.length);
    }
    const NR = rows[0];
    for (let k = 0; k < NT; k++) {
      const k2 = (k + 1) % NT;
      for (let j = 0; j < NR - 1; j++) {
        const a = k * NR + j, b = k2 * NR + j, c = k2 * NR + j + 1, d = k * NR + j + 1;
        idx.push(a, d, b, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const bowl = new THREE.Mesh(g, porcelain);
    bowl.receiveShadow = true;
    sinkGroup.add(bowl);

    // Chromring des Abflusses
    const NF = 128, fr = [
      [D.rh - 0.02, -0.55, 'in'], [D.rh, -0.22, 'in'], [D.rh + 0.07, 0.02, 'in'], [D.rh + 0.2, 0.07, 's'],
      [D.rf - 0.35, 0.07, 's'], [D.rf - 0.12, 0.05, 's'], [D.rf, 0.0, 's'],
    ];
    const fp = [], fi = [];
    for (let k = 0; k < NF; k++) {
      const t = k / NF * TAU, cx = Math.cos(t), sy = Math.sin(t);
      for (const [r, dz, kind] of fr) {
        const x = D.x + cx * r, y = D.y + sy * r;
        let z;
        if (kind === 'in') z = Z.Z_RING + dz;
        else { C.surfaceAt(x, y, surf); z = surf[0] + dz; }
        fp.push(x, y, z);
      }
    }
    const FN = fr.length;
    for (let k = 0; k < NF; k++) {
      const k2 = (k + 1) % NF;
      for (let j = 0; j < FN - 1; j++) { const a = k * FN + j, b = k2 * FN + j, c = k2 * FN + j + 1, d = k * FN + j + 1; fi.push(a, d, b, b, d, c); }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    fg.setIndex(fi); fg.computeVertexNormals();
    const flange = new THREE.Mesh(fg, chrome);
    flange.receiveShadow = true;
    sinkGroup.add(flange);

    // Loch: dunkles Rohr nach unten, oben ein Stück Chrom, unten ein Kreuz-Sieb
    const depth = 7.5;
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(D.rh - 0.02, D.rh - 0.02, depth, 48, 1, true), holeMat);
    pipe.rotation.x = Math.PI / 2; pipe.position.set(D.x, D.y, Z.Z_RING - 0.5 - depth / 2);
    sinkGroup.add(pipe);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(D.rh - 0.02, D.rh - 0.02, 0.9, 48, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xcfd4da, metalness: 1, roughness: 0.25, side: THREE.BackSide }));
    collar.rotation.x = Math.PI / 2; collar.position.set(D.x, D.y, Z.Z_RING - 0.5);
    sinkGroup.add(collar);
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(D.rh, 40), darkMat);
    bottom.position.set(D.x, D.y, Z.Z_RING - 0.5 - depth);
    sinkGroup.add(bottom);
    const barMat = new THREE.MeshPhysicalMaterial({ color: 0x9aa1a9, metalness: 1, roughness: 0.35 });
    for (let i = 0; i < 2; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(D.rh * 2, 0.22, 0.22), barMat);
      bar.position.set(D.x, D.y, Z.Z_RING - 3.4);
      bar.rotation.z = i * Math.PI / 2 + 0.4;
      sinkGroup.add(bar);
    }
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 24), barMat);
    knob.rotation.x = Math.PI / 2; knob.position.set(D.x, D.y, Z.Z_RING - 3.25);
    sinkGroup.add(knob);

    // Schatten-Kamera passend zum Becken
    const sc = sun.shadow.camera, ext = Math.max(B.a, B.b) + 6;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 60; sc.far = 260;
    sun.target.position.set(B.cx, B.cy, -6);
    sc.updateProjectionMatrix();
  }

  // ---------- Bälle --------------------------------------------------------
  const ballGeo = new THREE.SphereGeometry(C.BALL_R, 64, 40);
  const balls = [], ghosts = [];
  const GH = 4;
  for (let k = 0; k < 2; k++) {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.32, sheen: 0.4, sheenRoughness: 0.6 });
    const mesh = new THREE.Mesh(ballGeo, m);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.visible = false;
    scene.add(mesh); balls.push(mesh);
    const gl = [];
    for (let j = 0; j < GH; j++) {
      const gm = new THREE.Mesh(ballGeo, m.clone());
      gm.material.transparent = true; gm.material.depthWrite = false; gm.visible = false;
      gm.renderOrder = 2;
      scene.add(gm); gl.push(gm);
    }
    ghosts.push(gl);
  }
  function setColors(cols) {
    for (let k = 0; k < 2; k++) {
      const m = balls[k].material;
      if (m.map) m.map.dispose();
      m.map = ballTexture(cols[k].ball, cols[k].print || 'rgba(0,0,0,0.55)');
      m.sheenColor = new THREE.Color(cols[k].ball);
      m.needsUpdate = true;
      for (const gm of ghosts[k]) { gm.material.map = m.map; gm.material.sheenColor = m.sheenColor; gm.material.needsUpdate = true; }
    }
  }

  // Zustände: [{x,y,z,qw,qx,qy,qz,alpha,trail:[{x,y,z}...]}] je Ball (Index k)
  function setBalls(states) {
    const seen = [false, false];
    for (const s of states) {
      const k = s.k, mesh = balls[k];
      seen[k] = true;
      mesh.visible = s.alpha > 0.01;
      mesh.position.set(s.x, s.y, s.z);
      mesh.quaternion.set(s.qx, s.qy, s.qz, s.qw);
      const a = s.alpha == null ? 1 : s.alpha;
      mesh.material.transparent = a < 0.999; mesh.material.opacity = a;
      mesh.castShadow = a > 0.3;
      const tr = s.trail || [];
      for (let j = 0; j < GH; j++) {
        const gm = ghosts[k][j], p = tr[j];
        if (!p || !mesh.visible) { gm.visible = false; continue; }
        const d = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
        gm.visible = d > C.BALL_R * 0.25;
        gm.position.set(p.x, p.y, p.z); gm.quaternion.copy(mesh.quaternion);
        gm.material.opacity = a * 0.34 * (1 - (j + 1) / (GH + 1));
      }
    }
    for (let k = 0; k < 2; k++) if (!seen[k]) { balls[k].visible = false; for (const gm of ghosts[k]) gm.visible = false; }
  }

  // ---------- Tinte auf dem Porzellan --------------------------------------
  // area = {x0, y0, w, h} in cm: welcher Bereich der Welt auf dem Tinten-Bild liegt
  function setInk(inkCanvas, area) {
    ink.area = area;
    if (ink.tex) ink.tex.dispose();
    ink.tex = new THREE.CanvasTexture(inkCanvas);
    ink.tex.colorSpace = THREE.NoColorSpace;          // sRGB-Werte, Umrechnung im Shader
    ink.tex.premultiplyAlpha = true;
    ink.tex.anisotropy = Math.min(8, maxAniso);
    ink.tex.wrapS = ink.tex.wrapT = THREE.ClampToEdgeWrapping;
    porcelain.map = ink.tex; porcelain.needsUpdate = true;
  }
  // Tinte hat sich geändert. rects = null: ganzes Bild neu hochladen. Sonst nur die
  // geänderten Rechtecke (Bildpunkte im Tinten-Bild, y nach unten) – viel schneller.
  const inkScratch = document.createElement('canvas');
  const inkScratchCtx = inkScratch.getContext('2d', { willReadFrequently: true });
  const inkScratchTex = new THREE.Texture(inkScratch);
  const inkPos = new THREE.Vector2();
  function inkChanged(rects) {
    const tex = ink.tex;
    if (!tex) return;
    const p = renderer.properties.get(tex);
    // noch nie hochgeladen oder ein ganzes Hochladen steht ohnehin an
    if (!rects || !p.__webglTexture || p.__version !== tex.version) { tex.needsUpdate = true; return; }
    const src = tex.image, H = src.height, mip = tex.generateMipmaps;
    const list = rects.filter((r) => r[2] > r[0] && r[3] > r[1]);
    list.forEach((r, i) => {
      const w = r[2] - r[0], h = r[3] - r[1];
      if (inkScratch.width !== w || inkScratch.height !== h) { inkScratch.width = w; inkScratch.height = h; }
      inkScratchCtx.globalCompositeOperation = 'copy';
      inkScratchCtx.drawImage(src, r[0], r[1], w, h, 0, 0, w, h);
      // Mipmaps nur einmal am Ende neu berechnen
      tex.generateMipmaps = mip && i === list.length - 1;
      inkPos.set(r[0], tex.flipY ? H - r[1] - h : r[1]);
      renderer.copyTextureToTexture(inkScratchTex, tex, null, inkPos);
    });
    tex.generateMipmaps = mip;
  }

  // ---------- Kamera: Becken füllt das Bild ---------------------------------
  const view = { w: 2, h: 2, aspect: 1, H: 96, tilt: 0.13, fill: 0.95 };
  function frameCamera() {
    const B = C.BAS, H = view.H;
    camera.position.set(B.cx, B.cy - H * Math.tan(view.tilt), H);
    camera.lookAt(B.cx, B.cy, -5);
    camera.aspect = view.aspect;
    camera.updateMatrixWorld();
    const v = new THREE.Vector3(), grow = 1 + 1.0 / Math.min(B.a, B.b);
    let tv = 0;
    for (const [x, y] of rimPts) {
      v.set(B.cx + x * grow, B.cy + y * grow, 0).applyMatrix4(camera.matrixWorldInverse);
      const d = -v.z;
      tv = Math.max(tv, Math.abs(v.y) / d, Math.abs(v.x) / d / view.aspect);
    }
    camera.fov = 2 * Math.atan(tv / view.fill) * 180 / Math.PI;
    camera.updateProjectionMatrix();
  }

  // ---------- Qualität & Nachbearbeitung ------------------------------------
  let post = null, quality = 'high', scale = 1;
  function disposePost() {
    if (!post) return;
    const d = post.dof;
    d.rt.dispose(); d.rtC.dispose(); if (d.ao) d.ao.dispose();
    post.bloom.dispose(); post.composer.dispose();
    post = null;
  }
  function buildPost() {
    disposePost();
    if (quality === 'low') return;
    const w = Math.max(2, Math.round(view.w * scale)), h = Math.max(2, Math.round(view.h * scale));
    post = makePost(renderer, scene, camera, w, h, { ssaa: 1, ao: quality === 'high', aoRadius: 3.2, aoThickness: 2.5, aoScale: 1.2, aoAmt: 0.75 });
    post.dof.maxCoc = 0;                                  // keine Unschärfe: alles im Bild soll scharf sein
    post.bloom.strength = 0.16; post.bloom.threshold = 1.4; post.bloom.radius = 0.4;
    const u = post.vig.uniforms;
    u.amt.value = 0.2; u.warm.value = 0; u.contrast.value = 0.05; u.sat.value = 1.03;
    if (post.dof.ao) {                                    // Bewegungsunschärfe-Kopien nicht in die Verdeckung rechnen
      const ao = post.dof.ao, r0 = ao.render.bind(ao);
      ao.render = (...a) => { const vis = []; for (const gl of ghosts) for (const g of gl) { vis.push(g.visible); g.visible = false; } r0(...a); let i = 0; for (const gl of ghosts) for (const g of gl) g.visible = vis[i++]; };
    }
  }
  let built = '';
  function resize(cssW, cssH, dpr) {
    view.w = Math.max(2, Math.round(cssW * dpr)); view.h = Math.max(2, Math.round(cssH * dpr));
    view.aspect = cssW / Math.max(1, cssH);
    frameCamera();
    const key = view.w + 'x' + view.h + quality + scale;
    if (key === built) return;                            // gleiche Größe: nichts neu aufbauen
    built = key;
    renderer.setSize(Math.round(view.w * scale), Math.round(view.h * scale), false);
    buildPost();
  }
  function setQuality(q, s) {
    quality = q; scale = s || 1;
    built = view.w + 'x' + view.h + quality + scale;
    renderer.setSize(Math.round(view.w * scale), Math.round(view.h * scale), false);
    buildPost();
  }
  function render() {
    if (post) post.composer.render();
    else renderer.render(scene, camera);
  }
  // Prüft, ob die Nachbearbeitung auf diesem Gerät wirklich ein Bild liefert
  // (sonst bleibt der Bildschirm schwarz) – dann lieber ohne Nachbearbeitung.
  function selfTest() {
    if (!post) return true;
    render();
    const gl = renderer.getContext(), px = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let best = 0;
    for (const [fx, fy] of [[0.08, 0.08], [0.92, 0.92], [0.08, 0.92], [0.92, 0.08], [0.5, 0.8], [0.3, 0.35]]) {
      gl.readPixels(Math.floor(gl.drawingBufferWidth * fx), Math.floor(gl.drawingBufferHeight * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      best = Math.max(best, px[0] + px[1] + px[2]);
    }
    return best > 90;
  }

  // Bildpunkt (CSS-Pixel im Canvas) eines Weltpunkts, z. B. für Hinweise
  function project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  function rebuild() { buildSink(); frameCamera(); }

  // Einmal mit sichtbaren Bällen zeichnen, damit alle Shader schon vor der ersten
  // Runde übersetzt sind (sonst hakt das erste Bild, in dem die Bälle auftauchen).
  function warm() {
    const B = C.BAS, st = [];
    for (let k = 0; k < 2; k++) {
      const x = B.cx + (k ? 9 : -9), y = B.cy, z = C.Z().Z_RING + 12;
      const trail = [1, 2, 3, 4].map((j) => ({ x: x + j * 0.9, y, z }));
      st.push({ k, x, y, z, qw: 1, qx: 0, qy: 0, qz: 0, alpha: 0.5, trail });
    }
    setBalls(st); render();
    setBalls([]); render();
  }

  return {
    renderer, scene, camera, ready,
    rebuild, setColors, setBalls, setInk, inkChanged, resize, setQuality, render, project, selfTest, warm,
    get quality() { return quality; }, get scale() { return scale; },
  };
}

if (typeof window !== 'undefined') window.Sink3D = { create, THREE };
