// 车头沿 -Z，+X 是右侧，原点在前后轮触地点中间，单位米。
import { gearFor } from './bike.js';
import * as THREE from 'three';
import { Batch, box, cyl, disc, ring, group, lettering, makeCanvas, canvasTexture, pipe, place, rbox, rod, shell, sides, sphere, strip } from './bike-parts.js';
import { buildRider } from './rider.js';
import { build175V } from './zontes175v.js';
import { buildSuzuki } from './suzuki.js';
import { build450SR } from './cfmoto450sr.js';
const PI = Math.PI;

const MIRROR_W = 512, MIRROR_H = 240, MIRROR_FOV = 34;
const MIRROR_INTERVAL = 1000 / 15; // ms

/** 凸/简单多边形倒圆角 */
function roundedPath(pts, r, path = new THREE.Shape()) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ka = Math.min(r / la, 0.45), kb = Math.min(r / lb, 0.45);
    const s = [p[0] + (a[0] - p[0]) * ka, p[1] + (a[1] - p[1]) * ka];
    const e = [p[0] + (b[0] - p[0]) * kb, p[1] + (b[1] - p[1]) * kb];
    if (i) path.lineTo(s[0], s[1]); else path.moveTo(s[0], s[1]);
    path.quadraticCurveTo(p[0], p[1], e[0], e[1]);
  }
  path.closePath();
  return path;
}

/**
 * 圆角镜面（朝本地 +Z）。UV 从后置相机 RT 取一块：cu 是镜中从左到右的中心位置，cv/dv 是纵向中心与高度；
 * 横向宽度由镜面长宽比推出，保证不拉伸；u 取反得到镜像（相机画面右侧 = 车左侧，应出现在镜子左侧）。
 */
function mirrorGeometry(w, h, r, cu, cv, dv) {
  const x = w / 2, y = h / 2;
  const g = new THREE.ShapeGeometry(roundedPath([[-x, -y], [x, -y], [x, y], [-x, y]], r), 5);
  const du = (dv * MIRROR_H * (w / h)) / MIRROR_W;
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    uv.setXY(i, 1 - (cu + (p.getX(i) / w) * du), cv + (p.getY(i) / h) * dv);
  }
  return g;
}

function materials() {
  const finish = (name, color, roughness, metalness = 0, options = {}) =>
    new THREE.MeshStandardMaterial({ name, color, roughness, metalness, side: THREE.DoubleSide, ...options });
  return {
    paint: new THREE.MeshPhysicalMaterial({ name: 'pianoBlack', color: 0x060709, metalness: 0.42,
      roughness: 0.19, clearcoat: 1, clearcoatRoughness: 0.055, side: THREE.DoubleSide, envMapIntensity: 0.68 }),
    trim: finish('graphite', 0x22262c, 0.45, 0.35),
    black: finish('rubber', 0x101115, 0.84),
    seat: finish('saddle', 0x26272b, 0.72),
    steel: finish('brushed', 0x9ca4ab, 0.31, 0.62, { envMapIntensity: 0.95 }),
    alloy: finish('alloy', 0x4d535c, 0.35, 0.52, { envMapIntensity: 0.7 }),
    copper: finish('bronze', 0xc69357, 0.33, 0.56),
    red: finish('accent', 0xd7311d, 0.43),
    lens: finish('smoke', 0x172231, 0.1, 0.46, { envMapIntensity: 0.92 }),
    glass: finish('screen', 0x7193a7, 0.18, 0.2, { transparent: true, opacity: 0.27, depthWrite: false }),
    led: new THREE.MeshBasicMaterial({ name: 'LED', color: 0xe0f5ff, side: THREE.DoubleSide }),
    tail: finish('brake', 0xbb0104, 0.29, 0.15, { emissive: 0xff0702 }),
    fabric: finish('textile', 0x30353b, 0.92),
    ivory: finish('ceramic', 0xe2e1d9, 0.29, 0.24),
    rim: finish('rimRed', 0xd21c16, 0.28, 0.3, { envMapIntensity: 0.85 }),
    smoke: finish('screenSmoke', 0x0e141c, 0.12, 0.3, { transparent: true, opacity: 0.6, depthWrite: false }),
  };
}

