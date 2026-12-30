/**
 * Mô phỏng khối 3x3 ở mức nhãn dán: xoay, nhận dạng hình F2L/OLL/PLL, kiểm tra công thức.
 * Trục: x sang phải, y lên trên, z về phía người xem. Thứ tự mặt: U R F D L B.
 */
import { invert, type Move } from "./algorithm";

export type FaceName = "U" | "R" | "F" | "D" | "L" | "B";
export type Vec = readonly [number, number, number];
export interface Facelet {
  face: FaceName;
  pos: Vec;
  normal: Vec;
}
/** state[vị trí] = nhãn dán (chỉ số lúc đã giải) đang nằm ở đó. */
export type CubeState = readonly number[];
export type CaseType = "F2L" | "OLL" | "PLL" | "VLS" | "OTHER";
export interface Classification {
  type: CaseType | "SOLVED";
  /** Hai công thức cùng loại và cùng khoá thì giải cùng một hình. */
  key: string;
  state: CubeState;
}
export interface CheckResult {
  ok: boolean;
  /** Bước cần làm trước nếu công thức được viết cho góc nhìn khác. */
  pre: Move[];
}

// ---------- Hình học ----------
export const FACELETS: Facelet[] = [];
const addFace = (face: FaceName, normal: Vec, place: (row: number, col: number) => Vec): void => {
  for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) FACELETS.push({ face, normal, pos: place(r, c) });
};
addFace("U", [0, 1, 0], (r, c) => [c, 1, r]);
addFace("R", [1, 0, 0], (r, c) => [1, -r, -c]);
addFace("F", [0, 0, 1], (r, c) => [c, -r, 1]);
addFace("D", [0, -1, 0], (r, c) => [c, -1, -r]);
addFace("L", [-1, 0, 0], (r, c) => [-1, -r, c]);
addFace("B", [0, 0, -1], (r, c) => [-c, -r, -1]);

const keyOf = (pos: Vec, normal: Vec): string => [...pos, ...normal].map((v) => v + 0).join();
const INDEX = new Map(FACELETS.map((f, i) => [keyOf(f.pos, f.normal), i]));

type Axis = "x" | "y" | "z";
type Perm = readonly number[];
/** Xoay 90° theo chiều kim đồng hồ khi nhìn từ đầu dương của trục. */
const ROTATE: Record<Axis, (v: Vec) => Vec> = {
  x: ([x, y, z]) => [x, z, -y],
  y: ([x, y, z]) => [-z, y, x],
  z: ([x, y, z]) => [y, -x, z],
};
const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

const IDENTITY: Perm = FACELETS.map((_, i) => i);
const compose = (a: Perm, b: Perm): Perm => a.map((d) => b[d]); // làm a rồi làm b
const power = (p: Perm, n: number): Perm => {
  let out = IDENTITY;
  for (let i = 0; i < ((n % 4) + 4) % 4; i++) out = compose(out, p);
  return out;
};
const quarterTurn = (axis: Axis, layers: readonly number[]): Perm =>
  FACELETS.map((f, i) =>
    layers.includes(f.pos[AXIS_INDEX[axis]])
      ? INDEX.get(keyOf(ROTATE[axis](f.pos), ROTATE[axis](f.normal)))!
      : i);

const DEFINITIONS: Record<string, [Axis, number[], 1 | -1]> = {
  U: ["y", [1], 1], D: ["y", [-1], -1], E: ["y", [0], -1],
  R: ["x", [1], 1], L: ["x", [-1], -1], M: ["x", [0], -1],
  F: ["z", [1], 1], B: ["z", [-1], -1], S: ["z", [0], 1],
  u: ["y", [0, 1], 1], d: ["y", [-1, 0], -1],
  r: ["x", [0, 1], 1], l: ["x", [-1, 0], -1],
  f: ["z", [0, 1], 1], b: ["z", [-1, 0], -1],
  x: ["x", [-1, 0, 1], 1], y: ["y", [-1, 0, 1], 1], z: ["z", [-1, 0, 1], 1],
};
/** TURN[tên][n] = hoán vị của n phần tư vòng. */
const TURN: Record<string, Perm[]> = {};
for (const [name, [axis, layers, dir]] of Object.entries(DEFINITIONS)) {
  const q = quarterTurn(axis, layers);
  TURN[name] = [0, 1, 2, 3].map((n) => power(q, n * dir));
}

export const solvedState = (): CubeState => IDENTITY;
const permute = (state: CubeState, dest: Perm): CubeState => {
  const out = new Array<number>(54);
  for (let i = 0; i < 54; i++) out[dest[i]] = state[i];
  return out;
};
export const applyMoves = (state: CubeState, moves: readonly Move[]): CubeState =>
  moves.reduce((s, m) => permute(s, TURN[m.base][m.n]), state);

