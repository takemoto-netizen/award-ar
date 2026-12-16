import * as THREE from 'three';
import { ParticleEmerge, ASPECT } from './emerge.js';
import { PaperLift } from './lift.js';
import { PaperPortal } from './portal.js';
import { PaperSpace } from './space.js';
import { TitlePeel, drawTitle } from './peel.js';
import { AWARDS, DEFAULT_AWARD } from './awards.js';
import { GlitchPlane, GlitchEnvelope } from './glitch.js';

// URL: ?ar=1 でカメラ＋マーカー認識（無ければカメラ無しのデモ）
//      &award=best|unsung|rookie|president|senmu|kanda|hayashi|mondo  賞の種類
//      &name=受賞者名   &target=マーカー(.mind)のパス
//      &glitch=0 グリッチ無し  &step=粒の細かさ(px。小さいほど細かく重い)
const params = new URLSearchParams(location.search);
const isAR = params.has('ar');
const targetSrc = params.get('target') || './targets/marker_a4b.mind';
const winner = params.get('name') || '';
const award = AWARDS[params.get('award')] || AWARDS[DEFAULT_AWARD];
const IMG = './targets/marker_a4.png';

const container = document.getElementById('stage');
const hint = document.getElementById('hint');
const tapEl = document.getElementById('tap');
const nameEl = document.getElementById('winner');
if (nameEl) nameEl.textContent = '';
if (tapEl) tapEl.style.display = 'none';

// &mode=portal（既定：紙が奥をのぞく窓になり、立体が奥行きを持って並ぶ） / lift（紙の絵が板になって浮く） / particles（粒子）
const mode = ['space', 'portal', 'lift', 'particles'].includes(params.get('mode')) ? params.get('mode') : 'peel';
const awardKey = AWARDS[params.get('award')] ? params.get('award') : DEFAULT_AWARD;
const emerge = mode === 'peel' ? await TitlePeel.load(IMG, { award, awardKey })
  : mode === 'space' ? await PaperSpace.load({ award })
  : mode === 'portal' ? await PaperPortal.load(IMG)
  : mode === 'lift' ? await PaperLift.load(IMG)
  : await ParticleEmerge.load(IMG, { step: parseInt(params.get('step')) || (isAR ? 5 : 4) });
console.log(mode, emerge.count);
window.__fx = emerge;   // 確認用（コンソールから状態を見る・切り替える）

// グリッチ（賞状の映像が壊れる）。板は賞状より少し大きい
const glitchOn = params.get('glitch') === '1';   // 既定は無し（&glitch=1 で有効）
const gs = parseFloat(params.get('gs')) || 1;
const glitch = new GlitchPlane({ width: 1.1 * gs, height: (ASPECT + 0.1) * gs, tint: award.color });
const glitchEnv = new GlitchEnvelope();

const _sz = new THREE.Vector2();
let last = performance.now();
function tick(renderFn, renderer, camera) {
  if (renderer) { renderer.getDrawingBufferSize(_sz); emerge.uniforms.uViewH.value = _sz.y; }
  const now = performance.now();
  emerge.update(Math.min((now - last) / 1000, 0.05), camera);
  if (renderer) {
    const t = emerge.uniforms.uTime.value;
    const amt = glitchOn ? glitchEnv.value(emerge.state, t) : 0;
    glitch.update(t, amt, renderer, glitchOn ? glitchEnv.scan : -1, glitchEnv.seed);
  }
  last = now;
  renderFn();
}

window.addEventListener('pointerdown', () => emerge.tap());

