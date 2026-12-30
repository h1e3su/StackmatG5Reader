import { describe, expect, test } from "vitest";
import type { AccountData, Homework } from "../src/models/account/api";
import { apply, countChanges, diff, isEmpty, mergeLocal } from "../src/models/account/changes";
import { progressOf, stateOf } from "../src/models/account/ClassroomModel";
import { cleanData, DataStore } from "../src/models/DataStore";
import type { Penalty } from "../src/models/types";

const memory = () => {
  const all: Record<string, string> = {};
  return { all, getItem: (k: string) => all[k] ?? null, setItem: (k: string, v: string) => { all[k] = v; } };
};
/** Số ngẫu nhiên lặp lại được, để lỗi nào cũng dựng lại được. */
const dice = (seed: number) => (n: number): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 2 ** 32) * n);
};
/** Dữ liệu bất kỳ lấy từ một kho mã nhỏ, nên hai bản hay có dòng trùng mã. */
function random(roll: (n: number) => number): AccountData {
  const some = (n: number): number[] => Array.from({ length: n }, (_, i) => i).filter(() => roll(2));
  const ids = some(12);
  const list = [0, ...some(4).map((i) => i + 1)].map((s) => ({
    id: `s${s}`, name: `Phiên ${roll(3)}`,
    solves: ids.filter((i) => i % 5 === s).map((i) => ({ id: `v${i}`, ms: roll(3) * 1000, penalty: ([0, 2, -1] as Penalty[])[roll(3)], scramble: "", at: i })),
  }));
  const { settings } = cleanData({ settings: { hold: [300, 550][roll(2)] } });
  return {
    settings, sessions: { list, current: list[roll(list.length)].id },
    cfop: {
      algs: Object.fromEntries(some(3).map((i) => [`PLL-${i}`, some(3).map((a) => ({ id: `a${a}`, text: `R${a}`, note: "" }))]).filter(([, a]) => a.length)),
      status: Object.fromEntries(some(3).map((i) => [`PLL-${i}`, roll(2) ? "done" : "learning"])),
      custom: some(3).map((i) => ({ id: `OWN-${i}`, name: `H${roll(2)}`, base: "R" })),
    },
  } as AccountData;
}

describe("so sánh và trộn", () => {
  test("áp phần khác nhau vào bản cũ thì ra đúng bản mới", () => {
    const roll = dice(7);
    for (let i = 0; i < 400; i++) {
      const a = random(roll), b = random(roll), before = structuredClone(a);
      expect(apply(a, diff(a, b)), `lần ${i}`).toEqual(b);
      expect(a).toEqual(before);
      expect(isEmpty(diff(b, structuredClone(b)))).toBe(true);
    }
  });
  test("áp hai lần cũng như một lần", () => {
    const roll = dice(11);
    for (let i = 0; i < 200; i++) {
      const a = random(roll), c = diff(a, random(roll)), once = apply(a, c);
      expect(apply(once, c)).toEqual(once);
    }
  });
  test("một lượt giải mới chỉ gửi đúng lượt đó", () => {
    const a = random(dice(3)), b = structuredClone(a);
    b.sessions.list[0].solves.push({ id: "moi", ms: 9000.4, penalty: 0, scramble: "R", at: 99 });
    const c = diff(a, b);
    expect(countChanges(c)).toBe(1);
    expect(c.solves).toEqual([{ id: "moi", ms: 9000, penalty: 0, scramble: "R", at: 99, session: "s0" }]);
  });
  test("gộp dữ liệu trên máy: không mất gì của cả hai bên, gộp lại không thêm gì", () => {
    const roll = dice(5), solves = (d: AccountData): string[] => d.sessions.list.flatMap((s) => s.solves.map((v) => v.id)).sort();
    for (let i = 0; i < 200; i++) {
      const account = random(roll), local = random(roll), merged = mergeLocal(account, local);
      expect(solves(merged)).toEqual([...new Set([...solves(account), ...solves(local)])].sort());
      for (const side of [account, local]) for (const [id, algs] of Object.entries(side.cfop.algs))
        for (const a of algs) expect(merged.cfop.algs[id].filter((x) => x.text === a.text)).toHaveLength(1);
      expect(mergeLocal(merged, local)).toEqual(merged);
    }
  });
});

describe("dữ liệu theo tài khoản trong trình duyệt", () => {
  test("mỗi tài khoản một chỗ, giao diện đồng hồ dùng chung", () => {
    const storage = memory(), store = new DataStore(storage), saved: string[] = [];
    store.on("save", (part) => saved.push(part));
    store.data.settings.hold = 1000; store.save("settings");
    store.data.look.color = "#112233"; store.save("look");
    store.open("an");
    expect([store.data.settings.hold, store.data.look.color]).toEqual([300, "#112233"]);
    store.data.settings.hold = 550; store.save("settings");
    store.open(null);
    expect(store.data.settings.hold).toBe(1000);
    expect(Object.keys(storage.all).sort()).toEqual(["cubetimer.look", "cubetimer.settings", "cubetimer.u.an.settings"]);
    expect(saved).toEqual(["settings", "look", "settings"]);
  });
  test("hai dòng trùng mã trong file sao lưu được tách ra, không mất dòng nào", () => {
    const solve = { id: "a", ms: 1000, penalty: 0, scramble: "", at: 1 };
    const { list } = cleanData({ sessions: { list: [{ id: "s", name: "1", solves: [solve, solve] }, { id: "s", name: "2", solves: [solve] }] } }).sessions;
    expect(list.map((s) => s.solves.length)).toEqual([2, 1]);
    expect(new Set([...list.map((s) => s.id), ...list.flatMap((s) => s.solves.map((v) => v.id))]).size).toBe(5);
  });
});

test("tiến độ bài tập phía học sinh", () => {
  const base = { id: "h", classId: "c", className: "", title: "", note: "", createdAt: 10, algs: [], done: {} };
  const data = cleanData({
    sessions: { list: [{ id: "s", solves: [5, 10, 15, 20, 21].map((at) => ({ id: `v${at}`, ms: 1, penalty: at === 15 ? -1 : 0, at })) }] },
    cfop: { status: { "PLL-T": "done", "PLL-Y": "learning" } },
  });
  const timed: Homework = { ...base, kind: "solves", total: 3, dueAt: 20 };
  expect(progressOf(timed, data)).toBe(2);
  expect(progressOf({ ...timed, dueAt: null, total: 2 }, data)).toBe(2);
  const alg = (caseId: string) => ({ caseId, caseName: "", alg: "R" });
  expect(progressOf({ ...base, kind: "algs", total: 2, dueAt: null, algs: [alg("PLL-T"), alg("PLL-T"), alg("PLL-Y")] }, data)).toBe(1);
  expect([stateOf(timed, 2, 20), stateOf(timed, 2, 21), stateOf(timed, 3, 21)]).toEqual(["open", "late", "done"]);
});
