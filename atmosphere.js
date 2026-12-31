// 光线与天气：天空调色、环境光/雾参数、雨雪粒子。
// 光线：自动 / 白昼 / 日照金山 / 星夜；天气：自动 / 晴朗 / 山雾 / 阵雨 / 飘雪。
// 自动档读取当前路段的默认光线与天气（route.js 的 light / weather）。
import * as THREE from 'three';

export const LIGHTS = [
  { id: 'auto', name: '自动' },
  { id: 'day', name: '白昼' },
  { id: 'golden', name: '日照金山' },
  { id: 'night', name: '星夜' },
];

export const WEATHERS = [
  { id: 'auto', name: '自动' },
  { id: 'clear', name: '晴朗' },
  { id: 'fog', name: '山雾' },
  { id: 'rain', name: '阵雨' },
  { id: 'snow', name: '飘雪' },
];

const LIGHT = {
  day: {
    sun: [-0.8, 0.53, 0.38],
    sunColor: 0xffefd8, sunIntensity: 2.1,
    hemiSky: 0xdce8ff, hemiGround: 0x94795c, hemiIntensity: 1.45,
    envIntensity: 0.28, fogColor: 0xb5b5b2, fogDensity: 0.0011,
    sunTint: [1.08, 0.99, 0.86], ambTint: [1.05, 0.99, 0.92],
    water: { body: [1, 1, 1], refl: [0.72, 0.87, 0.98], spec: [1.0, 0.82, 0.55], specScale: 1, lap: [0.62, 0.66, 0.6] },
    glow: { color: [1.0, 0.92, 0.75], strength: 0.22, tight: 180 },
    camp: 0.4,
  },
  golden: {
    sun: [-0.8, 0.2, 0.38],
    sunColor: 0xffb36b, sunIntensity: 2.45,
    hemiSky: 0xf2b98f, hemiGround: 0x6b4a3a, hemiIntensity: 1.05,
    envIntensity: 0.34, fogColor: 0xd7a075, fogDensity: 0.0017,
    sunTint: [1.24, 0.9, 0.6], ambTint: [1.02, 0.84, 0.74],
    water: { body: [0.62, 0.46, 0.42], refl: [1.0, 0.82, 0.62], spec: [1.0, 0.55, 0.22], specScale: 1.2, lap: [0.72, 0.55, 0.4] },
    glow: { color: [1.0, 0.42, 0.12], strength: 1.5, tight: 70 },
    camp: 9,
  },
  night: {
    sun: [-0.42, 0.72, 0.34],
    sunColor: 0x93b6ff, sunIntensity: 0.55,
    hemiSky: 0x2c456e, hemiGround: 0x10161f, hemiIntensity: 0.6,
    envIntensity: 0.4, fogColor: 0x0d1724, fogDensity: 0.0015,
    sunTint: [0.7, 0.8, 1.0], ambTint: [0.5, 0.62, 0.95],
    water: { body: [0.1, 0.14, 0.25], refl: [0.55, 0.66, 0.94], spec: [0.72, 0.82, 1.0], specScale: 0.6, lap: [0.2, 0.26, 0.36] },
    glow: { color: [0.62, 0.75, 1.0], strength: 1.6, tight: 900 },
    camp: 26,
  },
};

const WEATHER = {
  clear: {
    sunMul: 1, hemiMul: 1, envMul: 1, fogMul: 1, fogAdd: 0, haze: 0, wet: 0, snow: 0,
    fogTint: null, hemiTint: null, hemiTintAmt: 0, particles: null,
  },
  fog: {
    sunMul: 0.4, hemiMul: 1.12, envMul: 0.9, fogMul: 3.2, fogAdd: 0.0011, haze: 0.82, wet: 0.18, snow: 0,
    fogTint: { day: 0xd6d9da, golden: 0xe2b792, night: 0x2a364c },
    hemiTint: 0xc9cfd2, hemiTintAmt: 0.35, particles: null,
  },
  rain: {
    sunMul: 0.22, hemiMul: 0.72, envMul: 0.55, fogMul: 1.9, fogAdd: 0.0005, haze: 0.34, wet: 1, snow: 0,
    fogTint: { day: 0x8e979e, golden: 0x877262, night: 0x131c28 },
    hemiTint: 0x9ba6b0, hemiTintAmt: 0.55, particles: 'rain',
  },
  snow: {
    sunMul: 0.36, hemiMul: 1.05, envMul: 1.15, fogMul: 2.3, fogAdd: 0.0006, haze: 0.5, wet: 0.18, snow: 1,
    fogTint: { day: 0xdde3ea, golden: 0xdcbfa8, night: 0x2b3850 },
    hemiTint: 0xe4ebf4, hemiTintAmt: 0.62, particles: 'snow',
  },
};

