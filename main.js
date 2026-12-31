// 主程序：渲染、天空与光照、相机、输入、计时，以及各模块的装配。
// 坐标约定：s = -z，朝 -Z 前进，+X 为右；heading 从 -Z 向右为正（弧度），Object3D 偏航 = -heading。
import * as THREE from 'three';
import assets from 'game-assets';
import { LENGTH, ROUTES, setRoute, getRoute } from './route.js';
import { createTerrain, heightAt } from './terrain.js';
import { createLandmarks } from './landmarks.js';
import { LIGHTS, WEATHERS, resolveAtmosphere, prepareSkyBase, gradeSky, createWeather } from './atmosphere.js';
import { bikes } from './bike.js';
import { createVehicle } from './vehicle.js';
import { createDrive } from './drive.js';
import { createGamepad } from './gamepad.js';
import { createUI } from './ui.js';

const SIM_DT = 1 / 60;
const SHADOW_SPAN = 50, SHADOW_MAP = 2048, SUN_DISTANCE = 80;
const DEFAULT_SUN_DIR = new THREE.Vector3(-0.8, 0.53, 0.38).normalize();

const PIVOT_HEIGHT = 0.84;
const COCKPIT_FOV = 73, COCKPIT_NEAR = 0.025, COCKPIT_PITCH = THREE.MathUtils.degToRad(-12);
const CHASE_NEAR = 0.3, FAR = 6000;
const PAD_LOOK_YAW = 2.4, PAD_LOOK_PITCH = 1.2; // 右摇杆推满的环视角速度（弧度/秒）

const KEYS = {
  KeyW: 'gas', ArrowUp: 'gas',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'hand',
};
const ACTION_KEYS = {
  KeyB: 'cycleBike', KeyC: 'camera', KeyM: 'sound', KeyR: 'reset', KeyH: 'hud', KeyP: 'pause', Escape: 'pause', KeyF: 'fullscreen',
};
// 过终点后的停车指令：油门与刹车同时给，drive 只制动、不会转为倒车。
const STOP_INPUT = Object.freeze({ gas: true, back: true, left: false, right: false, hand: true });

const clamp = THREE.MathUtils.clamp;
const approach = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const testMode = new URLSearchParams(location.search).has('test');
const garage = new Map();
const storeKey = {
  bike: 'changthang.bike', route: 'changthang.route',
  light: 'changthang.light', weather: 'changthang.weather',
};
function readKey(key, fallback = null) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function writeKey(key, value) {
  try { localStorage.setItem(key, value); } catch { /* 禁用存储时仍可继续 */ }
}
function initialBike() {
  const id = readKey(storeKey.bike);
  return bikes.find(bike => bike.id === id) ?? bikes[0];
}

// 启动前先确定路段并初始化样条 / 地形参数，之后所有模块读到的 LENGTH 都随之变化。
const initialRoute = ROUTES.find((r) => r.id === readKey(storeKey.route)) ?? ROUTES[0];
setRoute(initialRoute.id);
let route = getRoute();
let lightChoice = LIGHTS.some((l) => l.id === readKey(storeKey.light)) ? readKey(storeKey.light) : 'auto';
let weatherChoice = WEATHERS.some((w) => w.id === readKey(storeKey.weather)) ? readKey(storeKey.weather) : 'auto';

const canvas = document.querySelector('#view');
const input = { gas: false, back: false, left: false, right: false, hand: false };
const state = {
  ready: false, cockpit: false, muted: false, paused: false, finished: false, hidden: false,
  started: false, seconds: 0,
};

let renderer, scene, camera, sky, sun, hemi, vehicle, drive, land, props, weatherFx;
const obstacles = [];
let skyBase = null, skyTex = null, envTex = null;
let atmosphere = null, switching = false;
const sunDir = DEFAULT_SUN_DIR.clone();
let audioUnlocked = false, audioOn = false, failed = false;

const ui = createUI(action, input);

