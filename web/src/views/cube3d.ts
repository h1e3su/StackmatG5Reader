/** Vẽ khối Rubik phối cảnh bằng canvas, kể cả khi một lớp đang xoay dở. */
import { FACELETS, type Vec } from "../models/cube/cube";
import { apply, FOCAL, multiply, rotation, type Mat3, type Pose } from "../models/vision/pose";
import type { Twist } from "../models/vision/poseFit";
import { BODY_COLOR, HIDDEN_COLOR } from "./cubeSvg";

const STICKER = 0.43;
type Point = readonly [x: number, y: number];
/** Bốn góc của ô vuông cạnh 2*half trên mặt của nhãn i. */
function corners(i: number, half: number): Vec[] {
  const { pos, normal } = FACELETS[i], [a, b] = [0, 1, 2].filter((k) => !normal[k]);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([da, db]) => {
    const p: [number, number, number] = [pos[0] + normal[0] * 0.5, pos[1] + normal[1] * 0.5, pos[2] + normal[2] * 0.5];
    p[a] += da * half;
    p[b] += db * half;
    return p;
  });
}
const OUTER = FACELETS.map((_, i) => corners(i, STICKER));

interface Cubie { pos: Vec; faces: { quad: Vec[]; normal: Vec; sticker: number }[] }
/** 27 khối nhỏ, mỗi khối đủ sáu mặt; mặt trong không có nhãn. */
const CUBIES: readonly Cubie[] = (() => {
  const line = [-1, 0, 1], out: Cubie[] = [];
  for (const x of line) for (const y of line) for (const z of line) {
    const pos: Vec = [x, y, z];
    const faces = [0, 1, 2].flatMap((axis) => [-1, 1].map((sign) => {
      const normal: [number, number, number] = [0, 0, 0];
      normal[axis] = sign;
      const [a, b] = [0, 1, 2].filter((k) => k !== axis);
      const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([da, db]): Vec => {
        const p: [number, number, number] = [x, y, z];
        p[axis] += sign * 0.5;
        p[a] += da * 0.5;
        p[b] += db * 0.5;
        return p;
      });
      const sticker = FACELETS.findIndex((f) => f.pos.every((v, k) => v === pos[k]) && f.normal.every((v, k) => v === normal[k]));
      return { quad, normal, sticker };
    }));
    out.push({ pos, faces });
  }
  return out;
})();

const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function turned(r: Mat3, twist: Twist | null): Mat3 {
  if (!twist) return r;
  const angle = (-Math.PI / 2) * twist.turns, [x, y, z] = twist.layer.axis;
  return multiply(r, rotation(x * angle, y * angle, z * angle));
}
const inLayer = (twist: Twist | null, pos: Vec): boolean =>
  twist !== null && FACELETS.some((f, i) => twist.layer.has[i] && f.pos.every((v, k) => v === pos[k]));
const trace = (g: CanvasRenderingContext2D, points: readonly Point[]): void => {
  g.beginPath();
  points.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
};

export interface CubeLook {
  r: Mat3;
  twist: Twist | null;
  /** Màu CSS của 54 ô; null là chưa biết. */
  colors: readonly (string | null)[];
}
/** Khoảng cách từ mắt tới tâm khối, tính bằng số ô. */
const EYE = 11;
export function drawCube(canvas: HTMLCanvasElement, { r, twist, colors }: CubeLook): void {
  const ratio = window.devicePixelRatio || 1, size = canvas.clientWidth;
  if (!size) return;
  const pixels = Math.round(size * ratio);
  if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
  const g = canvas.getContext("2d")!;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, size, size);
  g.lineJoin = "round";

  const scale = size * 1.98, moving = turned(r, twist);
  const flat = ([x, y, z]: Vec): Point => [size / 2 + (x * scale) / (EYE - z), size / 2 - (y * scale) / (EYE - z)];
  // Một lớp đang xoay thì vẽ theo từng lớp từ xa tới gần, trong mỗi lớp mới xếp theo khoảng cách.
  const axis: Vec = twist ? twist.layer.axis : [0, 0, 0], toEye = dot(apply(r, axis), [0, 0, EYE]);
  const depthOfLayer = (pos: Vec): number => {
    const k = dot(pos, axis);
    return Math.abs(toEye) < 0.5 ? -Math.abs(k) : k * Math.sign(toEye);
  };
  const order = CUBIES.map((c) => {
    const m = inLayer(twist, c.pos) ? moving : r, [x, y, z] = apply(m, c.pos);
    return { c, m, layer: twist ? depthOfLayer(c.pos) : 0, far: Math.hypot(x, y, EYE - z) };
  }).sort((a, b) => a.layer - b.layer || b.far - a.far);

  for (const { c, m } of order) for (const { quad, normal, sticker } of c.faces) {
    const n = apply(m, normal), at = quad.map((p) => apply(m, p)), [x, y, z] = at[0];
    if (n[0] * -x + n[1] * -y + n[2] * (EYE - z) <= 0) continue;
    trace(g, at.map(flat));
    g.fillStyle = g.strokeStyle = BODY_COLOR;
    g.lineWidth = 1;
    g.fill();
    g.stroke();
    if (sticker < 0) continue;
    trace(g, OUTER[sticker].map((p) => flat(apply(m, p))));
    g.fillStyle = g.strokeStyle = colors[sticker] ?? HIDDEN_COLOR;
    g.lineWidth = size * 0.012;
    g.fill();
    g.stroke();
  }
}

/** Viền các nhãn nhìn thấy, đặt đúng lên khối trong ảnh webcam. */
export function outlineCube(g: CanvasRenderingContext2D, pose: Pose, width: number, height: number): void {
  const f = FOCAL * height, m = pose.r;
  const cx = (pose.x - width / 2) / pose.cell, cy = -(pose.y - height / 2) / pose.cell;
  for (let i = 0; i < 54; i++) {
    const at = OUTER[i].map((p): Vec => { const [x, y, z] = apply(m, p); return [x + cx, y + cy, z - f / pose.cell]; });
    if (dot(apply(m, FACELETS[i].normal), at[0]) >= 0) continue;
    trace(g, at.map(([x, y, z]): Point => [width / 2 - (f * x) / z, height / 2 + (f * y) / z]));
    g.stroke();
  }
}
