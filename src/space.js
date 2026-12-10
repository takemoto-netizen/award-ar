// 賞状全体を「奥へ広がる空間をのぞく窓」にする演出。
// ・賞状の四角形が窓。窓の外（机など）は本物のカメラ映像。窓の中は、紙のかわりに奥へ続く白い空間
// ・縁の細い余白だけ、本物の紙のまま残す（手書きの名前も、窓が開いている間は隠れる）
// ・空間には、角丸の立方体と、賞状の文字（立体）が、ランダムな大きさと奥行きで漂う。遠いものは紙の白に溶ける
// ・流れ：漂う → 全部が奥へ落ちて見えなくなる → 勢いよく噴き出す → 滞留
// 座標は MindAR のアンカー空間：原点は画像の中心、横幅が 1、+X が右、+Y が上、+Z が手前（紙面が z=0）。奥は負。
import * as THREE from 'three';

const ASPECT = 1061 / 1500;
const INSET = 0.03;                                       // 縁に残す余白
const PALETTE = [[0.94, 0.51, 0.19], [0.76, 0.25, 0.11], [0.11, 0.60, 0.70], [0.06, 0.42, 0.71]]; // オレンジ, 赤, 青緑, 青
const f5 = (v) => v.toFixed(5);

const winFn = /* glsl */ `
  float box(vec2 p, vec2 h, float s) { vec2 d = abs(p) - h; return 1.0 - smoothstep(-s, s, max(d.x, d.y)); }
  float windowMask(vec2 p) {
    return box(p, vec2(${f5(0.5 - INSET)}, ${f5(ASPECT / 2 - INSET)}), 0.006);
  }
`;

const vertPos = /* glsl */ `
  varying vec2 vP;
  void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// 窓の外を隠す板：窓のところだけ穴をあける。色は出さず、奥行きだけを書く
const fragOcc = /* glsl */ `
  varying vec2 vP;
  ${winFn}
  void main() { if (windowMask(vP) > 0.04) discard; gl_FragColor = vec4(0.0); }
`;
// 窓の中の背景：紙の白（いまの光で）。縁に向かって、ほんの少し暗く
const fragBack = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uOpen;
  varying vec2 vP;
  ${winFn}
  void main() {
    float a = windowMask(vP) * uOpen;
    if (a < 0.003) discard;
    float vig = smoothstep(0.25, 0.8, length(vP / vec2(0.5, ${f5(ASPECT / 2)})));
    gl_FragColor = vec4(uFogColor * (1.0 - 0.025 * vig), a);
  }
`;

const vertCube = /* glsl */ `
  varying vec3 vN;
  void main() { vN = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const fragCube = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uExposure;
  uniform vec3 uFogColor;
  uniform float uFog;
  varying vec3 vN;
  void main() {
    vec3 L = normalize(vec3(-0.4, 0.5, 0.8));
    float d = max(dot(normalize(vN), L), 0.0);
    float lit = 0.42 + 0.58 * d / 0.78;
    vec3 c = min(uColor * uExposure * lit, vec3(1.0));
    gl_FragColor = vec4(mix(c, uFogColor, uFog), 1.0);
  }
`;

const vertText = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const fragText = /* glsl */ `
  uniform sampler2D uTex;
  uniform vec3 uExposure;
  uniform vec3 uFogColor;
  uniform float uFog;
  uniform float uShade;
  varying vec2 vUv;
  void main() {
    vec4 t = texture2D(uTex, vUv);
    if (t.a < 0.5) discard;
    vec3 c = min(t.rgb * uExposure * uShade, vec3(1.0));
    gl_FragColor = vec4(mix(c, uFogColor, uFog), 1.0);
  }
`;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// 文字の絵（アルファ付き）を作る
function makeText(lines, { font, color, bg = null, pad = 24, w = 1400 }) {
  const c = document.createElement('canvas');
  const lh = parseInt(font.match(/(\d+)px/)[1]);
  c.width = w; c.height = lines.length * Math.round(lh * 1.25) + pad * 2;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((s, i) => g.fillText(s, w / 2, pad + (i + 0.5) * Math.round(lh * 1.25)));
  const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  return { tex: t, aspect: c.height / c.width };
}

