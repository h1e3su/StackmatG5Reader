import { AlgError, movesText, parseAlg, type Move } from "./cube/algorithm";
import { CASE_SEEDS } from "./cube/cases";
import { checkAlg, classify, classifyLastSlot, identify, identifyLastSlot, pictureOf, sameCube, solvedState, withBottom, type CaseType, type Classification, type CubeState } from "./cube/cube";
import { VLS_CASES, VLS_PLAIN_INSERT } from "./cube/vlsCases";
import { newId, type DataStore } from "./DataStore";
import { Observable } from "./Observable";
import type { Alg, CfopData, LearnStatus } from "./types";

export type CaseSet = "F2L" | "OLL" | "PLL" | "VLS" | "OWN";
export const CASE_SETS: readonly CaseSet[] = ["F2L", "OLL", "PLL", "VLS", "OWN"];

export interface CfopCase {
  id: string;
  set: CaseSet;
  name: string;
  group: string;
  /** Công thức gợi ý, đã chuẩn hoá; VLS và hình riêng thì không có. */
  suggestion: string | null;
  type: CaseType;
  key: string;
  state: CubeState;
  /** Chuỗi bước tạo ra hình từ khối đã giải. */
  setup: string;
}
export type Verdict =
  | { kind: "ok" }
  /** Đúng hình nhưng phải làm `before` trước, vì công thức viết cho góc khác. */
  | { kind: "turn"; before: string }
  /** Không giải được hình này; `other` là hình mà nó thật sự giải, nếu biết. */
  | { kind: "wrong"; other: CfopCase | null }
  | { kind: "error"; message: string };
export type Recognition =
  /** `also` là hình thứ hai mà công thức này cũng giải: mọi công thức VLS đều giải được F2L 1. */
  | { kind: "known"; case: CfopCase; verdict: Verdict; also: CfopCase | null }
  | { kind: "unknown"; preview: CfopCase }
  | { kind: "nothing" }
  | { kind: "error"; message: string };

/** Hình đang có trên khối thật; `bottom` là màu đáy (thứ tự U R F D L B). */
export type CubeStage =
  | { kind: "solved" }
  /** Chỉ còn xoay lớp trên cho khớp. */
  | { kind: "align" }
  | { kind: "case"; case: CfopCase; also: CfopCase | null; bottom: number }
  | { kind: "other" };

type CaseHeader = Pick<CfopCase, "id" | "set" | "name" | "group" | "suggestion">;
const OWN_GROUP = "Hình bạn tự tạo";

/** alg là công thức định nghĩa hình: nghịch đảo của nó tạo ra hình. */
function buildCase(header: CaseHeader, alg: string): CfopCase {
  const { moves } = parseAlg(alg);
  const { type, key } = identify(moves);
  const { state, setup } = pictureOf(moves);
  // Công thức không làm thay đổi khối thì không có hình; nơi gọi phải loại trước.
  return { ...header, type: type === "SOLVED" ? "OTHER" : type, key: type + key, state, setup: movesText(setup) };
}

const STANDARD: readonly CfopCase[] = [
  ...CASE_SEEDS.map(({ id, set, name, group, alg }) =>
    buildCase({ id, set, name, group, suggestion: parseAlg(alg).text }, alg)),
  ...VLS_CASES.map(({ key, ...c }): CfopCase => ({ ...c, set: "VLS", type: "VLS", key: "VLS" + key, suggestion: null })),
];
const BY_KEY = new Map(STANDARD.map((c) => [c.key, c]));

/** Hình có sẵn ứng với một kết quả nhận dạng. Có hai hình thì `main` là hình hợp lý hơn. */
function match(found: Classification, lastSlot: () => Classification | null): { solved: boolean; main: CfopCase | null; also: CfopCase | null } {
  const known = BY_KEY.get(found.type + found.key) ?? null;
  const slot = found.type === "F2L" ? lastSlot() : null;
  const vls = (slot && BY_KEY.get(slot.type + slot.key)) ?? null;
  const [main, also] = vls && vls.id !== VLS_PLAIN_INSERT ? [vls, known] : [known, vls];
  return { solved: found.type === "SOLVED", main, also };
}