function makeWheel(parent, front, m, bike) {
  const sport = bike.style === 'sport';
  const dualFront = bike.id === 'gsx8s';
  const roadTyre = bike.style !== 'scooter';
  const { radius, width, rim } = front ? bike.front : bike.rear;
  const section = width / 2;
  const rimMat = sport ? m.rim : roadTyre ? m.paint : m.trim;
  const wheel = group(parent, front ? 'frontWheel' : 'rearWheel');
  const b = new Batch();
  // 胎宽和胎壁高度独立，防止宽胎遮住轮圈。街胎有弧形排水槽，368G 使用块状胎纹。
  const outer = radius - (roadTyre ? 0 : 0.004);
  const wall = (outer - rim + 0.012) / 2;
  b.add(m.black, ring(outer - wall, wall).scale(section / wall, 1, 1));
  for (let i = 0; i < (roadTyre ? 24 : 48); i++) {
    for (const side of sides) {
      const a = (i + (side > 0 ? 0.36 : 0)) * PI / (roadTyre ? 12 : 24);
      if (roadTyre) {
        const groove = [[0.11, 0], [0.5, 0.024], [0.86, 0.033]].map(([u, z]) =>
          [side * section * u, outer - wall * (1 - Math.sqrt(1 - u * u)) - z * z / (2 * outer), z]);
        b.add(m.trim, pipe(groove, 0.0019, 4, 4).rotateX(a));
      } else {
        const tread = place(box(section * 0.94, 0.013, 0.027), side * section * 0.38, radius - 0.012, 0, 0, side * 0.32, -side * 0.39);
        b.add(m.black, tread.rotateX(a));
      }
    }
  }
  b.add(rimMat, place(cyl(rim, rim, section * 1.4, 56, true), 0, 0, 0, 0, 0, PI / 2));
  b.add(m.alloy, disc(0.048, 0.162));
  for (const side of sides) {
    const x = side * section * 0.7;
    b.add(rimMat, ring(rim, 0.011, x));
    b.add(m.alloy, ring(rim + 0.005, 0.003, x + side * 0.01));
    if (roadTyre) {
      // 五对分叉铸铝轮辐。
      for (let i = 0; i < 5; i++) {
        const a = 2 * PI * i / 5;
        b.add(rimMat, rod([side * 0.016, 0.031, 0], [side * 0.012, 0.12, 0], 0.016).rotateX(a));
        b.add(rimMat, rod([side * 0.012, 0.1, 0], [x * 0.58, rim * 0.97, side * rim * 0.23], 0.011).rotateX(a));
      }
      continue;
    }
    for (let i = 0; i < 20; i++) {
      const a = i * PI / 10 + side * PI / 40;
      const h = a + (i % 2 ? -0.51 : 0.51);
      b.add(m.steel, rod([x, rim * Math.sin(a), rim * Math.cos(a)],
        [side * 0.056, 0.041 * Math.sin(h), 0.041 * Math.cos(h)], 0.0023, 5));
    }
  }
  // 450SR 前 320 mm、后 220 mm 单碟；GSX-8S 为前双碟。
  const rotor = Math.min(rim * 0.74, front ? (sport ? 0.16 : dualFront ? 0.155 : 0.147) : sport ? 0.11 : 0.117);
  const offsets = front ? (dualFront ? [-0.071, 0.071] : [-0.071]) : [0.084];
  for (const x of offsets) {
    b.add(m.steel, new THREE.RingGeometry(rotor - 0.034, rotor, 64).rotateY(PI / 2).translate(x, 0, 0));
    for (let i = 0; i < 36; i++) {
      const a = i * PI / 18;
      b.add(m.black, disc(0.004, 0.002, x).translate(0, rotor - (i % 2 ? 0.011 : 0.022), 0).rotateX(a));
      if (i % 6 === 0) {
        b.add(m.alloy, place(box(0.009, rotor - 0.05, 0.021), x, rotor / 2, 0, 0.2).rotateX(a));
        b.add(m.copper, disc(0.007, 0.013, x).translate(0, rotor - 0.034, 0.01).rotateX(a));
      }
    }
  }
  b.build(wheel, 'rolling');
  return wheel;
}

