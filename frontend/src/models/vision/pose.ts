/**
 * Hướng và vị trí của khối trong ảnh.
 * Trục khối: x phải (R), y lên (U), z về phía camera (F). Trục camera cùng chiều khi mặt F nhìn thẳng vào camera.
 */
import type { Vec } from "../cube/cube";

/** Ma trận xoay 3x3 theo hàng, đưa toạ độ khối sang toạ độ camera. */
export type Mat3 = readonly number[];
export interface Pose {
  r: Mat3;
  /** Tâm khối trong ảnh, tính bằng điểm ảnh. */
  x: number;
  y: number;
  /** Số điểm ảnh của một ô ở khoảng cách của tâm khối. */
  cell: number;
}
/** Tiêu cự webcam thường gặp, tính theo chiều cao ảnh. Sai vài chục phần trăm vẫn bám được. */
export const FOCAL = 1.33;

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const multiply = (a: Mat3, b: Mat3): Mat3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8]];
export const transpose = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const apply = (m: Mat3, v: Vec): Vec =>
  [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

/**
 * Nắn lại cho đúng là một phép xoay. Nhân hàng nghìn phép xoay với nhau thì sai số làm tròn dồn lên và khối dần bị méo.
 * Một bước Newton là đủ vì mỗi lần chỉ lệch rất ít.
 */
export function straightened(m: Mat3): Mat3 {
  const square = multiply(transpose(m), m);
  return multiply(m, square.map((v, i) => (i % 4 ? 0 : 1.5) - v / 2));
}

/** Xoay quanh một vectơ, độ dài là góc (radian), theo quy tắc bàn tay phải. */
export function rotation(x: number, y: number, z: number): Mat3 {
  const angle = Math.hypot(x, y, z);
  if (angle < 1e-9) return IDENTITY;
  const [a, b, c] = [x / angle, y / angle, z / angle], s = Math.sin(angle), k = 1 - Math.cos(angle), t = 1 - k;
  return [t + a * a * k, a * b * k - c * s, a * c * k + b * s, b * a * k + c * s, t + b * b * k, b * c * k - a * s, c * a * k - b * s, c * b * k + a * s, t + c * c * k];
}
/** Từ quaternion đơn vị; chọn quaternion ngẫu nhiên đều thì được hướng ngẫu nhiên đều. */
export const fromQuaternion = (x: number, y: number, z: number, w: number): Mat3 => [
  1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
  2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
  2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
/** Góc (radian) giữa hai hướng. */
export const angleBetween = (a: Mat3, b: Mat3): number => {
  let trace = 0;
  for (let i = 0; i < 9; i++) trace += a[i] * b[i];
  return Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2)));
};

/** Đi một phần đường từ hướng a sang hướng b; t từ 0 đến 1. */
export function blend(a: Mat3, b: Mat3, t: number): Mat3 {
  const d = multiply(b, transpose(a)), angle = angleBetween(a, b);
  if (angle < 1e-3 || angle > 3) return b; // gần 180° thì trục xoay không còn rõ
  const k = (angle * t) / (2 * Math.sin(angle));
  return multiply(rotation((d[7] - d[5]) * k, (d[2] - d[6]) * k, (d[3] - d[1]) * k), a);
}

/** Số mặt mà webcam thấy đủ rõ. Khối ở gần nên mặt bên phải nghiêng nhiều hơn ta tưởng mới lộ ra. */
export function facesSeen({ r, x, y, cell }: Pose, width: number, height: number): number {
  const f = FOCAL * height, eye = [-(x - width / 2) / cell, (y - height / 2) / cell, f / cell];
  let seen = 0;
  for (let k = 0; k < 3; k++) for (const sign of [-1, 1]) {
    const n = [r[k] * sign, r[3 + k] * sign, r[6 + k] * sign], to = eye.map((e, i) => e - 1.5 * n[i]);
    if ((n[0] * to[0] + n[1] * to[1] + n[2] * to[2]) / Math.hypot(...to) > 0.24) seen++;
  }
  return seen;
}

const RIGHT = Math.PI / 2;
/** 24 cách đặt khối vuông góc với trục nhìn. */
export const SQUARE_TURNS: readonly Mat3[] = (() => {
  const clean = (m: Mat3): Mat3 => m.map((v) => Math.round(v) + 0);
  const tops = [IDENTITY, rotation(RIGHT, 0, 0), rotation(2 * RIGHT, 0, 0), rotation(-RIGHT, 0, 0), rotation(0, 0, RIGHT), rotation(0, 0, -RIGHT)];
  return tops.flatMap((t) => [0, 1, 2, 3].map((n) => clean(multiply(t, rotation(0, n * RIGHT, 0)))));
})();
/** Hướng cần đưa về camera khi quét, theo thứ tự U R F D L B, đúng chiều của bản trải phẳng. */
export const SHOW_FACE: readonly Mat3[] = [rotation(RIGHT, 0, 0), rotation(0, -RIGHT, 0), IDENTITY, rotation(-RIGHT, 0, 0), rotation(0, RIGHT, 0), rotation(0, 2 * RIGHT, 0)];
