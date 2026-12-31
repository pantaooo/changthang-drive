// 路线中心线与可选路段。s = -世界z（米），起点 s=0 在世界 x=0，朝 -Z 前进，x 正方向为右（湖侧）。
// roadX / roadY 均为三次样条（C2；仅 s=0 处为 C1），任意 s 可采样，超出节点范围后保持水平直线。
// 每条路段自带地形参数 TERRAIN：terrain.js 用它生成湖岸、垭口、峡谷、荒原等不同地貌。

const START_SLOPE_Y = -0.062;

// 起点身后的回望曲线，各路段共用；y 由起点高度平移而来。
const X_BACK = [
  [-2000, 0], [-1720, -14], [-1450, 11], [-1210, -6], [-930, 24], [-660, -18],
  [-430, 9], [-250, -12], [-110, -5], [0, 0],
];

const backY = (y0) => [
  [-2000, y0 - 3], [-1600, y0 + 6], [-1200, y0 - 7], [-800, y0 + 4], [-450, y0 - 4], [-160, y0 + 3], [0, y0],
];

// 北岸垭口（默认路段，保持原有样条不变）
const BEIAN_X = [
  [0, 0], [35, 6], [70, 14], [106, 16.5],      // 首个右弯
  [232, -19],                                  // 左弯
  [418, 29], [548, 8],                         // 大右弯 + 短回摆
  [790, -41],                                  // 长左弯
  [1040, 17], [1150, 15],
  [1345, 43],                                  // 右侧高速弯
  [1600, -28], [1740, -27], [1885, -35],       // 左侧长复合弯
  [2085, 20], [2250, -9], [2400, 3],           // 收窄进山口
  [2590, 17], [2850, -21], [3120, 6], [3350, -27], [3640, 25], [3900, -3],
  [4180, 31], [4470, -16], [4730, 12], [5000, 0],
];
const BEIAN_Y = [
  [0, 21], [70, 16.4], [150, 10.8], [230, 6.2], [305, 4.1],   // 下坡到湖畔
  [430, 5.3], [570, 10.6], [715, 6.8], [860, 3.7],
  [1020, 10.9], [1140, 15.2], [1300, 9.2], [1455, 4.2],
  [1575, 6.4], [1720, 12.6], [1855, 9.1], [1975, 6.0],
  [2130, 11.5], [2275, 20.2], [2400, 25], [2480, 25.9],       // 山口
  [2660, 20], [2900, 9], [3200, 14], [3500, 5], [3850, 16], [4200, 7],
  [4600, 15], [5000, 10],
];

// 全程穿越：从高草甸下坡出发，绕过连续高速弯，长爬坡到高垭口再下到宽谷
const FULL_X = [
  [0, 0], [55, -5], [130, -15], [220, -17],
  [350, -4], [470, 16], [575, 28], [680, 16],
  [790, -12], [900, -34], [960, -28],
  [1160, 12], [1260, 34], [1380, 40],
  [1620, -20], [1760, -34], [1900, -24],
  [2130, 18], [2300, -12], [2520, 10],
  [2720, 26], [2900, 4], [3100, -14], [3300, 10], [3600, -18], [3900, 6], [4200, 0],
];
const FULL_Y = [
  [0, 22], [80, 18], [170, 13.5], [260, 9.5], [340, 7],
  [450, 8], [580, 13], [730, 9], [880, 5.5],
  [1040, 10.5], [1180, 15.5], [1320, 10], [1470, 5],
  [1620, 8], [1780, 14.5], [1900, 11], [2040, 7],
  [2200, 12], [2360, 21], [2500, 27], [2600, 31],
  [2720, 28], [2900, 20], [3100, 14], [3350, 10], [3600, 14], [3900, 8], [4200, 10],
];

// 高原圣湖：贴湖缓弯，右侧几乎全是开阔水面，左侧山势低缓
const LAKE_X = [
  [0, 0], [80, 3], [180, 10], [320, 16],
  [460, 14], [580, 4], [690, -8], [800, -14],
  [980, -22], [1080, -16],
  [1300, 20], [1420, 24],
  [1640, -16], [1770, -22],
  [1960, 14], [2080, 8], [2200, 3],
  [2400, -10], [2650, 6], [2950, -8], [3300, 4], [3900, 0],
];
const LAKE_Y = [
  [0, 8.6], [80, 7.2], [160, 5.6], [240, 4.2], [330, 3.4],
  [480, 3.8], [640, 5.6], [800, 3.6], [950, 2.9],
  [1120, 4.2], [1280, 5.8], [1440, 3.6], [1600, 2.9],
  [1780, 4.2], [1940, 5.6], [2100, 4.2], [2200, 3.4],
  [2450, 4.2], [2700, 3.2], [3000, 4.6], [3400, 3.8], [3900, 4.6],
];