function buildChassis(body, fork, m, bike) {
  const axle = bike.wheelbase / 2;
  const front = new Batch();
  for (const s of sides) {
    const x = s * 0.105;
    front.add(m.steel, rod([x, 0, 0], [x, 0.36, 0.137], 0.021, 16));
    front.add(m.trim, rod([x, 0.21, 0.08], [x, 0.68, 0.26], 0.034, 16));
    front.add(m.trim, disc(0.037, 0.056, x));
    front.add(m.steel, disc(0.016, 0.064, x));
    front.add(m.paint, strip([[0.116, 0.097, 0.023], [0.116, 0.1, 0.088],
      [0.10, 0.29, -0.13], [0.10, 0.264, 0.14], [0.078, 0.34, 0.014]], s));
    front.add(m.copper, disc(0.018, 0.005, 0.122 * s).translate(0, 0.14, 0.038));
  }
  front.add(m.paint, shell([[-0.226, 0.26, 0.272, 0.057], [-0.13, 0.29, 0.326, 0.091],
    [0, 0.319, 0.346, 0.094], [0.13, 0.278, 0.312, 0.09], [0.25, 0.162, 0.197, 0.069]]));
  front.add(m.trim, place(rbox(0.06, 0.108, 0.06), -0.086, 0.04, 0.127, 0.32));
  front.build(fork, 'fork');
  const b = new Batch();
  b.add(m.trim, shell([[-0.45, 0.38, 0.62, 0.14], [-0.31, 0.18, 0.58, 0.18],
    [0.24, 0.18, 0.57, 0.175], [0.45, 0.285, 0.55, 0.132]]));
  b.add(m.alloy, place(rbox(0.29, 0.025, 0.5), 0, 0.18, -0.042));
  for (const s of sides) {
    const x = s * 0.126;
    b.add(m.alloy, rod([x, 0.29, 0.26], [x, 0.28, axle], 0.044));
    b.add(m.steel, disc(0.025, 0.038, s * 0.152).translate(0, bike.rear.radius, axle));
    b.add(m.trim, rod([x, 0.32, 0.765], [x, 0.718, 0.651], 0.022));
    const spring = [];
    for (let i = 0; i <= 90; i++) {
      const a = i / 5 * PI;
      spring.push(new THREE.Vector3(x + 0.034 * Math.cos(a), 0.384 + i * 0.0034, 0.746 - i * 0.001 + 0.034 * Math.sin(a)));
    }
    b.add(m.alloy, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spring), 108, 0.007, 6));
    b.add(m.copper, rod([x, 0.544, 0.775], [x, 0.68, 0.73], 0.025));
    b.add(m.trim, rod([x, 0.28, 0.78], [s * 0.077, 0.465, 1.041], 0.015));
  }
  // 左侧 CVT 箱，右侧上扬的双层隔热排气。
  b.add(m.trim, place(rbox(0.122, 0.184, 0.63, 0.055), -0.142, 0.308, 0.512, 0.07));
  for (const z of [0.32, 0.733]) {
    b.add(m.alloy, disc(0.09, 0.03, -0.193).translate(0, 0.305, z));
    b.add(m.trim, disc(0.075, 0.033, -0.195).translate(0, 0.305, z));
  }
  b.add(m.steel, pipe([[0.12, 0.26, 0.16], [0.225, 0.218, 0.352], [0.226, 0.332, 0.589]], 0.027, 8));
  b.add(m.trim, rod([0.22, 0.275, 0.478], [0.22, 0.5, 0.974], 0.084, 12));
  b.add(m.alloy, place(rbox(0.043, 0.122, 0.459, 0.018), 0.286, 0.392, 0.727, -0.427));
  b.add(m.trim, place(rbox(0.012, 0.034, 0.35), 0.306, 0.406, 0.754, -0.427));
  b.add(m.steel, rod([0.22, 0.494, 0.957], [0.22, 0.519, 1.009], 0.076, 10));
  b.add(m.black, rod([0.22, 0.514, 1.003], [0.22, 0.525, 1.025], 0.052, 16));
  b.add(m.trim, shell([[0.57, 0.52, 0.576, 0.083], [0.774, 0.59, 0.619, 0.101],
    [0.96, 0.524, 0.565, 0.106], [1.072, 0.4, 0.445, 0.097]]));
  b.build(body, 'chassis');
}

