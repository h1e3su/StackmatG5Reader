import { expect, test } from "vitest";
import { parseAlg } from "../src/models/cube/algorithm";
import { applyMoves, solvedState, type CubeState } from "../src/models/cube/cube";
import { CubeTracker } from "../src/models/vision/CubeTracker";
import type { Rgb } from "../src/models/vision/frame";
import { angleBetween, multiply, transpose, type Pose } from "../src/models/vision/pose";
import { GLOSSY, mul, random, render, scene, turn, type Frame, type Scene, type View } from "./fakeCamera";

const SCRAMBLED = applyMoves(solvedState(), parseAlg("D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2").moves);
const samples = (sc: Scene): Rgb[][] => sc.colors.map((c) => [0.8, 0.95].map((k): Rgb => [c[0] * k, c[1] * k, c[2] * k].map(Math.round) as unknown as Rgb));
const poseOf = (sc: Scene, v: View): Pose => ({ r: v.r, x: sc.width / 2 + v.x * sc.height, y: sc.height / 2 + v.y * sc.height, cell: (sc.focal * sc.width) / v.distance });
/** Mặt bàn trắng chiếm phần bên phải của hình. */
const withDesk = (f: Frame, rng: () => number): Frame => {
  for (let y = 60; y < f.height; y++) for (let x = 215; x < f.width; x++) for (let k = 0; k < 3; k++) f.data[(y * f.width + x) * 4 + k] = 212 + k * 3 + (rng() - 0.5) * 10;
  return f;
};
const seenFrom = (yaw: number, pitch: number, roll: number, x: number, y: number, distance: number): View =>
  ({ r: mul(turn("z", roll), mul(turn("x", pitch), turn("y", yaw))), x, y, distance });
/** Mặt hướng về webcam nhiều nhất, theo thứ tự U R F D L B. */
const front = (r: Pose["r"]): number => [r[7], r[6], r[8], -r[7], -r[6], -r[8]].reduce((best, v, k, all) => (v > all[best] ? k : best), 0);
const lostTracker = (sc: Scene, state: CubeState, from: View, seed: number): CubeTracker => {
  const rng = random(seed), tracker = new CubeTracker(samples(sc), state, [poseOf(sc, from)], rng);
  tracker.update(render(sc, from, state, null, rng), 0);
  tracker.lose();
  return tracker;
};

test("không nhận nhầm mặt bàn trắng là mặt trắng của khối", () => {
  const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426 }), rng = random(3);
  // Web nhớ khối đã giải, còn khối trên bàn thì không phải thế: không được khớp vào đâu cả.
  const tracker = lostTracker(sc, solvedState(), seenFrom(0, 90, 0, 0.1, 0, 9), 3);
  let found = 0;
  for (let i = 1; i <= 80; i++) if (tracker.update(withDesk(render(sc, seenFrom(-35, 30, 10, -0.35, 0.05, 12), SCRAMBLED, null, rng), rng), i * 33).found) found++;
  expect(found).toBe(0);
}, 20_000);

test("khối bị lật và đưa sang chỗ khác, nghiêng hẳn sang bên, vẫn được tìm ra", () => {
  const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426, fingers: 2, reach: 1.6, clutter: 5 });
  let quick = 0;
  for (let k = 0; k < 6; k++) {
    const rng = random(k), to = seenFrom(-35 + 170 * k, 28, k % 2 ? 40 : -38, k % 2 ? 0.45 : -0.45, 0.1, 11);
    const tracker = lostTracker(sc, SCRAMBLED, seenFrom(0, 0, 0, 0, 0, 10), k);
    for (let i = 1; i <= 40; i++) {
      const step = tracker.update(render(sc, to, SCRAMBLED, null, rng), i * 33);
      expect(step.moves).toEqual([]);
      if (step.found && angleBetween(step.pose.r, to.r) < 0.2) { quick++; break; }
    }
  }
  expect(quick).toBeGreaterThanOrEqual(5);
}, 30_000);

