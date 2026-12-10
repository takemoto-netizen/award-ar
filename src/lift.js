// 紙の絵柄が、そのまま剥がれて浮き上がる演出。
// ・賞状画像の色面を、色ごとのかたまり（板）に切り分ける
// ・板に貼る絵は、画像ではなく「カメラ映像の、その場所の画素」。光の当たり方もピントも、本物の紙と同じになる
// ・板が抜けた跡には、紙色の当て板（映像の白い部分の色）を重ねて、元の絵を隠す
// 座標は MindAR のアンカー空間：原点は画像の中心、横幅が 1、+X が右、+Y が上、+Z が手前。
import * as THREE from 'three';
import { ASPECT } from './emerge.js';

const HEIGHTS = [0.030, 0.060, 0.090, 0.120]; // 青, 青緑, オレンジ, 赤（絵柄の重なり順）

const vert = /* glsl */ `
  uniform mat4 uGroupWorld;
  uniform vec2 uCenter;      // 板の「紙の上での」中心
  varying vec2 vUv;
  varying vec2 vScr;
  void main() {
    vUv = uv;
    // 紙の上にあったときの位置を画面に投影 → カメラ映像の、元の場所の画素を読む
    vec4 rest = uGroupWorld * vec4(uCenter + position.xy, 0.0, 1.0);
    vec4 rc = projectionMatrix * viewMatrix * rest;
    vScr = rc.xy / rc.w * 0.5 + 0.5;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const toVideo = /* glsl */ `
  uniform vec4 uRect;
  vec2 toVideo(vec2 s) { return vec2((s.x - uRect.x) / uRect.z, 1.0 - ((1.0 - s.y) - uRect.y) / uRect.w); }
`;

const fragFront = /* glsl */ `
  uniform sampler2D tVideo;
  uniform sampler2D uMask;
  uniform float uShade;
  varying vec2 vUv;
  varying vec2 vScr;
  ${toVideo}
  void main() {
    float a = smoothstep(0.35, 0.65, texture2D(uMask, vUv).a);
    if (a < 0.01) discard;
    vec3 c = texture2D(tVideo, toVideo(vScr)).rgb * uShade;
    gl_FragColor = vec4(c, a);
  }
`;

const fragSide = /* glsl */ `
  uniform sampler2D uMask;
  uniform vec3 uColor;
  uniform float uProg;
  varying vec2 vUv;
  void main() {
    float a = smoothstep(0.35, 0.65, texture2D(uMask, vUv).a);
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a * uProg);
  }
`;

const fragPatch = /* glsl */ `
  uniform sampler2D tVideo;
  uniform sampler2D uMask;
  uniform vec2 uWhite;     // 賞状の白い部分の、画面上の位置
  uniform float uProg;
  uniform sampler2D uPlate;   // 色面が無かったときの紙面（元の絵から作る）
  uniform vec3 uPlateWhite;   // 上の白い部分の色
  uniform vec4 uBox;          // この板の 中心x, 中心y, 幅, 高さ（紙の座標）
  varying vec2 vUv;
  ${toVideo}
  void main() {
    float a = smoothstep(0.05, 0.4, texture2D(uMask, vUv).a);
    if (a < 0.01 || uProg < 0.01) discard;
    vec3 c = vec3(0.0);
    for (int i = 0; i < 5; i++) {
      vec2 o = vec2(float(i) - 2.0, mod(float(i) * 2.0, 5.0) - 2.0) * 0.004;
      c += texture2D(tVideo, toVideo(uWhite + o)).rgb;
    }
    // 映像の白の色 × （この場所の紙面 / 白い部分の紙面）＝ 灰色の帯も含めて、いまの光の下の紙の色
    vec2 iw = vec2(uBox.x + (vUv.x - 0.5) * uBox.z + 0.5, 0.5 + (uBox.y + (vUv.y - 0.5) * uBox.w) / ${ASPECT.toFixed(5)});
    vec3 plate = texture2D(uPlate, iw).rgb;
    gl_FragColor = vec4(c / 5.0 * plate / max(uPlateWhite, vec3(0.05)), a * uProg);
  }
