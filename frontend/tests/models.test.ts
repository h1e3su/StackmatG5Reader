import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CfopModel } from "../src/models/CfopModel";
import { VLS_PLAIN_INSERT } from "../src/models/cube/vlsCases";
import { BackupError, DataStore, type KeyValueStore } from "../src/models/DataStore";
import { SessionModel } from "../src/models/SessionModel";
import { SettingsModel } from "../src/models/SettingsModel";
import { formatSolve, formatTime, summarize } from "../src/models/stats";
import { ABANDON_MS, TimerModel, type TimerResult } from "../src/models/TimerModel";
import type { Penalty, Solve } from "../src/models/types";
import { voiceOrder } from "../src/models/voices";

const memory = (init: Record<string, string> = {}): KeyValueStore & { all: Record<string, string> } => {
  const all = { ...init };
  return { all, getItem: (k) => all[k] ?? null, setItem: (k, v) => { all[k] = v; } };
};
const solves = (...ms: number[]): Solve[] => ms.map((t, i) => ({ id: String(i), ms: t, penalty: 0, scramble: "", at: 0 }));

describe("thống kê", () => {
  test("định dạng thời gian", () => {
    expect([0, 9087, 62045, Infinity, null].map(formatTime)).toEqual(["0.000", "9.087", "1:02.045", "DNF", "–"]);
    expect(formatSolve({ ms: 10000, penalty: 2 })).toBe("12.000+");
    expect(formatSolve({ ms: 10000, penalty: -1 })).toBe("DNF (10.000)");
  });
  test("ao5 bỏ nhanh nhất và chậm nhất, tính cả +2 và DNF", () => {
    const ao5 = (s: Solve[]) => summarize(s).rows[1].now;
    const s = solves(10000, 11000, 12000, 13000, 20000);
    expect(ao5(s)).toBe(12000);
    s[0].penalty = -1; // một DNF bị bỏ như lượt chậm nhất
    expect(ao5(s)).toBe(15000);
    s[1].penalty = -1; // hai DNF thì ao5 là DNF
    expect(ao5(s)).toBe(Infinity);
    expect(ao5(solves(1, 2, 3, 4))).toBeNull();
    const p = solves(10000, 10000, 10000, 10000, 10000);
    p[1].penalty = p[2].penalty = 2;
    expect(ao5(p)).toBe(Math.round(32000 / 3));
  });
  test("ao100 bỏ 5 lượt mỗi đầu, trung bình bỏ qua DNF", () => {
    const s = solves(...Array.from({ length: 100 }, (_, i) => (i + 1) * 100));
    expect(summarize(s).rows[3].now).toBe(5050);
    s[99].penalty = -1;
    expect(summarize(s)).toMatchObject({ mean: 5000, done: 99, count: 100 });
    expect(summarize([]).mean).toBeNull();
  });
});

