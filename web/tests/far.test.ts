import { describe, expect, test } from "vitest";
import { parseAlg } from "../src/models/cube/algorithm";
import { applyMoves, sameCube, solvedState, type CubeState } from "../src/models/cube/cube";
import { CubeTracker } from "../src/models/vision/CubeTracker";
import type { Rgb } from "../src/models/vision/frame";
import { WebcamModel } from "../src/models/WebcamModel";
import { FACE_ON, GLOSSY, mul, random, render, scene, turn, type View } from "./fakeCamera";

/** Webcam laptop đối diện người dùng: khối cách nửa mét, phía sau là căn phòng nhiều đồ. */
const START = applyMoves(solvedState(), parseAlg("D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2").moves);
const room = (clutter: number) => scene({ ...GLOSSY, focal: (1.33 * 240) / 426, fingers: 3, reach: 1.45, clutter });
const sc = room(7);
const samples = sc.colors.map((c) => [0.8, 0.95].map((k): Rgb => [c[0] * k, c[1] * k, c[2] * k].map(Math.round) as unknown as Rgb));
const NEAR = 13, FAR = 28;
const tilted = (yaw: number, x: number, y: number, distance: number): View => ({ r: mul(turn("x", 27), turn("y", yaw)), x, y, distance });

class Watcher {
  time = 0;
  readonly tracker: CubeTracker;
  private readonly rng: () => number;
  constructor(from: View, seed: number, private readonly place = sc) {
    this.rng = random(seed);
    this.tracker = new CubeTracker(samples, START, [{ r: from.r, x: sc.width / 2 + from.x * sc.height, y: sc.height / 2 + from.y * sc.height, cell: (1.33 * 240) / from.distance }], this.rng);
  }
  see(view: View, state: CubeState = START): boolean {
    return this.tracker.update(render(this.place, view, state, null, this.rng), (this.time += 33)).found;
  }
}

describe("webcam đối diện, khối ở xa", { timeout: 60_000 }, () => {
  test("khối cách nửa mét bị che một lúc rồi hiện lại ở chỗ khác: vẫn tìm ra giữa phòng nhiều đồ", () => {
    let back = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const watcher = new Watcher(tilted(-38, 0.1, 0.12, FAR), seed);
      for (let i = 0; i < 6; i++) watcher.see(tilted(-38, 0.1, 0.12, FAR));
      for (let i = 0; i < 20; i++) watcher.see(tilted(-38, 4, 0, FAR));
      expect(watcher.see(tilted(-38, 4, 0, FAR))).toBe(false);
      for (let i = 0; i < 45; i++) if (watcher.see(tilted(-30 - 4 * seed, 0.3 - 0.1 * seed, 0.05, FAR * 1.04))) { back++; break; }
      expect(sameCube(watcher.tracker.state, START)).toBe(true);
    }
    expect(back).toBe(4);
  });

  test("khối hiện lại ngay trước một mảng màu to: vẫn nhận ra chỗ của khối", () => {
    // Phòng 7 có tấm bảng xanh lá, phòng 23 có tấm bảng cam, đều ở ngay sau chỗ này.
    for (const clutter of [7, 23]) {
      const watcher = new Watcher(tilted(-38, 0.14, 0.1, FAR), 3, room(clutter));
      for (let i = 0; i < 6; i++) watcher.see(tilted(-38, 0.14, 0.1, FAR));
      for (let i = 0; i < 30; i++) watcher.see(tilted(-38, 4, 0, FAR));
      let back = -1;
      for (let i = 0; i < 75 && back < 0; i++) if (watcher.see(tilted(-30, -0.3, 0.1, FAR * 1.07))) back = i;
      expect(back).toBeGreaterThanOrEqual(0);
      expect(sameCube(watcher.tracker.state, START)).toBe(true);
    }
  });

  test("quét ở gần xong lùi khối ra xa gấp đôi trong nửa giây: vẫn bám", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const yaw = seed % 2 ? -38 : 38, watcher = new Watcher({ r: turn("y", 4), x: 0, y: 0, distance: NEAR }, seed);
      for (let i = 0; i < 5; i++) watcher.see({ r: turn("y", 4), x: 0, y: 0, distance: NEAR });
      for (let i = 1; i <= 18; i++) {
        const t = i / 18, k = t * t * (3 - 2 * t);
        watcher.see({ r: mul(turn("x", 27 * k), turn("y", yaw * k)), x: 0.15 * k, y: 0.1 * k, distance: NEAR * (FAR / NEAR) ** k });
      }
      for (let i = 0; i < 30; i++) watcher.see(tilted(yaw, 0.15, 0.1, FAR)); // dính nhầm hướng thì được một giây để tự gỡ
      expect(watcher.see(tilted(yaw, 0.15, 0.1, FAR))).toBe(true);
      expect(sameCube(watcher.tracker.state, START)).toBe(true);
      expect(Math.abs(Math.log((watcher.tracker.pose.cell * FAR) / (1.33 * 240)))).toBeLessThan(0.12); // cỡ khung cũng nhỏ đi theo
    }
  });

  test("cất khối đi thì không nhận nhầm một khối khác, nhỏ hơn, để ở góc bàn", () => {
    const other = applyMoves(solvedState(), parseAlg("R2 B' U F2 L D' R B2 U' L2 F D2 B U2 R'").moves);
    const watcher = new Watcher(tilted(-38, 0, 0.1, NEAR), 5);
    for (let i = 0; i < 6; i++) watcher.see(tilted(-38, 0, 0.1, NEAR));
    let found = 0;
    for (let i = 0; i < 90; i++) if (watcher.see(tilted(35, 0.6, -0.15, FAR), other) && i > 12) found++; // vài hình đầu còn tính là bị che thoáng qua
    expect(found).toBe(0);
  });

  test("đưa mặt khối ra quá xa thì nhắc lại gần, không đọc bừa", () => {
    const model = new WebcamModel("front", random(3)), rng = random(4), bare = { ...sc, fingers: 0 };
    const show = (distance: number): void => { for (let i = 0; i < 14; i++) model.process(render(bare, { r: mul(turn("z", 2), FACE_ON), x: 0.05, y: 0.05, distance }, START, null, rng), (time += 33)); };
    let time = 0;
    show(32);
    expect(model.seen).toEqual({ kind: "far" });
    expect(model.shots.some((s) => s)).toBe(false);
    show(NEAR);
    expect(model.shots[2]).not.toBeNull();
  });
});
