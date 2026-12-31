// 单位为米。轮胎外半径 = 轮辋半径 + 胎宽 × 扁平比。
// 加速、转速和换挡点按游戏路线调校。
export const bikes = [
  {
    id: '368g', name: '升仕 368G', brand: 'ZONTES', model: '368G', color: '钢琴黑', swatch: '#191d24',
    wheelbase: 1.56, halfLength: 2.23 / 2, halfWidth: 0.925 / 2,
    frontRadius: 17 * 0.0127 + 0.110 * 0.70, rearRadius: 14 * 0.0127 + 0.150 * 0.70,
    acceleration: 6.2, idle: 1500, cylinders: 1,
  },
  {
    id: 'gsx8s', name: '铃木 GSX-8S', brand: 'SUZUKI', model: 'GSX-8S', color: '珍珠宇宙蓝', swatch: '#159eff',
    wheelbase: 1.465, halfLength: 2.115 / 2, halfWidth: 0.775 / 2,
    frontRadius: 17 * 0.0127 + 0.120 * 0.70, rearRadius: 17 * 0.0127 + 0.180 * 0.55,
    acceleration: 8.1, idle: 1300, cylinders: 2, shiftKmh: [27, 46, 65, 84, 101],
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
