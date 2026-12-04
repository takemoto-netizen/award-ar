// PathVoid の粒子の動き（渦を巻いて集まる／渦を巻いて散る）を three.js の頂点シェーダーに移植したもの。
// 元: PV_CubeToPath28 の「流れ場をたどって位置をずらす」処理（sin/cos の流れを複数ステップたどる）。
import * as THREE from 'three';

// ---- 仮のトロフィー形状（後で glb のメッシュ表面サンプリングに差し替える）
function trophyProfile() {
  // [半径, 高さ] の輪郭（回転体）。単位は「マーカーの幅=1」に対する比率
  return [
    [0.00, 0.00], [0.20, 0.00], [0.20, 0.05], [0.14, 0.08], [0.14, 0.12], // 台座
    [0.05, 0.16], [0.04, 0.30], [0.06, 0.34],                             // 脚
    [0.10, 0.38], [0.20, 0.46], [0.26, 0.58], [0.27, 0.70], [0.25, 0.80], // カップ
    [0.23, 0.80],                                                         // 縁
  ];
}

export function sampleTrophy(count) {
  const prof = trophyProfile();
  const seg = [];
  let total = 0;
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
    const len = Math.hypot(r1 - r0, y1 - y0) * (0.5 * (r0 + r1) + 0.04); // 回転面の面積に比例
    seg.push(len); total += len;
  }
  const out = new Float32Array(count * 3);
  for (let n = 0; n < count; n++) {
    let t = Math.random() * total, i = 0;
    while (i < seg.length - 1 && t > seg[i]) { t -= seg[i]; i++; }
    const u = Math.min(t / seg[i], 1);
    const r = prof[i][0] + (prof[i + 1][0] - prof[i][0]) * u;
    const y = prof[i][1] + (prof[i + 1][1] - prof[i][1]) * u;
    const a = Math.random() * Math.PI * 2;
    out[n * 3] = Math.cos(a) * r;
    out[n * 3 + 1] = y;
    out[n * 3 + 2] = Math.sin(a) * r;
  }
  // 取っ手（左右の輪）
  const handles = Math.floor(count * 0.08);
  for (let n = 0; n < handles; n++) {
    const side = n % 2 ? 1 : -1;
    const a = Math.random() * Math.PI * 2;
    const k = count - 1 - n;
    out[k * 3] = side * (0.30 + 0.10 * Math.cos(a));
    out[k * 3 + 1] = 0.62 + 0.10 * Math.sin(a);
    out[k * 3 + 2] = (Math.random() - 0.5) * 0.02;
  }
  return out;
}

