// 升仕 368G 高版，单位为米。轮胎外半径 = 轮辋半径 + 胎宽 × 扁平比。
export const WHEELBASE = 1.56;
export const FRONT_RADIUS = 17 * 0.0127 + 0.110 * 0.70;
export const REAR_RADIUS = 14 * 0.0127 + 0.150 * 0.70;
export const HALF_LENGTH = 2.23 / 2;
export const HALF_WIDTH = 0.925 / 2;

export function gearFor(speed) {
  return speed < -0.3 ? 'R' : speed < 0.3 ? 'N' : 'D';
}
