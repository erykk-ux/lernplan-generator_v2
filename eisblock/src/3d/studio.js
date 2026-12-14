// ============================================================================
//  studio.js – Licht, Hintergrund und Boden für den Eisblock.
//  Aufbau nach dem Stil „Glass Product Render“ aus lemo-opuscar
//  (styles/glass-product/demo/studio.js, MIT): Licht kommt aus einer kleinen Szene
//  aus Leuchtstreifen, die in eine Umgebungs-Textur gebacken wird (klare Kanten statt
//  unruhiger Foto-Spiegelungen), der Boden spiegelt weich und trägt Lichtmuster
//  (Kaustik) – hier ergänzt um eine wachsende Pfütze mit Wellenringen.
//  Einheiten: Zentimeter, y zeigt nach oben, der Boden liegt bei y = 0.
// ============================================================================
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Hintergrund-Verlauf: dieselbe Funktion im Hintergrund und am Bodenrand, damit beides nahtlos ineinander läuft
const BACKDROP_GLSL = `
  uniform vec3 uBg0, uBg1, uBg2; uniform vec2 uRes, uBgC; uniform float uBgAsp, uBgLift;
  vec3 backdrop(vec2 fc) {
    vec2 uv = fc / uRes; vec2 d = uv - uBgC - vec2(0.0, uBgLift); d.x *= uBgAsp;
    float r = length(d);
    vec3 c = mix(uBg0, uBg1, smoothstep(0.0, 0.55, r));
    c = mix(c, uBg2, smoothstep(0.42, 1.15, r));
    // feines Rauschen gegen Farbstufen
    float n = fract(sin(dot(fc, vec2(12.9898, 78.233))) * 43758.5453);
    return c + (n - 0.5) / 255.0;
  }`;

const sRGB = (hex) => new THREE.Color(hex);   // three rechnet Farben selbst in den linearen Raum um

