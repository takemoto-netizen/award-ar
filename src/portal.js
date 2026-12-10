// 賞状を「奥の空間をのぞく窓」として扱う演出。
// ・絵柄の部分が窓になり、奥に壁と、角丸の立方体（柱）が、奥行きを持って重なって見える
// ・立方体は本物の立体（押し出し）。影は、奥の壁に落ちる影として描くので、紙に影が残らない
// ・窓の外（賞状の文字や余白）は、本物の紙のまま。窓の外へ立体がはみ出さないよう、見えない板で隠す
// 座標は MindAR のアンカー空間：原点は画像の中心、横幅が 1、+X が右、+Y が上、+Z が手前（紙面が z=0）。奥は負。
import * as THREE from 'three';
import { ASPECT } from './emerge.js';

const WALL = -0.22;                       // 奥の壁の深さ
const DZ = [0.14, 0.10, 0.06, 0.02];      // 立方体の前面の深さ：青（最奥）, 青緑, オレンジ, 赤（最前）
const CUE = [0.78, 0.86, 0.94, 1.0];      // 奥ほど少し暗く
const BEVEL = 0.005;

const vertPlane = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

const vertOcc = /* glsl */ `
  varying vec2 vP;
  void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// 窓の外（と、紙の外）を隠す：窓のところだけ穴をあける。色は出さず、奥行きだけを書く
const fragOcc = /* glsl */ `
  uniform sampler2D uWin;
  varying vec2 vP;
  void main() {
    vec2 uv = vec2(vP.x + 0.5, vP.y / ${ASPECT.toFixed(5)} + 0.5);
    if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0 && texture2D(uWin, uv).a > 0.04) discard;
    gl_FragColor = vec4(0.0);
  }
`;

// 窓の壁：賞状の紙の色（絵柄が無かったときの紙面 × いまの光の強さ）
const fragWall = /* glsl */ `
  uniform sampler2D uMask;
  uniform sampler2D uPlate;
  uniform vec3 uExposure;
  uniform vec4 uBox;
  uniform float uProg;
  varying vec2 vUv;
  void main() {
    float a = texture2D(uMask, vUv).a * uProg;
    if (a < 0.003) discard;
    vec2 iw = vec2(uBox.x + (vUv.x - 0.5) * uBox.z + 0.5, 0.5 + (uBox.y + (vUv.y - 0.5) * uBox.w) / ${ASPECT.toFixed(5)});
    gl_FragColor = vec4(texture2D(uPlate, iw).rgb * uExposure, a);
  }
`;

// 奥の壁に落ちる影（ぼかす）
const fragShadow = /* glsl */ `
  uniform sampler2D uMask;
  uniform float uProg;
  varying vec2 vUv;
  void main() {
    float a = 0.0;
    for (int i = 0; i < 9; i++) {
      vec2 o = vec2(mod(float(i), 3.0) - 1.0, floor(float(i) / 3.0) - 1.0) * 0.06;
      a += texture2D(uMask, vUv + o).a;
    }
    gl_FragColor = vec4(0.0, 0.0, 0.0, a / 9.0 * 0.3 * uProg);
  }
