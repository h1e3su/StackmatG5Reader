import { describe, expect, test } from "vitest";
import { stageOf } from "../src/models/CfopModel";
import { invert, movesText, parseAlg, type Move } from "../src/models/cube/algorithm";
import { CASE_SEEDS } from "../src/models/cube/cases";
import { applyMoves, sameCube, solvedState } from "../src/models/cube/cube";
import { VLS_CASES } from "../src/models/cube/vlsCases";
import { appendMove, faceToward, fromUserSide, nearestGrip, regrip, renameMove } from "../src/models/vision/grip";
import { blend, angleBetween, IDENTITY, multiply, rotation, SQUARE_TURNS } from "../src/models/vision/pose";

const move = (text: string): Move => parseAlg(text).moves[0];
const LETTERS = [..."URFDLBMESurfdlb"];

describe("gọi tên bước theo hướng cầm", () => {
  test("đổi tên rồi xoay cả khối cho cùng kết quả với xoay theo trục của khối", () => {
    for (const grip of SQUARE_TURNS) for (const base of LETTERS) for (const n of [1, 2, 3]) {
      const turnTo = regrip(IDENTITY, grip), own: Move = { base, n };
      // Cầm lại rồi làm bước đã đổi tên, so với làm bước gốc rồi mới cầm lại.
      expect(applyMoves(solvedState(), [...turnTo, renameMove(own, grip)]), base + n).toEqual(applyMoves(solvedState(), [own, ...turnTo]));
    }
  });
  test("webcam đối diện: lớp bên phải trong ảnh là lớp bên trái của người dùng", () => {
    const grip = nearestGrip(fromUserSide(IDENTITY, true), null);
    expect(movesText(parseAlg("R U F' M").moves.map((m) => renameMove(m, grip)))).toBe("L U B' M'");
    expect(faceToward(grip, "F")).toBe(5);
    expect(faceToward(nearestGrip(fromUserSide(IDENTITY, false), null), "F")).toBe(2);
  });
  test("nghiêng quanh 45° thì không đổi hướng cầm liên tục", () => {
    const at = (deg: number) => rotation(0, (deg * Math.PI) / 180, 0);
    const start = nearestGrip(at(30), null);
    expect(nearestGrip(at(49), start)).toBe(start);
    expect(nearestGrip(at(60), start)).not.toBe(start);
  });
  test("mọi cách xoay cả khối đều viết được bằng tối đa hai bước", () => {
    for (const a of SQUARE_TURNS) for (const b of SQUARE_TURNS) {
      const moves = regrip(a, b);
      expect(moves.length).toBeLessThanOrEqual(2);
      if (a === b) expect(moves).toEqual([]); else expect(moves.length).toBeGreaterThan(0);
    }
  });
  test("gộp các bước cùng lớp", () => {
    const list = (text: string) => movesText(parseAlg(text).moves.reduce<readonly Move[]>(appendMove, []));
    expect(list("R U U R'")).toBe("R U2 R'");
    expect(list("R U U' R'")).toBe("");
    expect(list("y y R")).toBe("y y R");
    expect(appendMove([], move("U2"))).toEqual([move("U2")]);
  });
  test("làm mượt đi dần tới hướng đích", () => {
    const goal = multiply(rotation(0.4, 0, 0), rotation(0, 0.9, 0));
    expect(angleBetween(blend(IDENTITY, goal, 0.4), goal)).toBeCloseTo(angleBetween(IDENTITY, goal) * 0.6, 5);
  });
});

describe("nhận ra hình trên khối thật", () => {
  const REGRIP = ["", "x2", "y", "z", "x' y", "z' y2"];
  const CROSS_TURN = ["", "x", "x2", "x'", "z", "z'"]; // đổi màu nào nằm ở đáy
  const after = (...parts: string[]) => applyMoves(solvedState(), parts.filter(Boolean).flatMap((p) => parseAlg(p).moves));

  test("F2L, OLL, PLL với cross màu bất kỳ và cầm kiểu bất kỳ", () => {
    CASE_SEEDS.forEach((seed, i) => {
      const setup = movesText(invert(parseAlg(seed.alg).moves));
      // Trộn tầng trên trước như lúc giải thật; nếu không, nhìn từ màu đáy khác cũng ra một hình F2L.
      const top = seed.set === "F2L" ? "R U2 R' U' R U' R' F R U R' U' F' U" : seed.set === "OLL" ? "R U R' U' R' F R2 U' R' U' R U R' F' U2" : "";
      const stage = stageOf(after(CROSS_TURN[i % 6], top, setup, REGRIP[(i * 5) % 6]));
      expect(stage.kind, seed.id).toBe("case");
      if (stage.kind === "case") expect([stage.case.id, stage.also?.id], seed.id).toContain(seed.id);
    });
  });
  test("mọi hình VLS", () => {
    for (const c of VLS_CASES) {
      const stage = stageOf(after("x2", c.setup));
      expect(stage.kind === "case" && [stage.case.id, stage.also?.id], c.id).toContain(c.id);
    }
  });
  test("đã giải, còn xoay lớp trên, và chưa tới F2L", () => {
    expect(stageOf(after("y"))).toEqual({ kind: "solved" });
    expect(stageOf(after("U'"))).toEqual({ kind: "align" });
    expect(stageOf(after("R U2 F' L D2 B R2 U' F L2 D"))).toEqual({ kind: "other" });
  });
  test("so khối không kể hướng cầm", () => {
    expect(sameCube(after("R U F"), after("R U F", "x y'"))).toBe(true);
    expect(sameCube(after("R U F"), after("R U F'"))).toBe(false);
  });
});