/** 绕 Y 轴旋转太阳方位角（正值 = 从 -Z 向 +X 偏，与天空全景的水平偏移同向） */
export function rotateAzimuth(dir, angle) {
  if (!angle) return dir;
  const c = Math.cos(angle), s = Math.sin(angle);
  const x = dir.x * c - dir.z * s;
  const z = dir.z * c + dir.x * s;
  return dir.set(x, dir.y, z);
}

/** 路段整体的天光旋转角：天空全景与日月方位一起转 */
export function sunAzimuth(route) {
  return (route?.skyRot ?? 0) + (route?.sunFrom ?? 0);
}

/** 把「自动」解析为当前路段的默认项，并合并出当帧的大气参数 */
export function resolveAtmosphere(route, lightChoice, weatherChoice) {
  const lightId = lightChoice === 'auto' ? (LIGHT[route?.light] ? route.light : 'day')
    : (LIGHT[lightChoice] ? lightChoice : 'day');
  const weatherId = weatherChoice === 'auto' ? (WEATHER[route?.weather] ? route.weather : 'clear')
    : (WEATHER[weatherChoice] ? weatherChoice : 'clear');
  const lp = LIGHT[lightId], wx = WEATHER[weatherId];
  const sunDir = rotateAzimuth(new THREE.Vector3().fromArray(lp.sun).normalize(), sunAzimuth(route));
  const fogColor = wx.fogTint ? new THREE.Color(wx.fogTint[lightId]) : new THREE.Color(lp.fogColor);
  const tintColor = wx.hemiTint != null ? new THREE.Color(wx.hemiTint) : null;
  const hemiSky = new THREE.Color(lp.hemiSky);
  const hemiGround = new THREE.Color(lp.hemiGround);
  if (tintColor) {
    hemiSky.lerp(tintColor, wx.hemiTintAmt);
    hemiGround.lerp(tintColor, wx.hemiTintAmt * 0.7);
  }
  return {
    lightId, weatherId, sunDir,
    skyRot: route?.skyRot ?? 0,
    sunColor: new THREE.Color(lp.sunColor),
    sunIntensity: lp.sunIntensity * wx.sunMul,
    hemiSky, hemiGround, hemiIntensity: lp.hemiIntensity * wx.hemiMul,
    envIntensity: lp.envIntensity * wx.envMul,
    fogColor, fogDensity: lp.fogDensity * wx.fogMul + wx.fogAdd,
    sunTint: lp.sunTint, ambTint: lp.ambTint,
    water: lp.water,
    glow: lp.glow,
    haze: wx.haze, hazeColor: fogColor.toArray(), // 线性空间，直接给着色器
    wet: wx.wet, snow: wx.snow,
    particles: wx.particles,
    camp: lp.camp,
  };
}

/* ------------------------------------------------------------------ 天空调色 */

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HZ = 0.484; // 全景里地平线的高度比例（从顶向下）

/** 把 8192 宽的全景缩成 2048×1024 底图，之后各光线/天气都在它上面调色 */
export function prepareSkyBase(image) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1024;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, c.width, c.height);
  return c;
}

