import { describe, expect, test } from "vitest";
import { invert, parseAlg } from "../src/models/cube/algorithm";
import { applyMoves, solvedState, type CubeState } from "../src/models/cube/cube";
import { SCAN_ORDER } from "../src/models/WebcamModel";
import { SolveWatcher, type Marks } from "../src/models/video/SolveWatcher";
import { FACE_ON, mul, perform, random, render, scene, turn, type Rot, type View } from "./fakeCamera";

const parse = (alg: string) => parseAlg(alg).moves;
const CROSS = "R' F", F2L = "R U R'", OLL = "F R U R' U' F'", PLL = "R U' R U R U R U' R' U' R2", AUF = "U";
/** Bỏ qua PLL để ngắn: sau OLL chỉ còn xoay mặt trên về đúng chỗ. */
const start = applyMoves(solvedState(), invert(parse(`${CROSS} ${F2L} ${OLL} ${AUF}`)));

// Dựng vài trăm khung hình mỗi bài nên chạy lâu, nhất là khi máy đang bận.
describe("xem video, thử bằng camera giả", { timeout: 60_000 }, () => {
  const sc = scene(), SHOW: readonly Rot[] = [turn("x", 90), turn("y", -90), FACE_ON, turn("x", -90), turn("y", 90), turn("y", 180)];
  const near = (sc.focal * sc.width * 3) / (0.54 * sc.height) + 1.5, base: View = { r: mul(turn("x", 28), mul(turn("y", -35), FACE_ON)), x: 0, y: 0, distance: 9 };
  /** Quay cảnh đưa sáu mặt rồi giải theo `parts`; giữa hai phần dừng tay `rest` ms. */
  function film(watch: (marks: Marks) => SolveWatcher, parts: readonly string[], rest: number, scan = true) {
    const rng = random(5), frames: Parameters<SolveWatcher["see"]>[] = [];
    let time = 0;
    const show = (view: View, state: readonly number[], layer: Parameters<typeof render>[3] = null): void => {
      frames.push([render(sc, view, state, layer, rng), time]);
      time += 1000 / 30;
    };
    if (scan) {
      for (const f of SCAN_ORDER) for (let i = 0; i < 17; i++) show({ r: mul(turn("z", 3), SHOW[f]), x: 0.01, y: -0.01, distance: near * 1.05 }, start);
      for (let k = 1; k <= 12; k++) {
        const t = k / 12;
        show({ r: k === 12 ? base.r : mul(turn("x", 28 * t), mul(turn("y", -35 * t), turn("x", -90 * (1 - t)))), x: 0, y: 0, distance: 9 + (near - 9) * (1 - t) }, start);
      }
      for (let i = 0; i < 20; i++) show(base, start);
    }
    const from = time, ends: number[] = [];
    let state: CubeState = start;
    for (const part of parts) {
      const moves = parse(part);
      for (const shot of perform(state, moves, { base, sway: 3, turnMs: 200, pauseMs: 130, leadMs: 0, tailMs: rest })) show(shot.view, shot.state, shot.layer);
      state = applyMoves(state, moves);
      ends.push(time - rest - from);
    }
    const marks: Marks = { start: from, cross: null, f2l: null, oll: null, end: time }, watcher = watch(marks);
    for (const f of frames) watcher.see(...f);
    return { watcher, marks, ends, total: time - from };
  }

  test("đầu video có đưa sáu mặt: đếm đúng số bước, giai đoạn, chỗ dừng và bước xoay thừa", () => {
    const { watcher, marks, ends, total } = film((m) => new SolveWatcher(m, true, "behind", random(105)), [CROSS, F2L, `U U' ${OLL}`, AUF], 900);
    expect(watcher.problem).toBeNull();
    expect(watcher.solution).toBe(`${CROSS} ${F2L} ${OLL} ${AUF}`);
    const m = watcher.measure(marks);
    expect(m).toMatchObject({ total: Math.round(total), stagesBy: "web", pausesBy: "moves", moves: 14, wasted: 2, rotations: 0 });
    [m.cross!, m.f2l!, m.oll!].forEach((v, i) => expect(Math.abs(v - ends[i]), `giai đoạn ${i}`).toBeLessThan(250));
    expect(m.pauses!.filter((p) => p.length > 800)).toHaveLength(3);
  });
  test("không đưa sáu mặt: chỉ đo chỗ dừng từ chuyển động, không bịa số bước", () => {
    const { watcher, marks, ends } = film((m) => new SolveWatcher(m, false, "behind"), [CROSS + " U R", OLL, PLL], 1200, false);
    expect(watcher.problem).toBe("off");
    const m = watcher.measure({ ...marks, cross: marks.start + 1000 });
    expect(m).toMatchObject({ cross: 1000, f2l: null, stagesBy: "student", pausesBy: "motion", moves: null, wasted: null, rotations: null });
    const long = m.pauses!;
    expect(long).toHaveLength(3);
    long.forEach((p, i) => { expect(Math.abs(p.at - ends[i]), `chỗ dừng ${i}`).toBeLessThan(300); expect(Math.abs(p.length - 1200)).toBeLessThan(350); });
  });
  test("khối chưa giải xong, hoặc chưa kịp đưa đủ sáu mặt, thì nói là không đếm được", () => {
    const half = film((m) => new SolveWatcher(m, true, "behind", random(106)), [CROSS], 300);
    expect(half.watcher.problem).toBe("unsolved");
    expect(half.watcher.measure(half.marks)).toMatchObject({ moves: null, stagesBy: null });
    expect(half.watcher.solution).toBe("");
    const none = film((m) => new SolveWatcher(m, true, "behind", random(107)), [CROSS], 300, false);
    expect(none.watcher.problem).toBe("noScan");
  });
});
