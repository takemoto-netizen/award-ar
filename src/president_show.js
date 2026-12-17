// 社長の演出：金色の粒が社長の形に集まる → 本体に切り替わる → 両手を構える → 手の上にトロフィーが粒で現れる
//            → 両腕を開く → トロフィーが大きくなり、社長は粒になって消える
// 座標は root（AR ではマーカーに立たせた枠）の中。社長の身長が 1 に近い単位で、粒もその中で動かす。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FPS = 24;
// [演出の秒, 動きのフレーム]。フレームは Blender の番号（1〜229）。
//   1〜20 素立ち / 20〜45 腕を上げて構える / 45〜164 構え(元の 1〜120) / 168〜206 両腕を開く / 〜229 開いたまま
const KNOTS = [[2.0, 1], [2.8, 20], [3.85, 45], [7.0, 164], [7.2, 168], [8.8, 206], [9.8, 229]];
const T = {
  build: 2.6,            // 粒が社長の形に集まる長さ
  meshFrom: 1.3, meshTo: 3.2,   // 本体が下から現れる区間
  trophyFrom: 3.9, trophyLen: 2.8,
  growFrom: 8.8, growLen: 2.4,
  disFrom: 9.3, disLen: 2.6,
};
const TROPHY_H = 0.18;       // 構えのときのトロフィーの高さ（社長の身長 = 1）
const TROPHY_GROW = 4.5;     // 最後の倍率
const TROPHY_DROP = 0.19;    // 大きくなるとき、底が下がる量（下へも広がる）

const ss01 = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const clamp01 = (x) => Math.min(1, Math.max(0, x));

function clipFrameAt(t) {
  if (t <= KNOTS[0][0]) return KNOTS[0][1];
  for (let i = 1; i < KNOTS.length; i++) {
    if (t <= KNOTS[i][0]) { const [t0, f0] = KNOTS[i - 1], [t1, f1] = KNOTS[i]; return f0 + (f1 - f0) * (t - t0) / (t1 - t0); }
  }
  return KNOTS[KNOTS.length - 1][1];
}

// ---------- 粒の見た目（金色） ----------
const GOLD_GLSL = /* glsl */ `
  vec3 goldOf(float pk) {
    return pk < 0.45 ? vec3(1.0, 0.80, 0.33) : (pk < 0.75 ? vec3(1.0, 0.68, 0.20) : (pk < 0.9 ? vec3(1.0, 0.95, 0.85) : vec3(0.95, 0.85, 0.55)));
  }
  float ss(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
`;
const FRAG = /* glsl */ `
  varying vec3 vCol; varying float vA;
  void main() {
    vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
    if (r > 1.0) discard;
    float a = exp(-r * r * 3.0) * vA * 0.8;
    vec3 c = mix(vCol, vec3(1.0, 0.97, 0.88), 0.3 * smoothstep(0.5, 0.0, r));
    gl_FragColor = vec4(c, a);
  }
`;
const SIZE_GLSL = /* glsl */ `
  float worldScale = length(modelViewMatrix[0].xyz);
  float px = uSize * worldScale * (uViewH * 0.5) * projectionMatrix[1][1] / max(-mv.z, 1e-3);
`;