const lookUp = (moves: readonly Move[]) => match(identify(moves), () => identifyLastSlot(moves));

/** Càng về sau càng gần xong. */
const PROGRESS: readonly string[] = ["OTHER", "F2L", "OLL", "PLL"];
/** Thử cả sáu màu làm đáy, vì web không biết người dùng làm cross màu nào. */
export function stageOf(state: CubeState): CubeStage {
  if (sameCube(state, solvedState())) return { kind: "solved" };
  const views = [0, 3, 2, 5, 1, 4].map((bottom) => {
    const seen = withBottom(state, bottom);
    return { bottom, seen, found: classify(seen) };
  });
  if (views.some((v) => v.found.type === "SOLVED")) return { kind: "align" };
  const best = views.reduce((a, b) => (PROGRESS.indexOf(b.found.type) > PROGRESS.indexOf(a.found.type) ? b : a));
  const { main, also } = match(best.found, () => classifyLastSlot(best.seen));
  return main ? { kind: "case", case: main, also, bottom: best.bottom } : { kind: "other" };
}

/** Công thức của người dùng cho từng hình, trạng thái học và các hình riêng. */
export class CfopModel extends Observable<{ change: undefined }> {
  private readonly verdicts = new Map<string, Verdict>();
  private readonly ownCases = new Map<string, CfopCase>();

  constructor(private readonly store: DataStore) {
    super();
    store.on("reload", () => this.emit("change", undefined));
  }
  private get data(): CfopData {
    return this.store.data.cfop;
  }

  // ---------- Đọc ----------
  cases(set: CaseSet): readonly CfopCase[] {
    return set === "OWN" ? this.own() : STANDARD.filter((c) => c.set === set);
  }
  find(id: string): CfopCase | null {
    return STANDARD.find((c) => c.id === id) ?? this.own().find((c) => c.id === id) ?? null;
  }
  algs(id: string): readonly Alg[] {
    return this.data.algs[id] ?? [];
  }
  status(id: string): LearnStatus {
    return this.data.status[id] ?? "new";
  }
  private own(): CfopCase[] {
    return this.data.custom.flatMap((c) => {
      const header: CaseHeader = { id: c.id, set: "OWN", name: c.name, group: OWN_GROUP, suggestion: null };
      const cached = this.ownCases.get(c.base);
      if (cached) return [{ ...cached, ...header }];
      try {
        const built = buildCase(header, c.base);
        this.ownCases.set(c.base, built);
        return [built];
      } catch (e) {
        if (e instanceof AlgError) return []; // file sao lưu bị sửa tay
        throw e;
      }
    });
  }

  /** Công thức này có giải đúng hình này không? */
  verdict(target: CfopCase, text: string): Verdict {
    const cacheKey = `${target.key}|${text}`;
    const cached = this.verdicts.get(cacheKey);
    if (cached) return cached;
    const result = this.judge(target, text);
    if (this.verdicts.size > 3000) this.verdicts.clear();
    this.verdicts.set(cacheKey, result);
    return result;
  }
  private judge(target: CfopCase, text: string): Verdict {
    try {
      const { moves } = parseAlg(text);
      const { ok, pre } = checkAlg(target.state, target.type, moves);
      if (ok) return pre.length ? { kind: "turn", before: movesText(pre) } : { kind: "ok" };
      const { main, also } = lookUp(moves);
      // Nếu công thức giải hai hình, chỉ ra hình cùng bộ với hình đang mở.
      return { kind: "wrong", other: also?.type === target.type ? also : main };
    } catch (e) {
      if (e instanceof AlgError) return { kind: "error", message: e.message };
      throw e;
    }
  }
  /** Từ một công thức bất kỳ, tìm ra hình mà nó giải. */
  recognize(text: string): Recognition {
    try {
      const { moves } = parseAlg(text);
      const { solved, main, also } = lookUp(moves);
      if (solved) return { kind: "nothing" };
      if (main) return { kind: "known", case: main, verdict: this.verdict(main, text), also };
      return { kind: "unknown", preview: buildCase({ id: "", set: "OWN", name: "Hình mới", group: OWN_GROUP, suggestion: null }, text) };
    } catch (e) {
      if (e instanceof AlgError) return { kind: "error", message: e.message };
      throw e;
    }
  }