`;

const fragShadow = /* glsl */ `
  uniform sampler2D uMask;
  uniform float uProg;
  varying vec2 vUv;
  void main() {
    float a = 0.0;
    for (int i = 0; i < 9; i++) {
      vec2 o = vec2(mod(float(i), 3.0) - 1.0, floor(float(i) / 3.0) - 1.0) * 0.07;
      a += texture2D(uMask, vUv + o).a;
    }
    gl_FragColor = vec4(0.0, 0.0, 0.0, a / 9.0 * 0.22 * uProg);
  }
`;

function loadImage(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 画素の色から、色の種類を決める。0:青 1:青緑 2:オレンジ 3:赤。色が薄い（紙・影・黒）は -1
function classify(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx < 60 || (mx - mn) / mx < 0.25) return -1;
  if (r > b + 40) return (g > 0.42 * r) ? 2 : 3;
  return (g / Math.max(b, 1) > 0.75) ? 1 : 0;
}

export class PaperLift {
  static async load(url, { step = 4 } = {}) {
    const img = await loadImage(url);
    const W = img.width, Ht = img.height;
    const fc = document.createElement('canvas'); fc.width = W; fc.height = Ht;
    const fx = fc.getContext('2d', { willReadFrequently: true });
    fx.drawImage(img, 0, 0);
    const full = fx.getImageData(0, 0, W, Ht).data;

    // 粗い格子で、色のかたまり（連結成分）を探す
    const gw = Math.floor(W / step), gh = Math.floor(Ht / step);
    const gc = document.createElement('canvas'); gc.width = gw; gc.height = gh;
    const gx = gc.getContext('2d', { willReadFrequently: true });
    gx.drawImage(img, 0, 0, gw, gh);
    const gd = gx.getImageData(0, 0, gw, gh).data;
    const cls = new Int8Array(gw * gh).fill(-1);
    for (let i = 0; i < gw * gh; i++) cls[i] = classify(gd[i * 4], gd[i * 4 + 1], gd[i * 4 + 2]);
    const lab = new Int16Array(gw * gh).fill(-1);
    const comps = [];
    for (let s = 0; s < gw * gh; s++) {
      if (cls[s] < 0 || lab[s] >= 0) continue;
      const id = comps.length, c = cls[s];
      const comp = { id, cls: c, n: 0, minx: gw, maxx: 0, miny: gh, maxy: 0, r: 0, g: 0, b: 0 };
      const stack = [s]; lab[s] = id;
      while (stack.length) {
        const i = stack.pop(), x = i % gw, y = (i / gw) | 0;
        comp.n++; comp.minx = Math.min(comp.minx, x); comp.maxx = Math.max(comp.maxx, x);
        comp.miny = Math.min(comp.miny, y); comp.maxy = Math.max(comp.maxy, y);
        comp.r += gd[i * 4]; comp.g += gd[i * 4 + 1]; comp.b += gd[i * 4 + 2];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const j = ny * gw + nx;
          if (cls[j] === c && lab[j] < 0) { lab[j] = id; stack.push(j); }
        }
      }
      comps.push(comp);
    }

    const pieces = [];
    for (const c of comps) {
      if (c.n < 25) continue;
      const x0 = Math.max(0, (c.minx - 1) * step - 8), x1 = Math.min(W, (c.maxx + 2) * step + 8);
      const y0 = Math.max(0, (c.miny - 1) * step - 8), y1 = Math.min(Ht, (c.maxy + 2) * step + 8);
      const bw = x1 - x0, bh = y1 - y0;
      const mc = document.createElement('canvas'); mc.width = bw; mc.height = bh;
      const mctx = mc.getContext('2d');
      const md = mctx.createImageData(bw, bh);
      const near = (cx, cy) => {   // 格子の周り 1 マスにこのかたまりがあるか
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && lab[ny * gw + nx] === c.id) return true;
        }
        return false;
      };
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const cx = Math.min(gw - 1, (x / step) | 0), cy = Math.min(gh - 1, (y / step) | 0);
        if (!near(cx, cy)) continue;
        const i = (y * W + x) * 4, r = full[i], g = full[i + 1], b = full[i + 2];
        if (classify(r, g, b) !== c.cls) continue;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const a = smooth(0.25, 0.5, (mx - mn) / mx);
        const o = ((y - y0) * bw + (x - x0)) * 4;
        md.data[o] = md.data[o + 1] = md.data[o + 2] = 255; md.data[o + 3] = Math.round(a * 255);
      }
      mctx.putImageData(md, 0, 0);
      // 当て板・影用：マスクを少し太らせる（縁の元の絵がはみ出さないように）
      const dc = document.createElement('canvas'); dc.width = bw; dc.height = bh;
      const dctx = dc.getContext('2d');
      for (const [dx, dy] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, 3], [3, -3], [-3, -3], [6, 0], [-6, 0], [0, 6], [0, -6]]) dctx.drawImage(mc, dx, dy);
      const tex = (cv) => { const t = new THREE.CanvasTexture(cv); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; return t; };
      pieces.push({
        cls: c.cls, bw, bh, cx: (x0 + bw / 2) / W - 0.5, cy: (Ht / 2 - (y0 + bh / 2)) / W,
        mask: tex(mc), maskD: tex(dc),
        color: [c.r / c.n / 255, c.g / c.n / 255, c.b / c.n / 255],
        W,
      });
    }
    // 紙面だけの絵：色面（と、その縁）を消して、まわりの色を内側へ広げて埋める
    const bad = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (cls[y * gw + x] >= 0) {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < gw && ny < gh) bad[ny * gw + nx] = 1;
      }
    }
    const pc = new Float32Array(gw * gh * 3), have = new Uint8Array(gw * gh);
    for (let i = 0; i < gw * gh; i++) if (!bad[i]) { have[i] = 1; pc[i * 3] = gd[i * 4]; pc[i * 3 + 1] = gd[i * 4 + 1]; pc[i * 3 + 2] = gd[i * 4 + 2]; }
    for (let pass = 0; pass < 200; pass++) {
      const add = [];
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        const i = y * gw + x; if (have[i]) continue;
        let n = 0, r = 0, g = 0, b = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const j = ny * gw + nx; if (!have[j]) continue;
          n++; r += pc[j * 3]; g += pc[j * 3 + 1]; b += pc[j * 3 + 2];
        }
        if (n) add.push(i, r / n, g / n, b / n);
      }
      if (!add.length) break;
      for (let k = 0; k < add.length; k += 4) { const i = add[k]; have[i] = 1; pc[i * 3] = add[k + 1]; pc[i * 3 + 1] = add[k + 2]; pc[i * 3 + 2] = add[k + 3]; }
    }
    const plc = document.createElement('canvas'); plc.width = gw; plc.height = gh;
    const plx = plc.getContext('2d'), pid = plx.createImageData(gw, gh);
    for (let i = 0; i < gw * gh; i++) { pid.data[i * 4] = pc[i * 3]; pid.data[i * 4 + 1] = pc[i * 3 + 1]; pid.data[i * 4 + 2] = pc[i * 3 + 2]; pid.data[i * 4 + 3] = 255; }
    plx.putImageData(pid, 0, 0);
    const plate = new THREE.CanvasTexture(plc); plate.minFilter = THREE.LinearFilter; plate.magFilter = THREE.LinearFilter; plate.generateMipmaps = false;
    // 紙色を取る場所（-0.05, -0.31）の、紙面の色
    const wi = Math.min(gh - 1, Math.max(0, Math.round((0.5 + 0.31 / ASPECT) * gh))) * gw + Math.min(gw - 1, Math.round(0.45 * gw));
    const plateWhite = new THREE.Vector3(pc[wi * 3] / 255, pc[wi * 3 + 1] / 255, pc[wi * 3 + 2] / 255);
    return new PaperLift(pieces, { plate, plateWhite });
  }

  constructor(pieces, { plate, plateWhite }) {
    this.count = pieces.length;
    this.group = new THREE.Group();
    this.uniforms = { uTime: { value: 0 }, uForm: { value: 0 }, uViewH: { value: 800 } };
    this.shared = {
      tVideo: { value: null }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uGroupWorld: { value: this.group.matrixWorld }, uWhite: { value: new THREE.Vector2(0.5, 0.2) },
    };
    this.video = null; this.container = null;
    this.ready = false; this._pend = false;
    const R = Math.random;
    this.items = pieces.map((p) => {
      const w = p.bw / p.W, h = p.bh / p.W;
      const geo = new THREE.PlaneGeometry(w, h);
      const center = { value: new THREE.Vector2(p.cx, p.cy) };
      const mk = (frag, extra, order) => {
        const m = new THREE.ShaderMaterial({
          vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
          uniforms: { uGroupWorld: this.shared.uGroupWorld, uCenter: center, ...extra },
        });
        return m;
      };
      const front = mk(fragFront, { tVideo: this.shared.tVideo, uRect: this.shared.uRect, uMask: { value: p.mask }, uShade: { value: 1 } });
      front.depthWrite = true;
      const sideProg = { value: 0 };
      const sideMat = mk(fragSide, { uMask: { value: p.mask }, uColor: { value: new THREE.Color(p.color[0] * 0.6, p.color[1] * 0.6, p.color[2] * 0.6) }, uProg: sideProg });
      sideMat.depthWrite = true;
      const patchProg = { value: 0 };
      const patchMat = mk(fragPatch, { tVideo: this.shared.tVideo, uRect: this.shared.uRect, uWhite: this.shared.uWhite, uMask: { value: p.maskD }, uProg: patchProg,
        uPlate: { value: plate }, uPlateWhite: { value: plateWhite }, uBox: { value: new THREE.Vector4(p.cx, p.cy, w, h) } });
      const shadowProg = { value: 0 };
      const shadowMat = mk(fragShadow, { uMask: { value: p.maskD }, uProg: shadowProg });

      const pg = new THREE.Group();
      const frontMesh = new THREE.Mesh(geo, front); frontMesh.renderOrder = 3;
      pg.add(frontMesh);
      for (let k = 1; k <= 3; k++) { const s = new THREE.Mesh(geo, sideMat); s.position.z = -0.005 * k; s.renderOrder = 2; pg.add(s); }
      const patch = new THREE.Mesh(geo, patchMat); patch.position.set(p.cx, p.cy, 0.0006); patch.renderOrder = 1;
      const shadow = new THREE.Mesh(geo, shadowMat); shadow.position.set(p.cx, p.cy, 0.0008); shadow.renderOrder = 0;
      for (const m of [pg, patch, shadow, frontMesh]) m.frustumCulled = false;
      this.group.add(shadow, patch, pg);
      const hBase = HEIGHTS[p.cls] * (0.85 + 0.3 * R());
      return {
        p, pg, patch, shadow, front, sideProg, patchProg, shadowProg, shade: front.uniforms.uShade,
        h: hBase, ph: R() * 6.28, half: Math.max(w, h) / 2,
        dist: Math.min(Math.hypot(p.cx + 0.5, p.cy - 0.3537), Math.hypot(p.cx - 0.5, p.cy + 0.3537)),
        delay: R() * 0.1,
      };
    });

    this.state = 'hidden';
    this.t0 = 0; this.T_FORM = 3.4; this.T_CLOSE = 2.4;
    this._v = new THREE.Vector3();
    this._L = new THREE.Vector3(-0.39, 0.49, 0.78);
  }

  // カメラ映像（テクスチャ）と、その表示範囲を教える。デモでは video / container は null
  setVideo(tex, video, container) {
    this.shared.tVideo.value = tex; this.video = video; this.container = container;
    this.ready = true;
    if (this._pend) { this._pend = false; this.form(); }
  }

  form() {
    if (this.state !== 'hidden') return;
    if (!this.ready) { this._pend = true; return; }
    this.state = 'forming'; this.t0 = this.uniforms.uTime.value;
  }
  // タップ：浮き上がる ⇄ 紙面に戻る
  tap() {
    const t = this.uniforms.uTime.value;
    if (this.state === 'hidden') this.form();
    else if (this.state === 'open') { this.state = 'closing'; this.t0 = t; }
  }

  update(dt, camera) {
    const u = this.uniforms;
    u.uTime.value += dt;
    const t = u.uTime.value - this.t0, tt = u.uTime.value;
    if (this.state === 'forming') {
      u.uForm.value = Math.min(1, t / this.T_FORM);
      if (t >= this.T_FORM) this.state = 'open';
    } else if (this.state === 'closing') {
      u.uForm.value = Math.max(0, 1 - t / this.T_CLOSE);
      if (t >= this.T_CLOSE) this.state = 'hidden';
    }
    // 映像の表示範囲
    if (this.video && this.container) {
      const vr = this.video.getBoundingClientRect(), cr = this.container.getBoundingClientRect();
      this.shared.uRect.value.set((vr.left - cr.left) / cr.width, (vr.top - cr.top) / cr.height, vr.width / cr.width, vr.height / cr.height);
    } else this.shared.uRect.value.set(0, 0, 1, 1);
    // 紙色を取る場所（賞状の白い部分）の画面上の位置
    if (camera) {
      this.group.updateWorldMatrix(true, false);
      this._v.set(-0.05, -0.31, 0).applyMatrix4(this.group.matrixWorld).project(camera);
      this.shared.uWhite.value.set(this._v.x * 0.5 + 0.5, this._v.y * 0.5 + 0.5);
    }

    const F = u.uForm.value, s = 1.70158;
    for (const it of this.items) {
      const p = it.p;
      const x = Math.min(1, Math.max(0, (F - (it.dist * 0.5 + it.delay)) / 0.55));
      const e = x * x * (3 - 2 * x);
      const vis = e > 0.001;
      it.pg.visible = it.patch.visible = it.shadow.visible = vis;
      if (!vis) { it.sideProg.value = 0; it.patchProg.value = 0; continue; }
      const ez = 1 + (s + 1) * Math.pow(e - 1, 3) + s * Math.pow(e - 1, 2);   // 少し飛び出してから落ち着く
      const ph = it.ph, h = it.h * ez;
      const amp = Math.min(0.5, Math.max(0.15, it.h / it.half));
      const rx = amp * 0.9 * Math.sin(tt * 0.9 + ph) * e, ry = amp * 0.9 * Math.cos(tt * 0.8 + ph * 1.7) * e, rz = 0.10 * Math.sin(tt * 0.5 + ph * 2) * e;
      it.pg.position.set(p.cx + 0.02 * Math.sin(tt * 0.7 + ph) * e, p.cy + 0.02 * Math.cos(tt * 0.6 + ph * 1.3) * e, h + 0.010 * Math.sin(tt * 1.3 + ph) * e);
      it.pg.rotation.set(rx, ry, rz);
      // 向きによる明るさ（左上からの光）
      const nx = Math.sin(ry), ny = -Math.sin(rx), nz = Math.cos(rx) * Math.cos(ry);
      const dot = this._L.x * nx + this._L.y * ny + this._L.z * nz;
      it.shade.value = 1 + 0.5 * (dot - 0.78);
      it.sideProg.value = smooth(0, 0.3, e);
      it.patchProg.value = smooth(0, 0.12, e);
      it.shadowProg.value = e;
      it.shadow.position.set(p.cx + h * 0.45, p.cy - h * 0.45, 0.0008);
    }
  }
}
