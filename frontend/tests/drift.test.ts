import { expect, test } from "vitest";
import { parseAlg } from "../src/models/cube/algorithm";
import { applyMoves, solvedState } from "../src/models/cube/cube";
import { costTable, quantize } from "../src/models/vision/colorSpace";
import { CubeTracker } from "../src/models/vision/CubeTracker";
import type { Rgb } from "../src/models/vision/frame";
import { angleBetween, IDENTITY, multiply, rotation, type Pose } from "../src/models/vision/pose";
import { SteadyPose } from "../src/models/vision/steadyPose";
import { GLOSSY, mul, random, render, scene, turn, type Frame, type View } from "./fakeCamera";

test("tấm lót xanh đen không phải nhãn xanh dương bị loá, còn nhãn xanh dương trong bóng tay thì vẫn là xanh dương", () => {
  // Màu đo trên hình thật của webcam: sáu mặt lúc quét, tấm lót và dây cáp trên bàn, rồi nhãn lúc tay che bớt đèn.
  const samples = [[167, 187, 208], [176, 21, 7], [7, 114, 68], [171, 161, 34], [255, 119, 8], [0, 40, 118]].map((c) => [c as unknown as Rgb]);
  const table = costTable(samples, true), blue = (c: readonly number[]) => table[quantize(c[0], c[1], c[2]) * 6 + 5];
  for (const mat of [[23, 62, 99], [15, 39, 59], [20, 30, 55], [25, 35, 60], [15, 25, 45]]) expect(blue(mat)).toBeGreaterThan(0.4);
  for (const shaded of [[5, 20, 61], [17, 25, 62], [24, 31, 98], [19, 51, 123]]) expect(blue(shaded)).toBeLessThan(0.3);
});

test("khối bị đưa đi nhanh: khung không nằm lại trên tấm lót, và không bịa bước nào ở đó", () => {
  const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426 });
  const before = applyMoves(solvedState(), parseAlg("D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2").moves), after = applyMoves(before, parseAlg("R U F' L").moves);
  const seen = (yaw: number, pitch: number, roll: number, x: number, y: number, distance: number): View => ({ r: mul(turn("z", roll), mul(turn("x", pitch), turn("y", yaw))), x, y, distance });
  const poseOf = (v: View): Pose => ({ r: v.r, x: sc.width / 2 + v.x * sc.height, y: sc.height / 2 + v.y * sc.height, cell: (sc.focal * sc.width) / v.distance });
  const samples = sc.colors.map((c) => [0.8, 0.95].map((k) => c.map((v) => Math.round(v * k)) as unknown as Rgb));
  const onMat = (f: Frame, rng: () => number): Frame => {
    for (let y = 100; y < f.height; y++) for (let x = 0; x < 300; x++) for (let k = 0; k < 3; k++) f.data[(y * f.width + x) * 4 + k] = [20, 34, 62][k] + (rng() - 0.5) * 8;
    return f;
  };
  const from = seen(-35, 28, 0, -0.35, 0.18, 11), to = seen(-20, 20, 15, 0.55, -0.15, 14), there = poseOf(to);
  for (let seed = 1; seed <= 4; seed++) {
    const rng = random(seed), tracker = new CubeTracker(samples, before, [poseOf(from)], rng);
    let time = 0, astray = 0;
    for (let i = 0; i < 8; i++) expect(tracker.update(render(sc, from, before, null, rng), (time += 40)).found).toBe(true);
    for (let i = 0; i < 20; i++) {
      const step = tracker.update(onMat(render(sc, to, after, null, rng), rng), (time += 40));
      if (!step.found || Math.hypot(step.pose.x - there.x, step.pose.y - there.y) < 2 * there.cell) continue;
      astray++;
      expect(step.moves).toEqual([]);
    }
    expect(astray).toBeLessThanOrEqual(4);
  }
}, 30_000);

test("khung vẽ ra bớt rung khi khối đứng yên, theo ngay khi khối đi, và không lướt từ chỗ cũ khi vừa thấy lại", () => {
  const rng = random(5), steady = new SteadyPose(), still: Pose = { r: IDENTITY, x: 200, y: 120, cell: 20 }, shake = (size: number) => (rng() - 0.5) * size;
  let time = 0, raw = 0, drawn = 0, last = still, shown = steady.follow(still, 0)!;
  for (let i = 0; i < 200; i++) {
    const pose = { r: multiply(rotation(shake(0.06), shake(0.06), shake(0.06)), still.r), x: still.x + shake(3), y: still.y + shake(3), cell: still.cell * (1 + shake(0.03)) };
    const next = steady.follow(pose, (time += 33))!;
    raw += Math.hypot(pose.x - last.x, pose.y - last.y) + 30 * angleBetween(pose.r, last.r);
    drawn += Math.hypot(next.x - shown.x, next.y - shown.y) + 30 * angleBetween(next.r, shown.r);
    last = pose;
    shown = next;
  }
  expect(drawn).toBeLessThan(raw * 0.4);
  expect(Math.hypot(shown.x - still.x, shown.y - still.y)).toBeLessThan(1.5);
  // Khối đi đều nửa ô mỗi khung hình: khung chỉ được chậm hơn chưa tới nửa ô.
  for (let i = 1; i <= 20; i++) shown = steady.follow({ ...still, x: still.x + 10 * i }, (time += 33))!;
  expect(still.x + 200 - shown.x).toBeLessThan(10);
  expect(steady.follow(null, (time += 33))).toBeNull();
  const back = { ...still, x: 230 };
  expect(steady.follow(back, (time += 33))).toEqual(back);
});