// 无人荒原：长直道切入起伏荒丘，没有湖水
const WILD_X = [
  [0, 0], [100, 1], [240, 3], [380, 2],
  [520, -6], [680, -15],
  [800, -18], [980, 10],
  [1220, -20], [1360, -12],
  [1600, 18], [1760, 14],
  [2000, -16], [2160, -8],
  [2340, 12], [2480, 6], [2600, 2],
  [2820, -12], [3050, 8], [3350, -6], [3700, 5], [4100, 0],
];
const WILD_Y = [
  [0, 16], [90, 12], [180, 9], [280, 10.5], [380, 13], [480, 11], [600, 8.5], [720, 11], [840, 14],
  [980, 12], [1120, 9], [1260, 12], [1400, 15], [1540, 12.5], [1680, 9.5], [1820, 12], [1980, 16],
  [2120, 13], [2260, 10], [2400, 12.5], [2520, 10], [2600, 8.5],
  [2800, 10], [3000, 8], [3300, 11], [3600, 9], [4100, 10],
];

// 峡谷河流：开局紧接连续 S 弯，左侧绝壁，右侧窄河与对岸山壁
const CANYON_X = [
  [0, 0], [22, 4], [55, 10], [95, 8],
  [140, -8], [205, -18], [300, -22],
  [420, -8], [560, 18], [700, 16],
  [880, -18], [1000, -24],
  [1180, 18], [1290, 22],
  [1460, -14], [1580, -20],
  [1760, 16], [1880, 20],
  [2030, -10], [2130, -14],
  [2240, 8], [2300, 3],
  [2480, 12], [2700, -8], [3000, 8], [3400, -4], [3900, 2],
];
const CANYON_Y = [
  [0, 8], [80, 6.5], [170, 5.2], [260, 5.8], [350, 7], [460, 5.5], [580, 4.6], [700, 6], [820, 7.2],
  [940, 5.5], [1070, 4.4], [1200, 6], [1330, 7.5], [1460, 5.6], [1590, 4.4], [1720, 5.8], [1860, 7],
  [2000, 5.4], [2140, 4.6], [2300, 5.4],
  [2500, 6], [2800, 5], [3200, 6], [3600, 5], [4100, 6],
];

// 雪山垭口：从高山雪原出发，一路爬升到全线最高的垭口
const SNOW_X = [
  [0, 0], [45, -4], [110, -12], [190, -14],
  [290, 0], [380, 16], [470, 20], [580, 4],
  [690, -16], [820, -26], [980, -26],
  [1090, -18],
  [1290, 20], [1410, 26],
  [1620, -20], [1740, -28],
  [1930, 16], [2050, 26],
  [2240, -18], [2360, -22],
  [2520, 10], [2620, 16],
  [2740, -6], [2800, 2],
  [3000, 10], [3250, -10], [3550, 8], [3900, -4], [4200, 0],
];
const SNOW_Y = [
  [0, 18], [100, 19], [220, 21], [340, 23.5],
  [480, 26], [620, 28], [760, 27], [900, 29], [1040, 31], [1180, 30], [1320, 32], [1460, 34],
  [1600, 33], [1740, 36], [1880, 38], [2020, 37], [2160, 41], [2300, 45], [2420, 44], [2540, 47],
  [2660, 52], [2700, 53], [2800, 50],
  [2960, 44], [3150, 37], [3400, 32], [3700, 35], [4000, 30], [4300, 32],
];