// ---------------------------------------------------------------- 输入
const held = new Set();
const drag = { id: null, x: 0, y: 0 };
const view = { intro: 0, yaw: 0, pitch: 0, zoom: 1, idle: 10, heading: 0, pivotY: 0, lag: 0 };
const gamepad = createGamepad();
let pad = { connected: false, type: 'generic' };

function refreshKey(field) {
  input[field] = [...held].some((code) => KEYS[code] === field);
}

function clearInput() {
  held.clear();
  for (const field of Object.keys(input)) input[field] = false;
  drag.id = null;
}

function syncSound(gesture = false) {
  if (!drive) return;
  const wanted = audioUnlocked && !state.muted && !state.paused && !state.finished;
  // 手势内即使状态没变也再调一次：有些浏览器要在 pointerup / keydown 里才放行 resume。
  if (wanted !== audioOn || (gesture && wanted)) {
    audioOn = wanted;
    drive.sound(wanted);
  }
}

function unlockAudio() {
  audioUnlocked = true;
  syncSound(true);
}

window.addEventListener('pointerdown', unlockAudio, true);
window.addEventListener('pointerup', unlockAudio, true);

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!e.repeat) unlockAudio();
  const field = KEYS[e.code];
  if (field) {
    // 弹窗打开时保留空格对按钮的激活
    if (e.code !== 'Space' || (!state.paused && !state.finished)) e.preventDefault();
    held.add(e.code);
    refreshKey(field);
  } else if (ACTION_KEYS[e.code]) {
    e.preventDefault();
    if (!e.repeat) action(ACTION_KEYS[e.code]);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key === 'Meta') { clearInput(); return; } // macOS 按住 Command 时会丢 keyup
  const field = KEYS[e.code];
  if (!field) return;
  if (e.code === 'Space' && !state.paused && !state.finished) e.preventDefault();
  held.delete(e.code);
  refreshKey(field);
});

window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  clearInput();
  if (state.ready && !state.finished) state.paused = true;
  syncSound();
  updateUI();
});

// 环视增量：yaw 减小为向右看，pitch 增大为向上看；鼠标拖动与右摇杆共用夹角限制。
function lookBy(yaw, pitch) {
  view.yaw = wrapAngle(view.yaw + yaw);
  view.pitch += pitch;
  if (inCockpit()) {
    view.yaw = clamp(view.yaw, -2.2, 2.2);
    view.pitch = clamp(view.pitch, -0.5, 0.4);
  } else {
    view.pitch = clamp(view.pitch, -0.75, 0.1);
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (drag.id !== null || e.button > 0) return;
  drag.id = e.pointerId;
  drag.x = e.clientX;
  drag.y = e.clientY;
  view.idle = 0;
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag.id) return;
  lookBy(-(e.clientX - drag.x) * 0.005, -(e.clientY - drag.y) * 0.004);
  drag.x = e.clientX;
  drag.y = e.clientY;
});
const endDrag = (e) => {
  if (e.pointerId !== drag.id) return;
  drag.id = null;
  view.idle = 0;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('lostpointercapture', endDrag);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (inCockpit()) return;
  const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
  view.zoom = clamp(view.zoom * Math.exp(pixels * 0.001), 0.56, 1.9);
}, { passive: false });

// ---------------------------------------------------------------- 手柄
// 每个渲染帧调用一次；返回与键盘 / 触屏合成后的驾驶量，不改写 input。
function readGamepad(dt) {
  pad = gamepad.poll();
  if (pad.lost && !state.finished) {
    state.paused = true;
    syncSound();
  }
  if (Object.values(input).some(Boolean) && !(pad.gas || pad.brake || pad.steer || pad.hand)) gamepad.disengage();

  const hit = pad.pressed; // standard 映射的按键序号
  if (hit.size) unlockAudio();
  if (state.finished) {
    if (hit.has(0)) { gamepad.consumeA(); action('restart'); }
  } else if (hit.has(9) || (state.paused && hit.has(0))) { // Menu / Options
    if (hit.has(0)) gamepad.consumeA();
    action('pause');
  }
  if (hit.has(1)) action('cycleBike');
  if (hit.has(2)) action('reset');   // X / □
  if (hit.has(3)) action('camera');  // Y / △
  if (hit.has(8)) action('hud');     // View / Create

  if (pad.lookX || pad.lookY) {
    lookBy(-pad.lookX * PAD_LOOK_YAW * dt, -pad.lookY * PAD_LOOK_PITCH * dt);
    view.idle = 0; // 松杆后沿用自动回正
  }
  return { ...input, hand: input.hand || pad.hand, throttle: pad.gas, brake: pad.brake, steer: pad.steer };
}