export function makeStudio(renderer, scene) {
  // ---------- Leuchtstreifen-Szene (nur zum Backen der Umgebung) ----------
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x000000);
  const strip = (w, h, col) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col), side: THREE.DoubleSide }));
    env.add(m); return m;
  };
  const face = (m, p) => { m.position.set(...p); m.lookAt(0, 0, 0); };
  const L = {
    left: strip(22, 170, '#f2f8ff'),     // hinten links, hoch: zeichnet die linke Kante
    right: strip(22, 170, '#f6fbff'),    // hinten rechts
    top: strip(160, 70, '#ffffff'),      // große Softbox oben: Volumen für Eis und Metall
    front: strip(26, 190, '#ffffff'),    // schmaler Streifen vorn links: heller Glanzstreifen auf der Vorderseite
    back: strip(260, 14, '#e8f0ff'),     // waagrechter Streifen hinten: Kante am Horizont
    aura: strip(150, 120, '#3fb8ff'),    // farbige Fläche unten vorn: Eis leuchtet von unten in der Akzentfarbe
    key: strip(90, 50, '#ffffff'),       // Führungslicht oben vorn (Gegenstände gut lesbar)
    sweep: strip(26, 240, '#ffffff'),    // wandernder Lichtstreifen (beim Einfrieren)
  };
  face(L.left, [-150, 40, -60]); face(L.right, [150, 40, -70]); face(L.top, [0, 170, 10]);
  face(L.front, [-95, 25, 150]); face(L.back, [0, 20, -190]); face(L.aura, [0, -70, 130]); face(L.key, [-40, 130, 120]);
  const base = { left: 3.0, right: 2.6, top: 1.15, front: 1.5, back: 1.3, aura: 0.0, key: 1.6 };
  const cols = {};
  for (const k in L) cols[k] = L[k].material.color.clone();
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;
  // o: { left, right, ... (Faktoren), aura: {I, col}, sweep: {x (-1..1), I} }
  function bakeEnv(o = {}) {
    for (const k in base) {
      const I = (o[k] ?? 1) * base[k];
      L[k].material.color.copy(cols[k]).multiplyScalar(I);
      L[k].visible = I > 0.001;
    }
    if (o.auraCol) { L.aura.material.color.copy(o.auraCol).multiplyScalar(base.aura * (o.aura ?? 1)); }
    const sw = o.sweep || { I: 0 };
    L.sweep.visible = sw.I > 0;
    if (sw.I > 0) {
      const a = Math.PI + sw.x * 1.35, r = 170;   // hinter der Kamera entlang
      L.sweep.position.set(Math.sin(a) * r, 30, -Math.cos(a) * r); L.sweep.lookAt(0, 0, 0);
      L.sweep.material.color.setRGB(sw.I, sw.I, sw.I);
    }
    const rt = pmrem.fromScene(env, 0, 1, 1000);
    scene.environment = rt.texture;
    if (envRT) envRT.dispose();
    envRT = rt;
  }

  // ---------- Hintergrund: Verlauf + weiche Lichtkreise (Bokeh) ----------
  // Ein bildschirmfüllendes Dreieck ganz hinten. Es ist undurchsichtig, damit es auch durch das Eis
  // (Transmission) hindurch sichtbar und gebrochen wird.
  const NB = 10;
  const shared = {
    uBg0: { value: sRGB('#1a3f9e') }, uBg1: { value: sRGB('#0c2160') }, uBg2: { value: sRGB('#040b26') },
    uRes: { value: new THREE.Vector2(1920, 1080) }, uBgC: { value: new THREE.Vector2(0.5, 0.6) }, uBgAsp: { value: 1.6 }, uBgLift: { value: 0.16 },
  };
  const bgMat = new THREE.ShaderMaterial({
    uniforms: Object.assign({
      uBok: { value: Array.from({ length: NB }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uBokCol: { value: sRGB('#4fb6ff') },
    }, shared),
    vertexShader: `void main(){ gl_Position = vec4(position.xy, 0.99999, 1.0); }`,
    fragmentShader: `${BACKDROP_GLSL}
      uniform vec4 uBok[${NB}]; uniform vec3 uBokCol;
      void main(){
        vec3 c = backdrop(gl_FragCoord.xy);
        vec2 p = gl_FragCoord.xy / uRes.y;
        for (int i = 0; i < ${NB}; i++) { vec4 b = uBok[i]; if (b.w <= 0.0) continue;
          float d = length(p - b.xy) / b.z;
          float disc = (1.0 - smoothstep(0.86, 1.0, d)) * (0.75 + 0.25 * smoothstep(0.55, 0.98, d));   // Linsen-Scheibe mit hellerem Rand
          c += uBokCol * disc * b.w; }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    depthWrite: false, depthTest: false,
  });
  const bgGeo = new THREE.BufferGeometry();
  bgGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const backdrop = new THREE.Mesh(bgGeo, bgMat);
  backdrop.frustumCulled = false; backdrop.renderOrder = -100;
  scene.add(backdrop);

  // ---------- Boden: weiche Spiegelung, Kaustik, Pfütze, Wellenringe ----------
  const NW = 14;
  const floorShader = {
    name: 'IceFloor',
    uniforms: Object.assign({
      color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
      uHasRefl: { value: 1 }, uRefl: { value: 0.42 }, uFade: { value: 70 }, uTime: { value: 0 },
      uFloor: { value: sRGB('#0b1a45') }, uAcc: { value: sRGB('#4fe3ff') },
      uCaus: { value: new THREE.Vector4(0, 0, 8, 0) },        // Kaustik unter dem Eis: xz, Radius, Stärke
      uFoot: { value: new THREE.Vector4(0, 0, 0, 0) },        // Fußabdruck: halbe Breite x, halbe Tiefe z, Ecke, Dunkelheit
      uFootC: { value: new THREE.Vector2(0, 0) },
      uPud: { value: new THREE.Vector4(0, 0, 0, 0) },         // Pfütze: Mitte xz, Radius, Seed
      uPudK: { value: new THREE.Vector2(1, 1) },              // Pfütze: Streckung x/z
      uWave: { value: Array.from({ length: NW }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uBeam: { value: new THREE.Vector4(0, 0, 6, 0) },        // Lichtkegel trifft den Boden: xz, Radius, Stärke
      uSpot: { value: 1 },
    }, shared),
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      void main(){ vUv = textureMatrix * vec4(position, 1.); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `${BACKDROP_GLSL}
      uniform sampler2D tDiffuse; uniform float uHasRefl, uRefl, uFade, uTime, uSpot;
      uniform vec3 uFloor, uAcc; uniform vec4 uCaus, uFoot, uPud, uBeam; uniform vec2 uFootC, uPudK; uniform vec4 uWave[${NW}];
      varying vec4 vUv; varying vec3 vW;
      vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
      float vor(vec2 p, float t){ vec2 i = floor(p), f = fract(p); float d1 = 8., d2 = 8.;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 o = h2(i + g); o = .5 + .45 * sin(t + 6.2831 * o);
          float d = length(g + o - f); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
        return d2 - d1; }
      float caus(vec2 p, float t){ vec2 q = p + .55 * vec2(sin(p.y * 1.3 + t), cos(p.x * 1.1 - t * .8)); q += .25 * vec2(sin(q.y * 3.1 - t * 1.3), cos(q.x * 2.7 + t)); float e = vor(q * 1.4, t); return exp(-e * 14.) * (.6 + .4 * sin(q.x * 2. + q.y)); }
      float n1(float a, float s){ return sin(a * 3.0 + s) * 0.5 + sin(a * 5.0 - s * 1.7) * 0.3 + sin(a * 9.0 + s * 2.3) * 0.2; }
      float roundBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      void main(){
        vec2 xz = vW.xz;
        float r0 = length(xz - uFootC);
        // --- Pfütze (Form: verbeulter Kreis) und Wellen ---
        float pud = 0.0, edge = 0.0, wet = 0.0; vec2 slope = vec2(0.0);
        if (uPud.z > 0.01) {
          vec2 d = (xz - uPud.xy) / uPudK; float a = dot(d, d) > 1e-8 ? atan(d.y, d.x) : 0.0;
          float R = uPud.z * (1.0 + 0.16 * n1(a, uPud.w) + 0.05 * sin(a * 17.0 + uPud.w * 3.0));
          float s = length(d) - R;
          pud = (1.0 - smoothstep(-0.45, 0.3, s));
          float eq = (s + 0.15) / 0.4; edge = exp(-eq * eq);
          wet = (1.0 - smoothstep(0.0, 2.4, s)) * (1.0 - pud);
          for (int k = 0; k < ${NW}; k++) { vec4 W = uWave[k]; if (W.w <= 0.0) continue;
            vec2 dd = xz - W.xy; float rr = length(dd); float x = (rr - W.z) / 0.55;
            float ring = sin(x * 3.1416) * exp(-x * x * 0.9);
            slope += (dd / max(rr, 1e-3)) * ring * W.w; }
          slope *= pud;
        }
        // --- weiche Spiegelung (in der Pfütze schärfer und kräftiger, Wellen verbiegen sie) ---
        vec3 refl = vec3(0.0);
        if (uHasRefl > 0.5) {
          float blur = mix(4.5, 1.0, pud);
          vec4 base = vUv + vec4(slope * 0.9, 0.0, 0.0) * vUv.w / 40.0;
          for (int i = 0; i < 10; i++) { float a = float(i) * 2.39996; float rr = sqrt((float(i) + .5) / 10.) * blur;
            vec4 uv = base + vec4(cos(a) * rr, sin(a) * rr, 0., 0.) * vUv.w / 700.; refl += texture2DProj(tDiffuse, uv).rgb; }
          refl /= 10.0;
        }
        float fade = exp(-r0 * r0 / (uFade * uFade));
        vec3 col = uFloor * (0.55 + 0.45 * exp(-r0 * r0 / (uFade * uFade * 0.5)));
        col *= 1.0 - 0.35 * wet;                                        // nasser Rand ist dunkler
        col += refl * mix(uRefl, 0.95, pud) * fade;
        col = mix(col, col * 0.62, pud);                                // Wasser: dunkler, glänzend
        // Wasser spiegelt den Himmel (Hintergrund) – an flachen Blickwinkeln stärker (Fresnel)
        float cosV = clamp(normalize(cameraPosition - vW).y, 0.0, 1.0);
        float fr = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
        col += mix(uBg1, uBg0, 0.6) * fr * pud * 1.6;
        // Lichtpunkt unter dem Gegenstand
        col += uAcc * 0.05 * uSpot * exp(-r0 * r0 / 260.0);
        // Schatten/Kontakt unter dem Block
        if (uFoot.w > 0.0) { float sd = roundBox(xz - uFootC, uFoot.xy, uFoot.z); col *= 1.0 - uFoot.w * (1.0 - smoothstep(-0.6, 1.4, sd)); }
        // Kaustik: das Eis bündelt Licht auf dem Boden
        if (uCaus.w > 0.0) {
          vec2 d = (xz - uCaus.xy); float r = length(d) / uCaus.z; float m = exp(-r * r * 2.6);
          vec2 p = d / uCaus.z * 3.0 + vec2(0.0, -0.4);
          vec3 c3 = vec3(caus(p * .985, uTime), caus(p, uTime), caus(p * 1.015, uTime));
          col += c3 * m * 0.26 * uCaus.w * mix(vec3(1.0), uAcc, 0.5);
        }
        // Wellenringe glitzern
        float glint = clamp(dot(slope, normalize(vec2(-0.4, 1.0))), 0.0, 1.0);
        col += uAcc * glint * 0.35 + vec3(glint * glint) * 0.25;
        // Lichtkante der Pfütze
        col += (uAcc * 0.025 + vec3(0.03)) * edge * smoothstep(0.0, 1.0, uPud.z) * (0.4 + fr * 2.0);
        // Lichtkegel trifft den Boden
        if (uBeam.w > 0.0) { float rb = length(xz - uBeam.xy) / uBeam.z; col += uAcc * uBeam.w * (exp(-rb * rb * 2.5) * 0.55 + exp(-rb * rb * 12.0) * 0.6); }
        // weit hinten geht der Boden in den Hintergrund über (kein Horizont)
        // (erst nach der Tonwert-Anpassung mischen – der Hintergrund selbst bekommt keine, sonst sieht man eine Kante)
        { highp uvec3 ce = floatBitsToUint(col) & 0x7f800000u; if (any(equal(ce, uvec3(0x7f800000u)))) col = vec3(0.0); }  // Schutz vor ungültigen Werten (NaN)
        vec3 bgc = backdrop(gl_FragCoord.xy);
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        gl_FragColor.rgb = mix(bgc, gl_FragColor.rgb, exp(-r0 * r0 / (uFade * uFade * 1.6)));
        #include <colorspace_fragment>
      }`,
  };
  const floor = new Reflector(new THREE.PlaneGeometry(1600, 1600), { shader: floorShader, textureWidth: 512, textureHeight: 512, clipBias: 0.003, multisample: 0 });
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0;
  floor.renderOrder = -50;
  scene.add(floor);
  // Spiegelung wird einmal pro Bild von Hand berechnet (sonst rechnet der Transmissions-Durchgang sie nochmal)
  const reflUpdate = floor.onBeforeRender.bind(floor);
  floor.onBeforeRender = () => {};
  const U = floor.material.uniforms;
  for (const k in shared) U[k] = shared[k];
  const NOWHITE = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); NOWHITE.needsUpdate = true;

  let reflOn = true, reflSize = [512, 512];
  function setReflection(on, w, h) {
    reflOn = on;
    U.uHasRefl.value = on ? 1 : 0;
    if (on) {
      const rt = floor.getRenderTarget();
      if (reflSize[0] !== w || reflSize[1] !== h) { rt.setSize(w, h); reflSize = [w, h]; }
      U.tDiffuse.value = rt.texture;
    } else U.tDiffuse.value = NOWHITE;
  }
  // swap: [[mesh, ersatzMaterial]] – teure Materialien (Eis) werden für die Spiegelung durch billige ersetzt
  function reflect(camera, swap = [], hide = []) {
    if (!reflOn) return;
    const keep = swap.map(([m]) => m.material), vis = hide.map((o) => o.visible);
    swap.forEach(([m, alt]) => { m.material = alt; });
    hide.forEach((o) => { o.visible = false; });
    reflUpdate(renderer, scene, camera);
    swap.forEach(([m], i) => { m.material = keep[i]; });
    hide.forEach((o, i) => { o.visible = vis[i]; });
  }

  function setTheme(th) {
    shared.uBg0.value.set(th.bg0); shared.uBg1.value.set(th.bg1); shared.uBg2.value.set(th.bg2);
    U.uFloor.value.set(th.floor); U.uAcc.value.set(th.accent);
    bgMat.uniforms.uBokCol.value.set(th.bokeh);
  }
  function setSize(w, h, cssAspect) {
    shared.uRes.value.set(w, h);
    shared.uBgAsp.value = cssAspect;
  }

  return { env, L, bakeEnv, backdrop, bgMat, floor, U, shared, reflect, setReflection, setTheme, setSize, NB, NW };
}
