import { describe, expect, test } from "vitest";
import { movesText, parseAlg } from "../src/models/cube/algorithm";
import { colorsOf } from "../src/models/cube/colors";
import { applyMoves, classify, sameCube, solvedState, type CubeState } from "../src/models/cube/cube";
import { CubeTracker } from "../src/models/vision/CubeTracker";
import type { Rgb } from "../src/models/vision/frame";
import { MissedMoves } from "../src/models/vision/missedMoves";
import { explainAtRest, REST_STATES } from "../src/models/vision/restStates";
import { GLOSSY, mul, random, render, scene, turn, type Scene, type View } from "./fakeCamera";

const after = (state: CubeState, alg: string): CubeState => applyMoves(state, parseAlg(alg).moves);
const SOLVED = solvedState(), RA = after(SOLVED, "R U' R' U' R U R D R' U' R D' R' U2 R'"), T = after(SOLVED, "R U R' U' R' F R2 U' R' U' R U R' F'");
const SCRAMBLED = after(SOLVED, "D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2");
/** Thấy rõ những mặt này (thứ tự U R F D L B), trừ những nhãn bị tay che. */
function readsOf(state: CubeState, faces: readonly number[], covered: readonly number[] = []): Float64Array {
  const reads = new Float64Array(54 * 6), colors = colorsOf(state);
  for (const face of faces) for (let i = face * 9; i < face * 9 + 9; i++) for (let c = 0; c < 6; c++) reads[i * 6 + c] = covered.includes(i) ? 0.5 : c === colors[i] ? 0.05 : 0.9;
  return reads;
}

describe("những khối hay gặp lúc tay dừng lại", () => {
  test("gồm khối đã giải và mọi hình PLL, không lẫn hình nào khác", () => {
    expect(REST_STATES.length).toBe(1723);
    const has = (state: CubeState): boolean => REST_STATES.some((r) => sameCube(r.state, state));
    for (const state of [SOLVED, RA, T, after(T, "U'"), after(SOLVED, "D2")]) expect(has(state)).toBe(true);
    for (const state of [SCRAMBLED, after(SOLVED, "R U R' U R U2 R'"), after(SOLVED, "R U")]) expect(has(state)).toBe(false);
    for (const { state } of REST_STATES.filter((r) => r.top === 0)) expect(classify(state).type).toBe("PLL");
  });
  test("thấy ba mặt thì nhận ra đúng hình PLL", () => {
    for (const state of [RA, T, after(T, "U")]) expect(sameCube(explainAtRest(readsOf(state, [0, 1, 2])).state, state)).toBe(true);
  });
  test("thấy hai mặt trọn vẹn thì là khối đã giải; tay che mất một tầng thì không dám chắc", () => {
    const clear = explainAtRest(readsOf(SOLVED, [2, 4])), hidden = explainAtRest(readsOf(SOLVED, [2, 4], [24, 25, 26, 42, 43, 44]));
    expect(sameCube(clear.state, SOLVED)).toBe(true);
    expect(clear.lead).toBeGreaterThan(0.4);
    expect(hidden.lead).toBeLessThan(0.1);
  });
});

test("biết chắc khối trước và sau thì tính ra các bước ở giữa, xa quá sáu bước thì thôi", () => {
  const missed = new MissedMoves(), between = (a: CubeState, b: CubeState) => missed.between(colorsOf(a), colorsOf(b));
  expect(movesText(between(SCRAMBLED, after(SCRAMBLED, "D' B U' B' D2 B'"))!)).toBe("D' B U' B' D2 B'");
  expect(between(RA, SOLVED)).toBeNull();
  expect(between(SCRAMBLED, SOLVED)).toBeNull();
});

// Dựng hàng trăm khung hình nên chạy lâu, nhất là khi máy đang bận.
describe("nhìn thẳng ra khối khi khối đang nhớ không còn đúng", { timeout: 60_000 }, () => {
  const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426, fingers: 2, reach: 1.4 });
  const samples = (s: Scene): Rgb[][] => s.colors.map((c) => [0.8, 0.95].map((k): Rgb => [c[0] * k, c[1] * k, c[2] * k].map(Math.round) as unknown as Rgb));
  const poseOf = (v: View) => ({ r: v.r, x: sc.width / 2 + v.x * sc.height, y: sc.height / 2 + v.y * sc.height, cell: (sc.focal * sc.width) / v.distance });
  /** Khối cầm trên tay, đung đưa nhẹ; web đang nhớ khối `remembered`, còn khối thật là `real`. */
  const hold = (remembered: CubeState, real: CubeState, frames: number, seed: number) => {
    const rng = random(seed), view = (i: number): View => ({ r: mul(turn("x", 28 + 4 * Math.sin(i / 12)), turn("y", -35 + 5 * Math.sin(i / 9))), x: 0.02 * Math.sin(i / 7), y: 0, distance: 11 });
    const tracker = new CubeTracker(samples(sc), remembered, [poseOf(view(0))], rng), said: string[] = [];
    let jumps = 0, found = false, i = 0;
    const show = (state: CubeState, count: number): void => {
      for (const end = i + count; i < end; i++) {
        const step = tracker.update(render(sc, view(i), state, null, rng), i * 40);
        if (step.moves.length) said.push(movesText(step.moves));
        if (step.jumped) jumps++;
        ({ found } = step);
      }
    };
    show(remembered, 4);
    show(real, frames);
    return { state: tracker.state, jumps, found, said };
  };

  test("xoay cả một công thức PLL mà web không đọc kịp: khối dừng lại là nhận ra là đã giải", () => {
    for (const [k, start] of [RA, T, SCRAMBLED].entries()) {
      const got = hold(start, SOLVED, 25, k + 1);
      expect(got.found && sameCube(got.state, SOLVED)).toBe(true);
      expect(got.jumps).toBe(1);
    }
  });
  test("đang nhớ đúng thì không đổi ý, dù khối gần giống một khối hay gặp", () => {
    for (const [k, alg] of ["R U R' U R U2 R'", "R U R'", "F2", "U"].entries()) {
      const state = after(SOLVED, alg), got = hold(state, state, 25, k + 1);
      expect(got.jumps).toBe(0);
      expect(got.said).toEqual([]);
      expect(sameCube(got.state, state)).toBe(true);
    }
  });
  test("khối chưa giải xong thì không bị nhận nhầm là đã giải", () => {
    for (const [k, alg] of ["R U R' U R U2 R'", "F R U R' U' F'", "R U R' U' F' U' F"].entries()) expect(hold(SCRAMBLED, after(SOLVED, alg), 30, k + 1).jumps).toBe(0);
  });
});
