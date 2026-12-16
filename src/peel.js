// 賞名の文字が、紙から剥がれて上空へ運ばれ、途中で平らな文字から立体へ変わる演出。
// ・文字の絵は、カメラ映像の「その場所の画素」をそのまま使う（形も色も、印刷された文字のまま）
// ・文字は左から順に、粘りのある液体のように、少し遅れて・伸びながら持ち上がる
// ・持ち上がるにつれて、厚みが増していく（平らな文字 → 立体の文字）
// ・抜けた跡は、紙面の色の当て板で隠す
// 座標は MindAR のアンカー空間：原点は画像の中心、横幅が 1、+X が右、+Y が上、+Z が手前。
import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const ASPECT = 1061 / 1500;
const LAYERS = 9;            // 厚みを作る層の数（0 が表面）
const SPACING = 0.0042;      // 層の間隔（立ち上がりきったとき）

// 賞状に印刷される賞名の、位置と書体（デモの賞状と、剥がれる文字の形を一致させる共通の描き方）
export const TITLE_W = 0.72, TITLE_CY = 0.417;   // 賞名の幅（賞状の横幅に対する比）と、縦の位置（賞状の高さに対する比）
export function drawTitle(g, W, H, award, color, svgImg) {
  if (svgImg) {   // デザインの SVG があれば、その形をそのまま描く
    const w = W * TITLE_W, h = w * svgImg.height / svgImg.width;
    g.drawImage(svgImg, W * 0.5 - w / 2, H * TITLE_CY - h / 2, w, h);
    return;
  }
  const k = W / 1500;
  let px = 112 * k;
  g.save();
  g.font = `800 ${px}px sans-serif`;
  const w = g.measureText(award.title).width, maxW = 1080 * k;
  if (w > maxW) { px *= maxW / w; g.font = `800 ${px}px sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color || award.hex || '#e11d1d';
  g.fillText(award.title, W * 0.5, H * 0.417);
  g.restore();
}

const vert = /* glsl */ `
  uniform mat4 uGroupWorld;
  uniform vec2 uC0;        // 文字が紙の上にあるときの中心
  uniform vec3 uHome;      // 定位置（滞留する場所）
  uniform float uQ;        // 進み具合 0..1.2
  uniform float uTilt;
  uniform float uYaw;
  uniform float uTime;
  uniform float uK;        // 厚みの層の番号
  uniform float uSpacing;
  varying vec2 vUv;
  varying vec2 vScr;
  varying vec2 vW;

  float ss(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }

  void main() {
    vUv = uv;
    vW = position.xy + uC0;
    // 紙の上の元の位置を画面に投影 → カメラ映像の、元の場所の画素を読む
    vec4 rest = uGroupWorld * vec4(uC0 + position.xy, 0.0, 1.0);
    vec4 rc = projectionMatrix * viewMatrix * rest;
    vScr = rc.xy / rc.w * 0.5 + 0.5;

    // 頂点ごとの出発の遅れ：左から右へ、下の端ほど少し遅れる（粘りのある液体のように尾を引く）
    float d = uv.x * 0.48 + (1.0 - uv.y) * 0.14 + 0.05 * sin(uv.x * 23.0);
    float q = ss((uQ - d) / 0.5);
    float sw = sin(3.14159 * q);

    vec3 loc = vec3(position.xy, 0.0);
    // 先に伸びる：持ち上がる途中は、縦に少し引き伸ばされる
    loc.y *= 1.0 + 0.35 * sw * (0.4 + 0.6 * (1.0 - uv.y));
    // 立ち上がる向き（X まわり）→ カメラの方を向く（Z まわり）
    float a = uTilt * q;
    loc = vec3(loc.x, loc.y * cos(a) - loc.z * sin(a), loc.y * sin(a) + loc.z * cos(a));
    vec3 nrm = vec3(0.0, -sin(a), cos(a));
    float yw = uYaw * q;
    mat2 R = mat2(cos(yw), sin(yw), -sin(yw), cos(yw));
    loc.xy = R * loc.xy; nrm.xy = R * nrm.xy;

    vec3 c0 = vec3(uC0, 0.0);
    vec3 center = mix(c0, uHome, q);
    vec3 pos = center + loc;
    pos.z += 0.12 * sw;                                   // 途中で、大きく弧を描く
    pos.y -= 0.03 * sw * (1.0 - uv.y);                    // 下の端は、尾を引く
    pos.z += 0.008 * sin(uTime * 2.0 + uv.x * 7.0) * q;   // 着いたあと、ゆらゆら
    // 厚み：立ち上がるほど、層が奥へ離れる
    pos -= nrm * (uK * uSpacing * q);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const toVideo = /* glsl */ `
  uniform vec4 uRect;
  vec2 toVideo(vec2 s) { return vec2((s.x - uRect.x) / uRect.z, 1.0 - ((1.0 - s.y) - uRect.y) / uRect.w); }
`;

const fragFace = /* glsl */ `
  uniform sampler2D tVideo;
  uniform sampler2D uMask;
  varying vec2 vUv;
  varying vec2 vScr;
  ${toVideo}
  void main() {
    float a = smoothstep(0.35, 0.65, texture2D(uMask, vUv).a);
    if (a < 0.01) discard;
    gl_FragColor = vec4(texture2D(tVideo, toVideo(vScr)).rgb, 1.0);
  }
`;

const fragSide = /* glsl */ `
  uniform sampler2D uMask;
  uniform vec3 uSide;
  uniform float uK;
  uniform float uQ;
  varying vec2 vUv;
  void main() {
    float a = smoothstep(0.35, 0.65, texture2D(uMask, vUv).a);
    if (a < 0.01) discard;
    // 奥の層ほど少し暗く
    gl_FragColor = vec4(uSide * (1.0 - 0.04 * uK), 1.0);
  }
`;

// 抜けた跡の当て板：紙面の色（絵柄の紙面 × いまの光）
const fragPatch = /* glsl */ `
  uniform sampler2D uMask;
  uniform sampler2D uPlate;
  uniform vec3 uPaper;       // 賞状の白い部分の、いまの色
  uniform vec3 uPlateWhite;
  uniform float uProg;
  varying vec2 vUv;
  varying vec2 vW;
  void main() {
    float a = smoothstep(0.05, 0.4, texture2D(uMask, vUv).a) * uProg;
    if (a < 0.003) discard;
    vec3 plate = texture2D(uPlate, vec2(vW.x + 0.5, vW.y / ${ASPECT.toFixed(5)} + 0.5)).rgb;
    gl_FragColor = vec4(uPaper * plate / max(uPlateWhite, vec3(0.05)), a);
  }
`;

// ---- 粒子版 ----
const vertDust = /* glsl */ `
  uniform mat4 uGroupWorld;
  uniform vec2 uC0;
  uniform vec3 uHome;
  uniform float uQ;
  uniform float uTilt;
  uniform float uYaw;
  uniform float uTime;
  uniform float uSize;
  uniform float uViewH;
  uniform float uSpacing;
  attribute vec2 aUV;
  attribute vec4 aRand;
  attribute float aLayer;
  attribute vec3 aN;
  attribute float aEdge;
  uniform float uGlow;
  uniform float uBig;      // 浮かんだ文字の拡大率
  uniform float uSet;      // 文字が着いてからの秒数（まだなら -1）
  uniform float uTrophy;   // 1：行き先はトロフィー（画面に固定）
  uniform float uDist;     // トロフィーを置く、カメラからの距離
  uniform float uTH;       // トロフィーの高さ（画面の高さに対する割合）
  uniform float uTSize;    // トロフィーになったときの、粒の大きさの倍率
  uniform float uHalo;     // 1：光のにじみの層（大きく・薄く・加算）
  uniform float uRev;      // リアル質感への切替の境目（トロフィーの高さ。-0.6 以下なら全て粒）
  uniform float uReal;     // 1：質感重視（real=1）。小さい粒の揺らぎ防止と、発光の加算合成
  uniform float uKeep;     // real=1：残す粒の割合（0〜1）。残りは飛んでいる間に、小さくなって消える
  uniform float uRoll;     // 1：トロフィーを賞状の「上」の向きに立てる（画面の上ではなく）
  uniform float uStand;    // 1：賞状を床にして、トロフィーを床に垂直に立てる（既定）。0 なら、画面に向けた固定表示
  varying float vEn;       // 粒を最小サイズに丸めた分の、明るさの補正
  varying float vCoc;      // ピント面からの距離によるボケ（0〜1）
  attribute vec3 aT;       // トロフィー表面の点（高さ 1、中心が原点）
  attribute vec3 aC;       // その点の色
  varying vec3 vC;
  varying float vEdge;
  varying float vFade;
  varying vec2 vScr;
  varying float vLayer;
  varying float vSpark;
  varying float vSettle;
  varying vec3 vN;
  varying float vHot;      // 光の走査線・着地の発光・きらめきの強さ

  float ss(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }

  void main() {
    vLayer = aLayer;
    vec4 rest = uGroupWorld * vec4(uC0 + position.xy, 0.0, 1.0);
    vec4 rc = projectionMatrix * viewMatrix * rest;
    vScr = rc.xy / rc.w * 0.5 + 0.5;

    // 左から順に、粒ごとにばらつきを持って、紙から離れる（波のように、時間差で立ち上がる）
    float d = aUV.x * 0.62 + (1.0 - aUV.y) * 0.08 + aRand.x * 0.12;
    float q = ss((uQ - d) / 0.55);
    float sw = sin(3.14159 * q);

    vec3 loc = vec3(position.xy, position.z * mix(1.0, ss(q * 1.6), uGlow));
    loc *= mix(1.0, uBig, ss(q));   // 浮かぶほど、大きくなる
    float a = uTilt * q;
    loc = vec3(loc.x, loc.y * cos(a) - loc.z * sin(a), loc.y * sin(a) + loc.z * cos(a));
    vec3 nrm = vec3(0.0, -sin(a), cos(a));
    float yw = uYaw * q;
    mat2 R = mat2(cos(yw), sin(yw), -sin(yw), cos(yw));
    loc.xy = R * loc.xy; nrm.xy = R * nrm.xy;
    vec3 nn = vec3(aN.x, aN.y * cos(a) - aN.z * sin(a), aN.y * sin(a) + aN.z * cos(a)); nn.xy = R * nn.xy; vN = nn;

    vec3 c0 = vec3(uC0, 0.0);
    vec3 pos = mix(c0, uHome, q) + loc;
    // 飛んでいる間は、渦を巻くように散る。着くころには、元の文字の形へ戻る
    float ph = aRand.y * 6.28;
    vec3 swirl = vec3(sin(uTime * 2.3 + ph + position.y * 40.0), cos(uTime * 1.9 + ph * 1.3 + position.x * 30.0), sin(uTime * 2.7 + ph * 0.7)) * (0.05 + 0.07 * aRand.z);
    pos += swirl * sw;
    pos.z += 0.10 * sw * (0.5 + aRand.w);
    pos.z += 0.0015 * sin(uTime * 1.2 + position.x * 9.0) * q;
    pos -= nrm * (aLayer * uSpacing * q);

    vSpark = uGlow > 0.5 ? step(0.985, aRand.w) : sw;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float worldScale = length(modelViewMatrix[0].xyz);
    vC = aC;
    float zc = 0.0;   // トロフィーの奥行き（ピント面からのずれ）
    if (uTrophy > 0.5) {
      // 紙の上の文字の位置（カメラから見た座標）から、画面の中央に固定したトロフィーへ
      vec3 sv = (modelViewMatrix * vec4(uC0 + position.xy, 0.0, 1.0)).xyz;
      float dist = -(modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z * uDist;   // 賞状までの距離（カメラの切り取り面の内側に置くため、実測する）
      float S = uTH * 2.0 * dist / projectionMatrix[1][1];     // トロフィーの高さ（カメラから見た長さ）
      float ang = 0.55 * sin(uTime * 0.5);                      // ゆっくり、左右に首を振る
      vec3 t = aT; t.xz = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * t.xz;
      zc = t.z;
      if (uStand > 0.5) {
        // 賞状を「床」にして、トロフィーを床に垂直（賞状の法線の向き）に立てる。賞状の座標の中で組み上げ、姿勢のまま変換する。
        // トロフィーの正面は、賞状の下側（読む人の側）。高さは賞状の幅に対する割合
        float H = uTH * 0.8;
        vec3 sl = vec3(uC0 + position.xy, 0.0);
        vec3 tl = vec3(t.x * H, -t.z * H, (t.y + 0.5) * H + 0.004);
        vec3 vl = mix(sl, tl, q);
        vl += swirl * sw;
        vl.z += 0.10 * sw * (0.5 + aRand.w);
        mv = modelViewMatrix * vec4(vl, 1.0);
        float pcz = (modelViewMatrix * vec4(0.0, 0.0, H * 0.5, 1.0)).z;
        zc = (mv.z - pcz) / max(H * worldScale, 1e-4);   // ピント面（トロフィーの中ほど）からの奥行き
      } else {
      // 賞状の中心の上に、賞状の「上」の向きで立てる（賞状が横向きでも、トロフィーは賞状に対して直立する）。奥行きは賞状と同じなので、揺れは増えない
      vec3 pc = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vec2 ud = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy;
      float ul = length(ud);
      vec2 u = (uRoll > 0.5 && ul > 0.2 * worldScale) ? ud / ul : vec2(0.0, 1.0);
      mat2 Rr = mat2(u.y, -u.x, u.x, u.y);
      vec3 tv = vec3((uRoll > 0.5 ? pc.xy : vec2(0.0)) + Rr * vec2(t.x * S, t.y * S + 0.04 * S), -dist + t.z * S);
      vec3 v = mix(sv, tv, q);
      v += swirl * sw * dist;
      v.z += 0.10 * sw * (0.5 + aRand.w) * dist;
      worldScale = dist;   // 粒の大きさは、距離に合わせる（画面上の大きさを、一定に）
      mv = vec4(v, 1.0);
      }
    }
    gl_Position = projectionMatrix * mv;
    float px = uSize * worldScale * (uViewH * 0.5) * projectionMatrix[1][1] / max(-mv.z, 1e-3);
    float settle = ss((q - 0.85) / 0.15) * ss(uQ - 0.9);
    vSettle = settle;
    vEdge = aEdge; vFade = ss((q - 0.03) / 0.25);
    // 光の走査線：粒が紙を離れる瞬間に光る。左から右へ、帯のように走る
    float rel = uQ - d;
    float scan = exp(-pow((rel - 0.07) / 0.085, 2.0));
    // 着地の発光：着いた瞬間に、全体がぱっと光り、すぐ落ち着く
    float pulse = settle * step(0.0, uSet) * exp(-max(uSet, 0.0) * 1.7);
    // きらめき：斜めの光が、文字の上を流れる（数秒おきに繰り返す）
    float tt = mod(max(uSet - 0.5, 0.0), 6.5);
    bool tr = uTrophy > 0.5;
    float gp = tr ? (aT.y * 0.9 + aT.x * 0.6) : (position.x + 0.5 * position.y) * uBig;
    float gw = tr ? 0.07 : 0.045 * uBig;
    float gx = tr ? (-0.6 + tt * 0.8) : (-0.5 + tt * 0.85) * uBig * 0.72;
    float glint = exp(-pow((gp - gx) / gw, 2.0)) * settle * step(0.5, uSet);
    float twk = tr ? settle * step(0.82, aRand.w) * pow(0.5 + 0.5 * sin(uTime * 2.6 + aRand.y * 60.0), 4.0) : 0.0;   // 一部の粒が、順にまたたく
    vHot = clamp(scan * 0.9 + pulse * 0.8 + glint + 0.8 * twk, 0.0, 1.0);
    float bigS = tr ? 1.0 + (uTSize - 1.0) * ss(q) : 1.0 + (pow(uBig, 0.75) - 1.0) * ss(q);
    float psz = (uHalo > 0.5 ? 2.8 : 1.0) * px * bigS * (1.0 + 0.9 * vHot) * mix(mix(0.7 + 0.5 * aRand.x, 2.4, settle), (0.5 + 1.0 * aRand.x * aRand.x) * (1.0 + 2.0 * step(0.975, aRand.w)), uGlow);
    // real=1：1px 前後の粒は画素に乗ったり外れたりして、ちらつく。最小 2.5px で描き、小さくした分は明るさを落として、エネルギーを保つ
    float pmin = uReal > 0.5 ? 2.5 : 1.0;
    // 粒を間引く（real=1）：選ばれなかった粒は、紙を離れて飛ぶうちに小さくなって消える
    if (uReal > 0.5 && uTrophy > 0.5 && fract(aRand.y * 7.31 + aRand.w * 3.17 + aRand.x * 1.7) > uKeep) {
      psz *= 1.0 - ss((q - 0.3) / 0.5);
      if (psz < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vEn = 0.0; vCoc = 0.0; return; }
    }
    // リアル質感への切替：下から上へ、境目より下の粒は消える（その分を実物のモデルが現れる）
    if (uTrophy > 0.5 && uRev > -0.6) {
      float kp = ss((aT.y - uRev + 0.04) / 0.10);
      psz *= kp;
      if (psz < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vEn = 0.0; vCoc = 0.0; return; }
    }
    // 奥行きのボケ：ピント面（トロフィーの中心）から離れた粒ほど、大きく柔らかく、そのぶん薄くなる
    vCoc = uReal > 0.5 ? min(abs(zc) * 2.0, 1.0) * ss(q) : 0.0;
    float psz2 = psz * (1.0 + 0.5 * vCoc);
    gl_PointSize = max(psz2, pmin);
    vEn = uReal > 0.5 ? min(1.0, (psz * psz) / (gl_PointSize * gl_PointSize)) : 1.0;
  }
`;
const fragDust = /* glsl */ `
  uniform sampler2D tVideo;
  uniform vec3 uSide;
  varying vec2 vScr;
  varying float vLayer;
  varying float vSpark;
  varying float vSettle;
  varying vec3 vN;
  uniform vec3 uBase;
  uniform float uSurf;
  uniform float uGlow;
  varying float vEdge;
  varying float vFade;
  varying float vHot;
  varying vec3 vC;
  uniform float uTrophy;
  uniform float uHalo;
  uniform float uGlowK;
  uniform float uReal;
  uniform float uGrain;
  uniform float uLum;      // real=1：全体の明るさ（小さいほど繊細）
  uniform float uTime;
  varying float vEn;
  varying float vCoc;
  ${toVideo}
  void main() {
    vec2 dd = gl_PointCoord - 0.5;
    if (uGlow > 0.5) {
      // 粒子の立方体（NS_CubePath）風：小さく柔らかい点。辺は濃く、面は淡く、ときどききらめく
      float r = length(dd) * 2.0;
      float a = smoothstep(1.0, 0.25, r);
      if (a < 0.01) discard;
      vec3 vid = texture2D(tVideo, toVideo(vScr)).rgb;
      vec3 baseC = uTrophy > 0.5 ? min(mix(vC * 0.85, uBase * 1.25, 0.7) * 1.05, vec3(1.0)) : uBase;   // 賞の色を混ぜ、明るく鮮やかに
      if (uHalo > 0.5) {   // 光のにじみ：大きく、薄く、加算で重なる
        float hk = vLayer < 0.5 ? vFade : vFade * vFade;
        gl_FragColor = vec4(min(baseC * 1.1, vec3(1.0)), exp(-r * r * 3.2) * 0.028 * uGlowK * hk * (1.0 + 2.0 * vHot) * (uReal > 0.5 ? uLum : 1.0));
        return;
      }
      if (uReal > 0.5) {
        // 質感重視：ガウス状の柔らかい粒。本体（半透明）と発光（加算）を、事前乗算アルファの1回で合成する。
        // カメラ映像を読み直さないので、粒が重なっても光が足し算になり、白い紙の上でも色が潰れない
        float fall = smoothstep(1.0, 0.7, r);
        float g = exp(-r * r * 3.0 / (1.0 + 1.5 * vCoc)) * fall;     // ボケた粒ほど、裾が広い
        float core = exp(-r * r * 12.0 / (1.0 + 2.0 * vCoc)) * (1.0 - 0.6 * vCoc);
        float k = (vLayer < 0.5 ? vFade : vFade * vFade) * vEn;
        // グレイン：カメラ映像のざらつきに合わせた、画素ごとの明暗のゆらぎ（毎フレーム変わる）
        vec2 gp = gl_FragCoord.xy + vec2(floor(uTime * 24.0) * 37.0, floor(uTime * 24.0) * 17.0);
        float gn = fract(sin(dot(gp, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        float gm = 1.0 + uGrain * 0.3 * gn;
        k *= gm;
        vec3 body = baseC * mix(0.8, 1.1, vEdge);
        body = mix(vec3(dot(body, vec3(0.299, 0.587, 0.114))), body, 1.12);   // 彩度を少し上げる
        vec3 warm = vec3(1.0, 0.95, 0.85);
        // 白い紙の上では加算が効かず白に潰れるので、本体は不透明寄りで色を残し、発光は賞の色を帯びさせる
        // 背景の明るさに合わせる：暗い背景では薄く光らせ、白い紙の上では、色を深く（琥珀色）して、かつ少し濃くして、埋もれないようにする
        float bgL = clamp(dot(vid, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
        body = mix(body, vec3(1.0), 0.15 * (1.0 - bgL));
        body *= mix(1.0, 0.85, bgL);
        float al = min(1.0, g * k * mix(0.8, 1.0, vEdge) * 1.15) * uLum * (1.0 + 0.4 * bgL);
        vec3 tint = mix(baseC, warm, 0.45);
        vec3 emi = (body * g * 0.12 + tint * core * (0.06 + 0.8 * vHot)) * k * uLum;
        emi = 1.0 - exp(-emi * 1.8);   // 白に飛ばさず、なめらかに頭打ちにする（フィルム調の肩）
        gl_FragColor = vec4(body * 0.92 * al + emi, al);
        return;
      }
      vec3 col = baseC * mix(uTrophy > 0.5 ? 0.85 : 0.62, 1.15, vEdge);
      col = mix(col, vec3(1.0), 0.55 * smoothstep(0.5, 0.0, r) * step(0.5, vSpark));
      col = mix(col, vec3(1.0), (uTrophy > 0.5 ? 0.4 : 0.0) * smoothstep(0.45, 0.0, r));   // 粒の芯は白く
      float k = vLayer < 0.5 ? vFade : vFade * vFade;
      vec3 c = mix(vid, col, k);
      // 光る瞬間：賞の色を明るく、点の芯は白く（白い紙の上でも見えるように、色を残す）
      vec3 hot = mix(min(baseC * 1.35, vec3(1.0)),vec3(1.0, 0.97, 0.88), 0.35 + 0.65 * smoothstep(0.55, 0.0, r));
      c = mix(c, hot, vHot);
      float al = a * (vLayer < 0.5 ? 1.0 : smoothstep(0.1, 0.6, vFade)) * mix(0.5, 1.0, vEdge);
      gl_FragColor = vec4(c, min(1.0, al * (1.0 + 1.2 * vHot)));
      return;
    }
    if (vSettle < 0.5 && length(dd) > 0.5) discard;
    vec3 c;
    if (uSurf > 0.5) {
      // 立体の表面に並べた粒：面の向きで陰影をつける。正面は、飛んでいる間は印刷の色
      vec3 n = normalize(vN);
      float lit = 0.5 + 0.55 * max(dot(n, normalize(vec3(-0.3, 0.6, 1.0))), 0.0) + 0.15 * n.y;
      vec3 shaded = uBase * lit;
      c = vLayer < 0.5 ? mix(texture2D(tVideo, toVideo(vScr)).rgb, shaded, vSettle) : shaded;
    } else c = vLayer < 0.5 ? texture2D(tVideo, toVideo(vScr)).rgb : uSide * (1.0 - 0.04 * vLayer);
    c += vec3(0.25) * vSpark * (1.0 - vSettle);
    gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
  }
`;
// 紙吹雪：着地の瞬間に、文字の位置から噴き上がり、ひらひら舞いながら、賞状へ落ちていく
const vertConf = /* glsl */ `
  uniform vec3 uHome;
  uniform float uSet;
  uniform float uTime;
  uniform float uBig;
  uniform float uViewH;
  uniform vec3 uBase;
  uniform float uTrophy;
  uniform float uDist;
  uniform float uTH;
  uniform float uStand;   // 1：賞状を床にしてトロフィーが立つ表示。紙吹雪は、トロフィーの上から賞状の法線方向へ噴き上がり、賞状へ落ちる
  attribute vec4 aRand;
  attribute vec3 aVel;
  varying vec3 vCol;
  varying float vA;
  varying float vAng;
  varying float vTw;
  void main() {
    float delay = aRand.x * 0.45;
    float life = (uStand > 0.5 && uTrophy > 0.5) ? 2.8 + 1.4 * aRand.y : 3.4 + aRand.y * 1.6;
    float t = uSet - 0.15 - delay;
    if (uSet < 0.0 || t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; vCol = vec3(0.0); vAng = 0.0; vTw = 0.0; return; }
    vec3 p0 = uHome + vec3((aRand.z - 0.5) * 0.72 * uBig, (aRand.w - 0.5) * 0.08 * uBig, 0.0);
    float drag = 1.0 - exp(-t * 1.6);
    vec3 pos = p0 + aVel * drag / 1.6 + vec3(0.0, 0.0, -0.10 * t * t);
    float ph = aRand.y * 40.0;
    pos.x += 0.02 * sin(t * 4.0 + ph); pos.y += 0.02 * cos(t * 3.3 + ph);
    pos.z = max(pos.z, 0.003);
    if (uStand > 0.5 && uTrophy > 0.5) {   // トロフィーの足元から、扇状に噴き上がり、ひらひら舞いながら落ちて消える（賞状の法線がトロフィーの上）
      float Hs = uTH * 0.8, an = aRand.z * 6.2832; vec2 dir = vec2(cos(an), sin(an));
      vec3 vel = vec3(dir * (0.35 + 0.55 * aRand.x) * Hs, aVel.z * 2.0 * Hs);
      pos = vec3(dir * 0.20 * Hs * sqrt(aRand.w), 0.02 * Hs) + vel * drag / 1.6 + vec3(0.0, 0.0, -0.10 * Hs * t * t);
      pos.xy += 0.03 * Hs * vec2(sin(t * 4.0 + ph), cos(t * 3.3 + ph)) * drag;
      pos.z = max(pos.z, 0.003);
    }
    vA = smoothstep(life, life - 0.9, t) * smoothstep(0.0, 0.12, t);
    float pick = fract(aRand.x * 7.0 + aRand.w * 3.0);
    vCol = pick < 0.4 ? uBase * 1.25 : (pick < 0.7 ? vec3(1.0, 0.82, 0.30) : (pick < 0.9 ? vec3(1.0, 0.96, 0.88) : uBase * 0.8 + 0.2));
    vAng = t * (3.0 + 4.0 * aRand.z) + ph;
    vTw = 0.55 + 0.45 * sin(t * 9.0 + ph);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float sizeK = 0.0065, trDist = 0.0;
    if (uTrophy > 0.5 && uStand < 0.5) {
      // 画面に固定：トロフィーの上あたりから噴き上がり、画面の下へ、ひらひら落ちる
      float dist = -(modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z * uDist;
      float S = uTH * 2.0 * dist / projectionMatrix[1][1];
      vec3 o = vec3((aRand.z - 0.5) * 0.5 * S, 0.45 * S, -dist);
      vec3 vv = vec3(aVel.x * 1.3, aVel.z * 1.2, aVel.y * 0.4) * S;
      vec3 v = o + vv * drag / 1.6 + vec3(0.0, -0.55 * S * t * t * 0.5, 0.0);
      v.x += 0.02 * S * sin(t * 4.0 + ph); v.z += 0.02 * S * cos(t * 3.3 + ph);
      mv = vec4(v, 1.0); sizeK = 0.005; trDist = dist;
    }
    gl_Position = projectionMatrix * mv;
    float worldScale = trDist > 0.0 ? trDist : length(modelViewMatrix[0].xyz);
    gl_PointSize = max(2.5, sizeK * worldScale * (uViewH * 0.5) * projectionMatrix[1][1] / max(-mv.z, 1e-3) * (0.7 + 0.8 * aRand.w));
  }
`;
const fragConf = /* glsl */ `
  varying vec3 vCol; varying float vA; varying float vAng; varying float vTw;
  void main() {
    if (vA < 0.01) discard;
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vAng), s = sin(vAng);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    if (abs(p.x) > 0.5 || abs(p.y) > 0.22) discard;      // 細長い紙片
    gl_FragColor = vec4(vCol * (0.65 + 0.5 * vTw), vA);
  }
`;
const vertCube = /* glsl */ `
  uniform mat4 uGroupWorld;
  uniform vec2 uC0;
  uniform vec3 uHome;
  uniform float uQ;
  uniform float uTilt;
  uniform float uYaw;
  uniform float uTime;
  uniform float uCS;
  attribute vec3 aPos;
  attribute vec2 aUV;
  attribute vec4 aRand;
  attribute vec3 aCol;
  varying vec2 vScr;
  varying vec3 vN;
  varying vec3 vCol;
  varying float vMix;

  float ss(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
  mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
  mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }

  void main() {
    vCol = aCol;
    // 紙の上の元の位置（この頂点が、印刷のどこに重なっているか）
    vec4 rest = uGroupWorld * vec4(uC0 + aPos.xy + position.xy * uCS, 0.0, 1.0);
    vec4 rc = projectionMatrix * viewMatrix * rest;
    vScr = rc.xy / rc.w * 0.5 + 0.5;

    float d = aUV.x * 0.46 + (1.0 - aUV.y) * 0.08 + aRand.x * 0.2;
    float q = ss((uQ - d) / 0.55);
    float sw = sin(3.14159 * q);
    float sz = ss(q * 1.6);                       // 紙の上では、ぺたんこ（印刷と同じ見え方）

    vec3 lp = position * uCS; lp.z *= sz;
    vec3 ln = normal;
    mat3 Rs = rotX(sw * (3.0 + 5.0 * aRand.y) * (aRand.z - 0.5)) * rotZ(sw * (4.0 + 6.0 * aRand.w) * (aRand.x - 0.5));
    lp = Rs * lp; ln = Rs * ln;
    vec3 loc = vec3(aPos.xy, aPos.z * sz) + lp;
    vec3 nn = ln;

    float a = uTilt * q;
    loc = vec3(loc.x, loc.y * cos(a) - loc.z * sin(a), loc.y * sin(a) + loc.z * cos(a));
    nn = vec3(nn.x, nn.y * cos(a) - nn.z * sin(a), nn.y * sin(a) + nn.z * cos(a));
    float yw = uYaw * q;
    mat2 R = mat2(cos(yw), sin(yw), -sin(yw), cos(yw));
    loc.xy = R * loc.xy; nn.xy = R * nn.xy; vN = nn;

    vec3 pos = mix(vec3(uC0, 0.0), uHome, q) + loc;
    float ph = aRand.y * 6.28;
    vec3 swirl = vec3(sin(uTime * 2.3 + ph + aPos.y * 40.0), cos(uTime * 1.9 + ph * 1.3 + aPos.x * 30.0), sin(uTime * 2.7 + ph * 0.7)) * (0.05 + 0.07 * aRand.z);
    pos += swirl * sw;
    pos.z += 0.10 * sw * (0.5 + aRand.w);
    pos.z += 0.006 * sin(uTime * 2.0 + aPos.x * 9.0) * q;

    vMix = ss((q - 0.03) / 0.25);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;
const fragCube = /* glsl */ `
  uniform sampler2D tVideo;
  varying vec2 vScr;
  varying vec3 vN;
  varying vec3 vCol;
  varying float vMix;
  ${toVideo}
  void main() {
    vec3 n = normalize(vN);
    float lit = 0.5 + 0.55 * max(dot(n, normalize(vec3(-0.3, 0.6, 1.0))), 0.0) + 0.15 * n.y;
    vec3 c = mix(texture2D(tVideo, toVideo(vScr)).rgb, vCol * lit, vMix);
    gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
  }
`;
const vertPatch = /* glsl */ `
  uniform vec2 uC0;
  varying vec2 vUv;
  varying vec2 vW;
  void main() { vUv = uv; vW = position.xy + uC0; gl_Position = projectionMatrix * modelViewMatrix * vec4(vec3(position.xy + uC0, 0.0), 1.0); }
`;
const fragPatchDust = /* glsl */ `
  uniform sampler2D uMask;
  uniform sampler2D uPlate;
  uniform vec3 uPaper;
  uniform vec3 uPlateWhite;
  uniform float uQ;
  varying vec2 vUv;
  varying vec2 vW;
  void main() {
    // 粒が離れはじめた場所から順に、紙面の色で隠す
    float d = vUv.x * 0.46 + (1.0 - vUv.y) * 0.08 + 0.2;
    float on = smoothstep(0.0, 0.12, uQ - d);
    float a = smoothstep(0.05, 0.4, texture2D(uMask, vUv).a) * on;
    if (a < 0.003) discard;
    vec3 plate = texture2D(uPlate, vec2(vW.x + 0.5, vW.y / ${ASPECT.toFixed(5)} + 0.5)).rgb;
    gl_FragColor = vec4(uPaper * plate / max(uPlateWhite, vec3(0.05)), a);
  }
`;

function loadImage(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// トロフィー（共通の3Dモデル）：表面に点を撒き、文字の粒ひとつひとつの「行き先」にする
async function addTrophy(samples) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  let gltf;
  try { gltf = await new GLTFLoader().loadAsync('./targets/trophy2.glb'); }
  catch (e) { gltf = await new GLTFLoader().loadAsync('./targets/trophy.glb'); }
  gltf.scene.updateMatrixWorld(true);
  // 全てのメッシュ（材質ごとに分かれていてもよい）を、ひとつにまとめて数える
  const parts = [];
  gltf.scene.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position) parts.push(o); });
  if (!parts.length) throw new Error('trophy: mesh not found');
  const lin2s = (x) => Math.pow(Math.max(0, Math.min(1, x)), 1 / 2.2);   // 材質の色（リニア）→ 画面の色
  const tris = [];   // { part, geo, tri }
  const box = new THREE.Box3();
  const infos = parts.map((mesh) => {
    const geo = mesh.geometry.clone(); geo.applyMatrix4(mesh.matrixWorld);
    box.union(new THREE.Box3().setFromBufferAttribute(geo.attributes.position));
    let tex = null; const tw = 512, th = 512;
    const img = mesh.material.map && mesh.material.map.image;
    if (img) {
      const c = document.createElement('canvas'); c.width = tw; c.height = th;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, tw, th);
      tex = g.getImageData(0, 0, tw, th).data;
    }
    const mc = mesh.material.color || { r: 1, g: 0.8, b: 0.3 };
    return { mesh, geo, tex, tw, th, mc: [lin2s(mc.r), lin2s(mc.g), lin2s(mc.b)] };
  });
  // 高さ 1、x・z は中心を 0 に、y は中央を 0 に
  const hgt = box.max.y - box.min.y || 1, cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2, cy = (box.max.y + box.min.y) / 2;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c3 = new THREE.Vector3();
  let tot = 0; const cumL = [];
  infos.forEach((inf, k) => {
    const P = inf.geo.attributes.position, IX = inf.geo.index, n = IX ? IX.count / 3 : P.count / 3;
    inf.vi = (t, j) => IX ? IX.getX(t * 3 + j) : t * 3 + j;
    for (let t = 0; t < n; t++) {
      a.fromBufferAttribute(P, inf.vi(t, 0)); b.fromBufferAttribute(P, inf.vi(t, 1)); c3.fromBufferAttribute(P, inf.vi(t, 2));
      tot += b.clone().sub(a).cross(c3.clone().sub(a)).length() / 2; cumL.push(tot); tris.push(k, t);
    }
  });
  const cum = Float64Array.from(cumL), triN = cum.length;
  const n = samples.n, aT = new Float32Array(n * 3), aC = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = Math.random() * tot; let lo = 0, hi = triN - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    const inf = infos[tris[lo * 2]], t = tris[lo * 2 + 1], P = inf.geo.attributes.position, UV = inf.geo.attributes.uv, CL = inf.geo.attributes.color;
    let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, i0 = inf.vi(t, 0), i1 = inf.vi(t, 1), i2 = inf.vi(t, 2);
    aT[i * 3] = ((P.getX(i0) * w + P.getX(i1) * u + P.getX(i2) * v) - cx) / hgt;
    aT[i * 3 + 1] = ((P.getY(i0) * w + P.getY(i1) * u + P.getY(i2) * v) - cy) / hgt;
    aT[i * 3 + 2] = ((P.getZ(i0) * w + P.getZ(i1) * u + P.getZ(i2) * v) - cz) / hgt;
    let R = inf.mc[0], G = inf.mc[1], B = inf.mc[2];
    if (inf.tex && UV) {
      const tu = UV.getX(i0) * w + UV.getX(i1) * u + UV.getX(i2) * v, tv = UV.getY(i0) * w + UV.getY(i1) * u + UV.getY(i2) * v;
      const px = Math.min(inf.tw - 1, Math.max(0, Math.floor((tu - Math.floor(tu)) * inf.tw))), py = Math.min(inf.th - 1, Math.max(0, Math.floor((tv - Math.floor(tv)) * inf.th)));
      const o = (py * inf.tw + px) * 4; R = inf.tex[o] / 255; G = inf.tex[o + 1] / 255; B = inf.tex[o + 2] / 255;
    } else if (CL && inf.mesh.material.vertexColors) {
      R *= lin2s(CL.getX(i0) * w + CL.getX(i1) * u + CL.getX(i2) * v); G *= lin2s(CL.getY(i0) * w + CL.getY(i1) * u + CL.getY(i2) * v); B *= lin2s(CL.getZ(i0) * w + CL.getZ(i1) * u + CL.getZ(i2) * v);
    }
    aC[i * 3] = R; aC[i * 3 + 1] = G; aC[i * 3 + 2] = B;
  }
  samples.aT = aT; samples.aC = aC; samples.trophy = true;
  // 粒のための計算に使ったものは手放す。実物の表示用（タップで切り替え）には、メッシュを残す：高さ 1・中心が原点に揃えておく
  for (const inf of infos) { inf.geo.dispose(); inf.tex = null; if (inf.mesh.material.map) { inf.mesh.material.map.dispose(); inf.mesh.material.map = null; } }
  // メッシュの頂点そのものを「高さ 1・中心が原点」に直し、変換を持たない単純な形にして、まとめる（切替の境目を、そのまま高さで判定するため）
  const root = new THREE.Group();
  const norm = new THREE.Matrix4().makeScale(1 / hgt, 1 / hgt, 1 / hgt).multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, -cz));
  for (const mesh of parts) {
    mesh.geometry.applyMatrix4(mesh.matrixWorld.clone().premultiply(norm));
    mesh.position.set(0, 0, 0); mesh.rotation.set(0, 0, 0); mesh.scale.set(1, 1, 1); mesh.updateMatrix();
    root.add(mesh);
  }
  samples.trophyReal = root;
}

export class TitlePeel {
  // markerUrl: 紙面の絵（マーカー画像）。award / awardKey: 賞。targets/title_<awardKey>.png があれば、その形を使う
  static async load(markerUrl, { award, awardKey }) {
    const img = await loadImage(markerUrl);
    const W = img.width, H = img.height;
    const tc = document.createElement('canvas'); tc.width = W; tc.height = H;
    const tg = tc.getContext('2d', { willReadFrequently: true });
    let fromFile = false, svgText = null, svgImg = null;
    try {   // 賞名の SVG（パス）：形・立体の元になる
      const res = await fetch(`./targets/title_${awardKey}.svg`);
      if (res.ok) {
        svgText = await res.text();
        const sized = svgText.replace('<svg ', '<svg width="2400" height="' + Math.round(2400 * 35.68 / 612.81) + '" ');
        svgImg = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sized));
      }
    } catch (e) { svgText = null; svgImg = null; }
    if (svgImg) { drawTitle(tg, W, H, award, null, svgImg); fromFile = true; }
    else {
      try { const ti = await loadImage(`./targets/title_${awardKey}.png`); tg.drawImage(ti, 0, 0, W, H); fromFile = true; }
      catch (e) { drawTitle(tg, W, H, award); }
    }
    TitlePeel.titleImg = svgImg;
    const d = tg.getImageData(0, 0, W, H).data;
    let x0 = W, x1 = 0, y0 = H, y1 = 0, r = 0, g = 0, b = 0, n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (d[i + 3] > 40) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      }
    }
    if (!n) throw new Error('title empty');
    const PAD = 16;
    x0 = Math.max(0, x0 - PAD); y0 = Math.max(0, y0 - PAD); x1 = Math.min(W, x1 + PAD); y1 = Math.min(H, y1 + PAD);
    const bw = x1 - x0, bh = y1 - y0;
    const mc = document.createElement('canvas'); mc.width = bw; mc.height = bh;
    mc.getContext('2d').drawImage(tc, x0, y0, bw, bh, 0, 0, bw, bh);
    const dc = document.createElement('canvas'); dc.width = bw; dc.height = bh;
    const dctx = dc.getContext('2d');
    dctx.drawImage(mc, 0, 0); dctx.globalAlpha = 0.35;
    for (const rr of [4, 8, 12]) for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2; dctx.drawImage(mc, Math.round(Math.cos(a) * rr), Math.round(Math.sin(a) * rr));
    }
    const tex = (cv) => { const t = new THREE.CanvasTexture(cv); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; return t; };
    // 紙面の色（白い部分）の基準
    const fc = document.createElement('canvas'); fc.width = W; fc.height = H;
    const fctx = fc.getContext('2d', { willReadFrequently: true }); fctx.drawImage(img, 0, 0);
    const wp = fctx.getImageData(Math.round(0.45 * W) - 2, Math.round((0.5 + 0.31 / ASPECT) * H) - 2, 5, 5).data;
    let wr = 0, wg = 0, wb = 0; for (let i = 0; i < 25; i++) { wr += wp[i * 4]; wg += wp[i * 4 + 1]; wb += wp[i * 4 + 2]; }
    const plate = new THREE.CanvasTexture(fc); plate.minFilter = THREE.LinearFilter; plate.generateMipmaps = false;
    // 粒子の元：文字の画素を間引いて粒にする（表面は細かく、厚みの層は粗く）
    const md = mc.getContext('2d').getImageData(0, 0, bw, bh).data;
    const P = [], UV = [], RD = [], LY = [];
    const STEP_F = 1.6, STEP_B = 2.4, BACK = 5;
    for (let L = 0; L <= BACK; L++) {
      const st = L === 0 ? STEP_F : STEP_B;
      for (let y = 0; y < bh; y += st) for (let x = 0; x < bw; x += st) {
        const jx = x, jy = y;
        const ix = Math.min(bw - 1, Math.max(0, Math.round(jx))), iy = Math.min(bh - 1, Math.max(0, Math.round(jy)));
        if (md[(iy * bw + ix) * 4 + 3] < 128) continue;
        P.push((jx - bw / 2) / W, -(jy - bh / 2) / W, 0); UV.push(jx / bw, 1 - jy / bh);
        RD.push(Math.random(), Math.random(), Math.random(), Math.random()); LY.push(L);
      }
    }
    let samples = {
      n: LY.length, pos: new Float32Array(P), uv: new Float32Array(UV), rand: new Float32Array(RD), layer: new Float32Array(LY),
      size: STEP_F / W * 1.0,
    };
    let base = null;
    const fx = new URLSearchParams(location.search).get('fx') || 'glow';
    if (svgText && fx === 'dust') {   // SVG のパスから立体の形を作り、その表面に粒を並べる（板の重ねではなく、本物の厚みの形）
      const sc = TITLE_W / 612.81, depthW = 0.02;
      const data = new SVGLoader().parse(svgText);
      const tris = [];   // [ax,ay,az, bx,by,bz, cx,cy,cz, nx,ny,nz, area]
      let area = 0;
      for (const p of data.paths) for (const sh of SVGLoader.createShapes(p)) {
        const gm = new THREE.ExtrudeGeometry(sh, { depth: depthW / sc, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.4, bevelSegments: 2, curveSegments: 8 });
        const ps = gm.getAttribute('position');
        const T = (i) => [(ps.getX(i) - 612.81 / 2) * sc, -(ps.getY(i) - 35.68 / 2) * sc, (ps.getZ(i) - depthW / sc) * sc];
        for (let i = 0; i < ps.count; i += 3) {
          const A = T(i), B = T(i + 1), C = T(i + 2);
          const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
          let nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
          const l = Math.hypot(nx, ny, nz); if (l < 1e-12) continue;
          // 上下反転で向きが逆になるため、もとの向きに直す（z 方向はそのまま）
          nx = -nx / l; ny = -ny / l; nz = -nz / l;
          if (nz < -0.9) continue;      // 裏面は見えない
          const ar = l / 2; tris.push([...A, ...B, ...C, nx, ny, nz, ar]); area += ar;
        }
        gm.dispose();
      }
      if (tris.length) {
        const s = STEP_F / W, N = Math.min(220000, Math.round(area / (s * s) * 2.2));
        // 面積に比例して、三角形を選ぶ
        const cum = new Float64Array(tris.length); let acc = 0; tris.forEach((t, i) => { acc += t[12]; cum[i] = acc; });
        const pos = new Float32Array(N * 3), uvA = new Float32Array(N * 2), rnd = new Float32Array(N * 4), lay = new Float32Array(N), nor = new Float32Array(N * 3);
        const dx = (0.5 * W - (x0 + bw / 2)) / W, dy = -(TITLE_CY * H - (y0 + bh / 2)) / W;   // 賞名の中心 → 切り出した範囲の中心
        for (let k = 0; k < N; k++) {
          const r = Math.random() * acc; let lo = 0, hi = cum.length - 1;
          while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
          const t = tris[lo]; let a = Math.random(), b = Math.random(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
          const c = 1 - a - b;
          const x = t[0] * c + t[3] * a + t[6] * b, y = t[1] * c + t[4] * a + t[7] * b, z = t[2] * c + t[5] * a + t[8] * b;
          pos[k * 3] = x + dx; pos[k * 3 + 1] = y + dy; pos[k * 3 + 2] = z;
          uvA[k * 2] = (pos[k * 3] * W + bw / 2) / bw; uvA[k * 2 + 1] = 0.5 + pos[k * 3 + 1] * W / bh;
          rnd[k * 4] = Math.random(); rnd[k * 4 + 1] = Math.random(); rnd[k * 4 + 2] = Math.random(); rnd[k * 4 + 3] = Math.random();
          lay[k] = t[11] > 0.5 ? 0 : 1; nor[k * 3] = t[9]; nor[k * 3 + 1] = t[10]; nor[k * 3 + 2] = t[11];
        }
        samples = { n: N, pos, uv: uvA, rand: rnd, layer: lay, normal: nor, size: s };
        const m = svgText.match(/fill="#([0-9a-fA-F]{6})"/);
        if (m) base = new THREE.Vector3(parseInt(m[1].slice(0, 2), 16) / 255, parseInt(m[1].slice(2, 4), 16) / 255, parseInt(m[1].slice(4, 6), 16) / 255);
      }
    }
    if (svgText && !base) {
      const m = svgText.match(/fill="#([0-9a-fA-F]{6})"/);
      if (m) base = new THREE.Vector3(parseInt(m[1].slice(0, 2), 16) / 255, parseInt(m[1].slice(2, 4), 16) / 255, parseInt(m[1].slice(4, 6), 16) / 255);
    }
    // 粒子の立方体風（PixotopeSample の NS_CubePath の見え方に倣う）：辺を強調せず、立体の表面〜内部に、濃淡のむらを持たせて点を散らし、周囲に塵のような点を薄く漂わせる
    if (svgText && fx === 'glow') {
      const depthW = 0.016;
      const dx = (0.5 * W - (x0 + bw / 2)) / W, dy = -(TITLE_CY * H - (y0 + bh / 2)) / W;
      const pos = [], uvA = [], rnd = [], lay = [], edg = [];
      const solid = []; for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (md[(y * bw + x) * 4 + 3] > 128) solid.push(x, y);
      // 濃淡のむら（なめらかなノイズ）
      const nz = (x, y) => 0.5 + 0.25 * Math.sin(x * 0.045 + 1.3) * Math.cos(y * 0.06 + 0.4) + 0.15 * Math.sin(x * 0.11 + y * 0.09 + 2.1) + 0.1 * Math.cos(x * 0.21 - y * 0.17);
      const add = (px, py, z, halo) => {
        const x = (px - bw / 2) / W, y = -(py - bh / 2) / W;
        pos.push(x, y, z); uvA.push(px / bw, 1 - py / bh);
        rnd.push(Math.random(), Math.random(), Math.random(), Math.random());
        lay.push(!halo && z > -depthW * 0.1 ? 0 : 1);
        edg.push(Math.min(1, Math.max(0, 0.25 + 0.75 * Math.random() * Math.random() * 1.6)));   // 点ごとの明るさ（暗い点が多く、ときどき明るい）
      };
      const N0 = Math.min(100000, solid.length / 2 * 6) * (parseFloat(new URLSearchParams(location.search).get("n")) || 1);
      for (let k = 0; k < N0 * 2 && pos.length / 3 < N0; k++) {
        const j = Math.floor(Math.random() * solid.length / 2) * 2, px = solid[j], py = solid[j + 1];
        if (Math.random() > 0.45 + 0.55 * nz(px, py)) continue;                       // むら：まばらな所と、詰まった所
        const r = Math.random();
        const z = r < 0.28 ? -Math.random() * depthW * 0.08 : r < 0.5 ? -depthW + Math.random() * depthW * 0.08 : -Math.random() * depthW;   // 表面に多く、内部にも
        add(px, py, z, false);
      }
      const N1 = Math.round(N0 * 0.08);                                               // 周りに漂う塵：元の点から、指数的に減る距離だけ離す
      for (let k = 0; k < N1; k++) {
        const j = Math.floor(Math.random() * solid.length / 2) * 2;
        const d = -Math.log(1 - Math.random()) * 5.0, a = Math.random() * 6.2832, b = (Math.random() * 2 - 1) * Math.PI / 2;
        add(solid[j] + Math.cos(a) * Math.cos(b) * d, solid[j + 1] + Math.sin(a) * Math.cos(b) * d, -depthW / 2 + Math.sin(b) * d / W * 1.0, true);
      }
      samples = { n: lay.length, pos: new Float32Array(pos), uv: new Float32Array(uvA), rand: new Float32Array(rnd), layer: new Float32Array(lay), edge: new Float32Array(edg), glow: true, size: 1.5 / W };
    }
    if (samples && samples.glow && new URLSearchParams(location.search).get("trophy") !== "0") {
      try { await addTrophy(samples); } catch (e) { console.warn("trophy", e); }
    }
    // 箱組：文字の形を、小さな角丸の立方体で埋める（柄と同じ色・同じ質感）
    let cubes = null;
    const prm = new URLSearchParams(location.search);
    if (svgText && fx === 'cube') {
      const cs = parseFloat(prm.get('cube')) || 0.0030, K = 4;
      const stepPx = cs * W, P2 = [], UV2 = [], RD2 = [], CL2 = [];
      const pal = [[0.94, 0.51, 0.19], [0.76, 0.25, 0.11], [0.11, 0.60, 0.70], [0.06, 0.42, 0.71]];
      const bc = base ? [base.x, base.y, base.z] : pal[0];
      for (let py = stepPx / 2; py < bh; py += stepPx) for (let px = stepPx / 2; px < bw; px += stepPx) {
        const ix = Math.min(bw - 1, Math.round(px)), iy = Math.min(bh - 1, Math.round(py));
        if (md[(iy * bw + ix) * 4 + 3] < 140) continue;
        const x = (px - bw / 2) / W, y = -(py - bh / 2) / W;
        for (let k = 0; k < K; k++) {
          P2.push(x, y, -(k + 0.5) * cs); UV2.push(px / bw, 1 - py / bh);
          RD2.push(Math.random(), Math.random(), Math.random(), Math.random());
          const c = Math.random() < 0.55 ? bc : pal[Math.floor(Math.random() * 4)];
          const v = 0.92 + Math.random() * 0.14; CL2.push(c[0] * v, c[1] * v, c[2] * v);
        }
      }
      cubes = { n: P2.length / 3, pos: new Float32Array(P2), uv: new Float32Array(UV2), rand: new Float32Array(RD2), col: new Float32Array(CL2), cs };
    }
    return new TitlePeel({
      base, cubes,
      samples: new URLSearchParams(location.search).get('plate') === '1' ? null : samples,
      w: bw / W, h: bh / W, cx: (x0 + bw / 2) / W - 0.5, cy: (H / 2 - (y0 + bh / 2)) / W,
      mask: tex(mc), maskD: tex(dc), plate, plateWhite: new THREE.Vector3(wr / 25 / 255, wg / 25 / 255, wb / 25 / 255),
      side: new THREE.Vector3(r / n / 255 * 0.62, g / n / 255 * 0.62, b / n / 255 * 0.62),
    });
  }

  constructor(o) {
    this.count = 1;
    this.group = new THREE.Group();
    this.uniforms = { uTime: { value: 0 }, uForm: { value: 0 }, uViewH: { value: 800 } };
    this.shared = {
      tVideo: { value: null }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uGroupWorld: { value: this.group.matrixWorld }, uC0: { value: new THREE.Vector2(o.cx, o.cy) },
      uHome: { value: new THREE.Vector3(0, 0.0, 0.26) }, uQ: { value: 0 }, uTilt: { value: 0.9 }, uYaw: { value: 0 }, uTime: this.uniforms.uTime,
      uSpacing: { value: SPACING }, uBig: { value: parseFloat(new URLSearchParams(location.search).get("big")) || 1.6 }, uSet: { value: -1 },
    };
    this.paper = { value: new THREE.Vector3(0.96, 0.97, 0.98) };
    this.patchProg = { value: 0 };
    this.video = null; this.container = null; this.src = null;
    this.ready = false; this._pend = false; this._frame = 0;
    this.white = new THREE.Vector2(0.5, 0.2); this._v = new THREE.Vector3();
    this._cv = document.createElement('canvas'); this._cv.width = this._cv.height = 4;
    this._cx = this._cv.getContext('2d', { willReadFrequently: true });
    this.plateWhite = o.plateWhite;
    this.tilt = 0.9; this.yaw = 0;

    if (o.cubes) { this._buildCubes(o); this.state = 'hidden'; this.t0 = 0; this.T_FORM = 3.6; this.T_CLOSE = 2.4; return; }
    if (o.samples) { this._buildDust(o); this.state = 'hidden'; this.t0 = 0; this.T_FORM = 4.4; this.T_CLOSE = 2.4; return; }
    const geo = new THREE.PlaneGeometry(o.w, o.h, 110, 14);
    const mkVertexUniforms = (k) => ({ ...this.shared, uK: { value: k } });
    // 当て板
    const patchMat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: fragPatch, transparent: true, depthWrite: false, depthTest: true,
      uniforms: { ...mkVertexUniforms(0), uQ: { value: 0 }, uMask: { value: o.maskD }, uPlate: { value: o.plate }, uPaper: this.paper, uPlateWhite: { value: o.plateWhite }, uProg: this.patchProg },
    });
    patchMat.uniforms.uTilt = { value: 0 }; patchMat.uniforms.uYaw = { value: 0 };   // 当て板は動かない
    const patch = new THREE.Mesh(geo, patchMat); patch.position.set(0, 0, 0); patch.renderOrder = 1; patch.frustumCulled = false;
    this.group.add(patch);
    // 層：0 が表面（カメラ映像の画素）、1 以降は厚み
    for (let k = 0; k < LAYERS; k++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: vert, fragmentShader: k === 0 ? fragFace : fragSide, transparent: true, depthWrite: true, depthTest: true,
        uniforms: k === 0
          ? { ...mkVertexUniforms(0), uMask: { value: o.mask }, tVideo: this.shared.tVideo, uRect: this.shared.uRect }
          : { ...mkVertexUniforms(k), uMask: { value: o.mask }, uSide: { value: o.side } },
      });
      const m = new THREE.Mesh(geo, mat); m.renderOrder = 3; m.frustumCulled = false;
      this.group.add(m);
    }
    this.state = 'hidden'; this.t0 = 0; this.T_FORM = 3.4; this.T_CLOSE = 2.4;
  }

  // 粒子版：文字の画素を粒にして、舞い上がらせ、上空で厚みのある文字の形に集める
  _buildDust(o) {
    const s = o.samples, N = s.n;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(s.pos, 3));
    geo.setAttribute('aUV', new THREE.BufferAttribute(s.uv, 2));
    geo.setAttribute('aRand', new THREE.BufferAttribute(s.rand, 4));
    geo.setAttribute('aLayer', new THREE.BufferAttribute(s.layer, 1));
    geo.setAttribute('aEdge', new THREE.BufferAttribute(s.edge || new Float32Array(N), 1));
    geo.setAttribute('aT', new THREE.BufferAttribute(s.aT || new Float32Array(N * 3), 3));
    geo.setAttribute('aC', new THREE.BufferAttribute(s.aC || new Float32Array(N * 3), 3));
    geo.setAttribute('aN', new THREE.BufferAttribute(s.normal || (() => { const a = new Float32Array(N * 3); for (let i = 0; i < N; i++) a[i * 3 + 2] = 1; return a; })(), 3));
    this.count = N;
    this.uniforms.uSize = { value: s.size };
    const U = { ...this.shared, uSize: this.uniforms.uSize, uViewH: this.uniforms.uViewH, tVideo: this.shared.tVideo, uRect: this.shared.uRect, uSide: { value: o.side }, uSpacing: this.shared.uSpacing, uBase: { value: o.base || new THREE.Vector3(0.94, 0.51, 0.19) }, uSurf: { value: s.normal ? 1 : 0 }, uGlow: { value: s.glow ? 1 : 0 }, uTrophy: { value: s.trophy ? 1 : 0 }, uDist: { value: 1.0 }, uTH: { value: parseFloat(new URLSearchParams(location.search).get("th")) || (new URLSearchParams(location.search).get("stand") === "0" ? 0.55 : 1.65) }, uTSize: { value: parseFloat(new URLSearchParams(location.search).get('ts')) || (new URLSearchParams(location.search).get("real") === "1" ? (new URLSearchParams(location.search).get("stand") === "0" ? 1.5 : 3.0) : 2.0) }, uHalo: { value: 0 }, uRev: { value: -1 }, uReal: { value: new URLSearchParams(location.search).get('real') === '1' ? 1 : 0 }, uKeep: { value: (() => { const g = parseFloat(new URLSearchParams(location.search).get('keep')); return isNaN(g) ? 0.5 : g; })() }, uLum: { value: (() => { const g = parseFloat(new URLSearchParams(location.search).get('lum')); return isNaN(g) ? 0.6 : g; })() }, uRoll: { value: new URLSearchParams(location.search).get('roll') === '0' ? 0 : 1 }, uStand: { value: new URLSearchParams(location.search).get('stand') === '0' ? 0 : 1 }, uGrain: { value: (() => { const g = parseFloat(new URLSearchParams(location.search).get('grain')); return isNaN(g) ? 1.0 : g; })() }, uGlowK: { value: (() => { const g = parseFloat(new URLSearchParams(location.search).get('glow')); return isNaN(g) ? 1.0 : g; })() } };
    const pts = new THREE.Points(geo, new THREE.ShaderMaterial({
      vertexShader: vertDust, fragmentShader: fragDust, uniforms: U, transparent: true, depthWrite: !s.glow, depthTest: true,
      ...(U.uReal.value ? { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, depthWrite: false } : {}),
    }));
    pts.renderOrder = 3; pts.frustumCulled = false;
    if (s.trophy && U.uGlowK.value > 0) {
      // 光のにじみの層：同じ粒の一部を、大きく・薄く・加算で重ねる（スマホの負荷を抑えるため、全体の3割）
      const hg = new THREE.BufferGeometry();
      for (const k of Object.keys(geo.attributes)) hg.setAttribute(k, geo.attributes[k]);
      hg.setDrawRange(0, Math.floor(N * 0.3));
      const halo = new THREE.Points(hg, new THREE.ShaderMaterial({
        vertexShader: vertDust, fragmentShader: fragDust, uniforms: { ...U, uHalo: { value: 1 } },
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      }));
      halo.renderOrder = 4; halo.frustumCulled = false; this._halo = halo;
      this.group.add(halo);
    }
    if (s.trophy && U.uReal.value) {
      // 接地の光（real=1）：トロフィーの足元に、賞の色の柔らかい光だまりと、ごく薄い影を置く。画面固定のトロフィーと同じ位置計算
      const cg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { uSet: this.shared.uSet, uBase: U.uBase, uTH: U.uTH, uDist: U.uDist, uRoll: U.uRoll, uStand: U.uStand, uTime: this.uniforms.uTime, uQ: this.shared.uQ },
        vertexShader: /* glsl */ `
          uniform float uTH; uniform float uDist; uniform float uRoll; uniform float uStand;
          varying vec2 vP;
          void main() {
            vP = position.xy;
            if (uStand > 0.5) {   // 賞状の面に、トロフィーの足元の円として敷く
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * 0.5 * uTH * 0.8, 0.002, 1.0);
              return;
            }
            vec3 pc = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float dist = -pc.z * uDist;
            float S = uTH * 2.0 * dist / projectionMatrix[1][1];
            float worldScale = length(modelViewMatrix[0].xyz);
            vec2 ud = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy;
            float ul = length(ud);
            vec2 u = (uRoll > 0.5 && ul > 0.2 * worldScale) ? ud / ul : vec2(0.0, 1.0);
            mat2 Rr = mat2(u.y, -u.x, u.x, u.y);
            vec2 c = (uRoll > 0.5 ? pc.xy : vec2(0.0)) + Rr * vec2(0.0, (-0.5 + 0.04) * S);
            gl_Position = projectionMatrix * vec4(c + Rr * vec2(position.x * 0.62 * S, position.y * 0.16 * S), -dist, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uSet; uniform float uQ; uniform float uTime; uniform vec3 uBase;
          varying vec2 vP;
          void main() {
            float r2 = dot(vP, vP);
            float on = smoothstep(0.6, 1.0, uQ) * (uSet < 0.0 ? 0.35 : 1.0);
            float pulse = uSet < 0.0 ? 0.0 : exp(-uSet * 1.4);
            float g = exp(-r2 * 3.2) * smoothstep(1.0, 0.7, sqrt(r2));
            float breathe = 0.88 + 0.12 * sin(uTime * 1.3);
            float sh = g * 0.16 * on;                                  // 影：中心を少し暗く
            vec3 glow = mix(uBase, vec3(1.0, 0.92, 0.75), 0.35) * g * on * (0.32 + 0.5 * pulse) * breathe;
            gl_FragColor = vec4(glow * 0.9, sh);
          }`,
        transparent: true, depthWrite: false, depthTest: false,
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      }));
      cg.renderOrder = 2; cg.frustumCulled = false;
      this.group.add(cg);
    }
    // 当て板：文字が抜けた場所から順に、紙面の色で隠す
    const geoP = new THREE.PlaneGeometry(o.w, o.h);
    const patchMat = new THREE.ShaderMaterial({
      vertexShader: vertPatch, fragmentShader: fragPatchDust, transparent: true, depthWrite: false, depthTest: true,
      uniforms: { uC0: this.shared.uC0, uQ: this.shared.uQ, uMask: { value: o.maskD }, uPlate: { value: o.plate }, uPaper: this.paper, uPlateWhite: { value: o.plateWhite } },
    });
    const patch = new THREE.Mesh(geoP, patchMat); patch.renderOrder = 1; patch.frustumCulled = false;
    this.group.add(pts);   // 印刷の賞名は消さない（当て板は使わない）
    if (s.glow && !new URLSearchParams(location.search).has('noconf')) {
      // 紙吹雪（着地の瞬間に噴き上がる）
      const M = 360, cp = new Float32Array(M * 3), cr = new Float32Array(M * 4), cv = new Float32Array(M * 3);
      for (let i = 0; i < M; i++) {
        cr.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
        cv.set([(Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.5, 0.35 + Math.random() * 0.55], i * 3);
      }
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.BufferAttribute(cp, 3));
      cg.setAttribute('aRand', new THREE.BufferAttribute(cr, 4));
      cg.setAttribute('aVel', new THREE.BufferAttribute(cv, 3));
      this.confT = { value: -1 };
      const conf = new THREE.Points(cg, new THREE.ShaderMaterial({
        vertexShader: vertConf, fragmentShader: fragConf, transparent: true, depthWrite: false, depthTest: false,
        uniforms: { uTrophy: U.uTrophy, uStand: U.uStand, uDist: U.uDist, uTH: U.uTH, uHome: this.shared.uHome, uSet: this.confT, uTime: this.shared.uTime, uBig: this.shared.uBig, uViewH: this.uniforms.uViewH, uBase: U.uBase },
      }));
      conf.renderOrder = 4; conf.frustumCulled = false;
      this.group.add(conf);
    }
    this.dust = true;
    this.pts = pts;
    this._U = U;
    // タップで切り替わる「リアル質感」のトロフィー（実物のモデル）。粒と同じ位置・向き・大きさで、同じ場所に重ねておく
    this.realK = 0; this.realV = 0; this.real = null; this.burstOn = false; this.burstT0 = 0;
    if (s.trophyReal && U.uStand.value) {
      const H = U.uTH.value * 0.8;
      const rr = new THREE.Group(); rr.rotation.x = Math.PI / 2; rr.scale.setScalar(H); rr.position.set(0, 0, 0.5 * H + 0.004);
      rr.add(s.trophyReal);
      const uRevM = U.uRev, uWarm = { value: new THREE.Color(o.base ? o.base.x : 0.94, o.base ? o.base.y : 0.51, o.base ? o.base.z : 0.19) };
      this.realMats = [];
      s.trophyReal.traverse((m) => {
        if (!m.isMesh) return;
        const mat = m.material.clone(); mat.side = THREE.DoubleSide; mat.envMapIntensity = 1.7;
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uRev = uRevM; sh.uniforms.uWarm = uWarm;
          sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying float vHt;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n vHt = position.y;');
          sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform float uRev; uniform vec3 uWarm; varying float vHt;\nvoid main() {\n float dn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);\n if (vHt > uRev + (dn - 0.5) * 0.22) discard;')
            .replace('#include <dithering_fragment>', 'gl_FragColor.rgb += uWarm * 1.6 * smoothstep(0.05, 0.0, uRev - vHt);\n#include <dithering_fragment>');
        };
        m.material = mat; this.realMats.push(mat);
      });
      rr.visible = false; this.real = rr; this.group.add(rr);
    }
  }
  // 環境（映り込み）：金属は、周りが映らないと金属に見えない。小さな「撮影スタジオ」を作って、一度だけ焼き込む
  setRenderer(renderer) {
    if (!this.real || this._env) return;
    const sc = new THREE.Scene();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec3 vP; void main(){ float h = vP.y*0.5+0.5; vec3 c = mix(vec3(0.16,0.15,0.15), vec3(0.62,0.6,0.58), smoothstep(0.0,1.0,h)); gl_FragColor = vec4(c,1.0); }',
    }));
    sc.add(sky);
    const box = (w, h, x, y, z, k, tint) => {   // 面光源（柔らかい照明の板）
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); sc.add(m);
    };
    box(7, 4, 4, 6, 5, 6.0, 0xfff1dc); box(2.5, 8, -8, 2, 2, 3.2, 0xdfe9ff); box(6, 2, 0, 3, -8, 3.4, 0xffffff); box(8, 8, 0, 9.5, 0, 2.2, 0xffffff);
    const pm = new THREE.PMREMGenerator(renderer);
    this._env = pm.fromScene(sc, 0.03).texture; pm.dispose();
    sky.geometry.dispose(); sky.material.dispose();
    for (const m of this.realMats) { m.envMap = this._env; m.needsUpdate = true; }
  }

  // 箱組版：小さな角丸の立方体で文字を組み、舞い上がらせ、上空で組み上がる
  _buildCubes(o) {
    const c = o.cubes, N = c.n;
    const box = new RoundedBoxGeometry(1, 1, 1, 2, 0.2);
    const geo = new THREE.InstancedBufferGeometry().copy(box);
    geo.instanceCount = N;
    geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(c.pos, 3));
    geo.setAttribute('aUV', new THREE.InstancedBufferAttribute(c.uv, 2));
    geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(c.rand, 4));
    geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(c.col, 3));
    this.count = N;
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: vertCube, fragmentShader: fragCube, depthWrite: true, depthTest: true,
      uniforms: { ...this.shared, uCS: { value: c.cs } },
    }));
    mesh.renderOrder = 3; mesh.frustumCulled = false;
    const patchMat = new THREE.ShaderMaterial({
      vertexShader: vertPatch, fragmentShader: fragPatchDust, transparent: true, depthWrite: false, depthTest: true,
      uniforms: { uC0: this.shared.uC0, uQ: this.shared.uQ, uMask: { value: o.maskD }, uPlate: { value: o.plate }, uPaper: this.paper, uPlateWhite: { value: o.plateWhite } },
    });
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.h), patchMat); patch.renderOrder = 1; patch.frustumCulled = false;
    this.group.add(mesh);
    this.dust = true;
  }

  // 本物の押し出し立体：SVG のパスから作る。着地の最後に、粒と入れ替わる
  _buildSolid(text) {
    const data = new SVGLoader().parse(text);
    const vb = text.match(/viewBox="([\d.\s-]+)"/)[1].trim().split(/\s+/).map(Number);
    const sc = TITLE_W / vb[2];
    const depth = 0.02 / sc;
    const holder = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xf08330, roughness: 0.4, metalness: 0.1, transparent: true, opacity: 0 });
    this.solidMat = mat;
    for (const p of data.paths) for (const sh of SVGLoader.createShapes(p)) {
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.4, bevelSegments: 3, curveSegments: 10 });
      const m = new THREE.Mesh(g, mat); m.position.z = -depth; holder.add(m);
    }
    // SVG は下向きが +Y なので上下反転し、中心を原点に、前面を z=0 に
    holder.scale.set(sc, -sc, sc);
    holder.position.set(-vb[2] / 2 * sc, vb[3] / 2 * sc, 0);
    this.solid = new THREE.Group(); this.solid.add(holder); this.solid.visible = false;
    this.solid.rotation.order = 'ZYX';
    this.group.add(this.solid);
    const hemi = new THREE.HemisphereLight(0xffffff, 0xb0a090, 1.1);
    const dir = new THREE.DirectionalLight(0xffffff, 1.6); dir.position.set(-0.3, 0.6, 1.0);
    this.group.add(hemi, dir);
    this.solidFade = 0;
  }

  setVideo(tex, video, container, src) {
    this.shared.tVideo.value = tex; this.video = video; this.container = container; this.src = src || video;
    this.ready = true;
    if (this._pend) { this._pend = false; this.form(); }
  }
  form() {
    if (this.state !== 'hidden') return;
    if (!this.ready) { this._pend = true; return; }
    this.state = 'forming'; this.t0 = this.uniforms.uTime.value;
  }
  // タップ：剥がれて上空へ ⇄ 紙に戻る
  tap() {
    const t = this.uniforms.uTime.value;
    if (this.state === 'hidden') this.form();
    else if (this.state === 'open') {
      if (this.real && this.realK === 0) { this.realK = 1; this.burstOn = true; this.burstT0 = this.uniforms.uTime.value; }   // 1回目：粒 → リアル質感のトロフィー（同時に、足元から紙吹雪）
      else { this.realK = 0; this.state = 'closing'; this.t0 = t; }   // 次：紙に戻る
    }
  }

  _samplePaper() {
    const src = this.src; if (!src) return;
    const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
    if (!sw || !sh || (src.readyState !== undefined && src.readyState < 2)) return;
    const r = this.shared.uRect.value, s = this.white;
    const px = (s.x - r.x) / r.z * sw, py = ((1 - s.y) - r.y) / r.w * sh;
    try {
      this._cx.drawImage(src, Math.max(0, px - 8), Math.max(0, py - 8), 16, 16, 0, 0, 4, 4);
      const d = this._cx.getImageData(0, 0, 4, 4).data;
      let R = 0, G = 0, B = 0; for (let i = 0; i < 16; i++) { R += d[i * 4]; G += d[i * 4 + 1]; B += d[i * 4 + 2]; }
      const p = this.paper.value, k = 0.15;
      p.x += (R / 16 / 255 - p.x) * k; p.y += (G / 16 / 255 - p.y) * k; p.z += (B / 16 / 255 - p.z) * k;
    } catch (e) { /* そのまま */ }
  }

  update(dt, camera) {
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
    const F = u.uForm.value;
    if (this.confT) this.confT.value = this.real ? (this.burstOn && this.state === "open" ? u.uTime.value - this.burstT0 : -1) : this.shared.uSet.value;
    if (this.burstOn && u.uTime.value - this.burstT0 > 8) this.burstOn = false;
    if (this.real) {
      const step = dt / 3.0;
      this.realV += Math.max(-step, Math.min(step, this.realK - this.realV));
      const sv = smooth(0, 1, this.realV);
      this._U.uRev.value = this.realV > 0.001 ? -0.62 + sv * 1.24 : -1;
      this.real.visible = this.realV > 0.001;
      this.pts.visible = this.realV < 0.999;
      if (this._halo) this._halo.visible = this.realV < 0.999;
    }
    this.shared.uQ.value = F * 1.45;
    this.shared.uSet.value = (this.state === "forming" || this.state === "open") ? t - 0.85 * this.T_FORM : -1;
    this.patchProg.value = smooth(0.0, 0.1, F);
    // 当て板（板版）は uQ=0 のまま動かさない。粒子版の当て板は、uQ で出番を決める
    if (!this.dust) this.group.children[0].material.uniforms.uQ.value = 0;

    if (this.video && this.container) {
      const vr = this.video.getBoundingClientRect(), cr = this.container.getBoundingClientRect();
      this.shared.uRect.value.set((vr.left - cr.left) / cr.width, (vr.top - cr.top) / cr.height, vr.width / cr.width, vr.height / cr.height);
    } else this.shared.uRect.value.set(0, 0, 1, 1);

    if (camera) {
      this.group.updateWorldMatrix(true, false);
      this._v.set(-0.05, -0.31, 0).applyMatrix4(this.group.matrixWorld).project(camera);
      this.white.set(this._v.x * 0.5 + 0.5, this._v.y * 0.5 + 0.5);
      // 文字が、カメラの方を向くように（向き）と、立ち上がる角度を決める
      const cam = this.group.worldToLocal(camera.getWorldPosition(new THREE.Vector3()));
      const home = this.shared.uHome.value;
      const dx = cam.x - home.x, dy = cam.y - home.y, hz = Math.hypot(dx, dy);
      if (hz > 0.3) {   // カメラが真上に近いときは、向きを変えない（わずかなずれで回らないように）
        const yawT = Math.atan2(dx, -dy);
        let dd = yawT - this.yaw; dd = Math.atan2(Math.sin(dd), Math.cos(dd));
        this.yaw += dd * 0.03;
        const elev = Math.atan2(cam.z - home.z, hz);
        this.tilt += (Math.min(1.4, Math.max(0.55, Math.PI / 2 - elev)) - this.tilt) * 0.03;
      }
      this.shared.uYaw.value = this.yaw; this.shared.uTilt.value = this.tilt;
    }
    if (this.solid) {
      // 着地したら、粒から本物の立体へ。タップで戻るときは、すぐ粒へ
      if (this.state === 'open') this.solidFade = Math.min(1, this.solidFade + dt / 0.6);
      else this.solidFade = Math.max(0, this.solidFade - dt / 0.2);
      const f = this.solidFade;
      this.solidMat.opacity = f; this.solid.visible = f > 0.001; this.pts.visible = f < 0.999;
      const h = this.shared.uHome.value;
      this.solid.position.set(h.x, h.y, h.z + 0.006 * Math.sin(u.uTime.value * 2.0));
      this.solid.rotation.set(this.tilt, 0, this.yaw);
    }
    if ((this._frame++ % 3) === 0) this._samplePaper();
  }
}
