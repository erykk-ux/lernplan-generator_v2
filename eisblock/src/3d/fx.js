// ============================================================================
//  fx.js – kleine Effekte: Wassertropfen (laufen am Eis herunter, fallen in die
//  Pfütze), Spritzer, Frost-Staub/Glitzer, Lichtkegel und Wellenringe.
// ============================================================================
import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- Wasser-Tropfen und Spritzer (ein InstancedMesh) ----------
export function makeDrops(max = 90) {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#dff4ff', roughness: 0.02, metalness: 0, transparent: true, opacity: 0.55, envMapIntensity: 2.2,
    clearcoat: 1, clearcoatRoughness: 0.0, specularIntensity: 1, depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 5;
  const pool = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
  // kind: 'slide' (läuft an einer Seitenfläche herunter), 'fall' (frei fallend), 'splash' (Spritzer)
  function add(o) { if (pool.length < max) pool.push(Object.assign({ t: 0, life: 4, r: 0.12, vx: 0, vy: 0, vz: 0 }, o)); }
  // shape: aktuelle Block-Maße {hx, hy, hz, r}; onHit(x, z, size) – Tropfen trifft Boden/Pfütze
  function update(dt, shape, onHit, g = 900) {
    let n = 0;
    for (let i = pool.length - 1; i >= 0; i--) {
      const p = pool[i];
      p.t += dt;
      if (p.kind === 'slide' && !shape) { p.kind = 'fall'; p.vx = p.vy = p.vz = 0; }
      if (p.kind === 'slide') {
        // läuft an der Fläche herunter: erst zäh, dann schneller; an der Unterkante tropft er ab
        p.v = Math.min((p.v || 0.5) + dt * 9, 14);
        p.y -= p.v * dt;
        p.wob = (p.wob || 0) + dt;
        const lim = shape ? shape.hx - shape.r * 0.3 : 99;
        if (p.face === 'x') p.x = Math.sign(p.x) * (shape.hx + p.r * 0.35);
        else p.z = Math.sign(p.z) * (shape.hz + p.r * 0.35);
        if (p.face === 'z') p.x = clamp(p.x + Math.sin(p.wob * 3 + p.seed) * dt * 0.6, -lim, lim);
        if (p.y < p.r * 0.6) { onHit && onHit(p.x, p.z, p.r); pool.splice(i, 1); continue; }
        s.set(p.r * 0.85, p.r * (1.2 + Math.min(p.v, 8) * 0.12), p.r * 0.55);
        q.identity();
        m4.compose(d.set(p.x, p.y, p.z), q, s);
      } else {
        p.vy -= g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < 0.02 || p.t > p.life) { if (p.kind === 'fall' && onHit) onHit(p.x, p.z, p.r); pool.splice(i, 1); continue; }
        const sp = Math.hypot(p.vx, p.vy, p.vz);
        d.set(p.vx, p.vy, p.vz).normalize();
        q.setFromUnitVectors(up, d.lengthSq() > 0 ? d : up);
        const st = 1 + Math.min(sp / 160, 1.8);
        const fade = p.kind === 'splash' ? clamp(1 - p.t / p.life, 0, 1) : 1;
        s.set(p.r * fade, p.r * st * fade, p.r * fade);
        m4.compose(d.set(p.x, p.y, p.z), q, s);
      }
      mesh.setMatrixAt(n++, m4);
      if (n >= max) break;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = n > 0;
  }
  function clear() { pool.length = 0; mesh.count = 0; mesh.visible = false; }
  return { mesh, add, update, clear, pool };
}

// ---------- Glitzer / Frost-Staub (weiche Punkte, additiv) ----------
function softDot() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function makeMotes(max = 220) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3), al = new Float32Array(max), sz = new Float32Array(max);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aA', new THREE.BufferAttribute(al, 1));
  geo.setAttribute('aS', new THREE.BufferAttribute(sz, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: softDot() }, uCol: { value: new THREE.Color('#bfefff') }, uScale: { value: 400 } },
    vertexShader: `attribute float aA, aS; varying float vA; uniform float uScale;
      void main(){ vA = aA; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aS * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uCol; varying float vA;
      void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(uCol * t.rgb * vA, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 8;
  const pool = [];
  function add(o) { if (pool.length < max) pool.push(Object.assign({ t: 0, life: 2, s: 0.5, a: 1, vx: 0, vy: 0, vz: 0, drag: 0.6, g: 0, tw: Math.random() * 6 }, o)); }
  function update(dt) {
    let n = 0;
    for (let i = pool.length - 1; i >= 0; i--) {
      const p = pool[i]; p.t += dt;
      if (p.t > p.life) { pool.splice(i, 1); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.g * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const u = p.t / p.life;
      pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
      al[n] = p.a * Math.min(1, u * 6) * (1 - u) * (0.65 + 0.35 * Math.sin(p.t * 9 + p.tw));
      sz[n] = p.s;
      n++;
    }
    geo.setDrawRange(0, n);
    geo.attributes.position.needsUpdate = true; geo.attributes.aA.needsUpdate = true; geo.attributes.aS.needsUpdate = true;
    pts.visible = n > 0;
  }
  function clear() { pool.length = 0; geo.setDrawRange(0, 0); pts.visible = false; }
  return { pts, add, update, clear, mat, pool };
}

// ---------- Lichtkegel von oben (vor dem Einfrieren) ----------
export function makeBeam() {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color('#8fe9ff') }, uI: { value: 0.6 }, uTime: { value: 0 }, uTop: { value: 0.12 } },
    vertexShader: `varying vec3 vN, vV; varying float vY; uniform float uTop;
      void main(){
        vec3 p = position; float r = mix(1.0, uTop, p.y); p.xz *= r;
        vY = p.y; vec4 w = modelMatrix * vec4(p, 1.0);
        vN = normalize(mat3(modelMatrix) * vec3(normal.x, 0.0, normal.z)); vV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uCol; uniform float uI, uTime; varying vec3 vN, vV; varying float vY;
      void main(){
        float f = abs(dot(normalize(vN), normalize(vV)));
        float soft = pow(clamp(f, 0.0, 1.0), 2.2);                                   // Mitte hell, Rand weich
        float fall = pow(clamp(1.0 - vY, 0.0, 1.0), 2.2) * smoothstep(0.0, 0.05, vY);
        float stri = 0.85 + 0.15 * sin(vY * 22.0 - uTime * 1.3 + f * 6.0);
        gl_FragColor = vec4(uCol * soft * fall * stri * uI, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 6;
  return { mesh, mat };
}

// ---------- Wellenringe auf der Pfütze (Ringpuffer für den Boden-Shader) ----------
export function makeWaves(U, NW) {
  const list = [];
  function add(x, z, I = 1, speed = 9) {
    if (list.length >= NW) list.shift();
    list.push({ x, z, r: 0.2, I, speed, t: 0 });
  }
  function update(dt) {
    for (let i = list.length - 1; i >= 0; i--) {
      const w = list[i]; w.t += dt; w.r += w.speed * dt * (1 / (1 + w.t * 0.6)); w.I *= Math.exp(-dt * 1.25);
      if (w.I < 0.01) list.splice(i, 1);
    }
    const arr = U.uWave.value;
    for (let k = 0; k < NW; k++) { const w = list[k]; if (w) arr[k].set(w.x, w.z, w.r, w.I); else arr[k].set(0, 0, 0, 0); }
  }
  function clear() { list.length = 0; for (const v of U.uWave.value) v.set(0, 0, 0, 0); }
  return { add, update, clear, list };
}
