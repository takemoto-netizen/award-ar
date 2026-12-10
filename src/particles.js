// PathVoid（Niagara）の「渦を巻いて集まる」粒子の動きを three.js に移植。
// 浮かぶ立方体（ホロクロン風）→ タップで開く → 役員の印がホログラムとして立ち上がる。
import * as THREE from 'three';

const CUBE_CY = 0.45;   // 立方体の中心の高さ（マーカー幅=1 に対する比率）
const SEAL_CY = 0.78;   // 印の中心の高さ
const SEAL_W = 0.78;    // 印の幅
const CUBE_HALF = 0.17;

// ---- 立方体：辺 45%、面 50%、台座のリング 5%
function sampleCube(count, ringCount) {
  const out = new Float32Array(count * 3);
  const main = count - ringCount;
  for (let n = 0; n < main; n++) {
    let x, y, z;
    if (Math.random() < 0.47) { // 辺：2 軸が ±1、1 軸が自由
      const ax = Math.floor(Math.random() * 3);
      const s = () => (Math.random() < 0.5 ? -1 : 1);
      const v = [s(), s(), s()]; v[ax] = Math.random() * 2 - 1;
      [x, y, z] = v;
    } else { // 面（中心ほどまばら）
      const face = Math.floor(Math.random() * 6), sg = face % 2 ? 1 : -1, ax = Math.floor(face / 2);
      const a = (Math.random() * 2 - 1), b = (Math.random() * 2 - 1);
      const v = [0, 0, 0]; v[ax] = sg; v[(ax + 1) % 3] = a; v[(ax + 2) % 3] = b;
      [x, y, z] = v;
    }
    out[n * 3] = x * CUBE_HALF; out[n * 3 + 1] = y * CUBE_HALF; out[n * 3 + 2] = z * CUBE_HALF;
  }
  writeRing(out, main, ringCount);
  return out;
}
function writeRing(out, start, ringCount) {
  for (let n = 0; n < ringCount; n++) {
    const a = Math.random() * Math.PI * 2, r = 0.2 + (Math.random() - 0.5) * 0.015;
    const k = start + n;
    out[k * 3] = Math.cos(a) * r; out[k * 3 + 1] = 0.005; out[k * 3 + 2] = Math.sin(a) * r;
  }
}

// ---- 印：文字と枠を canvas に描き、濃い画素から粒を取る（朱文：線と文字が光る）
function sampleSeal(columns, count, ringCount) {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, S, S);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineJoin = 'round';
  g.lineWidth = 12; g.strokeRect(12, 12, S - 24, S - 24);
  g.lineWidth = 3;  g.strokeRect(26, 26, S - 52, S - 52);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const n = columns.length, inner = S - 60, colW = inner / n;
  columns.forEach((col, ci) => {
    const chars = [...col], k = chars.length;
    const cx = S - 30 - colW * (ci + 0.5);              // 右の列から
    const fs = Math.min(colW * 0.92, inner / k * 0.95);
    g.font = `900 ${fs}px "Hiragino Mincho ProN","Yu Mincho","MS PMincho","Noto Serif JP",serif`;
    chars.forEach((ch, i) => g.fillText(ch, cx, 30 + inner / k * (i + 0.5) + fs * 0.04));
  });
  const data = g.getImageData(0, 0, S, S).data, pts = [];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (data[(y * S + x) * 4 + 3] > 128) pts.push(x, y);
  const out = new Float32Array(count * 3), main = count - ringCount, np = pts.length / 2;
  for (let i = 0; i < main; i++) {
    const j = Math.floor(Math.random() * np) * 2;
    const px = pts[j] + Math.random() - 0.5, py = pts[j + 1] + Math.random() - 0.5;
    out[i * 3] = (px / S - 0.5) * SEAL_W;
    out[i * 3 + 1] = SEAL_CY + (0.5 - py / S) * SEAL_W;
    out[i * 3 + 2] = (Math.random() - 0.5) * 0.012;
  }
  writeRing(out, main, ringCount);
  return out;
}

