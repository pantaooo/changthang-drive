// 单位为米。轮胎外半径 = 轮辋半径 + 胎宽 × 扁平比。
function wheel(widthMm, aspect, inches) {
  const width = widthMm / 1000;
  const rim = inches * 0.0127;
  return { width, rim, radius: rim + width * aspect / 100 };
}

// 加速、转速和换挡点按游戏路线调校。
export const bikes = [
  {
    id: '368g', style: 'scooter', name: '升仕 368G', brand: 'ZONTES', model: '368G', color: '钢琴黑', swatch: '#191d24',
    wheelbase: 1.56, halfLength: 2.23 / 2, halfWidth: 0.925 / 2,
    front: wheel(110, 70, 17), rear: wheel(150, 70, 14),
    acceleration: 6.2, idle: 1500, cylinders: 1,
  },
  {
    id: 'gsx8s', style: 'street', name: '铃木 GSX-8S', brand: 'SUZUKI', model: 'GSX-8S', color: '珍珠宇宙蓝', swatch: '#159eff',
    wheelbase: 1.465, halfLength: 2.115 / 2, halfWidth: 0.775 / 2,
    front: wheel(120, 70, 17), rear: wheel(180, 55, 17),
    acceleration: 8.1, idle: 1300, cylinders: 2, shiftKmh: [27, 46, 65, 84, 101],
  },
  {
    id: '175v', style: 'compact', name: '升仕 175V', brand: 'ZONTES', model: '175V', color: '星空灰', swatch: '#979fa8',
    wheelbase: 1.375, halfLength: 1.985 / 2, halfWidth: 0.75 / 2,
    front: wheel(110, 70, 14), rear: wheel(130, 70, 13),
    acceleration: 4.8, idle: 1700, cylinders: 1,
  },
  {
    id: '450sr', style: 'sport', name: '春风 450SR', brand: 'CFMOTO', model: '450SR', color: '红白', swatch: '#d9241c',
    wheelbase: 1.365, halfLength: 1.99 / 2, halfWidth: 0.715 / 2,
    front: wheel(110, 70, 17), rear: wheel(150, 60, 17),
    acceleration: 7.2, idle: 1400, cylinders: 2, shiftKmh: [24, 40, 57, 75, 94],
  },
];

export function gearFor(bike, speed) {
  if (speed < -0.3) return 'R';
  if (speed < 0.3) return 'N';
  if (!bike.shiftKmh) return 'D';
  const index = bike.shiftKmh.findIndex(limit => speed * 3.6 < limit);
  return index < 0 ? bike.shiftKmh.length + 1 : index + 1;
}

export function engineRpm(bike, speed, load) {
  if (bike.shiftKmh) {
    const gear = gearFor(bike, speed);
    if (typeof gear !== 'number') return bike.idle;
    const limit = bike.shiftKmh[gear - 1] ?? 128;
    return Math.max(bike.idle, speed * 3.6 / limit * 7400 + 450 * load);
  }
  // CVT 起步后保持动力区转速，收油时回落。
  const t = Math.max(0, Math.min(1, (speed - 8) / 23.2));
  return bike.idle + Math.max(0, speed * 145, load * (3800 + 2100 * t * t * (3 - 2 * t)));
}
