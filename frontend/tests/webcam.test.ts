import { describe, expect, test } from "vitest";
import { movesText, parseAlg } from "../src/models/cube/algorithm";
import { applyMoves, sameCube, solvedState } from "../src/models/cube/cube";
import { WebcamModel, SCAN_ORDER } from "../src/models/WebcamModel";
import type { CameraSide } from "../src/models/types";
import { GLOSSY, mul, perform, random, render, scene, turn, FACE_ON, type Rot, type Scene, type View } from "./fakeCamera";

/** Xoay khối để mặt thứ i (U R F D L B) nhìn vào camera, đúng chiều của bản trải phẳng. */
const SHOW: readonly Rot[] = [turn("x", 90), turn("y", -90), FACE_ON, turn("x", -90), turn("y", 90), turn("y", 180)];
const parse = (alg: string) => parseAlg(alg).moves;
const SCRAMBLE = "D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2";

/** Một người ngồi trước webcam: đưa từng mặt ra, rồi cầm khối nghiêng và xoay. */
class Session {
  time = 0;
  readonly model: WebcamModel;
  private readonly rng: () => number;
  constructor(readonly sc: Scene, side: CameraSide, seed = 1) {
    this.rng = random(seed);
    this.model = new WebcamModel(side, random(seed + 100));
  }
  show(view: View, state: readonly number[], frames: number, layer: Parameters<typeof render>[3] = null): void {
    for (let i = 0; i < frames; i++) {
      this.model.process(render(this.sc, view, state, layer, this.rng), this.time);
      this.time += 1000 / 30;
    }
  }
  private get near(): number { return (this.sc.focal * this.sc.width * 3) / (0.54 * this.sc.height) + 1.5; }
  face(f: number, state: readonly number[], quarter = 0, frames = 17): void {
    this.show({ r: mul(turn("z", 3 - 90 * quarter), SHOW[f]), x: 0.01, y: -0.01, distance: this.near * 1.05 }, state, frames);
  }
  scan(state: readonly number[]): void {
    for (const f of SCAN_ORDER) this.face(f, state);
  }
  /** Từ mặt cuối của lượt quét, xoay tay về góc nhìn thấy ba mặt. */
  settle(yaw: number, pitch: number, state: readonly number[]): Rot {
    const goal = mul(turn("x", pitch), mul(turn("y", yaw), FACE_ON));
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const mix = mul(turn("x", pitch * t), mul(turn("y", yaw * t), turn("x", -90 * (1 - t))));
      this.show({ r: k === 12 ? goal : mix, x: 0, y: 0, distance: 9 + (this.near - 9) * (1 - t) }, state, 1);
    }
    this.show({ r: goal, x: 0, y: 0, distance: 9 }, state, 20);
    return goal;
  }
  turnLayers(r: Rot, state: readonly number[], alg: string): void {
    for (const shot of perform(state, parse(alg), { base: { r, x: 0, y: 0, distance: 9 }, sway: 3, turnMs: 260, pauseMs: 200 })) this.show(shot.view, shot.state, 1, shot.layer);
  }
}