function hexRgb(hex) {
  const n = Number(hex);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

function wrapDraw(g, base, W, H, shift) {
  if (!shift) { g.drawImage(base, 0, 0, W, H); return; }
  const x = ((shift % W) + W) % W;
  g.drawImage(base, x, 0, W, H);
  if (x > 0.5) g.drawImage(base, x - W, 0, W, H);
}

function drawLight(c, base, lightId, shift = 0) {
  const W = c.width, H = c.height, g = c.getContext('2d');
  const hz = Math.round(H * HZ);

  if (lightId === 'day') {
    wrapDraw(g, base, W, H, shift);
    return;
  }

  if (lightId === 'golden') {
    g.filter = 'brightness(0.95) saturate(1.3) sepia(0.48) hue-rotate(-16deg) contrast(1.03)';
    wrapDraw(g, base, W, H, shift);
    g.filter = 'none';
    // 天际暖光（screen）
    g.globalCompositeOperation = 'screen';
    let gr = g.createLinearGradient(0, hz - H * 0.22, 0, hz + H * 0.07);
    gr.addColorStop(0, 'rgba(255,140,60,0)');
    gr.addColorStop(0.62, 'rgba(255,150,70,0.55)');
    gr.addColorStop(0.8, 'rgba(255,188,108,0.78)');
    gr.addColorStop(1, 'rgba(255,150,80,0)');
    g.fillStyle = gr;
    g.fillRect(0, hz - H * 0.24, W, H * 0.34);
    // 高空压成暮紫（multiply）
    g.globalCompositeOperation = 'multiply';
    gr = g.createLinearGradient(0, 0, 0, hz);
    gr.addColorStop(0, 'rgb(92,82,150)');
    gr.addColorStop(0.55, 'rgb(188,148,150)');
    gr.addColorStop(1, 'rgb(255,255,255)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, hz);
    // 下半部压暗
    gr = g.createLinearGradient(0, hz, 0, H);
    gr.addColorStop(0, 'rgba(96,64,58,0.45)');
    gr.addColorStop(1, 'rgba(18,12,16,0.9)');
    g.fillStyle = gr;
    g.fillRect(0, hz, W, H - hz);
    g.globalCompositeOperation = 'source-over';
    return;
  }

  // 星夜：先压暗，再罩一层深蓝，最后撒星
  g.filter = 'brightness(0.32) saturate(0.4) contrast(1.05)';
  wrapDraw(g, base, W, H, shift);
  g.filter = 'none';
  g.globalCompositeOperation = 'multiply';
  let gr = g.createLinearGradient(0, 0, 0, hz);
  gr.addColorStop(0, 'rgb(22,32,78)');
  gr.addColorStop(0.62, 'rgb(48,64,116)');
  gr.addColorStop(1, 'rgb(78,92,136)');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, hz);
  gr = g.createLinearGradient(0, hz, 0, H);
  gr.addColorStop(0, 'rgb(30,40,66)');
  gr.addColorStop(0.28, 'rgb(6,10,20)');
  gr.addColorStop(1, 'rgb(2,4,8)');
  g.fillStyle = gr;
  g.fillRect(0, hz, W, H - hz);
  g.globalCompositeOperation = 'screen';
  gr = g.createLinearGradient(0, hz - 90, 0, hz + 30);
  gr.addColorStop(0, 'rgba(80,110,180,0)');
  gr.addColorStop(0.62, 'rgba(90,120,190,0.3)');
  gr.addColorStop(1, 'rgba(60,90,150,0)');
  g.fillStyle = gr;
  g.fillRect(0, hz - 90, W, 130);
  g.globalCompositeOperation = 'source-over';

  // 银河带（先画带内细星，再叠一层薄光）
  g.save();
  g.translate(W * 0.6, hz * 0.42);
  g.rotate(-0.4);
  const band = g.createLinearGradient(0, -150, 0, 150);
  band.addColorStop(0, 'rgba(140,160,220,0)');
  band.addColorStop(0.5, 'rgba(170,190,235,0.13)');
  band.addColorStop(1, 'rgba(140,160,220,0)');
  g.fillStyle = band;
  g.fillRect(-W, -150, W * 2, 300);
  const r = rng(7331);
  for (let i = 0; i < 850; i++) {
    const x = (r() * 2 - 1) * W * 0.8;
    const y = (r() + r() + r() - 1.5) * 95;
    const a = 0.18 + r() * 0.5;
    g.fillStyle = r() < 0.25 ? `rgba(255,225,195,${a})` : `rgba(205,222,255,${a})`;
    g.beginPath();
    g.arc(x, y, 0.35 + r() * 0.6, 0, 6.2832);
    g.fill();
  }
  g.restore();

  // 漫天星点
  for (let i = 0; i < 1700; i++) {
    const x = r() * W;
    const y = Math.pow(r(), 1.25) * (hz - 14);
    const big = r();
    const rad = big > 0.985 ? 1.5 + r() * 1.4 : big > 0.9 ? 0.9 + r() * 0.7 : 0.45 + r() * 0.6;
    const a = 0.24 + r() * 0.68;
    const tint = r();
    g.fillStyle = tint < 0.2 ? `rgba(255,225,190,${a})` : tint < 0.5 ? `rgba(190,215,255,${a})` : `rgba(245,248,255,${a})`;
    g.beginPath();
    g.arc(x, y, rad, 0, 6.2832);
    g.fill();
    if (big > 0.992) {
      g.strokeStyle = `rgba(220,235,255,${a * 0.45})`;
      g.lineWidth = 0.7;
      g.beginPath();
      g.moveTo(x - rad * 3, y); g.lineTo(x + rad * 3, y);
      g.moveTo(x, y - rad * 3); g.lineTo(x, y + rad * 3);
      g.stroke();
    }
  }
}

function drawWeather(c, lightId, weatherId) {
  const W = c.width, H = c.height, g = c.getContext('2d');
  const hz = H * HZ;
  const snap = document.createElement('canvas');
  snap.width = W; snap.height = H;
  snap.getContext('2d').drawImage(c, 0, 0);
  const spec = {
    fog: { look: 'brightness(1.03) saturate(0.72)', alpha: [0.18, 0.92, 0.8], tint: { day: 0xd6d9da, golden: 0xe2b792, night: 0x2a364c } },
    rain: { look: 'brightness(0.7) saturate(0.52) blur(3px)', alpha: [0.4, 0.46, 0.3], tint: { day: 0x4b5763, golden: 0x5a4a45, night: 0x0c121c } },
    snow: { look: 'brightness(0.97) saturate(0.4) blur(3px)', alpha: [0.42, 0.56, 0.36], tint: { day: 0xd9e0e8, golden: 0xe0c9bb, night: 0x4a5b76 } },
  }[weatherId];
  if (!spec) return;
  g.save();
  g.filter = spec.look;
  g.drawImage(snap, -12, -6, W + 24, H + 12); // 外扩一圈，避免模糊边缘发虚
  g.restore();
  const rgb = hexRgb(spec.tint[lightId]);
  const [t0, t1, t2] = spec.alpha;
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, `rgba(${rgb},${t0})`);
  gr.addColorStop(Math.max(0.05, HZ * 0.86), `rgba(${rgb},${t1})`);
  gr.addColorStop(Math.min(0.98, HZ + 0.06), `rgba(${rgb},${t1})`);
  gr.addColorStop(1, `rgba(${rgb},${t2})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
}

/** 生成当前光线 + 天气 + 路段朝向对应的天空画布（2048×1024） */
export function gradeSky(base, lightId, weatherId, skyRot = 0) {
  const c = document.createElement('canvas');
  c.width = base.width;
  c.height = base.height;
  const shift = skyRot ? (skyRot / (Math.PI * 2)) * c.width : 0;
  drawLight(c, base, lightId, shift);
  if (weatherId !== 'clear') drawWeather(c, lightId, weatherId);
  return c;
}

/* ------------------------------------------------------------------ 雨雪粒子 */

const RAIN_COLOR = { day: 0xb9c7d4, golden: 0xe0b08a, night: 0x5c7294 };
const SNOW_COLOR = { day: 0xffffff, golden: 0xffe7cf, night: 0xc3d4f4 };

const POINT_COMMON = /* glsl */`
  uniform float uViewH;
`;

function makeRain() {
  const N = 1700;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N * 3);
  const r = rng(0x51a7);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (r() * 2 - 1) * 20;
    pos[i * 3 + 1] = r() * 24;
    pos[i * 3 + 2] = (r() * 2 - 1) * 20;
    seed[i * 3] = r(); seed[i * 3 + 1] = r(); seed[i * 3 + 2] = r();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 }, uViewH: { value: 800 }, uColor: { value: new THREE.Color(0xb9c7d4) },
      uOpacity: { value: 0.55 }, uSize: { value: 0.62 },
    },
    vertexShader: /* glsl */`
      attribute vec3 seed;
      uniform float uTime, uOpacity, uSize;
      varying float vAlpha;
      ${POINT_COMMON}
      void main() {
        float fall = mod(position.y - uTime * (15.0 + seed.x * 9.0), 24.0) - 5.0;
        float x = mod(position.x + uTime * (2.4 + seed.y * 1.8) + 20.0, 40.0) - 20.0;
        float z = mod(position.z + uTime * 0.9 + 20.0, 40.0) - 20.0;
        vec3 q = vec3(x, fall, z);
        vec4 mv = modelViewMatrix * vec4(q, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = max(0.5, -mv.z);
        gl_PointSize = clamp(uSize * (0.55 + seed.z * 0.65) * projectionMatrix[1][1] * uViewH * 0.5 / dist, 1.0, 64.0);
        float edge = 1.0 - smoothstep(13.0, 19.5, length(q.xz));
        vAlpha = uOpacity * (0.3 + 0.6 * seed.x) * edge * smoothstep(0.8, 2.6, dist);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float ax = 1.0 - smoothstep(0.0, 0.14, abs(p.x));
        float ay = 1.0 - smoothstep(0.62, 1.0, abs(p.y));
        float a = ax * ay * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'weather-rain';
  points.frustumCulled = false;
  points.renderOrder = 6;
  const vp = new THREE.Vector4();
  points.onBeforeRender = (renderer) => { renderer.getCurrentViewport(vp); mat.uniforms.uViewH.value = vp.w; };
  let time = 0;
  return {
    points,
    setStyle(hex) { mat.uniforms.uColor.value.set(hex); },
    update(t) { if (time !== t) { time = t; mat.uniforms.uTime.value = t; } },
  };
}

function makeSnow() {
  const N = 1200;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N * 3);
  const r = rng(0x5eed);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (r() * 2 - 1) * 16;
    pos[i * 3 + 1] = r() * 16;
    pos[i * 3 + 2] = (r() * 2 - 1) * 16;
    seed[i * 3] = r(); seed[i * 3 + 1] = r(); seed[i * 3 + 2] = r();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 }, uViewH: { value: 800 }, uColor: { value: new THREE.Color(0xffffff) },
      uOpacity: { value: 0.85 }, uSize: { value: 0.06 },
    },
    vertexShader: /* glsl */`
      attribute vec3 seed;
      uniform float uTime, uOpacity, uSize;
      varying float vAlpha;
      ${POINT_COMMON}
      void main() {
        float fall = mod(position.y - uTime * (0.85 + seed.x * 1.15), 16.0) - 4.0;
        float sway = sin(uTime * (0.7 + seed.y * 0.9) + seed.z * 6.2832) * (0.7 + seed.y * 0.9);
        float x = mod(position.x + sway + uTime * 0.45 + 16.0, 32.0) - 16.0;
        float z = mod(position.z + uTime * 0.3 + 16.0, 32.0) - 16.0;
        vec3 q = vec3(x, fall, z);
        vec4 mv = modelViewMatrix * vec4(q, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = max(0.4, -mv.z);
        gl_PointSize = clamp(uSize * (0.55 + seed.z * 0.95) * projectionMatrix[1][1] * uViewH * 0.5 / dist, 1.2, 28.0);
        float edge = 1.0 - smoothstep(10.0, 15.5, length(q.xz));
        vAlpha = uOpacity * (0.45 + 0.5 * seed.x) * edge * smoothstep(0.6, 2.0, dist);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = length(p);
        float a = smoothstep(1.0, 0.25, r) * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'weather-snow';
  points.frustumCulled = false;
  points.renderOrder = 6;
  const vp = new THREE.Vector4();
  points.onBeforeRender = (renderer) => { renderer.getCurrentViewport(vp); mat.uniforms.uViewH.value = vp.w; };
  let time = 0;
  return {
    points,
    setStyle(hex) { mat.uniforms.uColor.value.set(hex); },
    update(t) { if (time !== t) { time = t; mat.uniforms.uTime.value = t; } },
  };
}

/** 雨雪粒子：始终以相机为中心的一小方空间，在顶点着色器里循环下落 */
export function createWeather(scene) {
  const group = new THREE.Group();
  group.name = 'weather';
  scene.add(group);
  const rain = makeRain();
  const snow = makeSnow();
  group.add(rain.points, snow.points);
  rain.points.visible = snow.points.visible = false;
  let mode = null;
  let time = 0;
  return {
    get mode() { return mode; },
    set(particles, lightId, envIntensity) {
      mode = particles || null;
      rain.points.visible = mode === 'rain';
      snow.points.visible = mode === 'snow';
      if (mode === 'rain') rain.setStyle(RAIN_COLOR[lightId] ?? RAIN_COLOR.day);
      if (mode === 'snow') snow.setStyle(SNOW_COLOR[lightId] ?? SNOW_COLOR.day);
    },
    update(dt, camera) {
      if (!mode || !camera) return;
      time += Math.min(dt || 0, 0.1);
      group.position.copy(camera.position);
      rain.update(time);
      snow.update(time);
    },
  };
}
