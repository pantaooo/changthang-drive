// 升仕 368G · 钢琴黑。车头沿 -Z，+X 是右侧，原点在前后轮触地点中间，单位米。
import { WHEELBASE, FRONT_RADIUS, REAR_RADIUS, gearFor } from './bike.js';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;

const MIRROR_W = 512, MIRROR_H = 240, MIRROR_FOV = 34;
const MIRROR_INTERVAL = 1000 / 15; // ms

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function canvasTexture(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 位移 / 旋转（XYZ 欧拉）一次性应用到几何体 */
function place(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx || ry || rz) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  geo.translate(x, y, z);
  return geo;
}

function rbox(w, h, d, r = 0.02, seg = 2) {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, seg = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);

/** 两点间圆杆 */
function rod(a, b, r, seg = 8) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const d = vb.clone().sub(va);
  const g = cyl(r, r, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  const m = va.add(vb).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}

/** 折线管（圆角过渡） */
function pipe(points, r, seg = 24, radial = 8) {
  const curve = new THREE.CurvePath();
  const v = points.map((p) => new THREE.Vector3(...p));
  let last = v[0];
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i].clone().lerp(v[i - 1], Math.min(0.45, 0.07 / v[i].distanceTo(v[i - 1])));
    const b = v[i].clone().lerp(v[i + 1], Math.min(0.45, 0.07 / v[i].distanceTo(v[i + 1])));
    curve.add(new THREE.LineCurve3(last, a));
    curve.add(new THREE.QuadraticBezierCurve3(a, v[i], b));
    last = b;
  }
  curve.add(new THREE.LineCurve3(last, v[v.length - 1]));
  return new THREE.TubeGeometry(curve, seg * (v.length - 1), r, radial, false);
}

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