// Dựng vài trăm khung hình mỗi bài nên chạy lâu, nhất là khi máy đang bận.
describe("trang webcam, thử bằng webcam giả", { timeout: 60_000 }, () => {
  test("quét sáu mặt, xoay khối nghiêng rồi đọc công thức; webcam nhìn cùng hướng", () => {
    // Khoảng một phần mười số lượt đọc nhầm F2 (quay nửa vòng trong 0,4 giây), nên thử ba lượt chứ không trông vào một lượt may rủi.
    const start = applyMoves(solvedState(), parse(SCRAMBLE)), alg = "R U R' U' F2 L'";
    let right = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const s = new Session(scene(), "behind", seed);
      s.scan(start);
      expect(s.model.phase).toBe("track");
      expect(s.model.state).toEqual(start);
      const r = s.settle(-35, 28, start);
      expect(s.model.found).toBe(true);
      expect(s.model.holding).toEqual({ top: 0, front: 2 });
      // Khung vẽ lên hình nằm ngay chỗ khối, dù đã làm bớt rung.
      expect(Math.hypot(s.model.drawn!.x - s.model.pose!.x, s.model.drawn!.y - s.model.pose!.y)).toBeLessThan(2);
      s.turnLayers(r, start, alg);
      if (movesText(s.model.moves) === alg && sameCube(s.model.state!, applyMoves(start, parse(alg)))) right++;
    }
    expect(right).toBeGreaterThanOrEqual(2);
  }, 120_000);
  test("webcam đối diện: gọi tên bước theo phía người dùng", () => {
    const start = applyMoves(solvedState(), parse(SCRAMBLE)), s = new Session(scene(), "front", 2);
    s.scan(start);
    const r = s.settle(-35, 28, start);
    // Webcam thấy mặt xanh lá, nên người dùng đang nhìn mặt xanh dương.
    expect(s.model.holding).toEqual({ top: 0, front: 5 });
    s.turnLayers(r, start, "R U F");
    expect(movesText(s.model.moves)).toBe("L U B");
  });
  test("đưa mặt theo thứ tự bất kỳ; mặt đã chụp thì không chụp lại; chụp tay và chụp lại được", () => {
    const start = applyMoves(solvedState(), parse(SCRAMBLE)), s = new Session(scene(), "front", 3);
    s.face(1, start, 0, 40);
    expect(s.model.shots.map(Boolean)).toEqual([false, true, false, false, false, false]);
    expect(s.model.target).toBe(2);
    expect(s.model.seen).toEqual({ kind: "done", face: 1 });
    s.face(2, start);
    expect(s.model.target).toBe(5);
    s.model.retake(2);
    expect(s.model.target).toBe(2);
    s.face(2, start, 0, 2);
    expect(s.model.capture()).toBe(true);
    expect(s.model.target).toBe(5);
  });
  test("khối bóng không viền, có logo, cầm ở khoảng cách tự nhiên trong phòng bừa bộn, tay hơi run", () => {
    const start = applyMoves(solvedState(), parse(SCRAMBLE));
    const sc = scene({ ...GLOSSY, focal: (1.33 * 240) / 426, clutter: 21, tint: [1.08, 0.9, 0.68], fingers: 2, reach: 2.1 }), s = new Session(sc, "front", 8);
    for (const f of SCAN_ORDER) for (let i = 0; i < 30 && s.model.target === f; i++) {
      const t = s.time / 1000, r = mul(turn("z", 5 + 2 * Math.sin(3 * t)), mul(turn("x", 6 * Math.sin(2.3 * t)), SHOW[f]));
      s.show({ r, x: 0.12 + 0.012 * Math.sin(4 * t), y: 0.05, distance: 15 }, start, 1);
    }
    expect(s.model.phase).toBe("track");
    expect(s.model.state).toEqual(start);
  });
  test("đèn sáng làm màu rực lên, cam ngả vàng: mặt cam và xanh dương vẫn được chụp", () => {
    // Màu đọc được trên ảnh chụp thật; cam lúc này gần vàng hơn gần màu cam mẫu.
    const colors = [[226, 234, 240], [253, 50, 40], [0, 218, 165], [255, 206, 71], [255, 172, 34], [0, 88, 250]] as const;
    const start = applyMoves(solvedState(), parse("U")), s = new Session(scene({ ...GLOSSY, colors, focal: (1.33 * 240) / 426, clutter: 21, fingers: 2, reach: 2.1 }), "behind", 9);
    for (const f of [2, 1, 3, 5, 4, 0]) for (let i = 0; i < 45 && !s.model.shots[f] && s.model.phase === "scan"; i++)
      s.show({ r: mul(turn("z", 3), SHOW[f]), x: -0.33, y: -0.23, distance: 13 }, start, 1); // cầm lệch hẳn sang góc trái
    expect(s.model.phase).toBe("track");
    expect(s.model.state).toEqual(start);
  });
  test("cầm lệch một mặt thì tự xoay lại", () => {
    const start = applyMoves(solvedState(), parse(SCRAMBLE)), s = new Session(scene(), "front", 4);
    let rolled = -1;
    s.model.on("scanned", (e) => { rolled = e.rolled; });
    for (const f of SCAN_ORDER) s.face(f, start, f === 0 ? 1 : 0);
    expect(s.model.state).toEqual(start);
    expect(rolled).toBe(1);
  });
  test("màu sai thì sang bước sửa, sửa xong mới bám theo", () => {
    const start = applyMoves(solvedState(), parse(SCRAMBLE)), s = new Session(scene(), "front", 5);
    // Đưa mặt đỏ của một khối khác: mảnh không khớp nhau nữa.
    for (const f of SCAN_ORDER) s.face(f, f === 1 ? applyMoves(solvedState(), parse("F U2 B L' D")) : start);
    expect(s.model.phase).toBe("fix");
    expect(s.model.problem).not.toBeNull();
    s.model.acceptColors();
    expect(s.model.phase).toBe("fix");
    start.forEach((v, i) => s.model.paint(i, Math.floor(v / 9)));
    expect(s.model.problem).toBeNull();
    s.model.acceptColors();
    expect(s.model.phase).toBe("track");
    expect(s.model.state).toEqual(start);
  });
  test("tắt webcam giữa chừng rồi bật lại thì tìm lại được khối", () => {
    const start = applyMoves(solvedState(), parse(SCRAMBLE)), s = new Session(scene(), "behind", 6);
    s.scan(start);
    s.model.interrupt();
    expect(s.model.found).toBe(false);
    const r = mul(turn("x", 28), mul(turn("y", -35), FACE_ON));
    s.show({ r, x: 0.05, y: 0.03, distance: 9.5 }, start, 24);
    expect(s.model.found).toBe(true);
    expect(s.model.moves).toEqual([]);
    expect(s.model.state).toEqual(start);
  });
  test("bàn tay hoặc cảnh trống không bị nhận là khối", () => {
    const start = applyMoves(solvedState(), parse(SCRAMBLE)), s = new Session(scene(), "front", 7);
    s.scan(start);
    s.show({ r: FACE_ON, x: 3, y: 3, distance: 9 }, start, 45);
    expect(s.model.found).toBe(false);
    expect(s.model.state).toEqual(start);
  });
  /** Khối ra khỏi hình hơn bốn giây. */
  test("xoay cả một công thức PLL nhanh quá không đọc kịp: khối dừng lại là nhận ra, và danh sách bước tính lại từ đầu", () => {
    const start = applyMoves(solvedState(), parse("R U' R' U' R U R D R' U' R D' R' U2 R'")), s = new Session(scene({ ...GLOSSY }), "behind");
    let recognised = 0;
    s.model.on("recognised", () => recognised++);
    s.scan(start);
    const r = s.settle(-35, 28, start);
    expect(s.model.found).toBe(true);
    s.show({ r, x: 0, y: 0, distance: 9 }, solvedState(), 30);
    expect(recognised).toBe(1);
    expect(s.model.found).toBe(true);
    expect(sameCube(s.model.state!, solvedState())).toBe(true);
    expect(s.model.moves).toEqual([]);
  });
  const away = (s: Session, state: readonly number[]): void => s.show({ r: FACE_ON, x: 3, y: 3, distance: 9 }, state, 135);
  const after = (state: readonly number[], alg: string): readonly number[] => applyMoves(state, parse(alg));

  test("mất dấu lâu, khối đã bị xoay nhiều bước: đưa sáu mặt ra là web tự quét lại, không bấm gì", () => {
    const start = after(solvedState(), SCRAMBLE), s = new Session(scene(), "behind", 11), captured: number[] = [];
    s.scan(start);
    const r = s.settle(-35, 28, start);
    s.turnLayers(r, start, "R U");
    const next = after(start, "R U F2 L' D B R2");
    s.show({ r: FACE_ON, x: 3, y: 3, distance: 9 }, next, 60);
    expect(s.model.missing).toBe(true);
    expect(s.model.rescan).toBeNull();
    away(s, next);
    expect(s.model.rescan?.shots).toEqual([null, null, null, null, null, null]);
    let again = false;
    s.model.on("scanned", (e) => { again = e.again; });
    s.model.on("captured", (e) => captured.push(e.face));
    for (const f of [0, 4, 1, 3, 5, 2]) s.face(f, next); // thứ tự nào cũng được
    expect(captured).toEqual([0, 4, 1, 3, 5, 2]);
    expect(again).toBe(true);
    expect(s.model.rescan).toBeNull();
    expect(s.model.phase).toBe("track");
    expect(s.model.state).toEqual(next);
    expect(s.model.moves).toEqual([]);
  });
  test("thấy khối chập chờn mãi thì không được báo là đang bám tốt, và phải tự quét lại", () => {
    const start = applyMoves(solvedState(), parse(SCRAMBLE)), s = new Session(scene(), "behind", 15);
    s.scan(start);
    const r = s.settle(-35, 28, start), tracker = s.model["tracker"]!, update = tracker.update.bind(tracker);
    expect(s.model.wavering).toBe(false);
    let frame = 0;
    tracker.update = (f, t) => ({ ...update(f, t), found: frame++ % 9 < 5 }); // thấy 5 hình, mất 4 hình
    s.show({ r, x: 0, y: 0, distance: 9 }, start, 45);
    expect(s.model.wavering).toBe(true);
    expect(s.model.rescan).toBeNull();
    s.show({ r, x: 0, y: 0, distance: 9 }, start, 90);
    expect(s.model.rescan).not.toBeNull();
  });
  test("lỡ vài bước: đưa ba mặt rồi cầm nghiêng là web bám tiếp, khỏi đưa đủ sáu mặt", () => {
    const start = after(solvedState(), SCRAMBLE), s = new Session(scene(), "behind", 14);
    s.scan(start);
    const now = after(start, "R U F2 L'");
    away(s, now);
    for (const f of [0, 4, 1]) s.face(f, now);
    expect(s.model.rescan).not.toBeNull(); // mới là đoán, chưa bám được ở góc thấy hai mặt nên chưa chốt
    s.settle(-35, 28, now);
    s.show({ r: mul(turn("x", 28), mul(turn("y", -35), FACE_ON)), x: 0, y: 0, distance: 9 }, now, 30);
    expect(s.model.rescan).toBeNull();
    expect(s.model.found).toBe(true);
    expect(sameCube(s.model.state!, now)).toBe(true);
  });
  test("xoay khối giữa lúc web tự quét lại: các mặt đã chụp bị bỏ, kết quả vẫn đúng", () => {
    const start = after(solvedState(), SCRAMBLE), s = new Session(scene(), "front", 12);
    s.scan(start);
    const next = after(start, "F2 L' D B R2"), last = after(next, "F");
    away(s, next);
    for (const f of [0, 1, 3]) s.face(f, next);
    expect(s.model.rescan!.shots.filter(Boolean)).toHaveLength(3);
    s.face(1, last, 0, 40); // mặt này vừa khác đi ba ô
    expect(s.model.rescan!.shots.map(Boolean)).toEqual([false, true, false, false, false, false]);
    for (const f of [2, 5, 4, 0, 3]) s.face(f, last);
    expect(s.model.rescan).toBeNull();
    expect(s.model.state).toEqual(last);
  });
  test("cất khối đi rồi đem lại y nguyên thì bám tiếp, giữ các bước đã đọc", () => {
    const start = after(solvedState(), SCRAMBLE), s = new Session(scene(), "behind", 13);
    s.scan(start);
    const r = s.settle(-35, 28, start);
    s.turnLayers(r, start, "R U'");
    const now = after(start, "R U'");
    away(s, now);
    expect(s.model.rescan).not.toBeNull();
    expect(s.model.rescan!.shots.every((x) => x === null)).toBe(true); // cảnh trống không bị chụp nhầm
    s.show({ r, x: 0.04, y: 0.02, distance: 9.5 }, now, 60);
    expect(s.model.found).toBe(true);
    expect(s.model.rescan).toBeNull();
    expect(movesText(s.model.moves)).toBe("R U'");
    expect(sameCube(s.model.state!, now)).toBe(true);
  });
  test("nhìn rõ hơn mới biết đoán sai thì rút lại đúng những bước đó khỏi danh sách", () => {
    const start = after(solvedState(), SCRAMBLE), s = new Session(scene(), "behind", 5);
    s.scan(start);
    const r = s.settle(-35, 28, start), tracker = s.model["tracker"]!, view: View = { r, x: 0, y: 0, distance: 9 };
    const says = (undo: number, alg: string): string => {
      const { pose } = tracker;
      tracker.update = () => ({ found: true, pose, undo, moves: alg ? parse(alg) : [] });
      s.show(view, start, 1);
      return movesText(s.model.moves);
    };
    expect(says(0, "R")).toBe("R");
    expect(says(0, "R U")).toBe("R2 U"); // trên màn hình R R gộp thành R2, nhưng vẫn là hai lần báo
    expect(says(2, "")).toBe("R");
    expect(says(1, "F L")).toBe("F L");
    s.model.clearMoves();
    expect(says(1, "B")).toBe(""); // bước bị thay đã xoá khỏi danh sách rồi thì bước thay cho nó cũng thôi
    expect(says(0, "D")).toBe("D");
  });
});