function buildFairing(body, m) {
  const b = new Batch();
  // 中央隆起的脚踏通道、斜升的前围与阶梯座桶
  b.add(m.trim, shell([[-0.68, 0.673, 1.024, 0.178], [-0.49, 0.435, 1.036, 0.234],
    [-0.384, 0.293, 0.976, 0.217], [-0.292, 0.28, 0.619, 0.132],
    [-0.184, 0.29, 0.563, 0.119], [0.04, 0.291, 0.569, 0.11], [0.15, 0.292, 0.687, 0.145]]));
  b.add(m.paint, shell([[-0.95, 0.765, 0.836, 0.073], [-0.855, 0.723, 0.929, 0.195],
    [-0.697, 0.67, 1.06, 0.257], [-0.547, 0.578, 1.078, 0.272],
    [-0.424, 0.539, 1.01, 0.224], [-0.345, 0.543, 0.737, 0.172]], 0.31));
  b.add(m.trim, shell([[-0.956, 0.721, 0.78, 0.101], [-0.796, 0.671, 0.77, 0.207],
    [-0.67, 0.603, 0.726, 0.182]]));
  b.add(m.red, place(rbox(0.098, 0.012, 0.021), 0, 0.832, -0.951, 0.45));
  b.add(m.trim, shell([[-0.033, 0.354, 0.581, 0.124], [0.107, 0.284, 0.733, 0.157],
    [0.38, 0.31, 0.733, 0.22], [0.572, 0.54, 0.854, 0.218], [0.853, 0.636, 0.856, 0.172]]));
  b.add(m.paint, shell([[0.008, 0.536, 0.685, 0.117], [0.154, 0.474, 0.73, 0.187],
    [0.345, 0.53, 0.748, 0.238], [0.57, 0.59, 0.869, 0.24],
    [0.8, 0.653, 0.882, 0.22], [0.942, 0.76, 0.829, 0.128]], 0.19));
  b.add(m.seat, shell([[0.002, 0.652, 0.709, 0.097], [0.066, 0.675, 0.786, 0.127],
    [0.18, 0.71, 0.795, 0.18], [0.312, 0.71, 0.805, 0.208],
    [0.423, 0.766, 0.865, 0.205], [0.49, 0.79, 0.922, 0.204],
    [0.718, 0.844, 0.944, 0.193], [0.836, 0.844, 0.919, 0.145]], 0.32));
  b.add(m.black, place(rbox(0.334, 0.118, 0.104, 0.042), 0, 0.883, 0.441, -0.39));
  b.add(m.trim, place(rbox(0.311, 0.042, 0.173), 0, 0.909, 0.943, -0.08));
  for (let i = -2; i <= 2; i++) b.add(m.black, place(rbox(0.029, 0.008, 0.132), i * 0.057, 0.932, 0.94, -0.08));
  b.add(m.black, place(rbox(0.249, 0.084, 0.049), 0, 0.788, 0.943));
  b.add(m.trim, place(rbox(0.212, 0.112, 0.021), 0, 0.481, 1.073, -0.34));
  b.add(m.red, place(rbox(0.124, 0.018, 0.018), 0, 0.418, 1.064));
  lettering(body, '368 G', 0.189, 0.078, 0, 0.481, 1.085, 0, -0.34);
  lettering(body, 'ZONTES', 0.156, 0.028, 0, 0.854, 0.95);
  b.add(m.trim, place(rbox(0.186, 0.04, 0.045), 0, 0.851, 0.924));

  for (const s of sides) {
    const pts = arr => arr.map(([x, y, z]) => [s * x, y, z]);
    // 两对投射灯外的烟色灯罩，日行灯沿车头折线走向。
    b.add(m.lens, strip([[0.045, 0.799, -0.967], [0.098, 0.747, -0.935],
      [0.186, 0.928, -0.895], [0.208, 0.754, -0.868],
      [0.274, 1.062, -0.694], [0.269, 0.869, -0.757]], s));
    b.add(m.led, pipe(pts([[0.042, 0.814, -0.973], [0.187, 0.935, -0.903], [0.273, 1.065, -0.695]]), 0.01, 8));
    for (const [x, y, z] of [[0.141, 0.806, -0.935], [0.207, 0.849, -0.889]]) {
      b.add(m.steel, sphere(s * x, y, z, 0.033, 0.033, 0.023));
      b.add(m.led, sphere(s * x, y, z - 0.009, 0.025, 0.025, 0.021));
    }
    b.add(m.black, pipe(pts([[0.069, 0.743, -0.956], [0.204, 0.747, -0.88],
      [0.274, 0.864, -0.765], [0.277, 1.046, -0.698]]), 0.008, 6));
    b.add(m.paint, strip([[0.272, 1.062, -0.694], [0.275, 0.822, -0.756], [0.286, 0.964, -0.509],
      [0.294, 0.756, -0.612], [0.217, 0.702, -0.364], [0.234, 0.539, -0.469]], s));
    b.add(m.trim, strip([[0.281, 0.971, -0.705], [0.287, 0.888, -0.714],
      [0.294, 0.924, -0.547], [0.304, 0.836, -0.611], [0.245, 0.761, -0.418]], s));
    for (let i = 0; i < 3; i++) {
      b.add(m.black, rod([s * 0.299, 0.882 - i * 0.013, -0.684 + i * 0.033],
        [s * 0.298, 0.949 - i * 0.012, -0.657 + i * 0.033], 0.006));
    }
    b.add(m.alloy, strip([[0.276, 0.86, -0.742], [0.272, 0.835, -0.756],
      [0.296, 0.784, -0.598], [0.295, 0.764, -0.609], [0.245, 0.748, -0.429]], s));
    b.add(m.trim, place(rbox(0.068, 0.052, 0.077), s * 0.244, 0.646, -0.759));
    b.add(m.led, place(rbox(0.048, 0.021, 0.013), s * 0.244, 0.645, -0.8));
    // 一体护杠沿车头下缘折至脚踏。
    b.add(m.steel, pipe(pts([[0, 0.718, -0.973], [0.215, 0.735, -0.903],
      [0.322, 0.746, -0.633], [0.321, 0.619, -0.472], [0.273, 0.486, -0.532],
      [0.251, 0.29, -0.286], [0.25, 0.29, 0.196], [0.182, 0.392, 0.327]]), 0.015, 9));
    b.add(m.steel, rod([s * 0.311, 0.616, -0.486], [s * 0.263, 0.727, -0.749], 0.011));
    b.add(m.trim, shell([[-0.49, 0.401, 0.566, 0.068], [-0.289, 0.211, 0.342, 0.079],
      [0.182, 0.213, 0.335, 0.077], [0.357, 0.306, 0.432, 0.058]]).translate(0.169 * s, 0, 0));
    for (let i = 0; i < 9; i++) b.add(m.black, place(box(0.109, 0.008, 0.018), s * 0.176, 0.341, -0.247 + i * 0.048));
    b.add(m.alloy, strip([[0.128, 0.621, 0.013], [0.127, 0.606, 0.012], [0.241, 0.67, 0.358],
      [0.241, 0.623, 0.358], [0.244, 0.759, 0.578], [0.244, 0.704, 0.579], [0.222, 0.774, 0.812]], s));
    b.add(m.red, strip([[0.243, 0.71, 0.582], [0.243, 0.693, 0.582], [0.225, 0.77, 0.811]], s));
    lettering(body, '368G', 0.171, 0.059, s * 0.244, 0.664, 0.45, s * PI / 2).rotation.z = -s * 0.314;
    b.add(m.trim, pipe(pts([[0.196, 0.74, 0.435], [0.245, 0.873, 0.559], [0.212, 0.945, 0.846], [0.134, 0.919, 1.008]]), 0.021, 7));
    for (let i = 0; i < 5; i++) b.add(m.trim, place(box(0.012, 0.084, 0.017), s * (0.241 - i * 0.004), 0.793, 0.655 + 0.034 * i, -0.31));
    b.add(m.tail, pipe(pts([[0, 0.772, 0.971], [0.113, 0.78, 0.97], [0.192, 0.843, 0.895], [0.198, 0.837, 0.85]]), 0.014, 8));
    b.add(m.tail, rod([s * 0.044, 0.805, 0.97], [s * 0.126, 0.809, 0.959], 0.008));
    b.add(m.trim, rod([s * 0.103, 0.745, 0.888], [s * 0.196, 0.72, 0.961], 0.013));
    b.add(m.copper, place(rbox(0.068, 0.022, 0.032), s * 0.19, 0.72, 0.963));
  }
  b.add(m.black, rod([-0.062, 0.718, -0.973], [0.062, 0.718, -0.973], 0.018));

  // 内凹的透明高风挡，边缘由单独的窄条勾勒。
  const profile = [[0.964, -0.848, 0.116], [1.085, -0.787, 0.199], [1.203, -0.729, 0.158],
    [1.425, -0.587, 0.181], [1.47, -0.544, 0.136]];
  for (const s of sides) {
    const edge = profile.map(([y, z, x]) => [x, y, z + 0.057]);
    b.add(m.glass, strip(profile.flatMap(([y, z], i) => [[0, y, z], edge[i]]), s));
    b.add(m.glass, rod([0, 1.47, -0.544], [s * 0.136, 1.47, -0.487], 0.003));
    b.add(m.glass, pipe(edge.map(([x, y, z]) => [x * s, y, z]), 0.003, 6));
    b.add(m.trim, rod([s * 0.091, 1.02, -0.69], [s * 0.091, 1.252, -0.641], 0.017));
    for (const [y, z] of [[1.094, -0.747], [1.225, -0.682]]) {
      b.add(m.trim, rod([s * 0.091, y, z - 0.015], [s * 0.091, y, z + 0.086], 0.014));
      b.add(m.steel, sphere(s * 0.091, y, z - 0.017, 0.009, 0.009, 0.006));
    }
  }
  b.build(body, 'fairing');
}

