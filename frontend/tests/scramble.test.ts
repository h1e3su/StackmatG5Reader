import { describe, expect, test, vi } from "vitest";
import { parseAlg } from "../src/models/cube/algorithm";
import { applyMoves, solvedState } from "../src/models/cube/cube";
import { randomCube, scrambleFor, type CubieCube } from "../src/models/cube/twoPhase";
import { ScrambleModel, type ScrambleWorker } from "../src/models/ScrambleModel";

// Ô của từng mảnh theo quy ước U R F D L B, dùng để đối chiếu với bộ mô phỏng nhãn dán.
const F: Record<string, number> = { U: 0, R: 9, F: 18, D: 27, L: 36, B: 45 };
const at = (name: string) => F[name[0]] + Number(name[1]) - 1;
const CORNERS = ["U9 R1 F3", "U7 F1 L3", "U1 L1 B3", "U3 B1 R3", "D3 F9 R7", "D1 L9 F7", "D7 B9 L7", "D9 R9 B7"].map((s) => s.split(" ").map(at));
const EDGES = ["U6 R2", "U8 F2", "U4 L2", "U2 B2", "D6 R8", "D2 F8", "D4 L8", "D8 B8", "F6 R4", "F4 L6", "B6 L4", "B4 R6"].map((s) => s.split(" ").map(at));
function stickers(c: CubieCube): number[] {
  const out = [...solvedState()];
  c.cp.forEach((piece, i) => { for (let n = 0; n < 3; n++) out[CORNERS[i][(n + c.co[i]) % 3]] = CORNERS[piece][n]; });
  c.ep.forEach((piece, i) => { for (let n = 0; n < 2; n++) out[EDGES[i][(n + c.eo[i]) % 2]] = EDGES[piece][n]; });
  return out;
}

describe("scramble random-state", () => {
  test("scramble dẫn tới đúng trạng thái đã chọn, gọn và không có bước thừa", () => {
    const lengths: number[] = [];
    for (let i = 0; i < 60; i++) {
      const target = randomCube();
      const text = scrambleFor(target);
      const { moves } = parseAlg(text);
      expect(applyMoves(solvedState(), moves), text).toEqual(stickers(target));
      lengths.push(moves.length);
      for (let k = 1; k < moves.length; k++) expect(moves[k].base, text).not.toBe(moves[k - 1].base);
    }
    expect(Math.max(...lengths)).toBeLessThanOrEqual(23);
  }, 30_000);

  test("trạng thái được chọn đều: mỗi mảnh ở mỗi vị trí với tần suất gần bằng nhau", { timeout: 30_000 }, () => {
    const N = 24_000;
    const corner = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
    const edge = Array.from({ length: 12 }, () => new Array<number>(12).fill(0));
    const twist = [0, 0, 0];
    let flipped = 0;
    for (let i = 0; i < N; i++) {
      const c = randomCube();
      c.cp.forEach((p, k) => corner[k][p]++);
      c.ep.forEach((p, k) => edge[k][p]++);
      twist[c.co[7]]++;
      flipped += c.eo[11];
    }
    // Sai lệch cho phép: 6 độ lệch chuẩn.
    const near = (count: number, p: number) => Math.abs(count - N * p) < 6 * Math.sqrt(N * p * (1 - p));
    expect(corner.flat().every((n) => near(n, 1 / 8))).toBe(true);
    expect(edge.flat().every((n) => near(n, 1 / 12))).toBe(true);
    expect(twist.every((n) => near(n, 1 / 3)) && near(flipped, 1 / 2)).toBe(true);
  });
});

describe("ScrambleModel", () => {
  const setup = () => {
    const worker: ScrambleWorker = { postMessage: vi.fn(), onmessage: null, onerror: null };
    const model = new ScrambleModel(worker);
    const seen: (string | null)[] = [];
    model.on("change", (s) => seen.push(s));
    const reply = (text: string) => worker.onmessage!({ data: text } as MessageEvent<string>);
    return { worker, model, seen, reply };
  };
  test("luôn có sẵn một scramble cho lượt sau", () => {
    const { worker, model, seen, reply } = setup();
    reply("A"); reply("B");
    model.next();
    expect(seen).toEqual(["A", "B"]);
    expect(worker.postMessage).toHaveBeenCalledTimes(3);
  });
  test("bấm liên tục khi chưa kịp tạo thì chờ, không xin thừa", () => {
    const { worker, model, seen, reply } = setup();
    reply("A");
    model.next(); model.next(); model.next();
    reply("B"); reply("C");
    expect(seen).toEqual(["A", null, "B"]);
    expect(worker.postMessage).toHaveBeenCalledTimes(3);
    model.next();
    expect(model.current).toBe("C");
  });
});
