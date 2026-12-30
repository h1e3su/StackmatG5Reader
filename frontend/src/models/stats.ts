/** Định dạng giờ và thống kê theo cách tính của WCA. DNF được biểu diễn bằng Infinity. */
import type { Solve } from "./types";

/** Kết quả đã tính phạt. */
export const resultOf = (s: Pick<Solve, "ms" | "penalty">): number =>
  s.penalty === -1 ? Infinity : s.ms + (s.penalty === 2 ? 2000 : 0);

export function formatTime(ms: number | null): string {
  if (ms === null) return "–";
  if (ms === Infinity) return "DNF";
  const v = Math.max(0, Math.round(ms));
  const minutes = Math.floor(v / 60000);
  const seconds = Math.floor((v % 60000) / 1000);
  const thousandths = String(v % 1000).padStart(3, "0");
  return minutes ? `${minutes}:${String(seconds).padStart(2, "0")}.${thousandths}` : `${seconds}.${thousandths}`;
}
export const formatSolve = (s: Pick<Solve, "ms" | "penalty">): string =>
  s.penalty === -1 ? `DNF (${formatTime(s.ms)})` : formatTime(resultOf(s)) + (s.penalty === 2 ? "+" : "");

/** Bỏ 5% nhanh nhất và 5% chậm nhất, làm tròn lên: ao5 và ao12 bỏ 1 mỗi đầu, ao100 bỏ 5. */
export function average(results: readonly number[]): number {
  const trim = Math.ceil(results.length * 0.05);
  const kept = [...results].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(trim, results.length - trim);
  if (kept.includes(Infinity)) return Infinity;
  return Math.round(kept.reduce((a, b) => a + b, 0) / kept.length);
}
const rolling = (results: readonly number[], n: number): (number | null)[] =>
  results.map((_, i) => (i + 1 < n ? null : average(results.slice(i + 1 - n, i + 1))));
const bestOf = (list: readonly (number | null)[]): number | null =>
  list.reduce<number | null>((a, b) => (b === null ? a : a === null ? b : Math.min(a, b)), null);

export interface StatRow {
  name: "single" | "ao5" | "ao12" | "ao100";
  now: number | null;
  best: number | null;
}
export interface Summary {
  count: number;
  /** Số lượt không bị DNF. */
  done: number;
  mean: number | null;
  rows: StatRow[];
  /** ao5 và ao12 tính tới từng lượt, dùng cho bảng kết quả. */
  ao5: (number | null)[];
  ao12: (number | null)[];
}
export function summarize(solves: readonly Solve[]): Summary {
  const results = solves.map(resultOf);
  const finished = results.filter((r) => r !== Infinity);
  const ao5 = rolling(results, 5), ao12 = rolling(results, 12), ao100 = rolling(results, 100);
  const row = (name: StatRow["name"], list: readonly (number | null)[]): StatRow =>
    ({ name, now: list.at(-1) ?? null, best: bestOf(list) });
  return {
    count: results.length,
    done: finished.length,
    mean: finished.length ? Math.round(finished.reduce((a, b) => a + b, 0) / finished.length) : null,
    rows: [row("single", results), row("ao5", ao5), row("ao12", ao12), row("ao100", ao100)],
    ao5, ao12,
  };
}