function roundedCubeGeometry() {
  const r = 0.2, h = 0.5, s = new THREE.Shape();
  s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h); s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.84, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelOffset: -0.08, bevelSegments: 3, curveSegments: 5 });
  g.center();
  return g;
}

export class PaperSpace {
  static async load({ award }) { return new PaperSpace(award); }

  constructor(award) {
    this.group = new THREE.Group();
    this.uniforms = { uTime: { value: 0 }, uForm: { value: 0 }, uViewH: { value: 800 } };
    this.exposure = { value: new THREE.Vector3(1, 1, 1) };
    this.fogColor = { value: new THREE.Vector3(0.96, 0.97, 0.98) };
    this.open = { value: 0 };
    this.rect = new THREE.Vector4(0, 0, 1, 1);
    this.white = new THREE.Vector2(0.5, 0.2);
    this.video = null; this.container = null; this.src = null;
    this.ready = false; this._pend = false; this._frame = 0;
    this._cv = document.createElement('canvas'); this._cv.width = this._cv.height = 4;
    this._cx = this._cv.getContext('2d', { willReadFrequently: true });
    this._v = new THREE.Vector3();

    const occ = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShaderMaterial({
      vertexShader: vertPos, fragmentShader: fragOcc, colorWrite: false, depthWrite: true, depthTest: true,
    }));
    occ.renderOrder = -10; occ.frustumCulled = false;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.0), new THREE.ShaderMaterial({
      vertexShader: vertPos, fragmentShader: fragBack, transparent: true, depthWrite: false, depthTest: true,
      uniforms: { uFogColor: this.fogColor, uOpen: this.open },
    }));
    back.position.z = -0.0003; back.renderOrder = 1; back.frustumCulled = false;
    this.group.add(occ, back);

    const R = Math.random;
    this.items = [];
    const common = { vertexShader: vertCube, fragmentShader: fragCube, transparent: true, depthWrite: true, depthTest: true };
    const geo = roundedCubeGeometry();
    for (let i = 0; i < 30; i++) {
      const c = PALETTE[Math.floor(R() * PALETTE.length)];
      const mat = new THREE.ShaderMaterial({
        ...common, uniforms: { uColor: { value: new THREE.Vector3(c[0], c[1], c[2]) }, uExposure: this.exposure, uFogColor: this.fogColor, uFog: { value: 0 } },
      });
      const m = new THREE.Mesh(geo, mat); m.renderOrder = 5; m.frustumCulled = false; m.visible = false;
      this.group.add(m);
      this.items.push({ kind: 'cube', obj: m, fogU: mat.uniforms.uFog, ax: 0.75 + R() * 0.5, ay: 0.75 + R() * 0.5, az: 0.75 + R() * 0.5,
        r: [R() * 6.28, R() * 6.28, R() * 6.28], w: [(R() - 0.5) * 0.9, (R() - 0.5) * 0.9, (R() - 0.5) * 0.9], ph: R() * 6.28 });
    }

    // 賞状の文字（名前以外）を、薄い立体にして漂わせる
    const hex = award.hex || '#e11d1d';
    const texts = [
      { t: makeText(['Art be Crew'], { font: '800 200px sans-serif', color: '#1d9ab2', w: 1100 }), width: 0.34 },
      { t: makeText(['AWARDS 2026'], { font: '700 90px sans-serif', color: '#ffffff', bg: '#000000', w: 1100, pad: 18 }), width: 0.26 },
      { t: makeText([award.title], { font: '800 190px sans-serif', color: hex, w: 1700 }), width: 0.62 },
      { t: makeText(['この度の受賞、誠におめでとうございます。'], { font: '600 70px serif', color: '#2a2a2a', w: 1700 }), width: 0.5 },
      { t: makeText(['日頃の素晴らしい活躍と貢献に深く感謝するとともに、'], { font: '600 70px serif', color: '#2a2a2a', w: 1700 }), width: 0.5 },
      { t: makeText(['今後のさらなる飛躍を心よりお祈り申し上げます。'], { font: '600 70px serif', color: '#2a2a2a', w: 1700 }), width: 0.5 },
    ];
    for (const tx of texts) {
      const grp = new THREE.Group(); grp.visible = false;
      const geoP = new THREE.PlaneGeometry(1, tx.t.aspect);
      const N = 4;
      for (let k = 0; k < N; k++) {
        const mat = new THREE.ShaderMaterial({
          vertexShader: vertText, fragmentShader: fragText, transparent: true, depthWrite: true, depthTest: true,
          uniforms: { uTex: { value: tx.t.tex }, uExposure: this.exposure, uFogColor: this.fogColor, uFog: { value: 0 }, uShade: { value: k === 0 ? 1 : 0.72 } },
        });
        const s = new THREE.Mesh(geoP, mat); s.position.z = -k * 0.005; s.renderOrder = 5; s.frustumCulled = false;
        grp.add(s);
      }
      this.group.add(grp);
      this.items.push({ kind: 'text', obj: grp, width: tx.width, ph: R() * 6.28, fogUs: grp.children.map((c) => c.material.uniforms.uFog) });
    }
    this.items.forEach((it, i) => { it.id = i; it.pop = R() * 0.6; it.fd = R() * 0.35; it.bd = R() * 0.6; this._layout(it); });

    this.state = 'hidden';
    this.pt = 0;                     // いまの段階に入ってからの時間
    this.T = { intro: 1.2, idle: 3.8, fall: 1.7, void: 0.7, burst: 2.6 };
  }

  // 置き場所をランダムに決める（大きさ・奥行きもバラバラ）
  _layout(it) {
    const R = Math.random;
    if (it.kind === 'cube') {
      it.zf = -(0.05 + Math.pow(R(), 1.3) * 0.9);
      const spread = 0.5 + (-it.zf) * 1.6;
      it.x = (R() * 2 - 1) * spread * 0.8; it.y = (R() * 2 - 1) * spread * 0.55;
      it.s = (0.035 + Math.pow(R(), 1.6) * 0.1) * (1 + (-it.zf) * 1.1);
    } else {
      it.zf = -(0.04 + R() * 0.4);
      const spread = 0.3 + (-it.zf) * 0.8;
      it.x = (R() * 2 - 1) * spread * 0.7;
      it.y = (R() * 2 - 1) * (0.1 + (-it.zf) * 0.3);
      it.s = it.width * (1 + (-it.zf) * 0.8);
    }
  }

  setVideo(tex, video, container, src) {
    this.video = video; this.container = container; this.src = src || video;
    this.ready = true;
    if (this._pend) { this._pend = false; this.form(); }
  }
  form() {
    if (this.state !== 'hidden') return;
    if (!this.ready) { this._pend = true; return; }
    this._go('intro');
  }
  // タップ：もう一度、奥へ落ちて、噴き出す
  tap() {
    if (this.state === 'hidden') this.form();
    else if (this.state === 'open') this._go('fall');
  }
  _go(s) { this.state = s; this.pt = 0; if (s === 'void') this.items.forEach((it) => { this._layout(it); it.bd = Math.random() * 0.6; }); }

  _sampleWhite() {
    const src = this.src; if (!src) return;
    const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
    if (!sw || !sh || (src.readyState !== undefined && src.readyState < 2)) return;
    const r = this.rect, s = this.white;
    const px = (s.x - r.x) / r.z * sw, py = ((1 - s.y) - r.y) / r.w * sh;
    try {
      this._cx.drawImage(src, Math.max(0, px - 8), Math.max(0, py - 8), 16, 16, 0, 0, 4, 4);
      const d = this._cx.getImageData(0, 0, 4, 4).data;
      let R = 0, G = 0, B = 0;
      for (let i = 0; i < 16; i++) { R += d[i * 4]; G += d[i * 4 + 1]; B += d[i * 4 + 2]; }
      const t = [R / 16 / 255, G / 16 / 255, B / 16 / 255], f = this.fogColor.value, e = this.exposure.value, k = 0.15;
      f.x += (t[0] - f.x) * k; f.y += (t[1] - f.y) * k; f.z += (t[2] - f.z) * k;
      // 立体の色は、紙の白（=1）に対する明るさに合わせる
      e.set(Math.min(1.1, f.x), Math.min(1.1, f.y), Math.min(1.1, f.z));
    } catch (err) { /* 読めないときはそのまま */ }
  }

  update(dt, camera) {
    this.uniforms.uTime.value += dt;
    const tt = this.uniforms.uTime.value;
    this.pt += dt;
    const T = this.T;
    if (this.state === 'intro' && this.pt >= T.intro) this._go('idle');
    else if (this.state === 'idle' && this.pt >= T.idle) this._go('fall');
    else if (this.state === 'fall' && this.pt >= T.fall + 0.4) this._go('void');
    else if (this.state === 'void' && this.pt >= T.void) this._go('burst');
    else if (this.state === 'burst' && this.pt >= T.burst) this._go('open');

    if (this.video && this.container) {
      const vr = this.video.getBoundingClientRect(), cr = this.container.getBoundingClientRect();
      this.rect.set((vr.left - cr.left) / cr.width, (vr.top - cr.top) / cr.height, vr.width / cr.width, vr.height / cr.height);
    } else this.rect.set(0, 0, 1, 1);
    if (camera) {
      this.group.updateWorldMatrix(true, false);
      this._v.set(-0.05, -0.31, 0).applyMatrix4(this.group.matrixWorld).project(camera);
      this.white.set(this._v.x * 0.5 + 0.5, this._v.y * 0.5 + 0.5);
    }
    if ((this._frame++ % 3) === 0) this._sampleWhite();

    // 窓の開き：はじめに、さっと開く。落ちて噴き出すあいだは開いたまま
    const st = this.state;
    this.open.value = st === 'hidden' ? 0 : (st === 'intro' ? smooth(0, 0.8, this.pt) : 1);
    this.uniforms.uForm.value = this.open.value;

    for (const it of this.items) {
      let x = it.x, y = it.y, z = it.zf, sc = 1, spin = 0, vis = st !== 'hidden';
      if (st === 'intro') sc = smooth(0, 0.6, this.pt - it.pop);
      else if (st === 'fall') {
        const p = clamp01((this.pt - it.fd) / 1.35), pe = p * p * p;
        z = it.zf - 3.2 * pe; x *= 1 - 0.4 * pe; y *= 1 - 0.4 * pe; spin = pe * 5;
      } else if (st === 'void') vis = false;
      else if (st === 'burst') {
        const q = clamp01((this.pt - it.bd) / 1.3), e = 1 - Math.pow(1 - q, 4);
        if (this.pt - it.bd <= 0) vis = false;
        z = -3.2 + (it.zf + 3.2) * e; x = it.x * (0.1 + 0.9 * e); y = it.y * (0.1 + 0.9 * e); spin = (1 - e) * 8;
        if (q >= 1) { const tb = this.pt - it.bd - 1.3; z += 0.018 * Math.exp(-3 * tb) * Math.sin(16 * tb); }
      }
      // 滞留：ゆっくり浮き沈みして、少しずつ流れる
      if (st === 'intro' || st === 'idle' || st === 'open' || st === 'burst') {
        const k = st === 'burst' ? 0.5 : 1;
        z += 0.012 * Math.sin(tt * 0.8 + it.ph) * k; x += 0.01 * Math.sin(tt * 0.5 + it.ph * 1.3) * k; y += 0.01 * Math.cos(tt * 0.45 + it.ph) * k;
      }
      const fog = clamp01(smooth(0.05, 1.2, -z) * 0.85 + smooth(1.2, 2.4, -z) * 0.15);
      if (fog > 0.999) vis = false;
      it.obj.visible = vis && sc > 0.001;
      if (!it.obj.visible) continue;
      it.obj.position.set(x, y, z);
      if (it.kind === 'cube') {
        it.obj.rotation.set(it.r[0] + tt * it.w[0] + spin * 0.7, it.r[1] + tt * it.w[1] + spin, it.r[2] + tt * it.w[2]);
        it.obj.scale.set(it.s * it.ax * sc, it.s * it.ay * sc, it.s * it.az * sc);
        it.fogU.value = fog;
      } else {
        it.obj.rotation.set(0.15 * Math.sin(tt * 0.4 + it.ph), 0.22 * Math.sin(tt * 0.33 + it.ph * 1.7) + spin * 0.6, 0);
        it.obj.scale.setScalar(it.s * sc);
        for (const u of it.fogUs) u.value = fog;
      }
    }
  }
}