  // ---------- Ghi. Công thức truyền vào phải đọc được, nếu không sẽ ném AlgError ----------
  /** Trả về false nếu hình đã có công thức này. */
  addAlg(caseId: string, text: string, note = ""): boolean {
    const clean = parseAlg(text).text;
    const list = this.data.algs[caseId] ?? [];
    if (list.some((a) => a.text === clean)) return false;
    this.data.algs[caseId] = [...list, { id: newId(), text: clean, note: note.trim() }];
    this.commit();
    return true;
  }
  updateAlg(caseId: string, algId: string, text: string, note: string): boolean {
    const clean = parseAlg(text).text;
    const list = this.data.algs[caseId] ?? [];
    if (list.some((a) => a.id !== algId && a.text === clean)) return false;
    this.data.algs[caseId] = list.map((a) => (a.id === algId ? { ...a, text: clean, note: note.trim() } : a));
    this.commit();
    return true;
  }
  makeMain(caseId: string, algId: string): void {
    const list = this.data.algs[caseId] ?? [];
    this.data.algs[caseId] = [...list.filter((a) => a.id === algId), ...list.filter((a) => a.id !== algId)];
    this.commit();
  }
  removeAlg(caseId: string, algId: string): () => void {
    return this.undoable(() => {
      const left = this.algs(caseId).filter((a) => a.id !== algId);
      if (left.length) this.data.algs[caseId] = left;
      else delete this.data.algs[caseId];
    });
  }
  setStatus(caseId: string, status: LearnStatus): void {
    if (status === "new") delete this.data.status[caseId];
    else this.data.status[caseId] = status;
    this.commit();
  }
  /** Số hình còn trống mà có sẵn công thức gợi ý. */
  fillable(set: CaseSet): number {
    return this.toFill(set).length;
  }
  /** Điền công thức gợi ý vào các hình còn trống của một bộ. */
  fillSuggestions(set: CaseSet): { count: number; undo: () => void } {
    const list = this.toFill(set);
    const undo = this.undoable(() => {
      for (const [id, text] of list) this.data.algs[id] = [{ id: newId(), text, note: "" }];
    });
    return { count: list.length, undo };
  }
  private toFill(set: CaseSet): [id: string, text: string][] {
    return this.cases(set).flatMap((c): [string, string][] =>
      c.suggestion !== null && !this.algs(c.id).length ? [[c.id, c.suggestion]] : []);
  }
  createCustom(name: string, text: string, note: string): string {
    const id = "OWN-" + newId();
    this.data.custom.push({ id, name, base: parseAlg(text).text });
    this.addAlg(id, text, note);
    return id;
  }
  renameCustom(id: string, name: string): void {
    const c = this.data.custom.find((x) => x.id === id);
    if (!c) return;
    c.name = name;
    this.commit();
  }
  removeCustom(id: string): () => void {
    return this.undoable(() => {
      this.data.custom = this.data.custom.filter((c) => c.id !== id);
      delete this.data.algs[id];
      delete this.data.status[id];
    });
  }

  private undoable(change: () => void): () => void {
    const before = structuredClone(this.data);
    change();
    this.commit();
    return () => {
      this.store.data.cfop = before;
      this.commit();
    };
  }
  private commit(): void {
    this.store.save("cfop");
    this.emit("change", undefined);
  }
}
