import { expect, test } from "vitest";
import { movesText, parseAlg, type Move } from "../src/models/cube/algorithm";
import { applyMoves, solvedState } from "../src/models/cube/cube";
import { CubeTracker } from "../src/models/vision/CubeTracker";
import { appendMove } from "../src/models/vision/grip";
import type { Rgb } from "../src/models/vision/frame";
import { GLOSSY, mul, perform, random, render, scene, turn, type View } from "./fakeCamera";

/** Xoay liền tay ở tốc độ giải thật: chưa tới 0,1 giây một bước, hết bước này là sang ngay bước kia. */
test("60 hình mỗi giây: đọc đủ các bước xoay liền nhau không nghỉ", () => {
  const start = applyMoves(solvedState(), parseAlg("D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2").moves);
  const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426, fingers: 2, reach: 1.6 });
  const samples = sc.colors.map((c) => [0.8, 0.95].map((k): Rgb => [c[0] * k, c[1] * k, c[2] * k].map(Math.round) as unknown as Rgb));
  const algs = ["R U R' U' F' U F R U2 R'", "L' U' L U R U' R' F R F'", "U R2 D' F U' L2 F2 R' U F'"];
  let right = 0;
  for (const [k, text] of algs.entries()) {
    const moves = parseAlg(text).moves, rng = random(k + 1);
    let told: readonly Move[] = [];
    const base: View = { r: mul(turn("x", 30), turn("y", -38)), x: 0, y: 0.02, distance: 10 };
    let tracker: CubeTracker | null = null, time = 0;
    for (const shot of perform(start, moves, { base, sway: 6, turnMs: 80, pauseMs: 1, seed: k + 1, fps: 60 })) {
      const { r, x, y, distance } = shot.view;
      tracker ??= new CubeTracker(samples, start, [{ r, x: sc.width / 2 + x * sc.height, y: sc.height / 2 + y * sc.height, cell: (sc.focal * sc.width) / distance }], rng);
      const step = tracker.update(render(sc, shot.view, shot.state, shot.layer, rng), time);
      told = [...told.slice(0, told.length - step.undo), ...step.moves]; // nhìn rõ hơn thì web được sửa lại bước đã đoán
      time += 1000 / 60;
    }
    const out = told.reduce<readonly Move[]>((list, move) => appendMove(list, move), []); // như trên màn hình: F F gộp thành F2
    if (movesText(out) === text) right++;
    else console.log(`${text} → ${movesText(out)}`);
  }
  expect(right).toBe(algs.length);
}, 90_000);
