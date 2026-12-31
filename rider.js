import * as THREE from 'three';
import { Batch, canvasTexture, cyl, disc, group, lettering, makeCanvas, place, rbox, rod, shell, sides, sphere, strip } from './bike-parts.js';

// Z-8 全盔涂装。球面贴图在面罩前方接缝，蚂蚁沿盔顶向后脑展开。
function helmetPaint() {
  const [canvas, c] = makeCanvas(1024, 512);
  c.fillStyle = '#ee1b12';
  c.fillRect(0, 0, 1024, 512);
  c.translate(512, 0);
  const ink = '#100f16';
  for (const s of sides) {
    c.save();
    c.scale(s, 1);
    for (const [offset, color] of [[0, 'white'], [9, ink], [45, '#bb1012']]) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(70, 340 + offset);
      c.lineTo(370, 174 + offset);
      c.lineTo(218, 329 + offset);
      c.lineTo(512, 262 + offset);
      c.lineTo(512, 512);
      c.lineTo(0, 512);
      c.fill();
    }
    c.fillStyle = 'white';
    c.strokeStyle = ink;
    c.lineWidth = 14;
    c.font = 'italic 900 86px Arial';
    c.textAlign = 'center';
    c.translate(208, 286);
    c.rotate(-0.36);
    c.scale(s, 1);
    c.strokeText('93', 0, 0);
    c.fillText('93', 0, 0);
    c.restore();
  }
  c.strokeStyle = ink;
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = 15;
  for (const s of sides) {
    c.save();
    c.scale(s, 1);
    for (const [y, x1, y1, x2, y2] of [[162, 79, 126, 113, 68], [182, 99, 177, 139, 149],
      [203, 75, 222, 97, 273], [88, 57, 59, 66, 31]]) {
      c.beginPath();
      c.moveTo(7, y);
      c.lineTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    }
    c.restore();
  }
  for (const [y, w, h] of [[110, 56, 46], [179, 31, 37], [254, 46, 54]]) {
    c.fillStyle = ink;
    c.beginPath();
    c.ellipse(0, y, w, h, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = 'white';
  c.fillRect(-68, 319, 136, 40);
  c.font = 'italic 900 34px Arial';
  c.textAlign = 'center';
  c.fillStyle = ink;
  c.fillText('SHOEI', 0, 352, 126);
  return new THREE.MeshStandardMaterial({ name: 'Z8 Red Ant', map: canvasTexture(canvas), roughness: 0.29 });
}

function buildHelmet(torso, m) {
  const helmet = group(torso, 'helmet', 0, 0.61, -0.017);
  const b = new Batch();
  const dome = new THREE.SphereGeometry(1, 56, 32).rotateY(-Math.PI / 2).scale(0.142, 0.155, 0.164);
  b.add(helmetPaint(), dome);
  b.add(m.black, sphere(0, -0.102, -0.024, 0.119, 0.047, 0.136));
  b.add(m.red, shell([[-0.197, -0.108, -0.041, 0.068], [-0.139, -0.134, -0.024, 0.111],
    [-0.055, -0.127, -0.018, 0.134], [0.035, -0.11, -0.022, 0.128]]));
  b.add(m.lens, sphere(0, 0.009, -0.071, 0.146, 0.082, 0.127));
  b.add(m.black, place(rbox(0.077, 0.023, 0.014), 0, -0.078, -0.195, -0.17));
  lettering(helmet, 'SHOEI', 0.113, 0.034, 0, 0.106, -0.13, Math.PI, -0.63);
  for (const s of sides) {
    b.add(m.trim, disc(0.031, 0.011, s * 0.141).translate(0, 0.006, -0.039));
    b.add(m.black, disc(0.02, 0.014, s * 0.142).translate(0, 0.006, -0.039));
    b.add(m.black, place(rbox(0.03, 0.013, 0.057), s * 0.046, 0.138, -0.053, -0.39));
    b.add(m.black, place(rbox(0.039, 0.012, 0.026), s * 0.069, 0.042, 0.137, 0.36, s * 0.45));
  }
  b.build(helmet, 'fullFace');
  return helmet;
}

// 肘、膝连接两段带护具的衣袖和裤腿，手套随车把，低速时左脚落地。
export function buildRider(body, bars, m, bike) {
  const street = bike.style === 'street';
  const compact = bike.style === 'compact';
  const sport = bike.style === 'sport';
  const rider = group(body, 'rider');
  const b = new Batch();
  const torso = group(rider, 'jacket', 0, 0.892, 0.241);
  if (street) torso.position.set(0, 0.906, 0.186);
  if (compact) torso.position.set(0, 0.861, 0.186);
  if (sport) torso.position.set(0, 0.855, 0.128);
  const jacket = shell([[-0.075, -0.11, 0.136, 0.159], [0.003, -0.134, 0.147, 0.18],
    [0.141, -0.109, 0.132, 0.147], [0.296, -0.132, 0.14, 0.178],
    [0.397, -0.124, 0.119, 0.21], [0.451, -0.089, 0.085, 0.176], [0.465, -0.076, 0.069, 0.098]]);
  b.add(m.fabric, jacket.rotateX(-Math.PI / 2));
  b.add(m.black, place(rbox(0.336, 0.053, 0.261, 0.025), 0, 0.062, -0.013));
  b.add(m.black, place(cyl(0.078, 0.109, 0.169), 0, 0.472, 0));
  // A 星黑白红拼接护具与背部字标
  b.add(m.black, place(rbox(0.252, 0.29, 0.058, 0.029), 0, 0.26, 0.116));
  for (const s of sides) {
    b.add(m.ivory, strip([[0.156, 0.41, 0.098], [0.206, 0.38, 0.061],
      [0.094, 0.333, 0.15], [0.156, 0.298, 0.126], [0.124, 0.214, 0.123]], s));
    b.add(m.red, strip([[0.198, 0.357, 0.072], [0.179, 0.301, 0.111],
      [0.13, 0.214, 0.13], [0.158, 0.139, 0.094], [0.084, 0.082, 0.129]], s));
    b.add(m.ivory, rod([s * 0.075, 0.124, 0.141], [s * 0.141, 0.187, 0.123], 0.008));
    b.add(m.red, rod([s * 0.085, 0.098, 0.134], [s * 0.148, 0.153, 0.114], 0.007));
  }
  for (let i = 0; i < 4; i++) b.add(m.seat, place(rbox(0.15 + i * 0.008, 0.014, 0.011), 0, 0.123 + i * 0.019, 0.144));
  const star = new THREE.Shape();
  star.moveTo(-0.114, 0.014);
  for (const [x, y] of [[-0.017, 0.019], [0.033, 0.059], [0.024, 0.021], [0.11, 0.027],
    [0.04, -0.004], [0.078, -0.047], [0.001, -0.02], [-0.078, -0.049], [-0.046, -0.011]]) star.lineTo(x, y);
  b.add(m.ivory, new THREE.ShapeGeometry(star).translate(0, 0.327, 0.15));
  b.add(m.black, new THREE.ShapeGeometry(star).scale(0.68, 0.6, 1).translate(0, 0.327, 0.151));
  lettering(torso, 'alpinestars', 0.223, 0.054, 0, 0.242, 0.15);
  b.add(m.ivory, new THREE.ShapeGeometry(star).scale(0.75, 0.75, 1).rotateY(Math.PI).translate(0, 0.35, -0.141));
  lettering(torso, 'alpinestars', 0.19, 0.044, 0, 0.289, -0.144, Math.PI);
  b.build(torso, 'alpinestars');
  const helmet = buildHelmet(torso, m);

  const up = new THREE.Vector3(0, 1, 0), delta = new THREE.Vector3();
  function limb(name, top, bottom, material, stripe) {
    const node = group(name === 'cuff' ? body : rider, name);
    b.add(material, cyl(top, bottom, 1, 12));
    b.add(material, sphere(0, 0.5, 0, top, 0.145, top));
    b.add(m.black, sphere(0, -0.5, 0, bottom * 1.05, 0.157, bottom * 1.05));
    if (name === 'thigh') {
      const armor = bottom * 1.08;
      b.add(m.trim, sphere(0, -0.46, -0.038, armor, 0.212, 0.057));
      b.add(m.black, place(cyl(top * 0.97, top * 0.96, 0.09), 0, 0.04));
    }
    if (name === 'cuff') {
      b.add(m.red, place(cyl(0.056, 0.054, 0.093), 0, -0.307));
      b.add(m.ivory, place(cyl(0.064, 0.062, 0.052), 0, -0.021));
    }
    if (stripe) {
      b.add(m.ivory, place(cyl(top * 1.018, top * 0.974, 0.225), 0, 0.299));
      b.add(m.red, place(cyl(top * 1.022, top * 1.022, 0.115), 0, 0.118));
    }
    b.build(node, name);
    return (a, end, visible, parent = body) => {
      // 第一视角仍显示前臂，游泳时跟随躯干。
      if (name === 'cuff' && node.parent !== parent) parent.add(node);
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
    const grip = glove.position.clone();
    const hand = new THREE.Vector3(), elbow = hand.clone(), shoulder = hand.clone();
    const hip = new THREE.Vector3(s * 0.119, torso.position.y - 0.015, torso.position.z - 0.028), knee = hip.clone();
    const pelvis = hip.clone();
    return (down, cockpit, swim) => {
      shoulder.set(s * 0.19, 0.376, 0).applyQuaternion(torso.quaternion).add(torso.position);
      if (swim) {
        // 蛙泳：伸臂、外划、收肘，双腿稍后收蹬。手套随手腕离开车把。
        if (glove.parent !== rider) rider.add(glove);
        const a = swim.stroke;
        const reach = (1 + Math.cos(a)) / 2;
        const sweep = Math.sin(a);
        elbow.set(s * (0.35 + 0.108 * sweep), -0.019 + 0.064 * sweep, -0.406 - 0.221 * reach);
        hand.set(s * (0.129 + 0.41 * Math.max(0, sweep)), -0.068 - 0.05 * Math.cos(a), -0.468 - 0.426 * reach);
        sleeve(shoulder, elbow, true);
        cuff(elbow, hand, true, rider);
        glove.position.copy(hand);
        glove.rotation.set(0.24, -s * sweep, 0);
        const kick = (1 - Math.cos(a - 0.98)) * 0.5;
        pelvis.set(s * 0.107, 0, 0);
        knee.set(s * (0.114 + 0.127 * kick), -0.067 - 0.148 * kick, 0.398 - 0.122 * kick);
        boot.position.set(s * (0.104 + 0.188 * kick), -0.106 + 0.18 * kick, 0.771 - 0.281 * kick);
        boot.rotation.set(-1.27, s * kick * 0.45, 0);
        thigh(pelvis, knee, true);
        shin(knee, boot.position, true);
        return;
      }
      if (glove.parent !== bars) {
        bars.add(glove);
        glove.position.copy(grip);
        glove.rotation.set(0, 0, 0);
        boot.rotation.set(0, 0, 0);
      }
      hand.copy(glove.position).applyQuaternion(bars.quaternion).add(bars.position);
      elbow.lerpVectors(shoulder, hand, 0.5);
      elbow.x += s * 0.075;
      elbow.y -= 0.102;
      elbow.z += 0.038;
      sleeve(shoulder, elbow, !cockpit);
      cuff(elbow, hand, true);
      const f = s < 0 ? down : 0;
      if (street) {
        knee.set(s * (0.204 + 0.063 * f), 0.614 - f * 0.115, -0.071 + f * 0.132);
        boot.position.set(s * (0.194 + f * 0.13), 0.414 - f * 0.324, 0.216 - f * 0.054);
      } else if (sport) {
        knee.set(s * (0.198 + 0.07 * f), 0.632 - f * 0.13, -0.038 + f * 0.145);
        boot.position.set(s * (0.192 + f * 0.132), 0.43 - f * 0.335, 0.262 - f * 0.07);
      } else if (compact) {
        knee.set(s * (0.174 + 0.096 * f), 0.665 - f * 0.187, -0.133 + f * 0.163);
        boot.position.set(s * (0.157 + 0.16 * f), 0.376 - f * 0.286, -0.059 + f * 0.197);
      } else {
        knee.set(s * (0.191 + f * 0.087), 0.712 - f * 0.218, -0.103 + f * 0.155);
        boot.position.set(s * (0.189 + f * 0.16), 0.428 - f * 0.338, -0.049 + f * 0.211);
      }
      boot.rotation.y = -s * (0.076 + f * 0.22);
      thigh(hip, knee, !cockpit);
      shin(knee, boot.position, !cockpit);
    };
  });
  const posture = street ? -0.36 : sport ? -0.74 : compact ? -0.16 : -0.227;
  const seat = torso.position.clone();
  const yaw = new THREE.Quaternion();
  return ({ speed, steer, lean, water }, cockpit) => {
    const swim = water.swimmer;
    rider.visible = !!swim || !cockpit;
    if (swim) {
      // 保留所属车型的节点层级，抵消浮车的平移、倾斜和转向。
      rider.position.set(swim.x, -0.141 + 0.031 * Math.sin(swim.stroke), swim.z);
      body.worldToLocal(rider.position);
      body.getWorldQuaternion(rider.quaternion).invert().multiply(yaw.setFromAxisAngle(up, -swim.yaw));
      torso.position.set(0, 0, 0);
      torso.rotation.set(-1.16 + 0.07 * Math.sin(swim.stroke), 0, 0);
      helmet.rotation.set(1.04, 0, 0);
      for (const move of limbs) move(0, false, swim);
      return;
    }
    rider.position.set(0, 0, 0);
    rider.quaternion.identity();
    torso.position.copy(seat);
    const down = 1 - THREE.MathUtils.smoothstep(speed, 0.35, 2.3);
    torso.rotation.set(posture - Math.min(0.142, Math.abs(speed) * 0.005), 0, lean.roll * 0.08);
    helmet.rotation.set(-torso.rotation.x - 0.06, -steer * 0.23, -lean.roll * 0.34);
    for (const move of limbs) move(down, cockpit);
  };
}