describe("TimerModel", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = (hold = 300, inspection = false) => {
    const timer = new TimerModel(() => ({ hold, inspection }));
    const results: TimerResult[] = [];
    timer.on("finish", (r) => results.push(r));
    return { timer, results };
  };
  test("giữ đủ lâu mới chạy, bấm lần nữa để dừng", () => {
    const { timer, results } = setup();
    timer.press(0); vi.advanceTimersByTime(100); timer.release(100);
    expect(timer.phase).toBe("idle");
    timer.press(200); vi.advanceTimersByTime(300);
    expect(timer.phase).toBe("ready");
    timer.release(600); timer.press(9687);
    expect([timer.phase, results]).toEqual(["lock", [{ ms: 9087, penalty: 0 }]]);
    timer.release(9700);
    expect(timer.phase).toBe("idle");
  });
  test.each<[number, Penalty]>([[14000, 0], [16000, 2], [18000, -1]])("quan sát %i ms thì phạt %i", (waited, penalty) => {
    const { timer, results } = setup(0, true);
    timer.press(0); timer.release(0);
    expect([timer.phase, timer.inspecting]).toEqual(["inspect", true]);
    timer.press(waited); timer.release(waited);
    timer.press(waited + 5000);
    expect(results).toEqual([{ ms: 5000, penalty }]);
    expect(timer.inspecting).toBe(false);
  });
  test("huỷ được khi chuẩn bị, không huỷ được khi đang chạy", () => {
    const { timer, results } = setup(300, true);
    timer.press(0); timer.release(0); timer.press(10); timer.cancel();
    vi.advanceTimersByTime(1000);
    expect([timer.phase, timer.inspecting]).toEqual(["idle", false]);
    const run = setup(0).timer;
    run.press(0); run.release(0); run.cancel();
    expect(run.phase).toBe("run");
    expect(results).toEqual([]);
  });
  const listen = (timer: TimerModel): (number | string)[] => {
    const heard: (number | string)[] = [];
    timer.on("call", (s) => heard.push(s));
    timer.on("abandon", () => heard.push("bỏ"));
    return heard;
  };
  test("quan sát thì nhắc lúc 8 giây và 12 giây, kể cả khi đang giữ phím", () => {
    const { timer } = setup(0, true), heard = listen(timer);
    timer.inspect(performance.now());
    vi.advanceTimersByTime(7999);
    expect(heard).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(heard).toEqual([8]);
    timer.press(performance.now());
    vi.advanceTimersByTime(4000);
    expect(heard).toEqual([8, 12]);
  });
  test("bắt đầu giải hay huỷ rồi thì không nhắc nữa", () => {
    const { timer } = setup(0, true), heard = listen(timer);
    timer.inspect(performance.now());
    timer.press(performance.now()); timer.release(performance.now());
    vi.advanceTimersByTime(60000);
    expect([timer.phase, heard]).toEqual(["run", []]);
    timer.press(performance.now()); timer.release(performance.now());
    timer.inspect(performance.now());
    timer.cancel();
    vi.advanceTimersByTime(60000);
    expect(heard).toEqual([]);
  });
  test("bỏ lượt quan sát bị quên, nhưng không bỏ khi đang đặt tay", () => {
    const { timer } = setup(0, true), heard = listen(timer);
    timer.inspect(performance.now());
    vi.advanceTimersByTime(ABANDON_MS);
    expect([timer.phase, timer.inspecting, heard]).toEqual(["idle", false, [8, 12, "bỏ"]]);
    timer.inspect(performance.now());
    vi.advanceTimersByTime(ABANDON_MS - 100);
    timer.press(performance.now());
    vi.advanceTimersByTime(1000);
    expect([timer.phase, timer.inspecting]).toEqual(["ready", true]);
  });
  test("inspect chỉ có tác dụng khi đang chờ và đã bật quan sát", () => {
    const off = setup(0, false).timer;
    off.inspect(0);
    expect(off.phase).toBe("idle");
    const { timer } = setup(0, true);
    timer.inspect(0); timer.inspect(5000);
    expect(timer.inspected(6000)).toBe(6000);
  });
});

test("chọn giọng đọc: tiếng Việt trước, giọng trên máy trước, bỏ tiếng khác", () => {
  const voice = (lang: string, localService: boolean) => ({ lang, localService });
  const all = [voice("en-US", false), voice("fr-FR", true), voice("en-GB", true), voice("vi-VN", false), voice("vi-VN", true)];
  expect(voiceOrder(all).map((v) => `${v.lang} ${v.localService}`)).toEqual(["vi-VN true", "vi-VN false", "en-GB true", "en-US false"]);
  expect(voiceOrder([voice("ja-JP", true)])).toEqual([]);
});

describe("SessionModel", () => {
  test("ghi, phạt, xoá rồi hoàn tác đúng vị trí, lưu xuống bộ nhớ", () => {
    const kv = memory();
    const m = new SessionModel(new DataStore(kv));
    const ids = [1000, 2000, 3000].map((t) => m.addSolve(t, 0, "R U").id);
    m.setPenalty(ids[1], 2);
    const removed = m.removeSolve(ids[1])!;
    expect(m.current.solves.map((s) => s.ms)).toEqual([1000, 3000]);
    removed.undo();
    expect(m.current.solves.map((s) => [s.ms, s.penalty])).toEqual([[1000, 0], [2000, 2], [3000, 0]]);
    expect(new SessionModel(new DataStore(kv)).current.solves).toEqual(m.current.solves);
  });
  test("luôn còn ít nhất một phiên", () => {
    const m = new SessionModel(new DataStore(memory()));
    m.deleteCurrent();
    expect(m.list).toHaveLength(1);
    m.create("OH");
    expect(m.current.name).toBe("OH");
    m.deleteCurrent();
    expect(m.list.map((s) => s.name)).toEqual(["Phiên 1"]);
  });
});