// ---------------------------------------------------------------- 动作
// 夜间（星夜光线）自动开启大灯；雨雪雾天加明显一点的光束体积感。
function headlightBeam(a) {
  if (!a || a.lightId !== 'night') return 0;
  return a.weatherId === 'fog' ? 0.1 : a.weatherId === 'rain' ? 0.085 : a.weatherId === 'snow' ? 0.075 : 0.02;
}
function syncHeadlight(v) {
  v?.setHeadlight?.(atmosphere?.lightId === 'night', headlightBeam(atmosphere));
}

// 每款车按需建模一次，切换时只把当前座驾放入场景。
function getVehicle(bike) {
  if (!garage.has(bike)) {
    const next = createVehicle(scene.environment, bike);
    syncHeadlight(next);
    garage.set(bike, next);
  }
  return garage.get(bike);
}

function selectBike(bike) {
  if (!bike || bike === vehicle.bike || state.finished || (state.started && !state.paused)) return;
  const next = getVehicle(bike);
  scene.remove(vehicle.root);
  vehicle = next;
  scene.add(vehicle.root);
  drive.setVehicle(vehicle);
  vehicle.invalidateMirrors();
  vehicle.update(drive, inCockpit());
  updateCamera(0);
  land.update(0, camera);
  followSun();
  writeKey(storeKey.bike, bike.id);
}

// ---------------------------------------------------------------- 路段 / 光线 / 天气
const paintFrame = () => new Promise((resolve) => {
  if (document.visibilityState === 'hidden') { resolve(); return; }
  let done = false;
  const finish = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(() => requestAnimationFrame(finish));
  setTimeout(finish, 120);
});

function setVeil(on, name = '') {
  const veil = document.getElementById('veil');
  if (!veil) return;
  veil.hidden = !on;
  if (on) {
    const text = document.getElementById('veil-text');
    if (text) text.textContent = name ? `正在进入 · ${name}` : '正在铺设路段…';
  }
}

/** 释放上一份地形 / 地标占用的几何与材质（共享贴图不释放） */
function disposeGroup(root, textures = false) {
  if (!root) return;
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose?.();
    for (const holder of [o.material, o.customDepthMaterial]) {
      if (!holder) continue;
      for (const mat of Array.isArray(holder) ? holder : [holder]) {
        if (!mat || seen.has(mat)) continue;
        seen.add(mat);
        if (textures) {
          for (const key of ['map', 'alphaMap', 'normalMap', 'emissiveMap', 'roughnessMap', 'metalnessMap']) {
            mat[key]?.dispose?.();
          }
        }
        mat.dispose?.();
      }
    }
  });
}

let routeTask = Promise.resolve();
/** 切换路段：重建地形、地标与障碍物，回到新路段起点；暂停中切换则保持暂停 */
function selectRoute(id) {
  routeTask = routeTask.then(() => doSelectRoute(id)).catch((error) => fail(error));
  return routeTask;
}