`;

const vertCube = /* glsl */ `
  varying vec3 vN;
  void main() { vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const fragCube = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uExposure;
  uniform float uCue;
  varying vec3 vN;
  void main() {
    vec3 L = normalize(vec3(-0.4, 0.5, 0.8));
    float d = max(dot(normalize(vN), L), 0.0);
    float lit = 0.40 + 0.60 * d / 0.78;
    gl_FragColor = vec4(min(uColor * uExposure * uCue * lit, vec3(1.0)), 1.0);
  }
`;

function loadImage(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function classify(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx < 60 || (mx - mn) / mx < 0.25) return -1;
  if (r > b + 40) return (g > 0.42 * r) ? 2 : 3;
  return (g / Math.max(b, 1) > 0.75) ? 1 : 0;
}

function convexHull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  const up = [];
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up);
}

export class PaperPortal {
  static async load(url, { step = 4 } = {}) {
    const img = await loadImage(url);
    const W = img.width, Ht = img.height;
    const fc = document.createElement('canvas'); fc.width = W; fc.height = Ht;
    const fctx = fc.getContext('2d', { willReadFrequently: true });
    fctx.drawImage(img, 0, 0);
    const full = fctx.getImageData(0, 0, W, Ht).data;

    // 色のかたまり（連結成分）を探す
    const gw = Math.floor(W / step), gh = Math.floor(Ht / step);
    const gc = document.createElement('canvas'); gc.width = gw; gc.height = gh;
    const gctx = gc.getContext('2d', { willReadFrequently: true });
    gctx.drawImage(img, 0, 0, gw, gh);
    const gd = gctx.getImageData(0, 0, gw, gh).data;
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

    const winCanvas = document.createElement('canvas'); winCanvas.width = W; winCanvas.height = Ht;
    const winCtx = winCanvas.getContext('2d');
    const PAD = 20, EXT = 160;
    const pieces = [];
    for (const c of comps) {
      if (c.n < 25) continue;
      const x0 = Math.max(0, (c.minx - 1) * step - PAD), x1 = Math.min(W, (c.maxx + 2) * step + PAD);
      const y0 = Math.max(0, (c.miny - 1) * step - PAD), y1 = Math.min(Ht, (c.maxy + 2) * step + PAD);
      const bw = x1 - x0, bh = y1 - y0;
      const mc = document.createElement('canvas'); mc.width = bw; mc.height = bh;
      const mctx = mc.getContext('2d');
      const md = mctx.createImageData(bw, bh);
      const near = (cx, cy) => {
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

      // 立体の輪郭：マスクの縁の点を集めて、凸包にする（角丸の四角は凸。他の色に隠れた部分も補える）
      const A = (x, y) => (x < 0 || y < 0 || x >= bw || y >= bh) ? 0 : md.data[(y * bw + x) * 4 + 3];
      const pts = [];
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        if (A(x, y) < 128) continue;
        if (A(x - 1, y) >= 128 && A(x + 1, y) >= 128 && A(x, y - 1) >= 128 && A(x, y + 1) >= 128) continue;
        const px = x0 + x, py = y0 + y;
        pts.push([px, py]);
        if (px <= 3) pts.push([px - EXT, py]);
        if (px >= W - 4) pts.push([px + EXT, py]);
        if (py <= 3) pts.push([px, py - EXT]);
        if (py >= Ht - 4) pts.push([px, py + EXT]);
      }
      if (pts.length < 8) continue;
      const hull = convexHull(pts);
      if (hull.length < 3) continue;
      const pcx = x0 + bw / 2, pcy = y0 + bh / 2;
      const shape = new THREE.Shape(hull.map(([px, py]) => new THREE.Vector2((px - pcx) / W, -(py - pcy) / W)));

      // 窓のマスク：マスクを太らせて、縁をぼかす（元の絵の縁や、印刷された影も窓の中に入れる）
      const wc = document.createElement('canvas'); wc.width = bw; wc.height = bh;
      const wctx = wc.getContext('2d');
      wctx.drawImage(mc, 0, 0);
      wctx.globalAlpha = 0.3;
      for (const r of [3, 6, 9, 12, 15, 18]) for (let k = 0; k < 12; k++) {
        const a = k / 12 * Math.PI * 2;
        wctx.drawImage(mc, Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r));
      }
      winCtx.drawImage(wc, x0, y0);
      const tex = (cv) => { const t = new THREE.CanvasTexture(cv); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; return t; };
      pieces.push({
        cls: c.cls, bw, bh, W, shape, cx: pcx / W - 0.5, cy: (Ht / 2 - pcy) / W,
        mask: tex(mc), maskW: tex(wc),
        color: [c.r / c.n / 255, c.g / c.n / 255, c.b / c.n / 255],
      });
    }
    const winTex = new THREE.CanvasTexture(winCanvas); winTex.minFilter = THREE.LinearFilter; winTex.generateMipmaps = false;

    // 紙面だけの絵：色面（と縁）を消して、まわりの色を内側へ広げて埋める
    const bad = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (cls[y * gw + x] >= 0) {
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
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
    const wi = Math.min(gh - 1, Math.max(0, Math.round((0.5 + 0.31 / ASPECT) * gh))) * gw + Math.min(gw - 1, Math.round(0.45 * gw));
    const plateWhite = new THREE.Vector3(pc[wi * 3] / 255, pc[wi * 3 + 1] / 255, pc[wi * 3 + 2] / 255);
    return new PaperPortal(pieces, { plate, plateWhite, winTex });
  }

  constructor(pieces, { plate, plateWhite, winTex }) {
    this.count = pieces.length;
    this.group = new THREE.Group();
    this.uniforms = { uTime: { value: 0 }, uForm: { value: 0 }, uViewH: { value: 800 } };
    this.exposure = { value: new THREE.Vector3(1, 1, 1) };
    this.plateWhite = plateWhite;
    this.white = new THREE.Vector2(0.5, 0.2);       // 紙色を取る場所の、画面上の位置
    this.rect = new THREE.Vector4(0, 0, 1, 1);
    this.video = null; this.container = null; this.src = null;
    this.ready = false; this._pend = false; this._frame = 0;
    this._cv = document.createElement('canvas'); this._cv.width = this._cv.height = 4;
    this._cx = this._cv.getContext('2d', { willReadFrequently: true });

    // 窓の外を隠す板（大きく取る）
    const occ = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShaderMaterial({
      vertexShader: vertOcc, fragmentShader: fragOcc, uniforms: { uWin: { value: winTex } },
      colorWrite: false, depthWrite: true, depthTest: true,
    }));
    occ.renderOrder = -10; occ.frustumCulled = false;
    this.group.add(occ);

    const R = Math.random;
    const BEVEL_T = BEVEL, DEPTH = -WALL - 0.012;     // 立体の押し出しの長さ
    this.depthTotal = DEPTH + BEVEL_T;
    this.items = pieces.map((p) => {
      const w = p.bw / p.W, h = p.bh / p.W;
      const planeGeo = new THREE.PlaneGeometry(w, h);
      const common = { transparent: true, depthWrite: false, depthTest: true };
      const wallProg = { value: 0 }, shProg = { value: 0 };
      const wallMat = new THREE.ShaderMaterial({
        vertexShader: vertPlane, fragmentShader: fragWall, ...common,
        uniforms: { uMask: { value: p.maskW }, uPlate: { value: plate }, uExposure: this.exposure, uBox: { value: new THREE.Vector4(p.cx, p.cy, w, h) }, uProg: wallProg },
      });
      const wall = new THREE.Mesh(planeGeo, wallMat); wall.position.set(p.cx, p.cy, -0.0003); wall.renderOrder = 1;
      const shMat = new THREE.ShaderMaterial({ vertexShader: vertPlane, fragmentShader: fragShadow, ...common, uniforms: { uMask: { value: p.mask }, uProg: shProg } });
      const shadow = new THREE.Mesh(planeGeo, shMat); shadow.position.set(p.cx, p.cy, WALL + 0.001); shadow.renderOrder = 2;

      const geo = new THREE.ExtrudeGeometry(p.shape, {
        depth: DEPTH, bevelEnabled: true, bevelThickness: BEVEL_T, bevelSize: BEVEL, bevelOffset: -BEVEL, bevelSegments: 2, curveSegments: 1,
      });
      const cubeMat = new THREE.ShaderMaterial({
        vertexShader: vertCube, fragmentShader: fragCube, transparent: true, depthWrite: true, depthTest: true,
        uniforms: { uColor: { value: new THREE.Vector3(...p.color) }, uExposure: this.exposure, uCue: { value: CUE[p.cls] } },
      });
      const cube = new THREE.Mesh(geo, cubeMat); cube.position.set(p.cx, p.cy, WALL); cube.renderOrder = 5;
      for (const m of [wall, shadow, cube]) m.frustumCulled = false;
      this.group.add(wall, shadow, cube);
      return {
        p, wall, shadow, cube, wallProg, shProg,
        dz: DZ[p.cls] * (0.85 + 0.3 * R()), ph: R() * 6.28,
        dist: Math.min(Math.hypot(p.cx + 0.5, p.cy - 0.3537), Math.hypot(p.cx - 0.5, p.cy + 0.3537)),
        delay: R() * 0.1,
      };
    });

    this.state = 'hidden';
    this.t0 = 0; this.T_FORM = 3.4; this.T_CLOSE = 2.4;
    this._v = new THREE.Vector3();
  }

  // video / container: AR のカメラ映像と、その表示場所。src: 紙の色を読む元（映像、またはデモの画像）
  setVideo(tex, video, container, src) {
    this.video = video; this.container = container; this.src = src || video;
    this.ready = true;
    if (this._pend) { this._pend = false; this.form(); }
  }

  form() {
    if (this.state !== 'hidden') return;
    if (!this.ready) { this._pend = true; return; }
    this.state = 'forming'; this.t0 = this.uniforms.uTime.value;
  }
  // タップ：窓が開く ⇄ 閉じる
  tap() {
    const t = this.uniforms.uTime.value;
    if (this.state === 'hidden') this.form();
    else if (this.state === 'open') { this.state = 'closing'; this.t0 = t; }
  }

  // 賞状の白い部分の色を読んで、壁と立方体の明るさを、いまの光に合わせる
  _sampleExposure() {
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
      const pw = this.plateWhite, e = this.exposure.value, k = 0.15;
      const tr = Math.min(2, Math.max(0.3, R / 16 / 255 / Math.max(pw.x, 0.05)));
      const tg = Math.min(2, Math.max(0.3, G / 16 / 255 / Math.max(pw.y, 0.05)));
      const tb = Math.min(2, Math.max(0.3, B / 16 / 255 / Math.max(pw.z, 0.05)));
      e.x += (tr - e.x) * k; e.y += (tg - e.y) * k; e.z += (tb - e.z) * k;
    } catch (err) { /* 読めないときは、そのまま */ }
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
    if (this.video && this.container) {
      const vr = this.video.getBoundingClientRect(), cr = this.container.getBoundingClientRect();
      this.rect.set((vr.left - cr.left) / cr.width, (vr.top - cr.top) / cr.height, vr.width / cr.width, vr.height / cr.height);
    } else this.rect.set(0, 0, 1, 1);
    if (camera) {
      this.group.updateWorldMatrix(true, false);
      this._v.set(-0.05, -0.31, 0).applyMatrix4(this.group.matrixWorld).project(camera);
      this.white.set(this._v.x * 0.5 + 0.5, this._v.y * 0.5 + 0.5);
    }
    if ((this._frame++ % 3) === 0) this._sampleExposure();

    const F = u.uForm.value, s = 1.70158;
    for (const it of this.items) {
      const p = it.p;
      const x = Math.min(1, Math.max(0, (F - (it.dist * 0.5 + it.delay)) / 0.55));
      const e = x * x * (3 - 2 * x);
      const vis = e > 0.001;
      it.wall.visible = it.shadow.visible = it.cube.visible = vis;
      if (!vis) { it.wallProg.value = 0; it.shProg.value = 0; continue; }
      const ez = 1 + (s + 1) * Math.pow(e - 1, 3) + s * Math.pow(e - 1, 2);   // 少し行き過ぎてから落ち着く
      // 前面の深さ：窓のすぐ奥から、色ごとの深さへ沈む。立ち上がったあとも、ゆっくり出入りする
      const front = -0.007 - it.dz * ez - 0.012 * Math.sin(tt * 0.8 + it.ph) * e;
      it.cube.scale.z = Math.max(0.05, (front - WALL) / this.depthTotal);
      it.cube.position.set(p.cx + 0.004 * Math.sin(tt * 0.6 + it.ph) * e, p.cy + 0.004 * Math.cos(tt * 0.5 + it.ph * 1.3) * e, WALL);
      it.wallProg.value = smooth(0, 0.15, e);
      it.shProg.value = e;
      const hgt = front - WALL;       // 壁から前面までの高さ：影のずれの大きさ
      it.shadow.position.set(p.cx + hgt * 0.28, p.cy - hgt * 0.28, WALL + 0.001);
    }
  }
}