describe("CfopModel", () => {
  const model = (kv = memory()) => new CfopModel(new DataStore(kv));
  test("một hình có nhiều công thức; đổi công thức chính, sửa, xoá, hoàn tác", () => {
    const kv = memory(), m = model(kv);
    expect(m.addAlg("OLL-26", "RU2R'U'RU'R'")).toBe(true);
    expect(m.addAlg("OLL-26", "R' U' R U' R' U2 R", " tay phải ")).toBe(true);
    expect(m.addAlg("OLL-26", "R U2 R' U' R U' R'")).toBe(false);
    const texts = () => m.algs("OLL-26").map((a) => a.text);
    m.makeMain("OLL-26", m.algs("OLL-26")[1].id);
    expect(texts()).toEqual(["R' U' R U' R' U2 R", "R U2 R' U' R U' R'"]);
    expect(m.algs("OLL-26")[0].note).toBe("tay phải");
    expect(m.updateAlg("OLL-26", m.algs("OLL-26")[0].id, "R U2 R' U' R U' R'", "")).toBe(false);
    expect(m.updateAlg("OLL-26", m.algs("OLL-26")[0].id, "L' U' L U' L' U2 L", "")).toBe(true);
    const undo = m.removeAlg("OLL-26", m.algs("OLL-26")[0].id);
    expect(texts()).toHaveLength(1);
    undo();
    expect(texts()).toEqual(["L' U' L U' L' U2 L", "R U2 R' U' R U' R'"]);
    expect(model(kv).algs("OLL-26")).toEqual(m.algs("OLL-26"));
  });
  test("nhận ra hình từ công thức và chỉ ra khi nhập nhầm hình", () => {
    const m = model();
    expect(m.recognize("R U R' U' R' F R2 U' R' U' R U R' F'")).toMatchObject({ kind: "known", case: { id: "PLL-T" }, verdict: { kind: "ok" } });
    expect(m.recognize("(R U R' U')2 F").kind).toBe("unknown");
    expect(m.recognize("R R'").kind).toBe("nothing");
    expect(m.recognize("R Q").kind).toBe("error");
    expect(m.verdict(m.find("OLL-26")!, "R U R' U R U2 R'")).toMatchObject({ kind: "wrong", other: { id: "OLL-27" } });
    expect(m.verdict(m.find("OLL-26")!, "R' U' R U' R' U2 R")).toEqual({ kind: "turn", before: "U'" });
  });
  test("công thức VLS cũng giải F2L 1, nên báo cả hai hình", () => {
    const m = model(), winter = "R U R' U' R U' R'"; // chèn cặp rồi OLL 26, đã rút gọn
    const r = m.recognize(winter);
    expect(r).toMatchObject({ kind: "known", case: { set: "VLS", type: "VLS" }, verdict: { kind: "ok" }, also: { id: "F2L-1" } });
    expect(m.recognize("U R U' R'")).toMatchObject({ kind: "known", case: { id: "F2L-1" }, also: { id: VLS_PLAIN_INSERT } });
    expect(m.recognize("R U R'")).toMatchObject({ kind: "known", case: { id: "F2L-4" }, also: null });
    if (r.kind !== "known") throw new Error();
    expect(r.case.group).toContain("Winter Variation");
    expect(m.verdict(m.find("F2L-1")!, winter).kind).not.toBe("wrong");
    expect(m.verdict(m.find("VLS-000-222")!, winter)).toMatchObject({ kind: "wrong", other: { id: r.case.id } });
    expect(m.verdict(m.find("VLS-000-222")!, "R U' R'")).toMatchObject({ kind: "wrong", other: { id: VLS_PLAIN_INSERT } });
    expect(m.verdict(m.find("F2L-4")!, winter)).toMatchObject({ kind: "wrong", other: { id: "F2L-1" } });
  });
  test("VLS không có công thức gợi ý, chỉ chứa công thức tự nhập", () => {
    const m = model();
    expect(m.cases("VLS")).toHaveLength(216);
    expect([m.fillable("VLS"), m.fillable("PLL")]).toEqual([0, 21]);
    expect(m.addAlg(VLS_PLAIN_INSERT, "R U' R'")).toBe(true);
    expect(m.algs(VLS_PLAIN_INSERT).map((a) => a.text)).toEqual(["R U' R'"]);
  });
  test("hình riêng: tạo, đổi tên, xoá, hoàn tác", () => {
    const m = model();
    const id = m.createCustom("Lạ", "(R U R' U')2 F", "");
    m.setStatus(id, "learning");
    m.renameCustom(id, "Lạ 2");
    expect(m.cases("OWN").map((c) => c.name)).toEqual(["Lạ 2"]);
    expect(m.verdict(m.find(id)!, m.algs(id)[0].text)).toEqual({ kind: "ok" });
    const undo = m.removeCustom(id);
    expect([m.find(id), m.algs(id).length]).toEqual([null, 0]);
    undo();
    expect([m.find(id)?.name, m.status(id)]).toEqual(["Lạ 2", "learning"]);
  });
  test("điền gợi ý chỉ vào hình trống", () => {
    const m = model();
    m.addAlg("PLL-T", "R U R' U' R' F R2 U' R' U' R U R' F'", "của tôi");
    const { count, undo } = m.fillSuggestions("PLL");
    expect([count, m.algs("PLL-T")[0].note, m.algs("PLL-H").length]).toEqual([20, "của tôi", 1]);
    undo();
    expect(m.algs("PLL-H")).toHaveLength(0);
  });
});