async function doSelectRoute(id) {
  const next = ROUTES.find((r) => r.id === id);
  if (!next || next === route) { updateUI(); return; }
  if (!state.ready || state.finished || (state.started && !state.paused)) return;
  const keepPaused = state.paused;
  switching = true;
  setVeil(true, next.name);
  if (testMode) updateUI();
  await paintFrame();
  try {
    setRoute(next.id);
    route = next;
    writeKey(storeKey.route, next.id);
    if (land) { scene.remove(land.root); disposeGroup(land.root, false); }
    if (props) { scene.remove(props.group); disposeGroup(props.group, true); }
    land = props = null;
    view.zoom = 1;
    land = await createTerrain(scene, assets, null);
    props = createLandmarks(scene);
    obstacles.length = 0;
    obstacles.push(...(land.obstacles ?? []), ...(props.obstacles ?? []));
    applyAtmosphere();
    restart(0);
    if (keepPaused) { state.paused = true; syncSound(); }
    if (testMode) { updateUI(); render(); }
  } finally {
    switching = false;
    setVeil(false);
    updateUI();
  }
}

function selectLight(id) {
  if (!LIGHTS.some((l) => l.id === id)) return;
  lightChoice = id;
  writeKey(storeKey.light, id);
  applyAtmosphere();
  updateUI();
  if (testMode) render();
}

function selectWeather(id) {
  if (!WEATHERS.some((w) => w.id === id)) return;
  weatherChoice = id;
  writeKey(storeKey.weather, id);
  applyAtmosphere();
  updateUI();
  if (testMode) render();
}

function action(name, id) {
  if (name === 'fullscreen') { toggleFullscreen(); return; }
  if (!state.ready) return;
  switch (name) {
    case 'selectBike':
      selectBike(bikes.find(bike => bike.id === id));
      break;
    case 'cycleBike':
      selectBike(bikes[(bikes.indexOf(vehicle.bike) + 1) % bikes.length]);
      break;
    case 'selectRoute':
      selectRoute(id);
      break;
    case 'selectLight':
      selectLight(id);
      break;
    case 'selectWeather':
      selectWeather(id);
      break;
    case 'camera':
      if (drive.water.swimmer) {
        const w = drive.water.swimmer;
        w.yaw += w.bearing;
        w.bearing = 0;
        view.heading = w.yaw;
      } else state.cockpit = !state.cockpit;
      view.intro = view.yaw = view.pitch = 0;
      applyLens();
      vehicle.update(drive, inCockpit());
      updateCamera(0);
      land.update(0, camera);
      break;
    case 'sound':
      state.muted = !state.muted;
      syncSound(true);
      break;
    case 'pause':
      if (state.finished) return;
      state.paused = !state.paused;
      syncSound(true);
      break;
    case 'reset':
      if (state.finished) return;
      drive.recover();
      settle();
      break;
    case 'restart':
      view.zoom = 1;
      restart(0);
      break;
    case 'hud':
      state.hidden = !state.hidden;
      break;
    default:
      return;
  }
  updateUI();
}

function toggleFullscreen() {
  const root = document.documentElement;
  const active = document.fullscreenElement || document.webkitFullscreenElement;
  const call = active
    ? (document.exitFullscreen || document.webkitExitFullscreen)?.bind(document)
    : (root.requestFullscreen || root.webkitRequestFullscreen)?.bind(root);
  Promise.resolve(call?.()).catch(() => {}); // 被浏览器拒绝时保持原状
}

/** 回到路面中心并重置计时；s 供重开（0）与验收瞬移使用。 */
function restart(s) {
  Object.assign(state, { paused: false, finished: false, started: false, seconds: 0 });
  drive.finished = false;
  drive.reset(s);
  syncSound();
  settle(s === 0 && !inCockpit());
}

/** 瞬移后让模型、相机、地形与阴影立即到位，不带阻尼残留。 */
function settle(intro = false) {
  applyLens();
  // 起点先展示左后侧，起步后平滑回到跟随视角。
  view.intro = intro ? 1 : 0;
  view.yaw = intro ? -0.73 : 0;
  view.pitch = view.lag = 0;
  view.idle = 10;
  view.heading = carHeading();
  view.pivotY = vehicle.root.position.y + PIVOT_HEIGHT;
  vehicle.update(drive, inCockpit());
  vehicle.invalidateMirrors();
  updateCamera(0);
  land.update(0, camera);
  followSun();
}