// 天空之镜：极平缓的浅水盐湖，长弧线贴着水面延伸
const MIRROR_X = [
  [0, 0], [80, 4], [190, 10], [330, 14],
  [480, 13], [620, 6], [760, -8], [900, -14],
  [1080, -16], [1220, -16], [1380, -12],
  [1620, 12], [1780, 16],
  [1960, -6], [2100, 4],
  [2300, 10], [2600, -8], [2950, 6], [3350, -4], [3900, 0],
];
const MIRROR_Y = [
  [0, 2.4], [120, 2.2], [260, 2.0], [400, 2.1], [560, 2.4], [720, 2.2], [880, 2.0], [1040, 2.3],
  [1200, 2.5], [1360, 2.2], [1520, 2.0], [1700, 2.2], [1880, 2.4], [2000, 2.2], [2100, 2.3],
  [2300, 2.2], [2600, 2.5], [3000, 2.2], [3500, 2.3], [3900, 2.2],
];

// 星空营地：短途湖畔夜骑，先左弯再回摆，起点与终点都有营地
const CAMP_X = [
  [0, 0], [50, -3], [120, -9], [200, -10],
  [310, 2], [410, 12], [520, 14], [650, 4],
  [800, -12], [920, -18], [1020, -18],
  [1200, 14], [1320, 16],
  [1480, -10], [1600, -14],
  [1720, 6], [1800, 2],
  [1980, 9], [2200, -8], [2500, 6], [2900, -4], [3400, 0],
];
const CAMP_Y = [
  [0, 7.6], [90, 6.6], [180, 5.2], [280, 4.2], [380, 5], [500, 6.6], [620, 5.2], [760, 3.8], [900, 5.4],
  [1040, 7], [1180, 5.4], [1320, 4], [1460, 5.2], [1600, 6.8], [1720, 5.4], [1800, 4.4],
  [1980, 5.2], [2200, 4.2], [2500, 5.8], [2900, 4.3], [3400, 4.8],
];

/* ------------------------------------------------------------------ 地形参数 */

const BASE_TERRAIN = {
  shore: { min: 17, base: 24, ry: 2.1, wob: 30, detail: 13 },
  farShore: { base: 640, wob: 230, detail: 80 },
  pass: { s: 2430, w: 230, left: 19, right: 13 },
  left: { rise: 1, relief: 1, mid: 1, far: 1, bank: 1, gully: 1, terrace: 0.75, cliff: 0 },
  right: {
    lake: true, shoreDrop: 0.055, shoreDepth: 1.6, deepDrop: 5, deepStart: 18, deepEnd: 130,
    plain: 0, farLand: 1, farWall: 0,
  },
  water: { wave: 1, tint: [1, 1, 1] },
  ground: { tint: [1, 1, 1], snow: 0 },
};

function terrain(overrides = {}) {
  const out = {};
  for (const key of Object.keys(BASE_TERRAIN)) {
    out[key] = { ...BASE_TERRAIN[key], ...(overrides[key] ?? {}) };
  }
  return out;
}

const NO_PASS = { left: 0, right: 0 };
const DEG = Math.PI / 180;