const VERT_PRES = /* glsl */ `
  uniform float uTime, uBuild, uBuildH, uDis, uSize, uViewH;
  attribute vec4 aRand; attribute float aH; attribute float aK;
  varying vec3 vCol; varying float vA;
  ${GOLD_GLSL}
  void main() {
    float arr = clamp((uBuild - aH * 0.75 - aRand.x * 0.25) / 0.5, 0.0, 1.0);
    float e = ss(arr); float sw = sin(3.14159 * e);
    vec3 dir = normalize(aRand.xyz * 2.0 - 1.0 + vec3(0.0001, 0.3, 0.0));
    vec3 start = position + dir * (0.35 + 0.75 * aRand.w) + vec3(0.0, -0.25, 0.0);
    vec3 p = mix(start, position, e);
    p += sw * 0.05 * vec3(sin(uTime * 3.0 + aRand.x * 20.0), cos(uTime * 2.5 + aRand.y * 20.0), sin(uTime * 2.7 + aRand.z * 20.0));
    float a = ss(arr * 8.0) * (1.0 - ss((uBuildH - aH) / 0.25));
    if (uDis > 0.0) {
      float rel = clamp((uDis * 1.5 - (1.0 - aH) * 0.9 - aRand.y * 0.2) / 0.5, 0.0, 1.0);
      vec3 d2 = normalize(aRand.zwx * 2.0 - 1.0 + vec3(0.0, 0.0, 0.0001));
      p = position + (d2 * (0.15 + 0.5 * aRand.w) + vec3(0.0, 0.25 + 0.7 * aRand.z, 0.0)) * rel * rel
        + 0.04 * rel * vec3(sin(uTime * 2.0 + aRand.x * 30.0), 0.0, cos(uTime * 2.2 + aRand.y * 30.0));
      a = ss(rel * 8.0) * (1.0 - ss((rel - 0.5) / 0.5));
      sw = 0.8 * sin(3.14159 * rel);
    }
    float tw = 0.75 + 0.25 * sin(uTime * (3.0 + aRand.x * 4.0) + aRand.y * 30.0);
    vCol = goldOf(aRand.w) * (0.9 + 0.5 * sw) * tw;
    vA = a * aK;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = a < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
    ${SIZE_GLSL}
    gl_PointSize = clamp(px * (0.8 + 0.6 * aRand.x) * (1.0 + 0.7 * sw), 1.5, 48.0);
  }
`;

const VERT_TROPHY = /* glsl */ `
  uniform float uTime, uForm, uSize, uViewH;
  attribute vec4 aRand; attribute float aH; attribute vec3 aCol;
  varying vec3 vCol; varying float vA;
  ${GOLD_GLSL}
  void main() {
    float arr = clamp((uForm - aH * 0.7 - aRand.x * 0.3) / 0.45, 0.0, 1.0);
    float e = ss(arr); float sw = sin(3.14159 * e);
    float ang = aRand.y * 6.2832; float rad = (0.35 + 0.9 * aRand.w);
    vec3 start = vec3(cos(ang) * rad, -0.6 + aRand.z * 0.4, sin(ang) * rad);
    vec3 p = mix(start, position, e);
    float sa = (1.0 - e) * 3.0; float cs = cos(sa), sn = sin(sa);
    p.xz = vec2(cs * p.x - sn * p.z, sn * p.x + cs * p.z);
    p.y += 0.012 * sin(uTime * 1.3 + aRand.x * 6.0) * e;
    float sweep = mod(uTime * 0.5, 2.2) - 0.6;
    float band = exp(-pow((aH - sweep) * 6.0, 2.0));
    float tw = 0.75 + 0.25 * sin(uTime * (3.0 + aRand.x * 4.0) + aRand.y * 30.0);
    vCol = mix(goldOf(aRand.w), aCol * 1.15, 0.35) * (0.9 + 0.5 * sw) * tw + vec3(0.35) * band * e;
    vA = ss(arr * 6.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = vA < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
    ${SIZE_GLSL}
    gl_PointSize = clamp(px * (0.8 + 0.6 * aRand.x) * (1.0 + 0.7 * sw), 1.5, 48.0);
  }
`;

// ---------- 表面に点を撒く ----------
function triangleSampler(meshes) {
  // meshes: [{ mesh, geo }]。面積に比例して選ぶ
  const tris = []; const cum = []; let tot = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  meshes.forEach((m, k) => {
    const P = m.geo.attributes.position, IX = m.geo.index, n = IX ? IX.count / 3 : P.count / 3;
    m.vi = (t, j) => (IX ? IX.getX(t * 3 + j) : t * 3 + j);
    for (let t = 0; t < n; t++) {
      a.fromBufferAttribute(P, m.vi(t, 0)); b.fromBufferAttribute(P, m.vi(t, 1)); c.fromBufferAttribute(P, m.vi(t, 2));
      tot += b.clone().sub(a).cross(c.clone().sub(a)).length() / 2; cum.push(tot); tris.push(k, t);
    }
  });
  const cumA = Float64Array.from(cum);
  return function pick() {
    const r = Math.random() * tot; let lo = 0, hi = cumA.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cumA[m] < r) lo = m + 1; else hi = m; }
    let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    return { m: meshes[tris[lo * 2]], t: tris[lo * 2 + 1], w: [1 - u - v, u, v] };
  };
}

