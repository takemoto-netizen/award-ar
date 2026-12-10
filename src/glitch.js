// グリッチ演出：カメラ映像（賞状）を写した板を、マーカー面に重ねて壊す。
// 板は「画面上の同じ位置のカメラ映像」をそのまま描くので、グリッチが無いときは見えない。
// 立方体が開く間は、光の走査線が賞状を上から下へなぞり、なぞった後ろが強く乱れる（読み取って、ホログラムを引き出す流れ）。
import * as THREE from 'three';

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const frag = /* glsl */ `
  uniform sampler2D tVideo;
  uniform float uGlitch;     // 0..1 強さ
  uniform float uTime;
  uniform float uSeed;       // 発動ごとの乱数の種（毎回違う乱れ方にする）
  uniform float uScan;       // 走査線の位置 0(上)→1(下)。-1 で無し
  uniform vec4 uRect;        // 映像の表示範囲（コンテナに対する割合: left, top, width, height）
  uniform vec2 uRes;         // 描画バッファの大きさ(px)
  uniform vec3 uTint;
  varying vec2 vUv;

  float h11(float x) { return fract(sin(x * 127.1) * 43758.5453); }
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  vec2 toVideo(vec2 s) {   // 画面の割合(下原点) → 映像の UV
    return vec2((s.x - uRect.x) / uRect.z, 1.0 - ((1.0 - s.y) - uRect.y) / uRect.w);
  }

  vec3 palette(float h) {   // シアン / マゼンタ / 赤
    return h < 0.5 ? vec3(0.10, 0.90, 1.00) : (h < 0.8 ? vec3(1.00, 0.15, 0.60) : vec3(1.00, 0.22, 0.10));
  }

  void main() {
    float g0 = uGlitch;
    vec2 s = gl_FragCoord.xy / uRes;
    float tq = floor(uTime * 20.0) + uSeed * 173.0;

    // 走査線を通過した後ろ（上側）は強く、まだの前（下側）は弱く
    float g = g0;
    float barPos = 1.0 - uScan;                       // 走査線の vUv.y
    if (uScan >= 0.0) g = g0 * mix(0.3, 1.0, smoothstep(barPos - 0.02, barPos + 0.02, vUv.y));

    // (1) 細い横線のずれ：細かい帯（約140本）のうち、一部がずれる
    float fb = floor(vUv.y * 140.0);
    float fsel = step(1.0 - 0.14 * g, h11(fb * 7.7 + tq * 1.9));
    float shiftF = (h11(fb * 1.13 + tq * 2.7) - 0.5) * 0.07 * g * fsel;

    // (2) 中くらいの帯：少数が、大きくずれて横に引き伸ばされる（ストリーク）
    float mb = floor(vUv.y * 32.0 + h11(tq) * 4.0);
    float msel = step(1.0 - 0.22 * g, h11(mb * 3.3 + tq * 5.1));
    float shiftM = (h11(mb * 9.1 + tq) - 0.5) * 0.15 * g * msel;

    // (2b) 裂け目：ときどき、1本の太い帯だけが大きくずれる（はっきり分かる事件）
    float tk = floor(uTime * 8.0) + uSeed * 31.0;
    float tearOn = step(0.80, h11(tk)) * step(0.45, g0);
    float tear = tearOn * step(abs(vUv.y - h11(tk * 3.1)), 0.035 + 0.03 * h11(tk * 5.3));
    float shiftT = tear * (h11(tk * 7.7) - 0.5) * 0.32;
    s.x += shiftF + shiftM + shiftT;

    // (3) 縦の引き伸ばし：細い列が、上下に引きずられたように見える
    float cb = floor(vUv.x * 70.0);
    float vsel = step(1.0 - 0.07 * g, h11(cb * 5.7 + floor(uTime * 6.0) * 1.3 + uSeed * 11.0));
    s.y = mix(s.y, floor(s.y * 7.0) / 7.0, vsel * 0.85);

    // 色のにじみ。ずれた帯・裂け目では大きく
    float split = (0.004 + 0.012 * fsel + 0.008 * msel + 0.02 * tear) * g * (0.5 + h11(tq + 3.0));
    vec2 uvC = toVideo(s);
    vec3 col;
    if (msel > 0.5) { // 横に引き伸ばす：数点の平均
      float len = 0.12 * g / uRect.z;
      vec3 acc = vec3(0.0);
      for (int i = 0; i < 6; i++) acc += texture2D(tVideo, uvC + vec2((float(i) / 5.0 - 0.5) * len, 0.0)).rgb;
      col = acc / 6.0;
    } else {
      float r = texture2D(tVideo, uvC + vec2(split / uRect.z, 0.0)).r;
      float gg = texture2D(tVideo, uvC).g;
      float b = texture2D(tVideo, uvC - vec2(split / uRect.z, 0.0)).b;
      col = vec3(r, gg, b);
    }

    // ずれた帯・裂け目は、賞の色を帯びる
    col = mix(col, col * (0.5 + 1.1 * uTint), 0.38 * max(max(fsel, msel), tear));

    // (4) 小さな色の点（細かいマス、少数）
    vec2 px = floor(vUv * vec2(60.0, 85.0));
    float pn = h21(px + tq * 0.7);
    if (pn > 1.0 - 0.022 * g) col = mix(col, palette(h21(px * 1.7)), 0.9);

    // 細い走査線（1px 単位、薄く）
    col *= 1.0 - 0.08 * g * (0.5 + 0.5 * sin(gl_FragCoord.y * 2.2));

    float edge = smoothstep(0.0, 0.07, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
    float a = edge * smoothstep(0.02, 0.12, g);

    // 光の走査線：賞状を上から下へなぞる。紙の上でも見えるよう、色を乗せる（足さない）
    if (uScan >= 0.0) {
      float d = vUv.y - barPos;
      float core = exp(-(d * d) / (0.0035 * 0.0035));
      float glow = exp(-(d * d) / (0.035 * 0.035)) * 0.35;
      float grain = 0.8 + 0.2 * h11(floor(vUv.x * 90.0) + tq);
      vec3 barCol = mix(uTint, vec3(0.15, 0.85, 1.0), 0.5);
      float k = clamp(core * grain + glow, 0.0, 1.0) * edge;
      col = mix(col, mix(barCol, vec3(1.0), core * 0.6), k);
      a = max(a, k);
    }
    gl_FragColor = vec4(col, a);
  }
`;