export const ROUTES = [
  {
    id: 'beian', name: '北岸垭口', label: '北岸垭口 · 2.4 km', length: 2400,
    x: BEIAN_X, y: BEIAN_Y, terrain: terrain(),
    skyRot: 0, sunFrom: 0,
    light: 'day', weather: 'clear',
    blurb: '海子东北岸的碎石路，翻过 24 公里桩前的垭口',
  },
  {
    id: 'full', name: '全程穿越', label: '全程穿越 · 2.9 km', length: 2900,
    x: FULL_X, y: FULL_Y,
    terrain: terrain({
      pass: { s: 2600, w: 250, left: 28, right: 18 },
      left: { rise: 1.25, relief: 1.2, mid: 1.18, far: 1.14, bank: 1.1, gully: 1.1 },
      shore: { base: 26, ry: 2.0 },
      farShore: { base: 560, wob: 230, detail: 80 },
      ground: { tint: [1.05, 1.0, 0.93], snow: 0.12 },
    }),
    skyRot: 72 * DEG, sunFrom: 12 * DEG,
    light: 'day', weather: 'clear',
    blurb: '从湖畔一路骑到高垭口再下到宽谷，一条路看遍全线地貌',
  },
  {
    id: 'shenghu', name: '高原圣湖', label: '高原圣湖', length: 2200,
    x: LAKE_X, y: LAKE_Y,
    terrain: terrain({
      shore: { min: 9, base: 12, ry: 0.8, wob: 16, detail: 6 },
      farShore: { base: 1150, wob: 240, detail: 60 },
      pass: NO_PASS,
      left: { rise: 0.5, relief: 0.45, mid: 0.4, far: 0.55, bank: 0.55, gully: 0.5, terrace: 0.35 },
      right: { shoreDrop: 0.035, shoreDepth: 2.2, deepDrop: 6, deepStart: 30, deepEnd: 220, farLand: 0.7 },
      water: { wave: 1.05, tint: [0.82, 1.02, 1.08] },
      ground: { tint: [0.9, 1.02, 0.88], snow: 0 },
    }),
    skyRot: 138 * DEG, sunFrom: -15 * DEG,
    light: 'day', weather: 'clear',
    blurb: '贴着湖岸的缓弯，水面开阔，山势退到远处',
  },
  {
    id: 'huangyuan', name: '无人荒原', label: '无人荒原', length: 2600,
    x: WILD_X, y: WILD_Y,
    terrain: terrain({
      pass: NO_PASS,
      left: { rise: 0.5, relief: 0.38, mid: 0.42, far: 0.5, bank: 0.5, gully: 0.4, terrace: 0.3 },
      right: { lake: false, plain: 1.35 },
      ground: { tint: [1.16, 1.03, 0.76], snow: 0 },
    }),
    skyRot: 196 * DEG, sunFrom: 35 * DEG,
    light: 'day', weather: 'clear',
    blurb: '没有湖水，只有长直道、低缓荒丘和远处的风',
  },
  {
    id: 'xiagu', name: '峡谷河流', label: '峡谷河流', length: 2300,
    x: CANYON_X, y: CANYON_Y,
    terrain: terrain({
      shore: { min: 7, base: 8, ry: 0.5, wob: 5, detail: 2 },
      farShore: { base: 46, wob: 10, detail: 5 },
      pass: NO_PASS,
      left: { rise: 0.3, relief: 1.35, mid: 0.4, far: 0.45, bank: 0.3, gully: 0.8, terrace: 0.9, cliff: 1.35 },
      right: { shoreDrop: 0.12, shoreDepth: 2.6, deepDrop: 0.6, deepStart: 10, deepEnd: 32, farLand: 1.25, farWall: 1.35 },
      water: { wave: 0.9, tint: [0.88, 1.03, 0.96] },
      ground: { tint: [1.12, 0.86, 0.74], snow: 0 },
    }),
    skyRot: 250 * DEG, sunFrom: 20 * DEG,
    light: 'day', weather: 'clear',
    blurb: '左侧是绝壁，右侧紧贴着河，窄路绕过一道道弯',
  },
  {
    id: 'xueshan', name: '雪山垭口', label: '雪山垭口', length: 2800,
    x: SNOW_X, y: SNOW_Y,
    terrain: terrain({
      shore: { min: 20, base: 27, ry: 2.3, wob: 28, detail: 12 },
      farShore: { base: 620, wob: 220, detail: 80 },
      pass: { s: 2700, w: 260, left: 38, right: 21 },
      left: { rise: 1.5, relief: 1.75, mid: 1.75, far: 1.85, bank: 1.15, gully: 1.3, terrace: 0.9 },
      water: { wave: 1, tint: [0.88, 0.96, 1.1] },
      ground: { tint: [1.0, 1.02, 1.08], snow: 0.86 },
    }),
    skyRot: 308 * DEG, sunFrom: -10 * DEG,
    light: 'golden', weather: 'clear',
    blurb: '从雪原一路爬升到全线最高的垭口，黄昏时峰顶鎏金',
  },
  {
    id: 'mirror', name: '天空之镜', label: '天空之镜', length: 2100,
    x: MIRROR_X, y: MIRROR_Y,
    terrain: terrain({
      shore: { min: 7, base: 9, ry: 0.25, wob: 6, detail: 2 },
      farShore: { base: 1500, wob: 180, detail: 40 },
      pass: NO_PASS,
      left: { rise: 0.16, relief: 0.12, mid: 0.16, far: 0.4, bank: 0.25, gully: 0.18, terrace: 0.1 },
      right: { shoreDrop: 0.006, shoreDepth: 0.3, deepDrop: 0.36, deepStart: 600, deepEnd: 1200, farLand: 0.45 },
      water: { wave: 0.16, tint: [1.16, 1.13, 1.06] },
      ground: { tint: [1.2, 1.18, 1.11], snow: 0 },
    }),
    skyRot: 34 * DEG, sunFrom: 8 * DEG,
    light: 'day', weather: 'clear',
    blurb: '极平缓的浅水盐湖，风停时整片天空都落在水里',
  },
  {
    id: 'camp', name: '星空营地', label: '星空营地', length: 1800,
    x: CAMP_X, y: CAMP_Y,
    terrain: terrain({
      shore: { min: 14, base: 18, ry: 1.6, wob: 22, detail: 10 },
      farShore: { base: 620, wob: 200, detail: 70 },
      pass: NO_PASS,
      left: { rise: 0.9, relief: 0.9, mid: 0.9, far: 1.05 },
      water: { wave: 0.8, tint: [0.94, 0.97, 1.03] },
      ground: { tint: [0.95, 0.97, 1.02], snow: 0 },
    }),
    skyRot: 104 * DEG, sunFrom: 25 * DEG,
    light: 'night', weather: 'clear', camp: true,
    blurb: '短途湖畔夜骑，起点与终点经幡旁亮着营地的灯',
  },
];

