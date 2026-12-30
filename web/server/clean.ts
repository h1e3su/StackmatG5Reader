/** Đọc dữ liệu lạ từ trình duyệt. Sai kiểu thì từ chối cả yêu cầu; quá dài thì cắt như DataStore phía web. */
import { badRequest } from "./errors.ts";

export type Loose = Record<string, unknown>;

export function object(v: unknown, what: string): Loose {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw badRequest(`Thiếu ${what}.`);
  return v as Loose;
}
export function list(v: unknown, what: string, max: number): unknown[] {
  if (!Array.isArray(v) || v.length > max) throw badRequest(`Danh sách ${what} không hợp lệ.`);
  return v;
}
export function text(v: unknown, what: string, max: number): string {
  if (typeof v !== "string") throw badRequest(`Thiếu ${what}.`);
  return v.slice(0, max);
}
/** Như text, nhưng bỏ khoảng trắng hai đầu và không được rỗng. */
export function name(v: unknown, what: string, max: number): string {
  const s = text(v, what, 1000).trim().replace(/\s+/g, " ").slice(0, max);
  if (!s) throw badRequest(`Hãy nhập ${what}.`);
  return s;
}
/** Số nguyên không âm; làm tròn nếu cần. */
export function whole(v: unknown, what: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max) throw badRequest(`${what} không hợp lệ.`);
  return Math.round(v);
}
export function oneOf<T extends string | number>(v: unknown, choices: readonly T[], what: string): T {
  const found = choices.find((c) => c === v);
  if (found === undefined) throw badRequest(`${what} không hợp lệ.`);
  return found;
}
