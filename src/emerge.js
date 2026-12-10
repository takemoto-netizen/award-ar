// 賞状の絵柄が、紙面から立ち上がって立体になる演出。
// マーカー画像の色のついた部分を粒にして、元の位置（紙の上）に置く。そこから浮き上がり、色ごとの高さの層に落ち着く。
// 座標は MindAR のアンカー空間：原点は画像の中心、横幅が 1、+X が右、+Y が上、+Z が手前。
import * as THREE from 'three';

export const ASPECT = 1061 / 1500; // マーカー画像の 高さ/幅（A4 横の絵柄）

// 色 → 高さ（奥にある色ほど低い。絵柄の重なり順に合わせる）
const H_BLUE = 0.030, H_TEAL = 0.055, H_ORANGE = 0.090, H_RED = 0.125;

const vert = /* glsl */ `
  uniform float uTime;
  uniform float uForm;      // 0:紙の上  1:立ち上がった
  uniform float uSize;      // 粒の大きさ（ワールド単位）
  uniform float uViewH;
  uniform float uShadow;    // 1:影の粒
  attribute vec4 aRand;
  attribute vec3 aColor;
  attribute float aLayer;   // その場所の最上面の高さ
  attribute vec2 aOff;      // 影のずれ
  varying vec3 vCol;
  varying float vA;

  float ss(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }

  void main() {
    vec3 tgt = position;
    vec2 p0 = tgt.xy;
    // 左上と右下の角から、波のように順に立ち上がる
    float dist = min(length(p0 - vec2(-0.5, 0.3537)), length(p0 - vec2(0.5, -0.3537)));
    float delay = dist * 0.5 + aRand.x * 0.12;
    float e = ss((uForm - delay) / 0.55);
    float sw = sin(3.14159 * e);

    vec3 pos;
    if (uShadow > 0.5) {
      pos = vec3(p0 + aOff * e, 0.0015);
    } else {
      vec2 swirl = sw * 0.05 * vec2(sin(p0.y * 11.0 + aRand.z * 6.28 + uTime * 2.0), cos(p0.x * 11.0 + aRand.w * 6.28 + uTime * 2.0));
      float z = tgt.z * e + sw * (0.03 + 0.07 * aRand.y);
      float bob = 0.0035 * sin(uTime * 1.2 + aLayer * 60.0) * e;   // 立ち上がったあと、層ごとにゆっくり浮き沈み
      pos = vec3(p0 + swirl, z + bob);
    }

    // 光の帯が斜めに流れる。飛んでいる間は少しきらめく
    float diag = p0.x - p0.y * 0.6;
    float sweep = mod(uTime * 0.45, 3.2) - 1.2;
    float band = exp(-pow((diag - sweep) * 5.0, 2.0));
    vCol = aColor + vec3(0.30) * band * ss(e * 2.0) + vec3(0.22) * sw;
    vA = (uShadow > 0.5) ? 0.10 * e : 1.0;

    bool hidden = (uShadow > 0.5) ? (e < 0.01) : (uForm < 0.002);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
    float worldScale = length(modelViewMatrix[0].xyz);
    float px = uSize * worldScale * (uViewH * 0.5) * projectionMatrix[1][1] / max(-mv.z, 1e-3);
    float k = (uShadow > 0.5) ? 6.0 : (0.95 + 0.35 * aRand.x);
    gl_PointSize = max(px * k, 1.5);
  }
`;

const frag = /* glsl */ `
  varying vec3 vCol;
  varying float vA;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    if (r > 1.0) discard;
    gl_FragColor = vec4(vCol, vA);
    // 影の粒は黒で、縁をぼかす
    if (vA < 0.5) { float s = 1.0 - r; gl_FragColor = vec4(0.0, 0.0, 0.0, vA * s * s); }
  }
`;

function loadImage(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
}

function heightOf(r, g, b) {
  if (r > b + 40) return (g > 0.42 * r) ? H_ORANGE : H_RED;   // 暖色：オレンジ / 赤
  return (g / Math.max(b, 1) > 0.75) ? H_TEAL : H_BLUE;       // 寒色：青緑 / 青
}

export class ParticleEmerge {
  // step: 画像を何 px ごとに粒にするか（小さいほど細かく、粒が多い）
  static async load(url, { step = 4 } = {}) {
    const img = await loadImage(url);
    const gw = Math.floor(img.width / step), gh = Math.floor(img.height / step);
    const cv = document.createElement('canvas'); cv.width = gw; cv.height = gh;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, gw, gh);
    const data = cx.getImageData(0, 0, gw, gh).data;