function positionLights(body, m) {
  body.traverse(mesh => {
    if (mesh.material === m.tail || mesh.material === m.led) {
      // 把合批后的局部原点移回各灯组中心，保留可查询的车头、车尾位置。
      mesh.name = mesh.material === m.tail ? 'tailLamp' : 'headLamp';
      mesh.geometry.computeBoundingBox();
      mesh.geometry.boundingBox.getCenter(mesh.position);
      mesh.geometry.center();
    }
  });
}

function buildDisplay(body, m, bike) {
  const dash = group(body, 'TFT', 0, 1.155, -0.588);
  dash.rotation.x = -0.49;
  const street = bike.style === 'street';
  const sport = street || bike.style === 'sport';
  if (sport) {
    dash.scale.setScalar(0.72);
    dash.position.set(0, 1.053, -0.545);
    dash.rotation.x = -0.64;
  } else if (bike.id === '175v') {
    dash.scale.setScalar(0.61);
    dash.position.set(0, 1.047, -0.504);
    dash.rotation.x = -0.59;
  }
  const b = new Batch();
  b.add(m.black, rbox(0.237, 0.143, 0.035, 0.014));
  b.add(m.trim, place(rbox(0.247, 0.013, 0.055), 0, 0.071, 0.005));
  b.add(m.trim, rod([-0.048, -0.101, 0], [-0.048, 0, -0.032], 0.013));
  b.add(m.trim, rod([0.048, -0.101, 0], [0.048, 0, -0.032], 0.013));
  b.build(dash, 'display');
  const [canvas, c] = makeCanvas(512, 288);
  const map = canvasTexture(canvas);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.216, 0.1215), new THREE.MeshBasicMaterial({ map }));
  screen.position.z = 0.018;
  dash.add(screen);
  let last = '';
  return ({ speed, rpm, offroad }) => {
    const kmh = Math.round(Math.abs(speed) * 3.6);
    const bars = Math.round(rpm / 250);
    const gear = gearFor(bike, speed);
    const key = [gear, kmh, bars, offroad].join();
    if (last === key) return;
    last = key;
    c.fillStyle = '#06111e';
    c.fillRect(0, 0, 512, 288);
    c.textAlign = 'left';
    c.font = 'italic 800 31px Arial';
    c.fillStyle = '#d8e4ed';
    c.fillText(bike.brand, 20, 40);
    c.fillStyle = sport ? (street ? '#51caff' : '#ff6052') : '#ff9253';
    c.textAlign = 'right';
    c.fillText(bike.model, 492, 40);
    for (let n = 0; n < 36; n++) {
      c.fillStyle = n >= bars ? '#213349' : n > 27 ? '#ff531f' : '#70dfff';
      c.fillRect(20 + n * 13.2, 62, 9, 24);
    }
    c.textAlign = 'center';
    c.fillStyle = 'white';
    c.font = 'italic bold 143px Arial';
    c.fillText(kmh, 247, 212);
    c.font = 'bold 32px Arial';
    c.fillStyle = '#aabdd7';
    c.fillText('km/h', 257, 263);
    c.font = 'bold 60px Arial';
    c.fillStyle = '#71edcf';
    c.fillText(gear, 61, 184);
    c.font = 'bold 24px Arial';
    c.fillStyle = offroad ? '#ffa74e' : '#8dccff';
    c.fillText(offroad ? 'DIRT' : 'ROAD', 449, 172);
    map.needsUpdate = true;
  };
}

