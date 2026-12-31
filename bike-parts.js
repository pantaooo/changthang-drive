import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;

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

export { Batch, box, cyl, disc, ring, group, lettering, makeCanvas, canvasTexture, pipe, place, rbox, rod, shell, sides, sphere, strip };