const randAttr = (n) => { const r = new Float32Array(n * 4); for (let i = 0; i < r.length; i++) r[i] = Math.random(); return r; };

export class PresidentShow {
  // sizeK: 粒の大きさの倍率（1 が標準、小さいほど繊細）。nBody / nTrophy: 粒の数
  static async load({ root, modelUrl, trophyUrl = './targets/trophy2.glb', nBody = 14000, nTrophy = 16000, sizeK = 1 }) {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(modelUrl);
    let tgltf;
    try { tgltf = await loader.loadAsync(trophyUrl); } catch (e) { tgltf = await loader.loadAsync('./targets/trophy.glb'); }
    return new PresidentShow(root, gltf, tgltf, nBody, nTrophy, sizeK);
  }

  constructor(root, gltf, tgltf, nBody, nTrophy, sizeK = 1) {
    this.root = root;
    this.sizeK = sizeK;
    this.tilt = 1;          // 0 で傾けない(横向きだけ正対)、1 でカメラの高さまで傾けて正対
    this.flourish = 1;      // 大きくなる間に、余分に回る回数(0 で回さない)
    this.float = 1;         // 1: 大きくなる間に、マーカーを離れて、画面の中央に浮かぶ(0 で、マーカーの上のまま)
    this.floatSize = 0.7;   // 画面の高さに対する、トロフィーの高さ
    this.floatDist = 0.5;   // カメラからの距離(マーカーまでの距離に対する割合)
    this.floatUp = 0.0;     // 画面中央からの上げ幅(トロフィーの高さに対する割合)
    this._v1 = new THREE.Vector3(); this._v2 = new THREE.Vector3(); this._v3 = new THREE.Vector3(); this._v4 = new THREE.Vector3(); this._v5 = new THREE.Vector3();
    this._qy = new THREE.Quaternion(); this._qt = new THREE.Quaternion(); this._up = new THREE.Vector3(0, 1, 0); this._ax = new THREE.Vector3();
    this.model = gltf.scene;
    root.add(this.model);
    this.t = -1; this.playing = false; this.ended = false;
    this.mixer = new THREE.AnimationMixer(this.model);
    this.clip = gltf.animations[0];
    this.action = this.mixer.clipAction(this.clip); this.action.play();   // 時刻は mixer.setTime で毎回指定する（paused にすると時刻が進まない）

    const skinned = [], rigid = [];
    this.model.traverse((o) => {
      if (o.isMesh) { o.frustumCulled = false; (o.isSkinnedMesh ? skinned : rigid).push(o); }
    });
    this.skinned = skinned; this.rigid = rigid;
    this.skeleton = skinned[0].skeleton;
    this.setClipFrame(1);
    this._rootInv = new THREE.Matrix4();

    this.mu = { uRootInv: { value: new THREE.Matrix4() }, uY0: { value: 0 }, uY1: { value: 1 }, uBuildH: { value: -1 }, uDisH: { value: 1.3 } };
    this._buildBody(nBody);
    this._patchMaterials();
    this._buildTrophy(tgltf, nTrophy);
    this.model.visible = false; this.pts.visible = false; this.trophyPts.visible = false;
  }

  setClipFrame(f) {
    this.mixer.setTime((f - 1) / FPS);
    this.root.updateMatrixWorld(true);
  }

