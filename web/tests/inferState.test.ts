import { describe, expect, test } from "vitest";
import { movesText, parseAlg } from "../src/models/cube/algorithm";
import { colorsOf } from "../src/models/cube/colors";
import { applyMoves, sameCube, solvedState } from "../src/models/cube/cube";
import { TURN } from "../src/models/vision/centers";
import { inferState } from "../src/models/vision/inferState";
import { random } from "./fakeCamera";

const after = (state: readonly number[], alg: string): readonly number[] => (alg ? applyMoves(state, parseAlg(alg).moves) : state);
const KNOWN = after(solvedState(), "D2 F2 U' R2 U B2 L2 U' R2 D' F' L B' D' U2 R' F U2 L2");
/** Đưa mấy mặt này ra; `quarters` là cầm xoay đi mấy phần tư vòng. */
function show(state: readonly number[], faces: readonly number[], quarters = 0): (number[] | null)[] {
  const colors = colorsOf(state);
  return [0, 1, 2, 3, 4, 5].map((f) => {
    if (!faces.includes(f)) return null;
    let cells = colors.slice(f * 9, f * 9 + 9);
    for (let k = 0; k < quarters; k++) cells = TURN.map((i) => cells[i]);
    return cells;
  });
}

describe("suy ra cả khối từ vài mặt", () => {
  test("lỡ tối đa bốn bước: ba mặt là đủ, cầm xoay chiều nào cũng được", () => {
    for (const [i, alg] of ["", "R", "R U", "F2 L'", "R U R'", "R U R' U'", "B2 D L F'"].entries()) {
      const now = after(KNOWN, alg), got = inferState(KNOWN, show(now, [0, 1, 2], i % 4));
      expect(got && sameCube(got.state, now)).toBe(true);
      expect(movesText(got!.moves)).toBe(alg);
    }
  });
  test("hai mặt thì chưa đủ để tin; năm bước thì phải có bốn mặt", () => {
    expect(inferState(KNOWN, show(after(KNOWN, "R U"), [0, 1]))).toBeNull();
    const now = after(KNOWN, "R U F' L D2");
    expect(inferState(KNOWN, show(now, [0, 1, 2]))).toBeNull();
    expect(sameCube(inferState(KNOWN, show(now, [0, 1, 2, 4]))!.state, now)).toBe(true);
  });
  test("xoay nhiều bước quá thì không đoán", () => {
    expect(inferState(KNOWN, show(after(KNOWN, "R U F2 L' D B R2 U' F"), [0, 1, 2, 4]))).toBeNull();
  });
  test("hai cách xoay cùng khớp thì không đoán", () => {
    // Chỉ đưa mặt trên, dưới và phải, không biết cầm chiều nào: U2 và D2 trông y hệt nhau.
    const faces = show(after(solvedState(), "U2"), [0, 3, 1]);
    expect(inferState(solvedState(), faces)).toBeNull();
  });
  test("khối đang nhớ được cầm theo hướng khác thì vẫn ra đúng khối", () => {
    const held = after(KNOWN, "x y'"), now = after(KNOWN, "R U'");
    expect(sameCube(inferState(held, show(now, [2, 3, 5]))!.state, now)).toBe(true);
  });
  test("một ô đọc sai: hầu như luôn đợi thêm mặt chứ không nhận nhầm", { timeout: 30_000 }, () => {
    const rng = random(5), now = after(KNOWN, "R U'");
    let wrong = 0;
    for (let k = 0; k < 60; k++) {
      const faces = show(now, [0, 1, 2]), cells = faces[k % 3]!, i = [0, 1, 2, 3, 5, 6, 7, 8][Math.floor(rng() * 8)];
      cells[i] = (cells[i] + 1 + Math.floor(rng() * 5)) % 6;
      if (inferState(KNOWN, faces)) wrong++;
    }
    expect(wrong).toBeLessThanOrEqual(1);
  });
});
