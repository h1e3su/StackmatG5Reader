/** Các mốc học sinh đánh dấu trên video gốc (ms), lúc còn đang chọn. */
import { MAX_SOLVE_MS, MIN_SOLVE_MS } from "./limits";
import type { Marks } from "./SolveWatcher";

export type MarkName = keyof Marks;
export type DraftMarks = { [K in MarkName]: number | null };
export const MARK_ORDER: readonly MarkName[] = ["start", "cross", "f2l", "oll", "end"];
export const NO_MARKS: DraftMarks = { start: null, cross: null, f2l: null, oll: null, end: null };

/** Trả về các mốc dùng được, hoặc câu nói rõ còn thiếu gì. */
export function readMarks(draft: DraftMarks): { marks: Marks } | { problem: string } {
  const { start, end } = draft;
  if (start === null || end === null) return { problem: "Hãy đánh dấu lúc bắt đầu giải và lúc giải xong." };
  const given = MARK_ORDER.map((name) => draft[name]).filter((v) => v !== null);
  if (given.some((v, i) => i > 0 && v < given[i - 1])) return { problem: "Các mốc chưa đúng thứ tự: bắt đầu, cross, F2L, OLL, giải xong." };
  if (end - start < MIN_SOLVE_MS) return { problem: "Đoạn từ lúc bắt đầu tới lúc giải xong quá ngắn." };
  if (end - start > MAX_SOLVE_MS) return { problem: `Lượt giải dài nhất nộp được là ${MAX_SOLVE_MS / 60_000} phút.` };
  return { marks: { ...draft, start, end } };
}
