import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { roadX } from './route.js';

// 湖面 y = 0。只开放近岸水域，山侧的低洼处不计入湖区。
export const LAKE_LIMIT = 200;
export const depthAt = (x, z) => x > roadX(-z) + 9 ? Math.max(0, -heightAt(x, z)) : 0;

// 从湖面沿 -X 找到该里程的干岸，给前后轮和路肩障碍物留出余量。
export function shoreX(s, obstacles) {
  const center = roadX(s);
  for (let x = center + LAKE_LIMIT; x > center + 4; x -= 0.5) {
    if (heightAt(x, -s) < 0.4 || heightAt(x + 1.4, -s) < 0.1) continue;
    if (obstacles.every(o => Math.hypot(x - o.x, -s - o.z) > o.r + 1.6)) return x;
  }
  return center;
}

// 骑手留在入水处，车借惯性向湖中滑出几米。朝向浮车，按前进即可追上。
export function fallIn(x, z, heading, speed, minZ, maxZ) {
  const dx = Math.max(0.6, Math.sin(heading) * Math.sign(speed));
  const dz = THREE.MathUtils.clamp(-Math.cos(heading) * Math.sign(speed), (minZ - z) / 5, (maxZ - z) / 5);
  const yaw = Math.atan2(dx, -dz);
  return {
    x, z, yaw, speed: 0, age: 0, stroke: 0, distance: 0, bearing: 0,
    driftX: Math.sin(yaw), driftZ: -Math.cos(yaw),
  };
}

export function swim(w, dt, gas, back, turn, minZ, maxZ) {
  w.age += dt;
  // 落水动画期间不把入水时的油门直接当作游泳输入。
  if (w.age < 1.15) return;
  w.yaw += turn * dt * 2.25;
  w.speed = THREE.MathUtils.damp(w.speed, gas * 1.85 - back * 1.15, 6, dt);
  w.stroke += dt * (2.3 + 1.95 * Math.abs(w.speed));
  const step = dt * w.speed * (1 + 0.18 * Math.sin(w.stroke));
  const z = THREE.MathUtils.clamp(w.z - step * Math.cos(w.yaw), minZ, maxZ);
  const x = Math.min(roadX(-z) + LAKE_LIMIT, w.x + step * Math.sin(w.yaw));
  // 保留足够的水深，避免游上沙滩或穿过湖床。
  if (depthAt(x, z) > 0.42) {
    w.x = x;
    w.z = z;
  }
}

// 两组独立波纹会停留在产生它们的位置。共用几何体，骑行时留下尾迹。
export function createWake(scene) {
  const group = new THREE.Group();
  group.name = 'lakeWake';
  scene.add(group);
  const ring = new THREE.RingGeometry(0.91, 1, 64, 2).rotateX(-Math.PI / 2);
  // 用顶点透明度把波峰分成断续的亮边，避免静止时形成整齐的同心圆。
  const colors = [];
  const pos = ring.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const r = 1 + 0.036 * Math.cos(a * 5) + 0.021 * Math.sin(a * 11);
    pos.setXYZ(i, x * r, 0, z * r);
    const crest = 0.55 + 0.28 * Math.sin(a * 7) + 0.17 * Math.cos(a * 13);
    colors.push(1, 1, 1, Math.floor(i / 65) === 1 ? crest : 0);
  }
  ring.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  const waves = Array.from({ length: 24 }, () => {
    const mesh = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({
      color: 0xd0ffff, vertexColors: true, transparent: true, depthWrite: false,
    }));
    mesh.renderOrder = 3;
    group.add(mesh);
    return mesh;
  });
  const spray = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 5, 4),
    new THREE.MeshBasicMaterial({ color: 0xdafaff, transparent: true, opacity: 0.76, depthWrite: false }), 64);
  spray.renderOrder = 4;
  spray.frustumCulled = false;
  group.add(spray);
  const drop = new THREE.Object3D();
  let last = -1;
  function clear() {
    group.visible = false;
    last = -1;
    for (const wave of waves) wave.visible = false;
  }
  clear();
  function update(time, car, water, speed) {
    if (!water.depth) {
      if (group.visible) clear();
      return;
    }
    group.visible = true;
    const w = water.swimmer;
    const tick = Math.floor(time * 8);
    if (tick !== last) {
      last = tick;
      for (const [i, source] of [car.position, w].entries()) {
        if (!source || (i === 1 && tick % 2) || (i === 0 && Math.abs(speed) < 0.2 && tick % 4)) continue;
        const wave = waves[i * 12 + (i ? tick / 2 : tick) % 12];
        wave.rotation.y = tick * 2.4;
        wave.position.set(source.x, 0.016, source.z);
        wave.userData.born = time;
        wave.visible = true;
      }
    }
    for (const wave of waves) {
      if (!wave.visible) continue;
      const t = (time - wave.userData.born) / 1.48;
      wave.visible = t < 1;
      wave.scale.setScalar(0.26 + t * 1.2);
      wave.material.opacity = 0.58 * Math.max(0, 1 - t) ** 2;
    }
    // 落水的抛物线水花，以及涉水时轮胎两侧的水雾。
    const burst = w && w.age < 0.96;
    const origin = w || car.position;
    const strength = Math.min(1, Math.abs(w ? w.speed * 3 : speed) / 7);
    spray.count = burst ? 64 : Math.round(36 * strength);
    for (let i = 0; i < spray.count; i++) {
      const phase = i * 2.4;
      const t = burst ? w.age : (time * 2.6 + i * 0.617) % 1;
      const r = burst ? t * (1.25 + 0.56 * Math.cos(i)) : 0.25 + t * 0.63;
      const y = burst ? t * (3.6 + Math.sin(i) - 4.9 * t) : t * (1 - t) * strength;
      drop.position.set(origin.x + r * Math.sin(phase), y, origin.z + r * Math.cos(phase));
      const size = y > 0 ? (burst ? 0.034 : 0.019) * (1 - t) : 0;
      drop.scale.set(size, size * 1.6, size);
      drop.updateMatrix();
      spray.setMatrixAt(i, drop.matrix);
    }
    spray.instanceMatrix.needsUpdate = true;
  }
  return { update, clear };
}