export class GlitchPlane {
  // size: 板の大きさ（マーカー幅=1）。賞状全体を覆いたいときは大きくする
  constructor({ width = 1.5, height = width, tint = [0.35, 0.75, 1.0] } = {}) {
    this.uniforms = {
      tVideo: { value: null }, uGlitch: { value: 0 }, uTime: { value: 0 }, uSeed: { value: 0 }, uScan: { value: -1 },
      uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uRes: { value: new THREE.Vector2(800, 600) },
      uTint: { value: new THREE.Color(...tint) },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, uniforms: this.uniforms,
      transparent: true, depthWrite: false, depthTest: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    this.mesh.renderOrder = -2;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.video = null; this.container = null;
  }

  // AR：カメラ映像の <video> と、それを表示しているコンテナ
  useVideo(video, container) {
    this.video = video; this.container = container;
    const tex = new THREE.VideoTexture(video);
    tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
    this.uniforms.tVideo.value = tex;
  }
  // デモ：映像の代わりに画像（背景と同じもの）
  useCanvas(canvas) {
    const tex = new THREE.CanvasTexture(canvas);
    this.uniforms.tVideo.value = tex;
    this.video = null;
  }

  update(time, amount, renderer, scan = -1, seed = 0) {
    const u = this.uniforms;
    u.uTime.value = time; u.uGlitch.value = amount; u.uScan.value = scan; u.uSeed.value = seed;
    this.mesh.visible = (amount > 0.01 || scan >= 0) && !!u.tVideo.value;
    if (!this.mesh.visible) return;
    const sz = renderer.getDrawingBufferSize(new THREE.Vector2());
    u.uRes.value.copy(sz);
    if (this.video && this.container) {
      const vr = this.video.getBoundingClientRect(), cr = this.container.getBoundingClientRect();
      u.uRect.value.set((vr.left - cr.left) / cr.width, (vr.top - cr.top) / cr.height, vr.width / cr.width, vr.height / cr.height);
    } else u.uRect.value.set(0, 0, 1, 1);
  }
}

// グリッチの強さの時間変化。発動のたびに、乱れの回数・タイミング・強さが変わる。
//  forming  : 短く、弱め          opening : 約2.4秒。走査線が上から下へ、乱れは山なりに強まり、数回の突発的な乱れが入る
//  closing  : 約1.4秒（走査線は下から上へ）   open : 数秒おきに、短い乱れがランダムに起きる
export class GlitchEnvelope {
  constructor() {
    this.prev = 'hidden'; this.t0 = -99; this.dur = 1; this.amp = 0; this.bursts = [];
    this.seed = Math.random(); this.scan = -1; this.mode = null; this.nextTick = 0;
  }
  _start(state, time) {
    const R = Math.random;
    this.t0 = time; this.seed = R(); this.mode = state;
    const cfg = { forming: [2.4, 0.85, 4], opening: [2.4, 0.9, 4], closing: [1.4, 0.7, 3] }[state];
    this.dur = cfg[0] * (0.9 + 0.2 * R()); this.amp = cfg[1] * (0.85 + 0.3 * R());
    const n = cfg[2] + Math.floor(R() * 3);
    this.bursts = Array.from({ length: n }, () => ({ s: R() * this.dur * 0.9, l: 0.06 + R() * 0.22, a: 0.45 + R() * 0.55 }));
  }
  value(state, time) {
    if (state !== this.prev) {
      if (state === 'forming' || state === 'opening' || state === 'closing') this._start(state, time);
      if (state === 'open') this.nextTick = time + 1.2 + Math.random() * 2.5;
      this.prev = state;
    }
    // 開いている間：ランダムな間隔で、短い乱れ
    if (state === 'open' && time >= this.nextTick) {
      this.t0 = time; this.seed = Math.random(); this.mode = 'tick'; this.dur = 0.18 + Math.random() * 0.3; this.amp = 0.3 + Math.random() * 0.35;
      this.bursts = []; this.nextTick = time + 1.5 + Math.random() * 3.5;
    }
    const el = time - this.t0, x = el / this.dur;
    let v = 0;
    if (x >= 0 && x <= 1) {
      v = this.amp * Math.sin(Math.PI * Math.min(1, x)) * 0.55;                 // 山なりの土台
      const k = Math.floor(el * 26), r = Math.abs(Math.sin((k + this.seed * 40) * 91.7) * 43758.5453) % 1;
      v *= 0.55 + 0.45 * r;                                                       // 細かくちらつく
      for (const b of this.bursts) if (el >= b.s && el <= b.s + b.l) v = Math.max(v, b.a * this.amp);
    }
    // 走査線（開く：上→下、閉じる：下→上）
    this.scan = -1;
    if (x >= 0 && x <= 1) {
      if (this.mode === 'opening' || this.mode === 'forming') this.scan = x;
      else if (this.mode === 'closing') this.scan = 1 - x;
    }
    return Math.max(0, Math.min(1, v));
  }
}