// ---------------------------------------------------------------- 相机
const forward = new THREE.Vector3();
const offset = new THREE.Vector3();
const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const lookQuat = new THREE.Quaternion();
const framing = {};

function carHeading() {
  forward.set(0, 0, -1).applyQuaternion(vehicle.root.quaternion);
  return Math.atan2(forward.x, -forward.z);
}

// 跟随时给弯道留出视野，竖屏提高车身位置以避开触控区。
function computeFraming(aspect) {
  const narrow = clamp((1.3 - aspect) / 0.8, 0, 1);
  framing.fov = 46 + narrow * 12;
  framing.pitch = 0.112 + narrow * 0.058;
  framing.height = 1.97 + narrow * 0.28;
  framing.back = 5.41 + narrow * 0.42;
  framing.introDistance = 3.56 + narrow * 0.97;
}

function inCockpit() {
  return state.cockpit && !drive.water.swimmer;
}

function applyLens() {
  camera.fov = inCockpit() ? COCKPIT_FOV : framing.fov;
  camera.near = inCockpit() ? COCKPIT_NEAR : CHASE_NEAR;
  camera.updateProjectionMatrix();
}

function updateCamera(dt) {
  const car = vehicle.root;
  const w = drive.water.swimmer;
  if (drag.id === null && !state.paused) {
    view.idle += dt;
    if (view.idle > 1.2 && (state.started || inCockpit())) {
      view.yaw = approach(view.yaw, 0, 2.4, dt);
      view.pitch = approach(view.pitch, 0, 2.4, dt);
    }
  }
  if (state.started) view.intro = approach(view.intro, 0, 2.4, dt);
  view.heading = wrapAngle(view.heading + wrapAngle((w ? w.yaw : carHeading()) - view.heading) * (1 - Math.exp(-(w ? 9 : 5) * dt)));
  view.pivotY = approach(view.pivotY, car.position.y + PIVOT_HEIGHT, 9, dt);
  view.lag = approach(view.lag, clamp(drive.speed * 0.03, -0.3, 0.9), 2.5, dt);

  if (w) {
    const yaw = view.yaw - view.heading;
    const tilt = Math.min(0.1, view.pitch) - 0.305;
    offset.set(0, 0, 4.25 * view.zoom).applyEuler(lookEuler.set(tilt - 0.11, yaw, 0, 'YXZ'));
    camera.position.set(w.x, 0.12, w.z).add(offset);
    camera.position.y = Math.max(camera.position.y, 0.7, heightAt(camera.position.x, camera.position.z) + 0.6);
    camera.rotation.set(tilt, yaw, 0, 'YXZ');
  } else if (inCockpit()) {
    car.updateWorldMatrix(true, false);
    camera.position.copy(vehicle.eye).applyMatrix4(car.matrixWorld);
    // 骑手头部抵消部分压弯角，避免地平线随车身大幅倾斜。
    lookEuler.set(COCKPIT_PITCH + view.pitch, view.yaw, -drive.lean.roll * 0.72, 'ZYX');
    camera.quaternion.copy(car.quaternion).multiply(lookQuat.setFromEuler(lookEuler));
  } else {
    const yaw = view.yaw - view.heading;
    const back = THREE.MathUtils.lerp(framing.back + view.lag, framing.introDistance, view.intro);
    const height = THREE.MathUtils.lerp(framing.height, 1.31, view.intro);
    offset.set(0, height - PIVOT_HEIGHT, back).multiplyScalar(view.zoom);
    offset.applyEuler(lookEuler.set(view.pitch, yaw, 0, 'YXZ'));
    camera.position.set(car.position.x, view.pivotY, car.position.z).add(offset);
    let tilt = view.pitch - THREE.MathUtils.lerp(framing.pitch, 0.128, view.intro);
    const floor = Math.max(0, heightAt(camera.position.x, camera.position.z)) + 0.9;
    if (camera.position.y < floor) {
      tilt -= Math.atan2(floor - camera.position.y, Math.max(1, Math.hypot(offset.x, offset.z)));
      camera.position.y = floor;
    }
    camera.rotation.set(tilt, yaw, 0, 'YXZ');
  }
  camera.updateMatrixWorld();
  sky.position.copy(camera.position);
}