describe("DataStore", () => {
  test("đọc được dữ liệu của bản web đầu tiên", () => {
    const old = { current: "a", list: [{ id: "a", name: "S", solves: [{ id: "1", t: 1234, p: 2, s: "R", d: 5 }] }] };
    const store = new DataStore(memory({ "cubetimer.sessions": JSON.stringify(old) }));
    expect(store.data.sessions.list[0].solves).toEqual([{ id: "1", ms: 1234, penalty: 2, scramble: "R", at: 5 }]);
  });
  test("sao lưu rồi khôi phục giữ nguyên dữ liệu, từ chối file lạ", () => {
    const store = new DataStore(memory());
    new SessionModel(store).addSolve(1234, 2, "R U");
    new CfopModel(store).addAlg("OLL-1", "R U", "n");
    new SettingsModel(store).update({ inspection: true });
    expect(DataStore.parseBackup(store.exportBackup())).toEqual(store.data);
    expect(() => DataStore.parseBackup("abc")).toThrow(BackupError);
    expect(() => DataStore.parseBackup('{"x":1}')).toThrow(BackupError);
  });
  test("bỏ dữ liệu sai kiểu, giữ lại bản gốc nếu hỏng", () => {
    const kv = memory({ "cubetimer.cfop": "{hỏng", "cubetimer.settings": '{"hold":12,"inspection":"yes","theme":"dark"}' });
    const store = new DataStore(kv);
    expect(store.data.settings).toEqual({ hold: 300, inspection: false, speakInspection: true, hideRunning: false, cameraSide: "front" });
    expect(kv.all["cubetimer.cfop.hong"]).toBe("{hỏng");
  });
  test("tab khác vừa ghi thì đọc lại; ghi lỗi thì báo", () => {
    const kv = memory(), a = new DataStore(kv), b = new DataStore(kv);
    new SessionModel(a).addSolve(1000, 0, "");
    b.syncFromOutside("cubetimer.sessions");
    expect(new SessionModel(b).current.solves).toHaveLength(1);
    const errors: string[] = [];
    const full = new DataStore({ getItem: () => null, setItem: () => { throw new Error("đầy"); } });
    full.on("error", (e) => errors.push(e));
    new SessionModel(full).addSolve(1, 0, "");
    expect(errors).toEqual(["write"]);
  });
});