function buildBars(bars, m, mirrorMat, handGuards, style) {
  const b = new Batch(), mirrors = [];
  b.add(m.trim, place(cyl(0.041, 0.048, 0.15), 0, -0.074, 0));
  b.add(m.alloy, rbox(0.149, 0.036, 0.076, 0.009));
  for (const s of sides) {
    const x = s * 0.315;
    b.add(m.steel, pipe([[0, 0, 0], [s * 0.132, 0, 0], [s * 0.207, 0.074, 0.046], [s * 0.395, 0.074, 0.083]], 0.014, 6));
    for (const z of [-0.022, 0.022]) b.add(m.steel, place(cyl(0.009, 0.009, 0.008, 6), s * 0.056, 0.019, z));
    b.add(m.black, place(rbox(0.058, 0.067, 0.064), s * 0.234, 0.073, 0.055));
    for (let i = 0; i < 3; i++) b.add(i === 1 && s > 0 ? m.red : m.alloy, place(rbox(0.029, 0.012, 0.012), s * 0.23, 0.093 - i * 0.016, 0.086));
    b.add(m.black, disc(0.023, 0.135, x).translate(0, 0.074, 0.067));
    b.add(m.steel, rod([s * 0.211, 0.075, 0.023], [s * 0.384, 0.073, 0.003], 0.007));
    if (handGuards) {
      b.add(m.trim, pipe([[s * 0.191, 0.073, 0.038], [s * 0.267, 0.073, -0.05], [s * 0.423, 0.074, -0.049], [s * 0.413, 0.074, 0.076], [x, 0.074, 0.076]], 0.013, 6));
      b.add(m.paint, place(rbox(0.211, 0.094, 0.058), s * 0.328, 0.086, -0.045, 0.15, -s * 0.12, s * 0.086));
      b.add(m.alloy, place(rbox(0.163, 0.015, 0.061), s * 0.329, 0.087, -0.046, 0.15, -s * 0.12, s * 0.086));
    }
    // 450SR 后视镜装在车头上部两侧，黑色短支杆与外壳贴近风挡。
    const sport = style === 'sport';
    if (sport) {
      b.add(m.trim, pipe([[s * 0.209, 0.068, 0.023], [s * 0.262, 0.09, -0.09], [s * 0.305, 0.105, -0.19]], 0.011, 7));
    } else {
      b.add(m.trim, pipe([[s * 0.209, 0.068, 0.023], [s * 0.244, 0.137, -0.033], [s * 0.372, 0.264, -0.073]], 0.01, 7));
    }
    const mirror = group(bars, s < 0 ? 'mirrorLeft' : 'mirrorRight',
      s * (sport ? 0.305 : 0.385), sport ? 0.108 : 0.277, sport ? -0.195 : -0.079);
    mirror.rotation.set(-0.17, -s * (sport ? 0.28 : 0.38), s * 0.14, 'YXZ');
    const backing = new Batch();
    backing.add(m.trim, rbox(sport ? 0.152 : 0.173, sport ? 0.084 : 0.102, 0.048, 0.024));
    backing.add(m.lens, place(rbox(0.154, 0.082, 0.009), 0, 0, 0.023));
    backing.build(mirror, 'housing');
    const live = new THREE.Mesh(mirrorGeometry(0.149, 0.076, 0.021, 0.5 + s * 0.239, 0.51, 0.55), mirrorMat);
    live.position.z = 0.028;
    live.visible = false;
    mirror.add(live);
    mirrors.push(live);
  }
  b.build(bars, 'handlebar');
  return mirrors;
}

