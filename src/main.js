import * as THREE from 'three';
import { ParticleTrophy } from './particles.js';

const params = new URLSearchParams(location.search);
// ?ar=1 でカメラ＋マーカー認識。それ以外（または ?demo=1）はカメラ無しのデモ表示。
const isAR = params.has('ar');
const targetSrc = params.get('target') || './targets/marker.mind';
const winner = params.get('name') || '';

const container = document.getElementById('stage');
const hint = document.getElementById('hint');
const nameEl = document.getElementById('winner');
if (winner) nameEl.textContent = winner;

const trophy = new ParticleTrophy({ count: isAR ? 25000 : 40000 });
// アンカー空間は XY 平面がマーカー面、+Z が手前。トロフィーは Y 上なので X 軸まわりに 90°
const holder = new THREE.Group();
holder.rotation.x = Math.PI / 2;
holder.scale.setScalar(0.9);
holder.add(trophy.points);

let last = performance.now();
const _sz = new THREE.Vector2();
function tick(renderFn, renderer) {
  if (renderer) { renderer.getDrawingBufferSize(_sz); trophy.uniforms.uViewH.value = _sz.y; }
  const now = performance.now();
  trophy.update(Math.min((now - last) / 1000, 0.05));
  last = now;
  renderFn();
}

// タップで 集まる ⇄ 散る
function toggle() {
  if (trophy.state === 'formed' || trophy.state === 'forming') trophy.scatter();
  else if (trophy.state === 'hidden') trophy.form();
}
window.addEventListener('pointerdown', toggle);

async function startDemo() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x05070d);
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.01, 100);
  camera.position.set(0, 0.7, 2.6);
  camera.lookAt(0, 0.4, 0);
  const demoRoot = new THREE.Group();
  holder.rotation.x = 0; // デモでは Y 上のまま
  demoRoot.add(holder);
  scene.add(demoRoot);
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  });
  hint.textContent = 'デモ表示（カメラなし）｜タップで散る／集まる';
  setTimeout(() => trophy.form(), 400);
  renderer.setAnimationLoop(() => tick(() => {
    demoRoot.rotation.y += 0.004;
    renderer.render(scene, camera);
  }, renderer));
}

async function startAR() {
  const { MindARThree } = await import('mindar-image-three');
  const mindar = new MindARThree({
    container, imageTargetSrc: targetSrc,
    uiLoading: 'no', uiScanning: 'no', uiError: 'no',
    filterMinCF: 0.0001, filterBeta: 0.001, // 小さいほど揺れが少ない（追従は遅くなる）
  });
  const { renderer, scene, camera } = mindar;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const anchor = mindar.addAnchor(0);
  anchor.group.add(holder);
  anchor.onTargetFound = () => { hint.style.opacity = 0; if (trophy.state === 'hidden') trophy.form(); };
  anchor.onTargetLost = () => { hint.style.opacity = 1; };
  try {
    await mindar.start();
  } catch (e) {
    hint.textContent = 'カメラを起動できません。標準ブラウザ（iPhone は Safari、Android は Chrome）で開き直してください。';
    console.error(e);
    return;
  }
  hint.textContent = '賞状のマークにカメラをかざしてください';
  renderer.setAnimationLoop(() => tick(() => renderer.render(scene, camera), renderer));
}

if (isAR) startAR(); else startDemo();