test("lật nhanh cả khối để đưa từng mặt ra trước webcam: vẫn bám được và không bịa ra bước nào", () => {
  // Mỗi mặt bắt đèn một kiểu nên khớp kém hơn lúc quét, và phần lớn thời gian webcam chỉ thấy một mặt.
  const base = scene({ ...GLOSSY, focal: (1.33 * 240) / 426, fingers: 2, reach: 1.6 }), light = [1, 0.8, 1.12, 0.78, 1.1];
  const faces = [turn("y", 0), turn("y", 90), turn("x", 90), turn("y", 180), turn("x", -90)];
  let known = 0, right = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const rng = random(seed), at = (k: number, extra: number): View => ({ r: mul(turn("x", 6), mul(turn("y", extra), faces[k])), x: 0, y: 0, distance: 10.5 });
    const tracker = new CubeTracker(samples(base), SCRAMBLED, [poseOf(base, at(0, 0))], rng);
    let time = 0, told = 0;
    for (let k = 0; k < faces.length; k++) {
      const sc = { ...base, tint: base.tint.map((v) => v * light[k]) as unknown as Scene["tint"] };
      for (let i = 0; i < 21; i++) {
        // Sáu hình đầu là lúc khối đang lật: 90° trong 0,2 giây.
        const view = at(k, k && i < 6 ? -90 + 15 * i : 0), step = tracker.update(render(sc, view, SCRAMBLED, null, rng), (time += 33));
        told += step.moves.length - step.undo;
        if (i < 9) continue; // cho 0,1 giây để tìm lại
        expect(told).toBe(0); // lúc đang lật có thể đoán nhầm, nhưng khối yên rồi thì phải đã rút lại
        known++;
        // Chỉ thấy một mặt thì không biết chắc góc nghiêng, nên chấm theo mặt nào đang hướng về webcam.
        if (step.found && front(step.pose.r) === front(view.r)) right++;
      }
    }
  }
  expect(right / known).toBeGreaterThan(0.9);
}, 30_000);

test("không nhận nhầm màn hình điện thoại một màu là một mặt đã giải", () => {
  const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426 }), rng = random(5), tracker = lostTracker(sc, solvedState(), seenFrom(0, 0, 0, 0, 0, 10), 5);
  const [r, g, b] = sc.colors[5].map((v) => v * 0.88);
  let found = 0;
  for (let i = 1; i <= 80; i++) {
    const frame = withDesk(render(sc, seenFrom(-35, 30, 10, -0.35, 0.05, 12), SCRAMBLED, null, rng), rng);
    for (let y = 150; y < 210; y++) for (let x = 270; x < 330; x++) frame.data.set([r, g, b].map((v) => v + (rng() - 0.5) * 8), (y * frame.width + x) * 4);
    if (tracker.update(frame, i * 33).found) found++;
  }
  expect(found).toBe(0);
}, 20_000);

test("bám liên tục thì hướng khối vẫn là một phép xoay, không bị méo dần", () => {
  const sc = scene({ ...GLOSSY, width: 320, height: 180, focal: (1.33 * 180) / 320 }), rng = random(2);
  const at = (i: number): View => seenFrom(-38 + 9 * Math.sin(i / 31), 28 + 7 * Math.sin(i / 23), 0, 0.05 * Math.sin(i / 40), 0, 10);
  const tracker = new CubeTracker(samples(sc), SCRAMBLED, [poseOf(sc, at(0))], rng);
  for (let i = 0; i < 300; i++) tracker.update(render(sc, at(i), SCRAMBLED, null, rng), i * 16.7);
  const square = multiply(transpose(tracker.pose.r), tracker.pose.r);
  square.forEach((v, i) => expect(v).toBeCloseTo(i % 4 ? 0 : 1, 6));
}, 20_000);
