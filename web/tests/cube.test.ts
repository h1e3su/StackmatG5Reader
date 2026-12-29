import { describe, expect, test } from "vitest";
import { AlgError, invert, movesText, parseAlg } from "../src/models/cube/algorithm";
import { CASE_SEEDS } from "../src/models/cube/cases";
import { applyMoves, checkAlg, identify, identifyLastSlot, pictureOf, solvedState, type CaseType } from "../src/models/cube/cube";
import { VLS_CASES, VLS_PLAIN_INSERT } from "../src/models/cube/vlsCases";

const idOf = (alg: string) => identify(parseAlg(alg).moves);
const byKey = new Map(CASE_SEEDS.map((c) => { const r = idOf(c.alg); return [r.type + r.key, c.id]; }));
const nameOf = (alg: string) => { const r = idOf(alg); return byKey.get(r.type + r.key) ?? r.type; };
const seed = (id: string) => CASE_SEEDS.find((c) => c.id === id)!;
const check = (id: string, alg: string) => {
  const r = checkAlg(pictureOf(parseAlg(seed(id).alg).moves).state, seed(id).set as CaseType, parseAlg(alg).moves);
  return r.ok ? `ok ${movesText(r.pre)}`.trim() : "sai";
};

describe("dữ liệu CFOP", () => {
  test("đủ 41 F2L, 57 OLL, 21 PLL và không hình nào trùng", () => {
    const n: Record<string, number> = {};
    for (const c of CASE_SEEDS) {
      expect(idOf(c.alg).type, c.id).toBe(c.set);
      n[c.set] = (n[c.set] ?? 0) + 1;
    }
    expect(n).toEqual({ F2L: 41, OLL: 57, PLL: 21 });
    expect(byKey.size).toBe(119);
  });
  test("công thức gợi ý giải đúng hình của nó, không cần bước trước", () => {
    for (const c of CASE_SEEDS) expect(check(c.id, c.alg), c.id).toBe("ok");
  });
  test("công thức của hình này không giải được hình khác", () => {
    const parsed = CASE_SEEDS.map((c) => ({ ...c, moves: parseAlg(c.alg).moves }))
      .map((c) => ({ ...c, state: pictureOf(c.moves).state }));
    const wrong: string[] = [];
    for (const a of parsed) for (const b of parsed)
      if (a !== b && a.set === b.set && checkAlg(a.state, a.set, b.moves).ok) wrong.push(`${b.id} trên ${a.id}`);
    expect(wrong).toEqual([]);
  });
  test("chuỗi bước tạo hình dẫn tới đúng hình đang vẽ", () => {
    for (const c of CASE_SEEDS) {
      const p = pictureOf(parseAlg(c.alg).moves);
      expect(identify(parseAlg(c.alg).moves).key, c.id).toBeTruthy();
      expect(checkAlg(applyMoves(solvedState(), p.setup), c.set, parseAlg(c.alg).moves).ok, c.id).toBe(true);
    }
  });
});

describe("VLS", () => {
  const insert = parseAlg("R U' R'").moves;
  test("đủ 216 hình, không trùng, 8 nhóm cạnh mỗi nhóm 27 hình", () => {
    expect(new Set(VLS_CASES.map((c) => c.id)).size).toBe(216);
    expect(new Set(VLS_CASES.map((c) => c.key)).size).toBe(216);
    const groups = [...new Set(VLS_CASES.map((c) => c.group))];
    expect(groups.map((g) => VLS_CASES.filter((c) => c.group === g).length)).toEqual(Array(8).fill(27));
  });
  test("chuỗi bước tạo ra đúng hình đang vẽ, R U' R' chèn được cặp ở mọi hình", () => {
    for (const c of VLS_CASES) {
      expect(applyMoves(solvedState(), parseAlg(c.setup).moves), c.id).toEqual(c.state);
      expect(checkAlg(c.state, "F2L", insert), c.id).toEqual({ ok: true, pre: [] });
      expect(checkAlg(c.state, "VLS", insert).ok, c.id).toBe(c.id === VLS_PLAIN_INSERT);
    }
  });
  test("nhận đúng hình từ công thức, công thức của hình khác thì bị từ chối", () => {
    VLS_CASES.forEach((c, i) => {
      const solution = invert(parseAlg(c.setup).moves);
      expect(identifyLastSlot(solution)?.key, c.id).toBe(c.key);
      expect(checkAlg(c.state, "VLS", solution), c.id).toEqual({ ok: true, pre: [] });
      for (const step of [1, 5, 27, 100])
        expect(checkAlg(VLS_CASES[(i + step) % 216].state, "VLS", solution).ok, c.id).toBe(false);
    });
  });
});

describe("nhận dạng và kiểm tra công thức", () => {
  test.each([
    ["PLL-Ua", "R U' R U R U R U' R' U' R2"], ["PLL-Ub", "R2 U R U R' U' R' U' R' U R'"],
    ["PLL-Aa", "l' U R' D2 R U' R' D2 R2"], ["PLL-Ra", "R U R' F' R U2 R' U2 R' F R U R U2 R'"],
    ["PLL-Rb", "R' U2 R U2 R' F R U R' U' R' F' R2"], ["PLL-Ja", "R' U L' U2 R U' R' U2 R L"],
    ["PLL-V", "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2"], ["PLL-Z", "M' U M2 U M2 U M' U2 M2"],
    ["OLL-26", "R' U' R U' R' U2 R"], ["OLL-45", "F (R U R' U') F'"], ["OLL-27", "L' U2 L U L' U L"],
    ["F2L-4", "L U L'"], ["F2L-3", "y' R' U' R"],
  ])("%s ← %s", (id, alg) => expect(nameOf(alg)).toBe(id));

  test("báo bước cần làm trước khi công thức viết cho góc khác", () => {
    expect(check("OLL-26", "R' U' R U' R' U2 R")).toBe("ok U'");
    expect(check("OLL-27", "R' U' R U' R' U2 R")).toBe("sai");
    expect(check("F2L-4", "L U L'")).toBe("ok y2");
    expect(check("F2L-3", "y' R' U' R")).toBe("ok");
  });
});

describe("đọc công thức", () => {
  const text = (s: string) => parseAlg(s).text;
  test("chuẩn hoá các kiểu viết", () => {
    expect(text("RUR'U'")).toBe("R U R' U'");
    expect(text("R U R’ U’")).toBe("R U R' U'");
    expect(text("(RUR'U')2 Rw2' M2'")).toBe("(R U R' U')2 Rw2 M2");
    expect(parseAlg("(R U R' U')3").moves).toHaveLength(12);
    expect(text("R3 R'2 [f R]")).toBe("R' R2 (f R)");
  });
  test.each(["", "R U Q", "(R U", "R U)", "R5", "()", "abc"])("từ chối “%s”", (s) =>
    expect(() => parseAlg(s)).toThrow(AlgError));
  test("các hoán vị cơ bản", () => {
    const identity = (alg: string, times: number) => {
      const moves = Array.from({ length: times }, () => parseAlg(alg).moves).flat();
      return applyMoves(solvedState(), moves).every((v, i) => v === i);
    };
    expect([identity("R U R' U'", 6), identity("R U R' U'", 3)]).toEqual([true, false]);
    expect([identity("R U", 105), identity("R U", 35)]).toEqual([true, false]);
    for (const alg of ["r R' M", "x R' M L", "y U' E D", "z F' S' B"]) expect(identity(alg, 1), alg).toBe(true);
  });
});