// ---------- Hướng cầm ----------
const FOUR = [0, 1, 2, 3] as const;
const CENTERS = [4, 13, 22, 31, 40, 49];
const ROTATIONS: Perm[] = [IDENTITY, TURN.x[1], TURN.x[2], TURN.x[3], TURN.z[1], TURN.z[3]]
  .flatMap((a) => FOUR.map((n) => compose(a, TURN.y[n])));

/** Xoay cả khối về hướng cầm chuẩn. */
export function toStandardGrip(state: CubeState): CubeState {
  for (const r of ROTATIONS) {
    const s = permute(state, r);
    if (CENTERS.every((c) => s[c] === c)) return s;
  }
  throw new Error("Trạng thái khối không hợp lệ");
}
/**
 * Đổi nhãn màu thay vì xoay khối: giữ nguyên hướng cầm lúc bắt đầu công thức,
 * kể cả khi công thức kết thúc ở hướng cầm khác (ví dụ l' U R' D2 …).
 */
function recolor(state: CubeState): CubeState {
  for (const r of ROTATIONS) if (CENTERS.every((c) => r[state[c]] === c)) return state.map((v) => r[v]);
  throw new Error("Trạng thái khối không hợp lệ");
}
/** Cùng một hình, nhìn sau khi xoay cả khối quanh trục y (đổi cả màu theo). */
function viewFromY(state: CubeState, n: number): CubeState {
  const r = TURN.y[n];
  const out = new Array<number>(54);
  for (let i = 0; i < 54; i++) out[r[i]] = r[state[i]];
  return out;
}
/** Cùng một khối, nhìn khi cầm mặt `face` (U R F D L B) ở dưới; màu được gọi lại theo hướng cầm đó. */
export function withBottom(state: CubeState, face: number): CubeState {
  const s = toStandardGrip(state), r = ROTATIONS.find((p) => p[CENTERS[face]] === CENTERS[3])!;
  const out = new Array<number>(54);
  for (let i = 0; i < 54; i++) out[r[i]] = r[s[i]];
  return out;
}
/** Hai trạng thái giống nhau, không kể đang cầm khối theo hướng nào. */
export function sameCube(a: CubeState, b: CubeState): boolean {
  const t = toStandardGrip(b);
  return toStandardGrip(a).every((v, i) => v === t[i]);
}
const turnU = (state: CubeState, n: number): CubeState => permute(state, TURN.U[n]);

// ---------- Nhận dạng ----------
const select = (test: (pos: Vec) => boolean): number[] => FACELETS.flatMap((f, i) => (test(f.pos) ? [i] : []));
/** Nhãn dán của tầng dưới và tầng giữa. */
export const LOWER = select(([, y]) => y <= 0);
export const TOP = select(([, y]) => y === 1);
/** Ba nhãn của góc rồi hai nhãn của cạnh trong slot trước-phải. */
export const FR_SLOT = [
  ...select(([x, y, z]) => x === 1 && y === -1 && z === 1),
  ...select(([x, y, z]) => x === 1 && y === 0 && z === 1),
];
const LOWER_WITHOUT_FR = LOWER.filter((i) => !FR_SLOT.includes(i));

const inPlace = (s: CubeState, list: readonly number[]): boolean => list.every((i) => s[i] === i);
const f2lSolved = (s: CubeState): boolean => inPlace(s, LOWER);
const topOriented = (s: CubeState): boolean => s.slice(0, 9).every((v) => v < 9);
const topSolved = (s: CubeState): boolean => FOUR.some((n) => inPlace(turnU(s, n), TOP));
const smallest = (keys: string[]): string => keys.reduce((a, b) => (a < b ? a : b));

export function classify(state: CubeState): Classification {
  const s = toStandardGrip(state);
  if (f2lSolved(s)) {
    if (!topOriented(s)) {
      const keys = FOUR.map((n) => {
        const t = turnU(s, n);
        return TOP.map((i) => (t[i] < 9 ? "1" : "0")).join("");
      });
      return { type: "OLL", key: smallest(keys), state: s };
    }
    if (topSolved(s)) return { type: "SOLVED", key: "", state: s };
    const keys = FOUR.flatMap((a) => FOUR.map((b) => {
      const t = turnU(viewFromY(s, a), b);
      return TOP.map((i) => String.fromCharCode(48 + t[i])).join("");
    }));
    return { type: "PLL", key: smallest(keys), state: s };
  }
  for (const a of FOUR) {
    const t = viewFromY(s, a);
    if (!inPlace(t, LOWER_WITHOUT_FR)) continue;
    const keys = FOUR.map((n) => {
      const u = turnU(t, n);
      return FR_SLOT.map((i) => String(u.indexOf(i)).padStart(2, "0")).join("");
    });
    return { type: "F2L", key: smallest(keys), state: t };
  }
  return { type: "OTHER", key: s.join(), state: s };
}