let glowTexture = null;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const [canvas, c] = makeCanvas(128, 128);
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,250,235,1)');
  g.addColorStop(0.22, 'rgba(255,242,214,0.62)');
  g.addColorStop(0.55, 'rgba(255,232,198,0.16)');
  g.addColorStop(1, 'rgba(255,224,180,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  glowTexture = canvasTexture(canvas);
  return glowTexture;
}

/** 大灯：聚光灯照亮前方路面 + 灯芯光晕 + 雨雾雪中可见的柔和光束；由主程序按夜晚自动开关。 */
function buildHeadlight(root, lampPos) {
  const pos = lampPos.clone();
  pos.y += 0.02;
  pos.z -= 0.07;

  const spot = new THREE.SpotLight(0xfff1d8, 0, 48, 0.56, 0.8, 2);
  spot.name = 'headlightSpot';
  spot.position.copy(pos);
  spot.target.position.set(0, -0.6, -13);
  spot.visible = false;

  const beamLength = 20;
  const beamGeo = new THREE.CylinderGeometry(2.6, 0.055, beamLength, 24, 1, true);
  beamGeo.rotateX(-PI / 2);
  beamGeo.translate(0, 0, -beamLength / 2);
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xfff0d6) }, uOpacity: { value: 0 } },
    vertexShader: /* glsl */`
      varying float vT;
      varying vec3 vN, vView;
      void main() {
        vT = clamp(-position.z / ${beamLength.toFixed(1)}, 0.0, 1.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vT;
      varying vec3 vN, vView;
      void main() {
        float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 1.5);
        float fade = smoothstep(0.0, 0.08, vT) * (1.0 - smoothstep(0.25, 1.0, vT));
        float a = uOpacity * fade * (0.35 + edge * 0.65);
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.name = 'headlightBeam';
  beam.position.copy(lampPos);
  beam.position.z -= 0.05;
  beam.rotation.x = -0.1;
  beam.visible = false;
  beam.frustumCulled = false;

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowTexture(), color: 0xfff4de, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  glow.name = 'headlightGlow';
  glow.position.copy(pos);
  glow.position.z -= 0.05;
  glow.scale.set(0.72, 0.72, 1);
  glow.visible = false;

  root.add(spot, spot.target, beam, glow);
  const api = {
    active: false,
    intensity: 0,
    beam: 0,
    spot,
    glow,
    set(on, strength = 0.06) {
      api.active = !!on;
      api.beam = on ? Math.max(0, strength) : 0;
      spot.intensity = on ? 780 : 0;
      spot.visible = !!on;
      glow.visible = !!on;
      beam.visible = !!on && api.beam > 0.001;
      beamMat.uniforms.uOpacity.value = api.beam;
    },
  };
  return api;
}

export function createVehicle(environment, bike) {
  const street = bike.style === 'street';
  const compact = bike.style === 'compact';
  const sport = bike.style === 'sport';
  const axle = bike.wheelbase / 2;
  const root = new THREE.Group();
  root.name = bike.brand + ' ' + bike.model;
  const body = group(root, 'body');
  root.userData.body = body;
  const m = materials();
  if (street) {
    m.paint.name = 'pearlCosmicBlue';
    m.paint.color.setHex(0x0389ea);
    m.paint.metalness = 0.25;
  } else if (compact) {
    m.paint.name = 'starryGrey';
    m.paint.color.set(bike.swatch);
    m.paint.roughness = 0.31;
    m.paint.clearcoatRoughness = 0.16;
  } else if (sport) {
    // 450SR 星光白底漆，配红色轮圈与黑色拉花。
    m.paint.name = 'pearlWhite';
    m.paint.color.setHex(0xf1f0ea);
    m.paint.metalness = 0.12;
    m.paint.roughness = 0.23;
    m.paint.clearcoatRoughness = 0.07;
    m.paint.envMapIntensity = 0.74;
  }
  // 漆面与镜片单独调反射强度，保持地形照明不变。
  for (const mat of [m.paint, m.rim, m.lens, m.steel, m.alloy]) mat.envMap = environment;
  const fork = group(root, 'steering', 0, bike.front.radius, -axle);
  const front = makeWheel(fork, true, m, bike);
  const rear = makeWheel(root, false, m, bike);
  rear.position.set(0, bike.rear.radius, axle);
  if (street) buildSuzuki(body, fork, rear, m, bike);
  else if (compact) build175V(body, fork, m, bike);
  else if (sport) build450SR(body, fork, rear, m, bike);
  else {
    buildChassis(body, fork, m, bike);
    buildFairing(body, m);
  }
  positionLights(body, m);
  const lampMesh = body.getObjectByName('headLamp');
  const headlight = buildHeadlight(root, lampMesh ? lampMesh.position : new THREE.Vector3(0, 0.85, -0.85));
  const bars = group(body, 'bars', 0, 1.055, -0.389);
  if (street) bars.position.set(0, 0.962, -0.399);
  if (compact) bars.position.set(0, 0.962, -0.341);
  if (sport) bars.position.set(0, 0.955, -0.398);
  const display = buildDisplay(body, m, bike);
  const rider = buildRider(body, bars, m, bike);
  const eye = street ? new THREE.Vector3(0, 1.48, 0.074) : new THREE.Vector3(0, 1.526, 0.137);
  if (compact) eye.set(0, 1.484, 0.122);
  if (sport) eye.set(0, 1.33, -0.2);
  let cockpitState = false;

  function update(drive, cockpit) {
    front.rotation.x = -drive.frontSpin;
    rear.rotation.x = -drive.wheelSpin;
    bars.rotation.y = fork.rotation.y = -drive.wheelAngle;
    m.tail.emissiveIntensity = drive.brake ? 3.2 : headlight.active ? 1.05 : 0.46;
    m.tail.emissive.setHex(drive.brake ? 0xff2510 : 0xff0301);
    if (cockpitState !== cockpit) {
      cockpitState = cockpit;
      invalidateMirrors();
    }
    rider(drive, cockpit);
    display(drive);
  }

  // 左右后视镜共用一台向后看的相机，各取一侧画面。
  const mirrorTarget = new THREE.WebGLRenderTarget(MIRROR_W, MIRROR_H, {
    colorSpace: THREE.SRGBColorSpace, samples: 4, generateMipmaps: false,
  });
  const mirrorCam = new THREE.PerspectiveCamera(MIRROR_FOV, MIRROR_W / MIRROR_H, 0.3, 1500); // far > 天空球半径 1000
  const mirrorTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.052, PI, 0, 'YXZ')); // 朝 +Z（车后），略俯
  const mirrorMat = new THREE.MeshBasicMaterial({ map: mirrorTarget.texture, color: 0xe4ebef, fog: false, toneMapped: false });
  mirrorMat.name = 'liveMirror';

  const liveMirrors = buildBars(bars, m, mirrorMat, bike.id === '368g', bike.style);
  let mirrorValid = false, mirrorDue = 0;
  const setLive = (on) => { for (const m of liveMirrors) m.visible = on; };
  /** 瞬移 / 重开后调用：下一次 renderMirrors 立即刷新 */
  function invalidateMirrors() { mirrorValid = false; setLive(false); }

  /** 启动时调用一次：离屏目标用的是另一套着色器变体，预编译可免首次切换到骑手视角卡顿 */
  function prewarmMirrors(renderer, scene) {
    const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(mirrorTarget);
      renderer.compile(scene, mirrorCam);
    } finally {
      renderer.setRenderTarget(target, face, mip);
    }
  }

  /**
   * 在主画面渲染之后调用。限频约 15fps；hold=true（暂停）时只做必要的首帧。
   * 返回 true 表示镜面刚刚启用，主程序需补画一次主画面。
   * 渲染器状态原样恢复；会把相机相关的跟随物（如天空球）移到后置相机处，由主程序复位。
   */
  function renderMirrors(renderer, scene, now = performance.now(), hold = false) {
    if (!cockpitState) return false;
    const first = !mirrorValid;
    if (!first && (hold || now < mirrorDue - 4)) return false;
    // 按节拍累计，低帧率下平均仍接近 15fps；掉帧后不连续补画
    mirrorDue = first ? now + MIRROR_INTERVAL : Math.max(mirrorDue + MIRROR_INTERVAL, now + 40);

    root.updateWorldMatrix(true, false);
    mirrorCam.position.set(0, 1.32, 0.6).applyMatrix4(root.matrixWorld);
    root.getWorldQuaternion(mirrorCam.quaternion).multiply(mirrorTilt);

    const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const shadows = renderer.shadowMap, autoUpdate = shadows.autoUpdate, needsUpdate = shadows.needsUpdate;
    const { calls, triangles, points, lines } = renderer.info.render;
    const visible = root.visible;
    try {
      root.visible = false; // 车身不挡镜头；镜面自身也不参与，杜绝 RT 反馈环
      shadows.autoUpdate = false; shadows.needsUpdate = false;
      renderer.setRenderTarget(mirrorTarget);
      renderer.render(scene, mirrorCam);
    } finally {
      root.visible = visible;
      shadows.autoUpdate = autoUpdate; shadows.needsUpdate = needsUpdate;
      renderer.setRenderTarget(target, face, mip);
      Object.assign(renderer.info.render, { calls, triangles, points, lines }); // frame 计数不回拨
    }
    if (first) { mirrorValid = true; setLive(true); }
    return first;
  }

  return { bike, root, eye, update, renderMirrors, invalidateMirrors, prewarmMirrors, headlight, setHeadlight: headlight.set };
}