const vert = /* glsl */ `
  attribute vec3 aTarget;    // 立方体の位置
  attribute vec3 aTarget2;   // 印の位置
  attribute vec4 aRand;
  attribute float aKind;     // 0: 通常 / 1: 台座のリング
  uniform float uTime, uForm, uMorph, uSize, uPixelRatio, uViewH, uFlow, uSpreadDist, uFace;
  varying float vLum;
  varying float vFade;

  vec3 field(vec3 q, float t) {
    return vec3(sin(q.z + t) + cos(q.y), sin(q.x + t * 0.7) + cos(q.z), sin(q.y + t * 1.3) + cos(q.x));
  }
  vec3 advect(vec3 p, float dist, float t) {
    vec3 q = p * uFlow, q0 = q;
    float st = dist * uFlow / 10.0;
    for (int i = 0; i < 10; i++) q += normalize(field(q, t) + vec3(1e-5, 0., 0.)) * st;
    return (q - q0) / uFlow;
  }
  float ss(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
  float h11(float x) { return fract(sin(x * 127.1) * 43758.5453); }

  void main() {
    float tf = uTime * 0.25;
    float f = ss((uForm - aRand.x * 0.35) / 0.65);

    // --- 立方体：頂点で立てて（等角）、ゆっくり回る
    vec3 c = aTarget; c.y -= ${CUBE_CY.toFixed(3)};
    float tl = 0.6155; float ct = cos(tl), st = sin(tl);
    c = vec3(c.x, c.y * ct - c.z * st, c.y * st + c.z * ct);
    float sp = uTime * 0.7, cs = cos(sp), sn = sin(sp);
    c = vec3(c.x * cs + c.z * sn, c.y, -c.x * sn + c.z * cs);
    vec3 hov = vec3(0., 0.012 * sin(uTime * 1.2) , 0.);
    vec3 cube = c + vec3(0., ${CUBE_CY.toFixed(3)}, 0.) + hov;
    if (aKind > 0.5) cube = aTarget;           // リングは動かさない

    // --- 印：カメラの方を向く（Y 軸まわり）
    vec3 s = aTarget2; float cf = cos(uFace), sf = sin(uFace);
    vec3 seal = vec3(s.x * cf + s.z * sf, s.y, -s.x * sf + s.z * cf);
    if (aKind > 0.5) seal = aTarget2;

    // --- 立方体 → 印：粒ごとに遅らせ、渦を通って移る
    float m = ss((uMorph - aRand.z * 0.4) / 0.6);
    vec3 formed = mix(cube, seal, m);
    formed += advect(formed, 0.28 * (0.4 + aRand.y), tf) * sin(3.14159 * m);

    // 集まる前の位置（渦の流れの先）
    vec3 away = advect(formed + vec3(0., 0.4, 0.), uSpreadDist * (0.6 + 0.8 * aRand.z), tf);
    vec3 pos = formed + away * (1.0 - f);

    // --- ホログラム：流れる走査線、ずれ（グリッチ）、ちらつき
    float holo = ss(uMorph) * step(aKind, 0.5);
    float band = floor(pos.y * 26.0), tick = floor(uTime * 9.0);
    float g = h11(band * 1.7 + tick);
    pos.x += step(0.93, g) * (g - 0.965) * 0.35 * holo;
    float scan = 0.72 + 0.28 * sin(pos.y * 150.0 - uTime * 7.0);
    float flick = 1.0 - 0.45 * step(0.94, h11(floor(uTime * 16.0)) ) * holo;

    float vis = ss(f * 1.6);
    float rim = 0.35 + 0.65 * aRand.y * aRand.y;
    float tw = 1.0 + 0.4 * sin(uTime * (2.0 + 4.0 * aRand.z) + aRand.w * 6.28);
    float flash = 1.0 + 1.6 * sin(3.14159 * m) * step(aKind, 0.5);
    float ringPulse = aKind > 0.5 ? (0.5 + 0.5 * uMorph + 0.3 * sin(uTime * 3.0 + aRand.x * 6.28)) : 1.0;
    vLum = rim * tw * mix(1.0, scan, holo) * flick * flash * ringPulse * (1.0 + 0.6 * (1.0 - f) * f * 4.0);
    vFade = vis;

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    float worldScale = length(modelViewMatrix[0].xyz);
    float px = uSize * worldScale * (uViewH * 0.5) * projectionMatrix[1][1] / max(-mv.z, 1e-3);
    gl_PointSize = max(px * (0.7 + 0.45 * aRand.x), 2.0 * uPixelRatio) * step(0.001, vis) * (0.4 + 0.6 * vis);
  }
`;