  // ----- 社長の粒 -----
  _buildBody(n) {
    const sk = this.skeleton, bones = sk.bones;
    const items = [];
    for (const m of this.skinned) items.push({ mesh: m, geo: m.geometry, skinned: true });
    for (const m of this.rigid) items.push({ mesh: m, geo: m.geometry, skinned: false });
    // 髪の房が多く、面積で選ぶと頭に集中するため、体と頭の粒の割合は決めておく（体 80%・頭 20%）
    const pickBody = triangleSampler(items.filter((it) => it.skinned)), pickHead = triangleSampler(items.filter((it) => !it.skinned));
    const nHead = Math.round(n * 0.20);
    this.n = n;
    const P0 = new Float32Array(n * 3), IDX = new Uint16Array(n * 4), WGT = new Float32Array(n * 4);
    const bi = sk.boneInverses.map((m) => m.clone().invert());   // 骨の、初期姿勢のワールド行列
    const v = new THREE.Vector3(), tmp = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const { m, t, w } = (i < n - nHead ? pickBody : pickHead)(); const P = m.geo.attributes.position;
      v.set(0, 0, 0);
      const ids = [m.vi(t, 0), m.vi(t, 1), m.vi(t, 2)];
      for (let j = 0; j < 3; j++) { v.x += P.getX(ids[j]) * w[j]; v.y += P.getY(ids[j]) * w[j]; v.z += P.getZ(ids[j]) * w[j]; }
      if (m.skinned) {
        const near = ids[w.indexOf(Math.max(...w))];
        const SI = m.geo.attributes.skinIndex, SW = m.geo.attributes.skinWeight;
        v.applyMatrix4(m.mesh.bindMatrix);
        IDX[i * 4] = SI.getX(near); IDX[i * 4 + 1] = SI.getY(near); IDX[i * 4 + 2] = SI.getZ(near); IDX[i * 4 + 3] = SI.getW(near);
        WGT[i * 4] = SW.getX(near); WGT[i * 4 + 1] = SW.getY(near); WGT[i * 4 + 2] = SW.getZ(near); WGT[i * 4 + 3] = SW.getW(near);
      } else {
        // 骨に付いた頭などのメッシュ：いちばん近い親の骨に固定する
        let o = m.mesh.parent; while (o && !o.isBone) o = o.parent;
        let bix = o ? bones.indexOf(o) : -1; if (bix < 0) bix = Math.max(0, bones.findIndex((b) => /Head$/.test(b.name)));
        v.applyMatrix4(m.mesh.matrixWorld);                         // ワールド（いまの姿勢）
        tmp.copy(bones[bix].matrixWorld).invert(); v.applyMatrix4(tmp);   // 骨のローカル
        v.applyMatrix4(bi[bix]);                                   // 初期姿勢のワールド（骨の行列を掛けると、いまの位置になる）
        IDX[i * 4] = bix; WGT[i * 4] = 1;
      }
      P0[i * 3] = v.x; P0[i * 3 + 1] = v.y; P0[i * 3 + 2] = v.z;
    }
    this.P0 = P0; this.IDX = IDX; this.WGT = WGT;
    this.bm = new Float32Array(bones.length * 16);
    this.posArr = new Float32Array(n * 3);
    this.aH = new Float32Array(n);
    this.skinParticles();   // 素立ちの姿勢で、高さの範囲を決める
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { const y = this.posArr[i * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    this.y0 = y0; this.y1 = y1; this.mu.uY0.value = y0; this.mu.uY1.value = y1;
    for (let i = 0; i < n; i++) this.aH[i] = (this.posArr[i * 3 + 1] - y0) / (y1 - y0);

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posArr, 3); this.posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aRand', new THREE.BufferAttribute(randAttr(n), 4));
    geo.setAttribute('aH', new THREE.BufferAttribute(this.aH, 1));
    const aK = new Float32Array(n); for (let i = 0; i < n; i++) aK[i] = i >= n - nHead ? 0.35 : 1;   // 頭は狭い所に集まるので、粒を暗めにして白飛びを防ぐ
    geo.setAttribute('aK', new THREE.BufferAttribute(aK, 1));
    this.pu ={ uTime: { value: 0 }, uBuild: { value: 0 }, uBuildH: this.mu.uBuildH, uDis: { value: 0 }, uSize: { value: 0.0105 * this.sizeK }, uViewH: { value: 800 } };
    this.pmat = new THREE.ShaderMaterial({ vertexShader: VERT_PRES, fragmentShader: FRAG, uniforms: this.pu, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.pts = new THREE.Points(geo, this.pmat); this.pts.frustumCulled = false;
    this.root.add(this.pts);
  }

  // 骨の行列から、全部の粒の「いまの位置」を root の中の座標で計算する
  skinParticles() {
    const sk = this.skeleton;
    this.root.updateMatrixWorld(true);
    sk.update();
    this._rootInv.copy(this.root.matrixWorld).invert();
    const nb = sk.bones.length, tmp = new THREE.Matrix4(), out = new THREE.Matrix4(), bm = this.bm;
    for (let i = 0; i < nb; i++) { tmp.fromArray(sk.boneMatrices, i * 16); out.multiplyMatrices(this._rootInv, tmp); out.toArray(bm, i * 16); }
    const P0 = this.P0, IDX = this.IDX, W = this.WGT, pos = this.posArr, n = this.n;
    for (let i = 0; i < n; i++) {
      const px = P0[i * 3], py = P0[i * 3 + 1], pz = P0[i * 3 + 2];
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < 4; k++) {
        const w = W[i * 4 + k]; if (w === 0) continue;
        const o = IDX[i * 4 + k] * 16;
        x += w * (bm[o] * px + bm[o + 4] * py + bm[o + 8] * pz + bm[o + 12]);
        y += w * (bm[o + 1] * px + bm[o + 5] * py + bm[o + 9] * pz + bm[o + 13]);
        z += w * (bm[o + 2] * px + bm[o + 6] * py + bm[o + 10] * pz + bm[o + 14]);
      }
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    }
  }

  // 本体の材質：高さで、下から現れる／上から消える。境目は金色に光る
  _patchMaterials() {
    const mu = this.mu;
    const mats = new Set();
    for (const m of [...this.skinned, ...this.rigid]) mats.add(m.material);
    for (const mat of mats) {
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, mu);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vShowPos;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvShowPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
            varying vec3 vShowPos; uniform mat4 uRootInv; uniform float uY0, uY1, uBuildH, uDisH;
            float showHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`)
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
            float showH = ((uRootInv * vec4(vShowPos, 1.0)).y - uY0) / (uY1 - uY0);
            float showN = (showHash(floor(vShowPos * 90.0)) - 0.5) * 0.05;
            float showEdge = min(uBuildH, uDisH);
            if (showH + showN > showEdge) discard;`)
          .replace('#include <opaque_fragment>', `#include <opaque_fragment>
            gl_FragColor.rgb += vec3(1.0, 0.78, 0.30) * smoothstep(0.05, 0.0, abs(showH + showN - showEdge)) * 1.8;`);
      };
      mat.customProgramCacheKey = () => 'president-show';
      mat.needsUpdate = true;
    }
  }

  // ----- トロフィーの粒 -----
  _buildTrophy(tgltf, n) {
    tgltf.scene.updateMatrixWorld(true);
    const parts = []; tgltf.scene.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position) parts.push(o); });
    const lin2s = (x) => Math.pow(Math.max(0, Math.min(1, x)), 1 / 2.2);
    const items = []; const box = new THREE.Box3();
    for (const mesh of parts) {
      const geo = mesh.geometry.clone(); geo.applyMatrix4(mesh.matrixWorld);
      box.union(new THREE.Box3().setFromBufferAttribute(geo.attributes.position));
      const mc = mesh.material.color || { r: 1, g: 0.8, b: 0.3 };
      items.push({ mesh, geo, col: [lin2s(mc.r), lin2s(mc.g), lin2s(mc.b)] });
    }
    const hgt = box.max.y - box.min.y || 1, cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2, cy = (box.max.y + box.min.y) / 2;
    const pick = triangleSampler(items);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), hh = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const { m, t, w } = pick(); const P = m.geo.attributes.position; const ids = [m.vi(t, 0), m.vi(t, 1), m.vi(t, 2)];
      let x = 0, y = 0, z = 0;
      for (let j = 0; j < 3; j++) { x += P.getX(ids[j]) * w[j]; y += P.getY(ids[j]) * w[j]; z += P.getZ(ids[j]) * w[j]; }
      pos[i * 3] = (x - cx) / hgt; pos[i * 3 + 1] = (y - cy) / hgt; pos[i * 3 + 2] = (z - cz) / hgt;
      hh[i] = (y - box.min.y) / hgt;
      col[i * 3] = m.col[0]; col[i * 3 + 1] = m.col[1]; col[i * 3 + 2] = m.col[2];
    }
    for (const it of items) it.geo.dispose();
    // 取っ手の向き：杯のあたり（高さ 0.5 以上）で、横に最も張り出す方向を探す。その向きに垂直な面が「正面」
    let bestA = 0, bestExt = 0, minExt = Infinity;
    for (let k = 0; k < 36; k++) {
      const a = k * Math.PI / 36, ca = Math.cos(a), sa = Math.sin(a); let ext = 0;
      for (let i = 0; i < n; i++) if (hh[i] > 0.5) { const d = Math.abs(pos[i * 3] * ca + pos[i * 3 + 2] * sa); if (d > ext) ext = d; }
      if (ext > bestExt) { bestExt = ext; bestA = a; }
      if (ext < minExt) minExt = ext;
    }
    this.handleAngle = bestA; this.handleRatio = bestExt / minExt;   // 比が 1 に近いと、ほぼ回転対称（向きは目立たない）
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(randAttr(n), 4));
    geo.setAttribute('aH', new THREE.BufferAttribute(hh, 1));
    geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    this.tu = { uTime: this.pu.uTime, uForm: { value: 0 }, uSize: { value: 0.0095 * this.sizeK }, uViewH: this.pu.uViewH };
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT_TROPHY, fragmentShader: FRAG, uniforms: this.tu, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.trophyPts = new THREE.Points(geo, mat); this.trophyPts.frustumCulled = false;
    this.trophy = new THREE.Group(); this.trophy.add(this.trophyPts);
    this.root.add(this.trophy);
    // 構えたときの、両手の真ん中の少し上に置く
    this.setClipFrame(70);
    const find = (re) => { let r = null; this.model.traverse((o) => { if (!r && o.isBone && re.test(o.name)) r = o; }); return r; };
    const L = find(/LeftHand$/), R = find(/RightHand$/);
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const a = new THREE.Vector3().setFromMatrixPosition(L.matrixWorld).applyMatrix4(inv), b = new THREE.Vector3().setFromMatrixPosition(R.matrixWorld).applyMatrix4(inv);
    this.trophyBase = a.add(b).multiplyScalar(0.5); this.trophyBase.y += TROPHY_H * 0.5 + 0.06;
    this.setClipFrame(1);
  }

  // ----- 進行 -----
  start() { this.t = 0; this.playing = true; this.ended = false; this.pu.uDis.value = 0; this.apply(); }
  seek(t) { this.t = t; this.playing = false; this.apply(); }
  isIdle() { return this.t < 0; }

  // camera: 渡すと、大きくなるトロフィーを、そのカメラ（スマホの画面）に正対させる
  update(dt, viewH, camera) {
    if (viewH) this.pu.uViewH.value = viewH;
    if (camera) this.camera = camera;
    if (this.playing) { this.t += dt; if (this.t > 14) { this.playing = false; this.ended = true; } }
    if (this.t >= 0) this.apply(dt);
    else this.pu.uTime.value += dt;
  }

  // トロフィーの向き(Y まわり)：構えのあいだはゆっくり回り、大きくなる間に、カメラに正対していく
  _trophyYaw(g, dt) {
    const spin = this.pu.uTime.value * 0.5;
    let target = spin;
    if (this.camera) {
      const c = this.root.worldToLocal(this.camera.getWorldPosition(new THREE.Vector3()));
      const face = Math.atan2(c.x - this.trophy.position.x, c.z - this.trophy.position.z) + this.handleAngle;   // 取っ手の向きに垂直な面を、カメラへ
      const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
      // g: 0 は回転のまま、1 は正対。大きくなる間に、もう 1 回転しながら正面で止まる(正対したことが分かりやすい)
      target = face + (1 - g) * (wrap(spin - face) + Math.PI * 2 * this.flourish);
      this._elev = Math.atan2(c.y - this.trophy.position.y, Math.hypot(c.x - this.trophy.position.x, c.z - this.trophy.position.z));
      this._az = Math.atan2(c.x - this.trophy.position.x, c.z - this.trophy.position.z);
    }
    if (this._yaw === undefined || dt === 0) this._yaw = target;
    else { const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x)); this._yaw += wrap(target - this._yaw) * (1 - Math.exp(-dt * 6)); }
    return this._yaw;
  }

  apply(dt = 0) {
    const t = this.t;
    this.pu.uTime.value += dt;
    // 動き
    this.setClipFrame(clipFrameAt(t));
    this.skinParticles();
    this.posAttr.needsUpdate = true;
    this.mu.uRootInv.value.copy(this._rootInv);
    // 社長の粒と本体
    this.pu.uBuild.value = 1.5 * clamp01(t / T.build);
    this.mu.uBuildH.value = -0.05 + 1.25 * clamp01((t - T.meshFrom) / (T.meshTo - T.meshFrom));
    const dis = 1.15 * clamp01((t - T.disFrom) / T.disLen);
    this.pu.uDis.value = dis;
    this.mu.uDisH.value = dis > 0 ? 1.0 - 1.667 * dis + 0.08 : 1.3;
    const gone = dis >= 1.15;
    this.model.visible = t >= T.meshFrom && !gone;
    this.pts.visible = t >= 0 && !gone;
    // トロフィー
    const tf = t - T.trophyFrom;
    this.trophyPts.visible = tf >= 0;
    this.tu.uForm.value = 1.45 * clamp01(tf / T.trophyLen);
    const g = ss01((t - T.growFrom) / T.growLen);
    const s = TROPHY_H * (1 + (TROPHY_GROW - 1) * g);
    this.trophy.scale.setScalar(s);
    this.trophy.position.copy(this.trophyBase);
    this.trophy.position.y = (this.trophyBase.y - TROPHY_H * 0.5) - TROPHY_DROP * g + s * 0.5;
    // マーカーを離れて、画面の中央に浮かぶ：カメラの正面、一定の距離に移す。大きさは「画面の高さの何割か」で決める(スマホとの距離が変わっても、同じ見え方)
    if (this.camera && this.float > 0 && g > 0) {
      this.root.updateWorldMatrix(true, false); this.camera.updateMatrixWorld(true);
      const cw = this.camera.getWorldPosition(this._v1);
      const fw = this._v2.set(0, 0, -1).transformDirection(this.camera.matrixWorld);
      const c = this.root.worldToLocal(this._v3.copy(cw));
      const far = this.root.worldToLocal(this._v4.copy(cw).add(fw));
      const dir = far.sub(c).normalize();                         // カメラの向き(root の座標系)
      const D = Math.max(0.3, c.length() * this.floatDist);        // マーカーより手前、カメラの近く
      const sF = this.floatSize * 2 * Math.tan(this.camera.fov * Math.PI / 360) * D;
      const e = g * this.float;
      this._v5.copy(c).addScaledVector(dir, D); this._v5.y += this.floatUp * sF;   // 画面の中央(少しだけ上げる)
      this._v5.y += 0.015 * sF * Math.sin(this.pu.uTime.value * 1.6);              // 浮いている感じ：ゆっくり上下する
      this.trophy.position.lerp(this._v5, e);
      this.trophy.scale.setScalar(s + (sF - s) * e);
    }
    const yaw = this._trophyYaw(g, dt) + 0.2 * Math.sin(this.pu.uTime.value * 0.9) * g * (this.float > 0 ? 1 : 0);   // 正面を中心に、わずかに左右へ揺れる
    // 向き = まず Y まわりに回し、そのあと、カメラの方位に垂直な水平軸まわりに「顔を上げる」(カメラが上から覗くほど、トロフィーを後ろへ倒して、画面に正対させる)
    this._qy.setFromAxisAngle(this._up, yaw);
    if (this.camera && this.tilt > 0) {
      const az = this._az || 0, el = (this._elev || 0) * this.tilt * g;
      this._ax.set(Math.cos(az), 0, -Math.sin(az));     // 方位(sin az, 0, cos az)に垂直な水平軸
      this._qt.setFromAxisAngle(this._ax, -el);
      this.trophy.quaternion.copy(this._qt).multiply(this._qy);
    } else this.trophy.quaternion.copy(this._qy);
  }
}
