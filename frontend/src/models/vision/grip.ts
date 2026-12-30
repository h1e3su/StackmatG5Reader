/** Đổi tên bước theo hướng người dùng đang cầm khối. Bộ bám chỉ biết trục của khối, không biết đâu là "trước mặt". */
import type { Move } from "../cube/algorithm";
import type { Vec } from "../cube/cube";
import { angleBetween, apply, IDENTITY, multiply, rotation, SQUARE_TURNS, transpose, type Mat3 } from "./pose";

/** Hướng cầm: một trong 24 cách đặt khối, đưa trục khối sang trục nhìn từ phía người dùng. */
export type Grip = Mat3;

/** Webcam đối diện người dùng thì thấy mặt sau của khối. */
const TURN_AROUND: Mat3 = [-1, 0, 0, 0, 1, 0, 0, 0, -1];
export const fromUserSide = (r: Mat3, facingUser: boolean): Mat3 => (facingUser ? multiply(TURN_AROUND, r) : r);

/** Phải gần hơn hẳn chừng này (radian) mới đổi hướng cầm, để khối nghiêng gần 45° không nhảy qua nhảy lại. */
const STICKY = 0.2;
export function nearestGrip(r: Mat3, current: Grip | null): Grip {
  let best = SQUARE_TURNS[0], least = Infinity;
  for (const g of SQUARE_TURNS) {
    const angle = angleBetween(r, g);
    if (angle < least) { best = g; least = angle; }
  }
  return current && angleBetween(r, current) < least + STICKY ? current : best;
}

const FACES = "URFDLB";
const AXES: readonly Vec[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const faceAlong = (v: Vec): number => AXES.findIndex((a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2] > 0.5);
/** Mặt nào của khối (0–5, thứ tự U R F D L B) đang ở phía đó của người dùng. */
export const faceToward = (grip: Grip, side: "U" | "F"): number => faceAlong(apply(transpose(grip), AXES[FACES.indexOf(side)]));

/** Lớp giữa đi theo chiều của mặt nào. */
const SLICES: Readonly<Record<string, string>> = { M: "L", E: "D", S: "F" };
export function renameMove({ base, n }: Move, grip: Grip): Move {
  const along = SLICES[base], face = along ?? base.toUpperCase();
  const to = FACES[faceAlong(apply(grip, AXES[FACES.indexOf(face)]))];
  if (!along) return { base: base === face ? to : to.toLowerCase(), n };
  const same = Object.keys(SLICES).find((s) => SLICES[s] === to);
  if (same) return { base: same, n };
  const opposite = FACES[(FACES.indexOf(to) + 3) % 6];
  return { base: Object.keys(SLICES).find((s) => SLICES[s] === opposite)!, n: (4 - n) % 4 };
}

/** Cách viết ngắn nhất của mỗi lần xoay cả khối. */
const REGRIPS: ReadonlyMap<string, readonly Move[]> = (() => {
  const singles = [..."yxz"].flatMap((base) => [1, 3, 2].map((n) => {
    const angle = (-Math.PI / 2) * n;
    return { move: { base, n }, r: rotation(base === "x" ? angle : 0, base === "y" ? angle : 0, base === "z" ? angle : 0) };
  }));
  const key = (r: Mat3): string => r.map((v) => Math.round(v) + 0).join();
  const out = new Map<string, readonly Move[]>([[key(IDENTITY), []]]);
  for (const a of singles) out.set(key(a.r), [a.move]);
  for (const a of singles) for (const b of singles) {
    const k = key(multiply(b.r, a.r));
    if (!out.has(k)) out.set(k, [a.move, b.move]);
  }
  return out;
})();
export const regrip = (from: Grip, to: Grip): readonly Move[] =>
  REGRIPS.get(multiply(to, transpose(from)).map((v) => Math.round(v) + 0).join()) ?? [];

const isRegrip = (m: Move): boolean => "xyz".includes(m.base);
/** Thêm một bước vào danh sách: U rồi U thành U2, U rồi U' thì triệt tiêu. */
export function appendMove(list: readonly Move[], move: Move): Move[] {
  const last = list.at(-1);
  if (!last || last.base !== move.base || isRegrip(move)) return [...list, move];
  const n = (last.n + move.n) % 4;
  return n ? [...list.slice(0, -1), { ...last, n }] : list.slice(0, -1);
}