    const H = new Float32Array(gw * gh);           // 高さ。0 は色なし
    const C = new Float32Array(gw * gh * 3);       // 色 0..1
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x, r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx > 70 && (mx - mn) / mx > 0.3) {
        H[i] = heightOf(r, g, b);
        C[i * 3] = r / 255; C[i * 3 + 1] = g / 255; C[i * 3 + 2] = b / 255;
      }
    }

    const cw = 1 / gw;
    const pos = [], col = [], rnd = [], lay = [];
    const spos = [], scol = [], srnd = [], slay = [], soff = [];
    const R = Math.random;
    const push = (x, y, z, r, g, b, layer) => {
      pos.push(x, y, z); col.push(r, g, b); rnd.push(R(), R(), R(), R()); lay.push(layer);
    };
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x, h = H[i];
      if (h === 0) continue;
      const wx = (x + 0.5) / gw - 0.5, wy = (0.5 - (y + 0.5) / gh) * ASPECT;
      const r = C[i * 3], g = C[i * 3 + 1], b = C[i * 3 + 2];
      // 上面
      push(wx + (R() - 0.5) * cw, wy + (R() - 0.5) * cw, h + R() * 0.0015, r, g, b, h);
      // 側面：となりより高い分だけ、壁の粒を立てる
      for (const [dx, dy] of nb) {
        const nx = x + dx, ny = y + dy;
        const hn = (nx < 0 || ny < 0 || nx >= gw || ny >= gh) ? 0 : H[ny * gw + nx];
        const dh = h - hn;
        if (dh > 0.004) {
          const n = Math.ceil(dh / 0.011);
          for (let k = 0; k < n; k++) {
            push(wx + dx * 0.5 * cw + (R() - 0.5) * cw * 0.6, wy - dy * 0.5 * cw + (R() - 0.5) * cw * 0.6,
              hn + R() * dh, r * 0.72, g * 0.72, b * 0.72, h);
          }
        }
      }
      // 影（一部の高い場所から）
      if (h >= 0.04 && R() < 0.22) {
        spos.push(wx, wy, 0.0015); scol.push(0, 0, 0); srnd.push(R(), R(), R(), R()); slay.push(0);
        soff.push(h * 0.4, -h * 0.4);
      }
    }

    const make = (P, Cc, Rr, L, off) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
      geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(Cc), 3));
      geo.setAttribute('aRand', new THREE.BufferAttribute(new Float32Array(Rr), 4));
      geo.setAttribute('aLayer', new THREE.BufferAttribute(new Float32Array(L), 1));
      geo.setAttribute('aOff', new THREE.BufferAttribute(new Float32Array(off || L.length * 2), 2));
      return geo;
    };
    return new ParticleEmerge(make(pos, col, rnd, lay), make(spos, scol, srnd, slay, soff), cw * 1.55);
  }

  constructor(geoMain, geoShadow, size) {
    this.count = geoMain.getAttribute('position').count;
    this.uniforms = {
      uTime: { value: 0 }, uForm: { value: 0 }, uSize: { value: size }, uViewH: { value: 800 }, uShadow: { value: 0 },
    };
    const mk = (shadow) => new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag,
      uniforms: { ...this.uniforms, uShadow: { value: shadow ? 1 : 0 } },
      transparent: true, depthWrite: !shadow, depthTest: !shadow,
    });
    this.matMain = mk(false); this.matShadow = mk(true);
    // 時間などは共有する
    for (const k of ['uTime', 'uForm', 'uSize', 'uViewH']) { this.matShadow.uniforms[k] = this.uniforms[k]; this.matMain.uniforms[k] = this.uniforms[k]; }
    this.main = new THREE.Points(geoMain, this.matMain);
    this.shadow = new THREE.Points(geoShadow, this.matShadow);
    for (const p of [this.main, this.shadow]) p.frustumCulled = false;
    this.shadow.renderOrder = -1; this.main.renderOrder = 0;
    this.group = new THREE.Group();
    this.group.add(this.shadow, this.main);

    this.state = 'hidden';   // hidden | forming | open | closing
    this.t0 = 0;
    this.T_FORM = 3.4; this.T_CLOSE = 2.4;
  }

  form() {
    if (this.state !== 'hidden') return;
    this.state = 'forming'; this.t0 = this.uniforms.uTime.value;
  }
  // タップ：立ち上がる ⇄ 紙面に戻る
  tap() {
    const t = this.uniforms.uTime.value;
    if (this.state === 'hidden') this.form();
    else if (this.state === 'open') { this.state = 'closing'; this.t0 = t; }
  }

  update(dt) {
    const u = this.uniforms;
    u.uTime.value += dt;
    const t = u.uTime.value - this.t0;
    if (this.state === 'forming') {
      u.uForm.value = Math.min(1, t / this.T_FORM);
      if (t >= this.T_FORM) this.state = 'open';
    } else if (this.state === 'closing') {
      u.uForm.value = Math.max(0, 1 - t / this.T_CLOSE);
      if (t >= this.T_CLOSE) this.state = 'hidden';
    }
  }
}