/* ------------------------------------------------------------------ 样条 */

// 夹持三次样条：给定两端一阶导
function makeSpline(knots, slope0, slope1) {
  const n = knots.length;
  const s = knots.map((k) => k[0]);
  const v = knots.map((k) => k[1]);
  const h = [];
  for (let i = 0; i < n - 1; i++) h.push(s[i + 1] - s[i]);

  const a = new Array(n).fill(0), b = new Array(n).fill(0);
  const c = new Array(n).fill(0), d = new Array(n).fill(0);
  b[0] = 2 * h[0]; c[0] = h[0];
  d[0] = 6 * ((v[1] - v[0]) / h[0] - slope0);
  for (let i = 1; i < n - 1; i++) {
    a[i] = h[i - 1]; b[i] = 2 * (h[i - 1] + h[i]); c[i] = h[i];
    d[i] = 6 * ((v[i + 1] - v[i]) / h[i] - (v[i] - v[i - 1]) / h[i - 1]);
  }
  a[n - 1] = h[n - 2]; b[n - 1] = 2 * h[n - 2];
  d[n - 1] = 6 * (slope1 - (v[n - 1] - v[n - 2]) / h[n - 2]);

  for (let i = 1; i < n; i++) {
    const m = a[i] / b[i - 1];
    b[i] -= m * c[i - 1];
    d[i] -= m * d[i - 1];
  }
  const M = new Array(n);
  M[n - 1] = d[n - 1] / b[n - 1];
  for (let i = n - 2; i >= 0; i--) M[i] = (d[i] - c[i] * M[i + 1]) / b[i];

  return (q) => {
    if (q <= s[0]) return v[0] + slope0 * (q - s[0]);
    if (q >= s[n - 1]) return v[n - 1] + slope1 * (q - s[n - 1]);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid] <= q) lo = mid; else hi = mid;
    }
    const H = h[lo], A = (s[hi] - q) / H, B = 1 - A;
    return A * v[lo] + B * v[hi] + ((A * A * A - A) * M[lo] + (B * B * B - B) * M[hi]) * (H * H) / 6;
  };
}

let current = null;
let xBack, xAhead, yBack, yAhead;

/** 当前路段长度（米）；setRoute 后所有 import 方都能读到新值 */
export let LENGTH = 2400;
/** 当前路段的地形参数对象 */
export let TERRAIN = BASE_TERRAIN;

export function getRoute() {
  return current;
}

export function setRoute(id) {
  const route = ROUTES.find((r) => r.id === id) ?? ROUTES[0];
  if (route === current) return route;
  current = route;
  LENGTH = route.length;
  TERRAIN = route.terrain;
  xBack = makeSpline(X_BACK, 0, 0);
  xAhead = makeSpline(route.x, 0, 0);
  yBack = makeSpline(backY(route.y[0][1]), 0, START_SLOPE_Y);
  yAhead = makeSpline(route.y, START_SLOPE_Y, 0);
  return route;
}

export function roadX(s) {
  return s < 0 ? xBack(s) : xAhead(s);
}

export function roadY(s) {
  return s < 0 ? yBack(s) : yAhead(s);
}

setRoute('beian');