// ---------- VLS: chèn cặp F2L cuối và làm vàng mặt trên cùng lúc ----------
/** Bước đưa cặp F2L ra khỏi slot trước-phải, tức là lùi lại bước chèn R U' R'. */
export const TAKE_OUT_PAIR: readonly Move[] = [{ base: "R", n: 1 }, { base: "U", n: 1 }, { base: "R", n: 3 }];
/** Năm nhãn của cặp nằm ở đâu khi nó sẵn sàng được chèn bằng R U' R'. */
const PAIR_READY = (() => {
  const s = applyMoves(IDENTITY, TAKE_OUT_PAIR);
  return FR_SLOT.map((sticker) => s.indexOf(sticker));
})();

/**
 * Nếu chỉ còn một slot và cặp của nó đã sẵn sàng chèn, trả về hình VLS tương ứng.
 * Mọi hình VLS cũng là hình F2L 1, nên phải hỏi riêng thay vì gộp vào classify.
 */
export function classifyLastSlot(state: CubeState): Classification | null {
  const s = toStandardGrip(state);
  for (const a of FOUR) {
    const t = viewFromY(s, a);
    if (!inPlace(t, LOWER_WITHOUT_FR)) continue;
    for (const n of FOUR) {
      const u = turnU(t, n);
      if (!FR_SLOT.every((sticker, k) => u[PAIR_READY[k]] === sticker)) continue;
      return { type: "VLS", key: [...TOP, ...FR_SLOT].map((i) => (u[i] < 9 ? "1" : "0")).join(""), state: u };
    }
  }
  return null;
}

/** Trạng thái mà công thức này giải được, nhìn từ hướng cầm lúc bắt đầu. */
const caseState = (moves: readonly Move[]): CubeState => recolor(applyMoves(IDENTITY, invert(moves)));
export const identify = (moves: readonly Move[]): Classification => classify(caseState(moves));
export const identifyLastSlot = (moves: readonly Move[]): Classification | null => classifyLastSlot(caseState(moves));

export interface Picture {
  state: CubeState;
  /** Chuỗi bước tạo ra đúng hình này từ khối đã giải. */
  setup: Move[];
}
/**
 * Trạng thái để vẽ hình. Với PLL, nhiều công thức chỉ xong sau khi xoay U thêm một lần;
 * chọn lần xoay cuối đó sao cho ít mảnh bị lệch nhất để mũi tên gọn.
 */
export function pictureOf(moves: readonly Move[]): Picture {
  const { type, state } = identify(moves);
  if (type !== "PLL") return { state, setup: invert(moves) };
  let best: Picture | null = null;
  let fewest = Infinity;
  for (const n of FOUR) {
    const full: Move[] = n ? [...moves, { base: "U", n }] : [...moves];
    const s = caseState(full);
    const moved = TOP.filter((i) => s[i] !== i).length;
    if (moved < fewest) { fewest = moved; best = { state: s, setup: invert(full) }; }
  }
  return best!;
}

const GOAL: Record<CaseType, (s: CubeState) => boolean> = {
  F2L: f2lSolved,
  OLL: (s) => f2lSolved(s) && topOriented(s),
  PLL: (s) => f2lSolved(s) && topSolved(s),
  VLS: (s) => f2lSolved(s) && topOriented(s),
  OTHER: (s) => inPlace(s, IDENTITY),
};

/** Công thức có giải được hình này không, có cần làm bước nào trước không? */
export function checkAlg(state: CubeState, type: CaseType, moves: readonly Move[]): CheckResult {
  const starts: [y: number, u: number][] =
    type === "F2L" || type === "VLS" ? FOUR.flatMap((u) => FOUR.map((y): [number, number] => [y, u]))
      : type === "OTHER" ? [[0, 0]]
        : FOUR.map((u): [number, number] => [0, u]);
  for (const [y, u] of starts) {
    const pre: Move[] = [];
    if (y) pre.push({ base: "y", n: y });
    if (u) pre.push({ base: "U", n: u });
    if (GOAL[type](toStandardGrip(applyMoves(state, [...pre, ...moves])))) return { ok: true, pre };
  }
  return { ok: false, pre: [] };
}