// ---------------------------------------------------------------- 天空与光照
function createSky(panorama) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      panorama: { value: panorama },
      uGlowDir: { value: DEFAULT_SUN_DIR.clone() },
      uGlowColor: { value: new THREE.Vector3(1, 0.92, 0.75) },
      uGlowStrength: { value: 0.22 },
      uGlowTight: { value: 180 },
      uHazeColor: { value: new THREE.Vector3(0.62, 0.62, 0.62) },
      uHaze: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D panorama;
      uniform vec3 uGlowDir, uGlowColor, uHazeColor;
      uniform float uGlowStrength, uGlowTight, uHaze;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec2 uv = vec2(
          fract(0.5 + atan(dir.x, -dir.z) / 6.2831853),
          0.5 + asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265
        );
        // u 回绕处的导数要折回来，否则 mipmap 会在接缝画出一条线
        vec2 dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= floor(dx.x + 0.5);
        dy.x -= floor(dy.x + 0.5);
        vec3 col = textureGrad(panorama, uv, dx, dy).rgb;
        // 日轮 / 月晕
        float s = max(dot(dir, uGlowDir), 0.0);
        col += uGlowColor * (pow(s, uGlowTight) * uGlowStrength + pow(s, 8.0) * uGlowStrength * 0.22);
        // 雨雾天贴近地平线的灰白层
        float h = smoothstep(0.28, -0.02, dir.y);
        col = mix(col, uHazeColor, uHaze * h);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), material);
  mesh.name = 'sky';
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  // 倒影等其他相机渲染时，天空球也以当前相机为中心
  mesh.onBeforeRender = (_renderer, _scene, activeCamera) => {
    mesh.position.setFromMatrixPosition(activeCamera.matrixWorld);
    mesh.updateMatrixWorld();
  };
  return mesh;
}