// デモ用の仮の賞状（カメラ映像の代わり）：共通の絵柄の上に、賞名・名前・本文を描く
function drawCertificate(img) {
  const W = img.width, H = img.height;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  g.textAlign = 'center';
  g.fillStyle = '#1a99b3'; g.font = '700 92px sans-serif'; g.textAlign = 'right';
  g.fillText('Art be Crew', W * 0.94, H * 0.115);
  g.fillStyle = '#000'; g.fillRect(W * 0.52, H * 0.135, W * 0.42, 34);
  g.fillStyle = '#fff'; g.font = '700 22px sans-serif'; g.textAlign = 'center';
  g.fillText('A W A R D S   2 0 2 6', W * 0.73, H * 0.135 + 26);
  drawTitle(g, W, H, award, null, TitlePeel.titleImg);   // 賞名（剥がれる文字と、同じ描き方）
  g.fillStyle = '#222'; g.font = '700 72px serif'; g.textAlign = 'center';
  g.fillText(winner || '山田　太郎', W * 0.5, H * 0.60);
  g.fillStyle = '#999'; g.fillRect(W * 0.2, H * 0.67, W * 0.6, 2);
  g.fillStyle = '#222'; g.font = '26px serif'; g.textAlign = 'left';
  ['この度の受賞、誠におめでとうございます。', '日頃の素晴らしい活躍と貢献に深く感謝するとともに、', '今後のさらなる飛躍を心よりお祈り申し上げます。']
    .forEach((s, i) => g.fillText(s, W * 0.22, H * 0.74 + i * 44));
  return c;
}

// スマホの縦長の画面を、PC で再現する（&phone=1）：暗い部屋の中に、賞状が横向きで置かれている映像
function makeRoom(cert) {
  const W = 540, H = 960, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, '#2a2d33'); grd.addColorStop(1, '#0f1115');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1;
  for (let x = 0; x < W; x += 30) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y < H; y += 30) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  const pw = W * 0.9, ph = pw * ASPECT;
  g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 30; g.shadowOffsetY = 8;
  g.drawImage(cert, (W - pw) / 2, (H - ph) / 2, pw, ph);
  return c;
}

async function startDemo() {
  const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = IMG; });
  const cert0 = drawCertificate(img);
  const phone = params.has('phone');            // スマホの縦長画面を再現
  const cert = phone ? makeRoom(cert0) : cert0;
  // 賞状と同じ縦横比の枠を、画面の中央に置く
  const layout = () => {
    if (phone) { let hh = innerHeight, ww = hh * 9 / 16; if (ww > innerWidth) { ww = innerWidth; hh = ww * 16 / 9; } Object.assign(container.style, { inset: 'auto', left: '50%', top: '50%', width: ww + 'px', height: hh + 'px', transform: 'translate(-50%,-50%)' }); return [ww, hh]; }
    let w = innerWidth, h = w * ASPECT;
    if (h > innerHeight) { h = innerHeight; w = h / ASPECT; }
    Object.assign(container.style, { inset: 'auto', left: '50%', top: '50%', width: w + 'px', height: h + 'px', transform: 'translate(-50%,-50%)' });
    return [w, h];
  };
  let [w, h] = layout();
  container.style.background = `#fff url(${cert.toDataURL()}) center / 100% 100% no-repeat`;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h);
  renderer.setClearColor(0x000000, 0);
  glitch.useCanvas(cert);
  emerge.setVideo?.(glitch.uniforms.tVideo.value, null, null, cert);   // 映像の代わりに、背景と同じ画像
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const KS = parseFloat(params.get('sim')) || 1;   // 実機（MindAR）と同じく、世界を大きくして、カメラの近い面を 10 にする（検証用）
  const fov = 40, camera = new THREE.PerspectiveCamera(fov, w / h, KS > 1 ? 10 : 0.01, KS > 1 ? 100000 : 100);
  const D0 = phone ? 1 / (1.8 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * (9 / 16)) : (ASPECT / 2) / Math.tan(THREE.MathUtils.degToRad(fov / 2)); // 賞状がちょうど枠いっぱいに見える距離（phone：画面の横幅の9割）
  const D = D0 * KS;
  emerge.setRenderer?.(renderer);
  emerge.group.scale.setScalar(KS);
  emerge.group.rotation.z = THREE.MathUtils.degToRad(parseFloat(params.get('rot')) || 0);   // 検証用：賞状（の演出側）を回して、トロフィーが賞状の向きに立つかを見る
  scene.add(emerge.group);
  glitch.mesh.position.z = 0.001;
  scene.add(glitch.mesh);
  addEventListener('resize', () => {
    [w, h] = layout(); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  });
  hint.textContent = `デモ表示（カメラなし）｜${award.label}　画面をタップで もう一度、落ちて噴き出す`;
  // 板の演出では、背景（絵）が画面に固定のため、カメラは動かさない（&orbit=1 で動かす）
  const fixed = params.has('still') || phone || (mode === 'lift' && !params.has('orbit'));
  setTimeout(() => emerge.form(), 500);
  renderer.setAnimationLoop(() => tick(() => {
    const ts = performance.now();
    const k = mode === 'particles' ? 1 : 0.45;   // 背景の絵は画面に固定なので、板・窓では揺れを小さく
    const a = fixed ? 0 : Math.sin(ts / 2600) * 0.16 * k, b = fixed ? 0 : Math.cos(ts / 3300) * 0.07 * k;
    camera.position.set(Math.sin(a) * D, Math.sin(b) * D, Math.cos(a) * Math.cos(b) * D);
    const tl = THREE.MathUtils.degToRad(parseFloat(params.get('tilt')) || 0);   // 検証用：カメラを賞状の手前（下側）へ傾けて、斜めから見る（背景の絵は平面のまま）
    if (tl) camera.position.set(0, -Math.sin(tl) * D, Math.cos(tl) * D);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }, renderer, camera));
}