class Batch {
  constructor() { this.map = new Map(); }
  add(mat, geo) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.clearGroups();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(g.attributes.position.count * 2, 2));
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
    return g;
  }
  build(parent, prefix) {
    const out = [];
    for (const [mat, list] of this.map) {
      const merged = mergeGeometries(list, false);
      if (!merged) throw new Error(`vehicle.js: merge failed (${prefix}:${mat.name})`);
      list.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${prefix}:${mat.name}`;
      mesh.castShadow = mesh.receiveShadow = !mat.transparent;
      parent.add(mesh);
      out.push(mesh);
    }
    this.map.clear();
    return out;
  }
}

const sides = [-1, 1];
const axle = WHEELBASE / 2;
const group = (parent, name, x = 0, y = 0, z = 0) => {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  parent.add(node);
  return node;
};
const sphere = (x, y, z, w, h, d) => new THREE.SphereGeometry(1, 20, 14).scale(w, h, d).translate(x, y, z);
const ring = (r, t, x = 0) => new THREE.TorusGeometry(r, t, 10, 56).rotateY(PI / 2).translate(x, 0, 0);
const disc = (r, length, x = 0) => place(cyl(r, r, length, 36), x, 0, 0, 0, 0, PI / 2);

// 沿车长连接八边形截面 [z, 底, 顶, 半宽]，用于带折线的外壳和鞍座。
function shell(rows, bevel = 0.25) {
  const vertices = [], indices = [];
  for (const [z, bottom, top, w] of rows) {
    const b = (top - bottom) * bevel;
    vertices.push(-w * 0.68, bottom, z, w * 0.68, bottom, z, w, bottom + b, z,
      w, top - b, z, w * 0.74, top, z, -w * 0.74, top, z, -w, top - b, z, -w, bottom + b, z);
  }
  const end = (rows.length - 1) * 8;
  for (let i = 0; i < end; i++) {
    const j = i % 8 === 7 ? i - 7 : i + 1;
    indices.push(i, j, j + 8, i, j + 8, i + 8);
  }
  for (let i = 1; i < 7; i++) indices.push(0, i + 1, i, end, end + i, end + i + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  // 保留折线的同时让高光沿外壳连续过渡。
  geo.computeVertexNormals();
  const result = geo.toNonIndexed();
  const smooth = result.attributes.normal.clone();
  result.computeVertexNormals();
  const normal = result.attributes.normal;
  for (let i = 0; i < normal.array.length; i++) {
    normal.array[i] = THREE.MathUtils.lerp(normal.array[i], smooth.array[i], 0.52);
  }
  result.normalizeNormals();
  return result;
}

// 任意倾角的覆板，由有序三角带构成，左右两侧共用轮廓。
function strip(points, side = 1) {
  const data = [];
  for (let i = 2; i < points.length; i++) {
    const triangle = i % 2 ? [i - 1, i - 2, i] : [i - 2, i - 1, i];
    for (const j of triangle) {
      const [x, y, z] = points[j];
      data.push(x * side, y, z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
  geo.computeVertexNormals();
  return geo;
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
  };
}

function makeWheel(parent, front, m) {
  const radius = front ? FRONT_RADIUS : REAR_RADIUS;
  const section = front ? 0.055 : 0.075;
  const rim = front ? 0.216 : 0.178;
  const wheel = group(parent, front ? 'frontWheel' : 'rearWheel');
  const b = new Batch();
  b.add(m.black, ring(radius - section - 0.004, section));
  // 交错块状胎纹，轮缘细线和钢丝交叉辐条随轮毂滚动。
  for (let i = 0; i < 48; i++) {
    for (const side of sides) {
      const a = (i + (side > 0 ? 0.36 : 0)) * PI / 24;
      const tread = place(box(section * 0.94, 0.013, 0.027), side * section * 0.38, radius - 0.012, 0, 0, side * 0.32, -side * 0.39);
      b.add(m.black, tread.rotateX(a));
    }
  }
  b.add(m.trim, place(cyl(rim, rim, section * 1.3, 56, true), 0, 0, 0, 0, 0, PI / 2));
  b.add(m.alloy, disc(0.048, 0.162));
  for (const side of sides) {
    const x = side * section * 0.64;
    b.add(m.trim, ring(rim, 0.011, x));
    b.add(m.alloy, ring(rim + 0.005, 0.003, x + side * 0.01));
    for (let i = 0; i < 20; i++) {
      const a = i * PI / 10 + side * PI / 40;
      const h = a + (i % 2 ? -0.51 : 0.51);
      b.add(m.steel, rod([x, rim * Math.sin(a), rim * Math.cos(a)],
        [side * 0.056, 0.041 * Math.sin(h), 0.041 * Math.cos(h)], 0.0023, 5));
    }
  }
  const rotor = front ? 0.147 : 0.117;
  const x = front ? -0.071 : 0.084;
  b.add(m.steel, new THREE.RingGeometry(rotor - 0.034, rotor, 64).rotateY(PI / 2).translate(x, 0, 0));
  for (let i = 0; i < 36; i++) {
    const a = i * PI / 18;
    b.add(m.black, disc(0.004, 0.002, x).translate(0, rotor - (i % 2 ? 0.011 : 0.022), 0).rotateX(a));
    if (i % 6 === 0) {
      b.add(m.alloy, place(box(0.009, rotor - 0.05, 0.021), x, rotor / 2, 0, 0.2).rotateX(a));
      b.add(m.copper, disc(0.007, 0.013, x).translate(0, rotor - 0.034, 0.01).rotateX(a));
    }
  }
  b.build(wheel, 'rolling');
  return wheel;
}

function buildChassis(body, fork, m) {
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
    b.add(m.steel, disc(0.025, 0.038, s * 0.152).translate(0, REAR_RADIUS, axle));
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

function lettering(parent, text, width, height, x, y, z, yaw = 0, pitch = 0) {
  const [canvas, c] = makeCanvas(512, 128);
  c.font = 'italic 900 108px Arial, sans-serif';
  c.fillStyle = '#f4f7ff';
  c.textAlign = 'center';
  c.fillText(text, 256, 103, 489);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map: canvasTexture(canvas), alphaTest: 0.4, roughness: 0.48 }));
  mesh.position.set(x, y, z);
  mesh.rotation.set(pitch, yaw, 0, 'YXZ');
  parent.add(mesh);
  return mesh;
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
  for (const mesh of b.build(body, 'fairing')) {
    if (mesh.material === m.tail || mesh.material === m.led) {
      // 把合批后的局部原点移回各灯组中心，保留可查询的车头、车尾位置。
      mesh.name = mesh.material === m.tail ? 'tailLamp' : 'headLamp';
      mesh.geometry.computeBoundingBox();
      mesh.geometry.boundingBox.getCenter(mesh.position);
      mesh.geometry.center();
    }
  }
}

function buildDisplay(body, m) {
  const dash = group(body, 'TFT', 0, 1.155, -0.588);
  dash.rotation.x = -0.49;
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
    const gear = gearFor(speed);
    const key = [gear, kmh, bars, offroad].join();
    if (last === key) return;
    last = key;
    c.fillStyle = '#06111e';
    c.fillRect(0, 0, 512, 288);
    c.textAlign = 'left';
    c.font = 'italic 800 31px Arial';
    c.fillStyle = '#d8e4ed';
    c.fillText('ZONTES', 20, 40);
    c.fillStyle = '#ff9253';
    c.fillText('368G', 406, 40);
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

function buildBars(bars, m, mirrorMat) {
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
    b.add(m.trim, pipe([[s * 0.191, 0.073, 0.038], [s * 0.267, 0.073, -0.05], [s * 0.423, 0.074, -0.049], [s * 0.413, 0.074, 0.076], [x, 0.074, 0.076]], 0.013, 6));
    b.add(m.paint, place(rbox(0.211, 0.094, 0.058), s * 0.328, 0.086, -0.045, 0.15, -s * 0.12, s * 0.086));
    b.add(m.alloy, place(rbox(0.163, 0.015, 0.061), s * 0.329, 0.087, -0.046, 0.15, -s * 0.12, s * 0.086));
    b.add(m.trim, pipe([[s * 0.209, 0.068, 0.023], [s * 0.244, 0.137, -0.033], [s * 0.372, 0.264, -0.073]], 0.01, 7));
    const mirror = group(bars, s < 0 ? 'mirrorLeft' : 'mirrorRight', s * 0.385, 0.277, -0.079);
    mirror.rotation.set(-0.19, -s * 0.38, s * 0.156, 'YXZ');
    const backing = new Batch();
    backing.add(m.trim, rbox(0.173, 0.102, 0.051, 0.025));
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

// 肘、膝连接两段带护具的衣袖和裤腿，手套随车把，低速时左脚落地。
function buildRider(body, bars, m) {
  const rider = group(body, 'rider');
  const b = new Batch();
  const torso = group(rider, 'jacket', 0, 0.892, 0.241);
  const jacket = shell([[-0.075, -0.11, 0.136, 0.159], [0.003, -0.134, 0.147, 0.18],
    [0.141, -0.109, 0.132, 0.147], [0.296, -0.132, 0.14, 0.178],
    [0.397, -0.124, 0.119, 0.21], [0.451, -0.089, 0.085, 0.176], [0.465, -0.076, 0.069, 0.098]]);
  b.add(m.fabric, jacket.rotateX(-PI / 2));
  b.add(m.black, place(rbox(0.336, 0.053, 0.261, 0.025), 0, 0.062, -0.013));
  b.add(m.black, place(cyl(0.078, 0.109, 0.169), 0, 0.472, 0));
  // 分片背甲和反光嵌条
  b.add(m.black, place(rbox(0.253, 0.308, 0.08, 0.04), 0, 0.261, 0.112));
  b.add(m.seat, place(rbox(0.196, 0.213, 0.049), 0, 0.253, 0.139));
  for (let i = 0; i < 4; i++) {
    b.add(m.black, place(rbox(0.139 + i * 0.007, 0.019, 0.009), 0, 0.167 + i * 0.031, 0.164));
  }
  b.add(m.trim, place(rbox(0.112, 0.028, 0.021), 0, 0.066, 0.117));
  for (const s of sides) {
    b.add(m.black, place(rbox(0.035, 0.321, 0.067), s * 0.124, 0.273, 0.104, 0, 0, -s * 0.168));
    b.add(m.ivory, rod([0, 0.316, 0.168], [s * 0.102, 0.35, 0.158], 0.008));
    b.add(m.red, rod([0, 0.29, 0.167], [s * 0.067, 0.312, 0.165], 0.006));
  }
  b.build(torso, 'ridingSuit');
  const helmet = group(torso, 'helmet', 0, 0.61, -0.017);
  b.add(m.black, sphere(0, -0.023, -0.003, 0.133, 0.135, 0.151));
  b.add(m.ivory, sphere(0, 0.008, 0.007, 0.14, 0.15, 0.153));
  b.add(m.lens, sphere(0, 0, -0.058, 0.146, 0.104, 0.146));
  b.add(m.trim, place(rbox(0.223, 0.061, 0.167, 0.03), 0, -0.091, -0.115, -0.21));
  b.add(m.ivory, shell([[-0.234, 0.076, 0.09, 0.079], [-0.158, 0.092, 0.112, 0.129],
    [-0.042, 0.088, 0.126, 0.119], [0.032, 0.063, 0.112, 0.097]]));
  b.add(m.trim, place(rbox(0.204, 0.036, 0.061), 0, 0.074, 0.119, 0.34));
  b.add(m.black, place(rbox(0.11, 0.038, 0.026), 0, -0.047, 0.146, -0.34));
  for (const s of sides) {
    b.add(m.trim, disc(0.043, 0.012, s * 0.14).translate(0, -0.008, -0.018));
    b.add(m.alloy, disc(0.022, 0.015, s * 0.142).translate(0, -0.008, -0.018));
    b.add(m.red, pipe([[s * 0.137, 0.018, 0.042], [s * 0.106, 0.014, 0.113], [s * 0.04, 0.005, 0.155], [0, 0.003, 0.158]], 0.009, 6));
    b.add(m.black, place(rbox(0.034, 0.023, 0.106, 0.011), s * 0.053, 0.142, 0.018, 0.19));
  }
  b.build(helmet, 'fullFace');

  const up = new THREE.Vector3(0, 1, 0), delta = new THREE.Vector3();
  function limb(name, top, bottom, material, stripe) {
    const node = group(body, name);
    b.add(material, cyl(top, bottom, 1, 12));
    b.add(material, sphere(0, 0.5, 0, top, 0.145, top));
    b.add(m.black, sphere(0, -0.5, 0, bottom * 1.05, 0.157, bottom * 1.05));
    if (name === 'thigh') {
      const armor = bottom * 1.08;
      b.add(m.trim, sphere(0, -0.46, -0.038, armor, 0.212, 0.057));
      b.add(m.black, place(cyl(top * 0.97, top * 0.96, 0.09), 0, 0.04));
    }
    if (stripe) {
      b.add(m.ivory, place(cyl(top * 1.025, top * 1.025, 0.056), 0, 0.201));
      b.add(m.red, place(cyl(top * 1.022, top * 1.022, 0.087), 0, 0.115));
    }
    b.build(node, name);
    return (a, end, visible) => {
      node.visible = visible;
      if (!visible) return;
      node.position.lerpVectors(a, end, 0.5);
      node.scale.y = delta.subVectors(a, end).length();
      node.quaternion.setFromUnitVectors(up, delta.normalize());
    };
  }
  const limbs = sides.map(s => {
    const sleeve = limb('sleeve', 0.084, 0.063, m.fabric, true);
    const cuff = limb('cuff', 0.068, 0.048, m.black);
    const thigh = limb('thigh', 0.105, 0.079, m.seat);
    const shin = limb('shin', 0.079, 0.06, m.black);
    const boot = group(rider, 'boot');
    b.add(m.black, place(rbox(0.122, 0.103, 0.244, 0.045), 0, -0.027, -0.052));
    b.add(m.trim, place(rbox(0.126, 0.03, 0.255, 0.014), 0, -0.074, -0.052));
    b.add(m.trim, place(cyl(0.073, 0.063, 0.124), 0, 0.032));
    for (const y of [0.018, 0.068]) {
      b.add(m.black, place(cyl(0.076, 0.076, 0.022), 0, y));
      b.add(m.alloy, place(rbox(0.009, 0.015, 0.04), s * 0.076, y, 0.008));
    }
    b.build(boot, 'boot');
    const glove = group(bars, 'glove', s * 0.322, 0.081, 0.069);
    b.add(m.black, place(rbox(0.11, 0.092, 0.129, 0.04), 0, 0.004, 0.013));
    b.add(m.trim, place(rbox(0.092, 0.028, 0.052), 0, 0.044, 0.012));
    b.build(glove, 'leather');
    const hand = new THREE.Vector3(), elbow = hand.clone(), shoulder = hand.clone();
    const hip = new THREE.Vector3(s * 0.119, 0.877, 0.213), knee = hip.clone();
    return (down, cockpit) => {
      shoulder.set(s * 0.19, 0.376, 0).applyQuaternion(torso.quaternion).add(torso.position);
      hand.copy(glove.position).applyQuaternion(bars.quaternion).add(bars.position);
      elbow.lerpVectors(shoulder, hand, 0.5);
      elbow.x += s * 0.075;
      elbow.y -= 0.102;
      elbow.z += 0.038;
      sleeve(shoulder, elbow, !cockpit);
      cuff(elbow, hand, true);
      const f = s < 0 ? down : 0;
      knee.set(s * (0.191 + f * 0.087), 0.712 - f * 0.218, -0.103 + f * 0.155);
      boot.position.set(s * (0.189 + f * 0.16), 0.428 - f * 0.338, -0.049 + f * 0.211);
      boot.rotation.y = -s * (0.076 + f * 0.22);
      thigh(hip, knee, !cockpit);
      shin(knee, boot.position, !cockpit);
    };
  });
  return ({ speed, steer, lean }, cockpit) => {
    rider.visible = !cockpit;
    const down = 1 - THREE.MathUtils.smoothstep(speed, 0.35, 2.3);
    torso.rotation.set(-0.227 - Math.min(0.142, Math.abs(speed) * 0.005), 0, lean.roll * 0.08);
    helmet.rotation.set(-torso.rotation.x - 0.06, -steer * 0.23, -lean.roll * 0.34);
    for (const move of limbs) move(down, cockpit);
  };
}

export function createVehicle(environment) {
  const root = new THREE.Group();
  root.name = 'Zontes 368G';
  const body = group(root, 'body');
  root.userData.body = body;
  const m = materials();
  // 漆面与镜片单独调反射强度，保持地形照明不变。
  for (const mat of [m.paint, m.lens, m.steel, m.alloy]) mat.envMap = environment;
  const fork = group(root, 'steering', 0, FRONT_RADIUS, -axle);
  const front = makeWheel(fork, true, m);
  const rear = makeWheel(root, false, m);
  rear.position.set(0, REAR_RADIUS, axle);
  buildChassis(body, fork, m);
  buildFairing(body, m);
  const bars = group(body, 'bars', 0, 1.055, -0.389);
  const display = buildDisplay(body, m);
  const rider = buildRider(body, bars, m);
  const eye = new THREE.Vector3(0, 1.526, 0.137);
  let cockpitState = false;

  function update(drive, cockpit) {
    front.rotation.x = -drive.frontSpin;
    rear.rotation.x = -drive.wheelSpin;
    bars.rotation.y = fork.rotation.y = -drive.wheelAngle;
    m.tail.emissiveIntensity = drive.brake ? 3.2 : 0.46;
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

  const liveMirrors = buildBars(bars, m, mirrorMat);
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

  return { root, eye, update, renderMirrors, invalidateMirrors, prewarmMirrors };
}