const frag = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uAccent;
  varying float vLum;
  varying float vFade;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    if (r > 1.0 || vFade < 0.01) discard;
    float a = pow(1.0 - r, 1.6);
    vec3 col = mix(uColor, uAccent, step(0.93, fract(vLum * 7.13))) * vLum;
    gl_FragColor = vec4(col * a * a, 0.0);
  }
`;

// 賞状の上の接地影（置いてある感じを出す）。マーカー面(XY平面)に敷く、通常合成の黒いぼかし円
export function makeContactShadow(size = 0.75) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)'); grd.addColorStop(0.55, 'rgba(0,0,0,0.25)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.renderOrder = -1;
  return mesh;
}

// ホログラムの背面に敷く、暗い半透明の円（常にカメラを向く）。明るい紙の上で光が白飛びしないようにする
export function makeBackdrop(size = 1.3) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grd.addColorStop(0, 'rgba(4,8,18,0.78)'); grd.addColorStop(0.6, 'rgba(4,8,18,0.62)'); grd.addColorStop(1, 'rgba(4,8,18,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, depthTest: false, opacity: 0 });
  const s = new THREE.Sprite(mat);
  s.scale.set(size, size, 1);
  s.renderOrder = -1;
  return s;
}

export class ParticleHolocron {
  constructor({ count = 30000, size = 0.02, award } = {}) {
    const ringCount = Math.floor(count * 0.05);
    const geo = new THREE.BufferGeometry();
    const rand = new Float32Array(count * 4);
    for (let i = 0; i < rand.length; i++) rand[i] = Math.random();
    const kind = new Float32Array(count);
    for (let i = count - ringCount; i < count; i++) kind[i] = 1;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aTarget', new THREE.BufferAttribute(sampleCube(count, ringCount), 3));
    geo.setAttribute('aTarget2', new THREE.BufferAttribute(sampleSeal(award.columns, count, ringCount), 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    this.uniforms = {
      uTime: { value: 0 }, uForm: { value: 0 }, uMorph: { value: 0 }, uScatter: { value: 0 },
      uSize: { value: size }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) }, uViewH: { value: 800 },
      uFlow: { value: 6.0 }, uSpreadDist: { value: 0.45 }, uFace: { value: 0 },
      uColor: { value: new THREE.Color(...award.color) },
      uAccent: { value: new THREE.Color(...award.accent) },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    // カメラの方向を毎フレーム求め、印をそちらへ向ける（真上からは向きを固定）
    const v = new THREE.Vector3();
    this.points.onBeforeRender = (r, s, cam) => {
      this.points.worldToLocal(cam.getWorldPosition(v));
      if (Math.hypot(v.x, v.z) > 0.08) {
        const target = Math.atan2(v.x, v.z);
        let d = target - this.uniforms.uFace.value;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.uniforms.uFace.value += d * 0.12;
      }
    };
    this.state = 'hidden';   // hidden | forming | cube | opening | open | closing
    this.t0 = 0; this._from = 0;
  }

  form() {
    if (this.state !== 'hidden') return;
    this.state = 'forming'; this.t0 = this.uniforms.uTime.value; this._from = this.uniforms.uForm.value;
  }
  // タップ：立方体 → 開く → 閉じる
  tap() {
    const t = this.uniforms.uTime.value;
    if (this.state === 'hidden') this.form();
    else if (this.state === 'cube') { this.state = 'opening'; this.t0 = t; }
    else if (this.state === 'open') { this.state = 'closing'; this.t0 = t; }
  }

  update(dt) {
    const u = this.uniforms;
    u.uTime.value += dt;
    const el = u.uTime.value - this.t0;
    if (this.state === 'forming') {
      u.uForm.value = Math.min(1, this._from + el / 3.2);
      if (u.uForm.value >= 1) this.state = 'cube';
    } else if (this.state === 'opening') {
      u.uMorph.value = Math.min(1, el / 2.2);
      if (u.uMorph.value >= 1) this.state = 'open';
    } else if (this.state === 'closing') {
      u.uMorph.value = Math.max(0, 1 - el / 1.6);
      if (u.uMorph.value <= 0) this.state = 'cube';
    }
  }
}