// three 的等距柱状取样是 u = 0.5 + atan(z, x) / 2π，比天空的约定小 0.25，
// 所以缩小后的环境贴图要把原图整体左移四分之一宽，反射方向才与天空一致。
function createEnvironment(source) {
  const width = 1024, height = 512;
  const small = document.createElement('canvas');
  small.width = width;
  small.height = height;
  const g = small.getContext('2d');
  g.drawImage(source, -width / 4, 0, width, height);
  g.drawImage(source, (width * 3) / 4, 0, width, height);
  const texture = new THREE.CanvasTexture(small);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

function createLights() {
  hemi = new THREE.HemisphereLight(0xdce8ff, 0x94795c, 1.45);
  scene.add(hemi);
  sun = new THREE.DirectionalLight(0xffefd8, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_SPAN / 2, right: SHADOW_SPAN / 2, top: SHADOW_SPAN / 2, bottom: -SHADOW_SPAN / 2,
    near: 1, far: SUN_DISTANCE * 2,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const lightRight = new THREE.Vector3(), lightUp = new THREE.Vector3();

function orientSun(dir) {
  sunDir.copy(dir).normalize();
  lightRight.crossVectors(WORLD_UP, sunDir).normalize();
  lightUp.crossVectors(sunDir, lightRight);
}
orientSun(DEFAULT_SUN_DIR);

// 阴影框跟车；按阴影贴图的纹素对齐移动，避免行驶时阴影边缘闪烁。
function followSun() {
  const texel = SHADOW_SPAN / SHADOW_MAP;
  const target = sun.target.position.copy(vehicle.root.position);
  const r = target.dot(lightRight), u = target.dot(lightUp);
  target.addScaledVector(lightRight, Math.round(r / texel) * texel - r);
  target.addScaledVector(lightUp, Math.round(u / texel) * texel - u);
  sun.position.copy(target).addScaledVector(sunDir, SUN_DISTANCE);
}

/**
 * 应用当前路段 × 光线 × 天气：给天空全景调色、重建环境贴图、更新日月方向、
 * 雾、地形 / 水面统一参数、营地暖灯与雨雪粒子。
 */
function applyAtmosphere() {
  if (!scene || !sky) return;
  const a = atmosphere = resolveAtmosphere(route, lightChoice, weatherChoice);

  const canvas = gradeSky(skyBase, a.lightId, a.weatherId, a.skyRot);
  const nextSky = new THREE.CanvasTexture(canvas);
  nextSky.colorSpace = THREE.SRGBColorSpace;
  nextSky.wrapS = THREE.RepeatWrapping;
  nextSky.anisotropy = 4;
  const prevSky = skyTex, prevEnv = envTex;
  skyTex = nextSky;
  const su = sky.material.uniforms;
  su.panorama.value = skyTex;
  su.uGlowDir.value.copy(a.sunDir);
  su.uGlowColor.value.fromArray(a.glow.color);
  su.uGlowStrength.value = a.glow.strength;
  su.uGlowTight.value = a.glow.tight;
  su.uHazeColor.value.fromArray(a.hazeColor);
  su.uHaze.value = a.haze;

  envTex = createEnvironment(canvas);
  scene.environment = envTex;
  scene.environmentIntensity = a.envIntensity;
  // 车库里已建好的车共用同一张环境贴图，并按当前光线同步大灯
  for (const v of garage.values()) {
    v.root.traverse((o) => {
      if (!o.isMesh) return;
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        if (mat && mat.envMap) mat.envMap = envTex;
      }
    });
    syncHeadlight(v);
  }

  orientSun(a.sunDir);
  sun.color.copy(a.sunColor);
  sun.intensity = a.sunIntensity;
  hemi.color.copy(a.hemiSky);
  hemi.groundColor.copy(a.hemiGround);
  hemi.intensity = a.hemiIntensity;
  scene.fog.color.copy(a.fogColor);
  scene.fog.density = a.fogDensity;

  if (land) {
    land.setSky(skyTex);
    land.setAtmosphere(a);
  }
  props?.setCampGlow?.(a.camp);
  weatherFx?.set(a.particles, a.lightId, a.envIntensity);
  prevSky?.dispose();
  prevEnv?.dispose();
}

// ---------------------------------------------------------------- 循环
function simulate(dt, controls) {
  const running = !state.paused;
  if (running) {
    const swimming = !!drive.water.swimmer;
    drive.step(dt, state.finished ? STOP_INPUT : controls);
    if (swimming !== !!drive.water.swimmer) {
      // 落水自动切跟随，重新上车恢复原视角，镜头始终朝向当前前进方向。
      view.heading = drive.water.swimmer?.yaw ?? carHeading();
      view.intro = view.yaw = view.pitch = view.lag = 0;
      view.pivotY = vehicle.root.position.y + PIVOT_HEIGHT;
      applyLens();
    }
    if (!state.finished) {
      if (Math.abs(drive.speed) > 0.2) state.started = true;
      if (state.started) state.seconds += dt;
      if (drive.s >= LENGTH - 2 && !drive.offroad && !drive.water.depth) {
        state.finished = true;
        drive.finished = true;
        syncSound();
      }
    }
    vehicle.update(drive, inCockpit());
    props.update(dt);
  }
  updateCamera(dt);
  land.update(running ? dt : 0, camera);
  weatherFx.update(running ? dt : 0, camera);
  followSun();
}

function step(dt) {
  if (!state.ready || switching || !(dt > 0)) return;
  const controls = readGamepad(dt);
  const count = Math.max(1, Math.ceil(dt / SIM_DT - 1e-6));
  for (let i = 0; i < count; i++) simulate(dt / count, controls);
  updateUI();
}

function updateUI() {
  if (!state.ready) return;
  ui.update({
    bike: vehicle.bike,
    started: state.started,
    s: drive.s,
    speed: drive.speed,
    offroad: drive.offroad,
    water: drive.water,
    seconds: state.seconds,
    cockpit: inCockpit(),
    muted: state.muted,
    paused: state.paused,
    finished: state.finished,
    hidden: state.hidden,
    heading: carHeading(),
    gamepad: pad.connected,
    padType: pad.type,
    route,
    light: lightChoice,
    weather: weatherChoice,
    busy: switching,
  });
}

function render() {
  renderer.render(scene, camera);
  // 后视镜只在骑手视角刷新（限频在 vehicle 内），放在主画面之后以复用本帧阴影。
  if (!inCockpit()) return;
  const firstMirrorFrame = vehicle.renderMirrors(renderer, scene, performance.now(), state.paused);
  sky.position.copy(camera.position); // 天空球跟随过后置相机，移回主相机
  sky.updateMatrixWorld();
  if (firstMirrorFrame) renderer.render(scene, camera); // 刚切到骑手视角：本帧就显示镜像
}

function resize() {
  const width = window.innerWidth || 1, height = window.innerHeight || 1;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(width, height);
  camera.aspect = width / height;
  computeFraming(camera.aspect);
  applyLens();
}

function fail(error) {
  failed = true;
  console.error(error);
  ui.error(error?.message || String(error));
}

// ---------------------------------------------------------------- 启动
async function boot() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xb5b5b2, 0.0011);
  camera = new THREE.PerspectiveCamera(46, 1, CHASE_NEAR, FAR);

  const panorama = await new THREE.TextureLoader().loadAsync(assets['sky.webp']);
  panorama.colorSpace = THREE.SRGBColorSpace;
  panorama.wrapS = THREE.RepeatWrapping;
  skyBase = prepareSkyBase(panorama.image);
  sky = createSky(panorama);
  scene.add(sky);
  createLights();
  weatherFx = createWeather(scene);
  applyAtmosphere(); // 先定下天空与光照，再按当前环境建车

  land = await createTerrain(scene, assets, null);
  props = createLandmarks(scene);
  obstacles.push(...(land.obstacles ?? []), ...(props.obstacles ?? []));
  applyAtmosphere(); // 新地形 / 水面接上当前天空与天气
  vehicle = getVehicle(initialBike());
  scene.add(vehicle.root);
  drive = createDrive(scene, vehicle, obstacles);

  resize();
  window.addEventListener('resize', () => {
    resize();
    updateCamera(0);
    if (testMode) render();
  });
  canvas.addEventListener('webglcontextlost', () => fail(new Error('图形上下文丢失，请重新载入页面')));

  restart(0);
  state.ready = true;
  updateUI();
  render();
  vehicle.prewarmMirrors(renderer, scene);
  ui.ready();

  if (testMode) {
    window.game = {
      drive, get car() { return vehicle.root; }, camera, scene, renderer, input, action, step, render,
      reset(s = 0) {
        restart(s);
        updateUI();
      },
      selectRoute, selectLight, selectWeather,
      get route() { return route; },
      get length() { return LENGTH; },
      get light() { return atmosphere?.lightId; },
      get weather() { return atmosphere?.weatherId; },
      get lightChoice() { return lightChoice; },
      get weatherChoice() { return weatherChoice; },
      get terrain() { return land; },
      get props() { return props; },
      get obstacles() { return obstacles; },
      get atmosphere() { return atmosphere; },
      get sun() { return sun; },
      get hemi() { return hemi; },
      get headlight() { return vehicle.headlight; },
    };
    return;
  }

  let last = performance.now();
  const frame = (now) => {
    if (failed) return;
    const dt = clamp((now - last) / 1000, 0, 0.1);
    last = now;
    try {
      step(dt);
      render();
    } catch (error) {
      fail(error);
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch(fail);
