import { describe, expect, test } from "vitest";
import { parseAlg } from "../src/models/cube/algorithm";
import { colorsOf } from "../src/models/cube/colors";
import { applyMoves, sameCube, solvedState, type CubeState } from "../src/models/cube/cube";
import { costTable } from "../src/models/vision/colorSpace";
import { CubeTracker } from "../src/models/vision/CubeTracker";
import type { Rgb } from "../src/models/vision/frame";
import { MissedMoves } from "../src/models/vision/missedMoves";
import { PoseFit } from "../src/models/vision/poseFit";
import { GLOSSY, mul, random, render, scene, turn, type Frame, type Scene, type View } from "./fakeCamera";

const after = (state: CubeState, alg: string): CubeState => (alg ? applyMoves(state, parseAlg(alg).moves) : state);
const KNOWN = after(solvedState(), "D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2");
const samples = (sc: Scene): Rgb[][] => sc.colors.map((c) => [0.8, 0.95].map((k): Rgb => [c[0] * k, c[1] * k, c[2] * k].map(Math.round) as unknown as Rgb));
/** Đọc được ba mặt U R F, trừ những nhãn bị tay che; `wrong` là nhãn đọc nhầm sang màu khác. */
function readsOf(state: CubeState, covered: readonly number[] = [], wrong = -1): Float64Array {
  const reads = new Float64Array(54 * 6);
  colorsOf(state).slice(0, 27).forEach((color, i) => {
    for (let c = 0; c < 6; c++) reads[i * 6 + c] = covered.includes(i) ? 0.5 : c === (i === wrong ? (color + 1) % 6 : color) ? 0.05 : 0.9;
  });
  return reads;
}

describe("tìm những bước đã lỡ", () => {
  const missed = new MissedMoves();
  test("ba mặt là đủ để biết đã lỡ những bước nào, tới năm bước", () => {
    for (const alg of ["", "R", "R U'", "F2 L' D", "R U R' U'", "B2 D L F' U"]) {
      const now = after(KNOWN, alg), got = missed.explain(colorsOf(KNOWN), readsOf(now));
      expect(got && sameCube(applyMoves(KNOWN, got.moves), now)).toBe(true);
    }
  });
  test("tay che bốn nhãn và đọc nhầm một nhãn thì vẫn ra", () => {
    const now = after(KNOWN, "R U R'"), got = missed.explain(colorsOf(KNOWN), readsOf(now, [7, 8, 11, 20], 14));
    expect(got && sameCube(applyMoves(KNOWN, got.moves), now)).toBe(true);
  });
  test("chỉ đọc được vài nhãn thì không đoán", () => {
    const covered = Array.from({ length: 27 }, (_, i) => i).slice(5);
    expect(missed.explain(colorsOf(KNOWN), readsOf(after(KNOWN, "R U"), covered))).toBeNull();
  });
});

describe("bám lại sau khi bị che", () => {
  const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426, fingers: 2, reach: 1.6 });
  const view = (yaw: number, pitch: number): View => ({ r: mul(turn("x", pitch), turn("y", yaw)), x: 0, y: 0.02, distance: 11 });
  const poseOf = (v: View) => ({ r: v.r, x: sc.width / 2 + v.x * sc.height, y: sc.height / 2 + v.y * sc.height, cell: (sc.focal * sc.width) / v.distance });

  test("xoay ba bước trong lúc webcam không thấy gì: thấy lại là tính ra ngay, khỏi quét lại", () => {
    let right = 0;
    for (const [k, alg] of ["R U R'", "F2 U' L", "D R F'", "U2 B' R"].entries()) {
      const rng = random(k + 5), from = view(-36, 30), tracker = new CubeTracker(samples(sc), KNOWN, [poseOf(from)], rng), now = after(KNOWN, alg);
      const hidden: Frame = { width: sc.width, height: sc.height, data: new Uint8ClampedArray(sc.width * sc.height * 4).fill(96) };
      let time = 0;
      for (let i = 0; i < 10; i++, time += 33) tracker.update(render(sc, from, KNOWN, null, rng), time);
      for (let i = 0; i < 30; i++, time += 33) tracker.update(hidden, time);
      let found = false;
      for (let i = 0; i < 60; i++, time += 33) found = tracker.update(render(sc, view(-30, 34), now, null, rng), time).found;
      if (found && sameCube(tracker.state, now)) right++;
    }
    expect(right).toBeGreaterThanOrEqual(3);
  }, 90_000);
  test("khung không co vào giữa một mảng cùng màu", () => {
    const rng = random(2), v = view(-36, 30), colors = colorsOf(solvedState()), table = samples(sc), fit = new PoseFit(costTable(table), costTable(table, true));
    fit.load(render(sc, v, solvedState(), null, rng));
    const real = poseOf(v), shrunk = { ...real, cell: real.cell * 0.4 };
    fit.size = real.cell;
    expect(fit.cost(shrunk, colors)).toBeGreaterThan(fit.cost(real, colors) + 0.3);
  });
  test("khung không co vào một nhãn ở góc khối trong khi các nhãn khác còn nằm ngoài", () => {
    const rng = random(4), v = view(-36, 30), colors = colorsOf(solvedState()), table = samples(sc), fit = new PoseFit(costTable(table), costTable(table, true));
    fit.load(render(sc, v, solvedState(), null, rng));
    const real = poseOf(v);
    fit.size = real.cell * 0.5; // web đang nhớ sai cỡ khối, nên chỉ còn các nhãn nằm ngoài khung để biết là sai
    for (const [dx, dy] of [[-1.2, 0.6], [1.2, 0.6], [0, -1.2]]) {
      const small = { ...real, x: real.x + dx * real.cell, y: real.y + dy * real.cell, cell: real.cell * 0.33 };
      expect(fit.cost(small, colors)).toBeGreaterThan(fit.cost(real, colors) + 0.1);
    }
  });
});