async function startAR() {
  const { MindARThree } = await import('mindar-image-three');
  // カメラの解像度：指定しないと、iPhone では 640×480 になりやすく、少し離れた賞状の特徴点が拾えず、認識がシビアになる。HD（1280×720）を希望する（&cam=0 で従来どおり）
  if (params.get('cam') !== '0' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => {
      if (c && c.video && typeof c.video === 'object' && !c.video.width) c = { ...c, video: { ...c.video, width: { ideal: 1280 }, height: { ideal: 720 } } };
      return gum(c).catch(() => gum(c && c.video ? { ...c, video: { facingMode: c.video.facingMode } } : c));
    };
  }
  const mindar = new MindARThree({
    container, imageTargetSrc: targetSrc,
    uiLoading: 'no', uiScanning: 'no', uiError: 'no',
    // 追従フィルターは MindAR の標準値（強く滑らかにすると遅れて横滑りして見える）
    filterMinCF: 0.001, filterBeta: 1000,
    // 認識の取りこぼしを減らし、見失ってもすぐには消さない
    missTolerance: 60, warmupTolerance: 2,
  });
  const { renderer, scene, camera } = mindar;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  emerge.setRenderer?.(renderer);
  const anchor = mindar.addAnchor(0);
  const smooth = new THREE.Group(); smooth.matrixAutoUpdate = false; scene.add(smooth);
  smooth.add(emerge.group);
  glitch.mesh.position.z = 0.001;
  smooth.add(glitch.mesh);
  // 追跡の姿勢に、追加の平滑化をかける。「止まっているときは強く（小さな揺れを消す）、速く動かしているときは弱く（遅れて横滑りしない）」：One Euro フィルター
  const sp = new THREE.Vector3(), sq = new THREE.Quaternion(), ss = new THREE.Vector3();
  const tp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts2 = new THREE.Vector3();
  let sInit = false, sLast = performance.now(), lostAt = 0;
  let vP = 0, vR = 0;   // 姿勢の速さ（賞状の横幅／秒、ラジアン／秒）：ならしたもの
  const LEAD = parseFloat(params.get("lead") || "0.05");   // 秒。映像より、姿勢の計算が遅れる分を見越して、動きの先を少し読む（0 で無し）
  const pvel = new THREE.Vector3(), pPrev = new THREE.Vector3(), qPrev = new THREE.Quaternion(), qVel = new THREE.Quaternion(), qI = new THREE.Quaternion(), dq = new THREE.Quaternion(), pp = new THREE.Vector3(), pq = new THREE.Quaternion();
  const TAU = parseFloat(params.get("tau") || "0.18");   // 秒。止まっているときの滑らかさ（大きいほど滑らか）
  const BETA = parseFloat(params.get("beta") || "12");   // 動かしたときに、どれだけ素早く追うか（大きいほど遅れが少ない）
  const fcMin = 1 / (2 * Math.PI * TAU);
  const alphaOf = (dt, speed) => { const fc = fcMin + BETA * speed; const tc = 1 / (2 * Math.PI * fc); return 1 / (1 + tc / dt); };
  function smoothPose() {
    const now = performance.now(), dt = Math.min(0.1, Math.max(0.001, (now - sLast) / 1000)); sLast = now;
    smooth.visible = anchor.group.visible;
    if (!anchor.group.visible) { if (!lostAt) lostAt = now; if (now - lostAt > 800) sInit = false; return; }
    lostAt = 0;
    anchor.group.matrix.decompose(tp, tq, ts2);
    if (!sInit) { sp.copy(tp); sq.copy(tq); ss.copy(ts2); sInit = true; vP = vR = 0; pvel.set(0, 0, 0); qVel.identity(); pPrev.copy(sp); qPrev.copy(sq); }
    else {
      const w = Math.max(ss.x, 1e-6);
      const rawP = tp.distanceTo(sp) / w / dt, rawR = tq.angleTo(sq) / dt;
      const a0 = 1 / (1 + (1 / (2 * Math.PI * 1.0)) / dt);   // 速さそのものも、ならす（1Hz）
      vP += (rawP - vP) * a0; vR += (rawR - vR) * a0;
      const aP = alphaOf(dt, vP), aR = alphaOf(dt, vR * 0.6);
      sp.lerp(tp, aP); sq.slerp(tq, aR); ss.lerp(ts2, aP);
    }
    // 先読み：ならした姿勢の速度から、少し先の姿勢を出す。動いているときだけ（止まっているときは、ノイズを拾わないように 0）
    const w2 = Math.max(ss.x, 1e-6);
    pvel.lerp(sp.clone().sub(pPrev).divideScalar(dt), 0.3); dq.copy(qPrev).invert().multiply(sq); qVel.slerp(dq, 0.3);
    pPrev.copy(sp); qPrev.copy(sq);
    const gate = Math.min(1, Math.max(0, (vP - 0.08) / 0.25)) * LEAD;
    pp.copy(sp).addScaledVector(pvel, gate);
    pq.copy(sq).multiply(qI.identity().slerp(qVel, Math.min(3, gate / dt)));
    smooth.matrix.compose(pp, pq, ss); smooth.matrixWorldNeedsUpdate = true;
  }
  anchor.onTargetFound = () => { hint.style.opacity = 0; if (emerge.state === 'hidden' && !emerge._started) { emerge._started = true; emerge.form(); } };
  anchor.onTargetLost = () => { hint.style.opacity = 1; };
  try {
    await mindar.start();
  } catch (e) {
    hint.textContent = 'カメラを起動できません。標準ブラウザ（iPhone は Safari、Android は Chrome）で開き直してください。';
    console.error(e);
    return;
  }
  glitch.useVideo(mindar.video, container);
  emerge.setVideo?.(glitch.uniforms.tVideo.value, mindar.video, container, mindar.video);
  hint.textContent = '賞状にカメラをかざしてください';
  renderer.setAnimationLoop(() => { smoothPose(); tick(() => renderer.render(scene, camera), renderer, camera); });
}

if (isAR) startAR(); else startDemo();

// 計測用：&fps=1 で、画面の左上に、1秒あたりの描画回数を出す
if (params.has('fps')) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:6px;top:6px;z-index:99;background:rgba(0,0,0,.6);color:#0f0;font:14px monospace;padding:2px 6px';
  document.body.appendChild(el);
  let n = 0, t0 = performance.now();
  (function loop() { n++; const t = performance.now(); if (t - t0 >= 1000) { el.textContent = Math.round(n * 1000 / (t - t0)) + ' fps'; n = 0; t0 = t; } requestAnimationFrame(loop); })();
}