const vert = /* glsl */ `
  attribute vec3 aTarget;
  attribute vec4 aRand;      // 粒ごとの乱数 4つ
  uniform float uTime;
  uniform float uForm;       // 0 → 1 : 集まる
  uniform float uScatter;    // 0 → 1 : 散る
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uViewH;      // 描画バッファの高さ(px)
  uniform float uFlow;      // 流れ場の周波数
  uniform float uSpreadDist; // 散る・集まる前の広がり距離
  varying float vLum;
  varying float vFade;

  vec3 field(vec3 q, float t) {
    return vec3(sin(q.z + t) + cos(q.y),
                sin(q.x + t * 0.7) + cos(q.z),
                sin(q.y + t * 1.3) + cos(q.x));
  }
  // 流れ場を steps 回たどった変位（PathVoid と同じ手法）
  vec3 advect(vec3 p, float dist, float t) {
    vec3 q = p * uFlow, q0 = q;
    float st = dist * uFlow / 10.0;
    for (int i = 0; i < 10; i++) q += normalize(field(q, t) + vec3(1e-5, 0., 0.)) * st;
    return (q - q0) / uFlow;
  }
  float ss(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }

  void main() {
    float tf = uTime * 0.25;
    // 集まる：粒ごとに少しずつ遅らせる
    float f = ss((uForm - aRand.x * 0.35) / 0.65);
    vec3 hover = vec3(sin(uTime * 0.47) * 0.004, cos(uTime * 0.39) * 0.004 + 0.004 * sin(uTime * 0.8), 0.0);
    vec3 formed = aTarget + hover;
    // 立ち姿を軽く揺らす（集まった後の呼吸）
    formed += 0.004 * vec3(sin(uTime * 1.3 + aRand.y * 6.28), sin(uTime * 1.1 + aRand.z * 6.28), sin(uTime * 0.9 + aRand.w * 6.28));
    // 集まる前の位置：トロフィーを囲む渦の流れの先
    vec3 away = advect(formed + vec3(0., 0.4, 0.), uSpreadDist * (0.6 + 0.8 * aRand.z), tf);
    vec3 pos = formed + away * (1.0 - f);
    // 散る：同じ流れ場で外へ。上へ少し舞い上がる
    float s = ss(uScatter - aRand.w * 0.3) ;
    s = ss(uScatter * 1.3 - aRand.w * 0.3);
    vec3 sc = advect(formed, uSpreadDist * 1.4 * (0.5 + aRand.y), tf);
    pos += sc * s + vec3(0., 0.25 * s * s, 0.);

    float vis = ss(f * 1.6) * (1.0 - ss((s - 0.55) / 0.45));
    float rim = 0.35 + 0.65 * aRand.y * aRand.y;
    float tw = 1.0 + 0.4 * sin(uTime * (2.0 + 4.0 * aRand.z) + aRand.w * 6.28);
    vLum = rim * tw * (1.0 + 0.6 * (1.0 - f) * f * 4.0);
    vFade = vis;

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    // 画面上の大きさ(px) = ローカル空間の粒径 × モデルの拡大率 × (画面高/2) × proj[1][1] / 奥行き
    // （MindAR は空間の単位が大きいので、奥行きだけで割ると極小になる。拡大率を掛けて補正する）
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
    gl_FragColor = vec4(col * a * a, 0.0); // 以前の見た目（色×a²）を保つ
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
  mesh.renderOrder = -1; // 粒より先に描く
  return mesh;
}

export class ParticleTrophy {
  constructor({ count = 30000, size = 0.02 } = {}) {
    const geo = new THREE.BufferGeometry();
    const target = sampleTrophy(count);
    const rand = new Float32Array(count * 4);
    for (let i = 0; i < rand.length; i++) rand[i] = Math.random();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); // ダミー
    geo.setAttribute('aTarget', new THREE.BufferAttribute(target, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 3);
    this.uniforms = {
      uTime: { value: 0 }, uForm: { value: 0 }, uScatter: { value: 0 },
      uSize: { value: size }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) }, uViewH: { value: 800 },
      uFlow: { value: 6.0 }, uSpreadDist: { value: 0.45 },
      uColor: { value: new THREE.Color(0.35, 0.75, 1.0) },
      uAccent: { value: new THREE.Color(1.0, 0.8, 0.4) },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, uniforms: this.uniforms,
      // 加算合成（色だけ足す）。アルファは積み上げない：積むと背後のカメラ映像が暗く沈む（黒ずみの原因）
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.state = 'hidden';   // hidden | forming | formed | scattering
    this.t0 = 0;
  }

  form() { this.state = 'forming'; this.t0 = this.uniforms.uTime.value; this.uniforms.uScatter.value = 0; this._from = this.uniforms.uForm.value; }
  scatter() { if (this.state === 'hidden') return; this.state = 'scattering'; this.t0 = this.uniforms.uTime.value; }

  update(dt) {
    const u = this.uniforms;
    u.uTime.value += dt;
    const el = u.uTime.value - this.t0;
    if (this.state === 'forming') {
      u.uForm.value = Math.min(1, (this._from || 0) + el / 3.2);
      if (u.uForm.value >= 1) this.state = 'formed';
    } else if (this.state === 'scattering') {
      u.uScatter.value = Math.min(1, el / 2.4);
      if (u.uScatter.value >= 1) { this.state = 'hidden'; u.uForm.value = 0; }
    }
  }
}
