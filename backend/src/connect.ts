/** Tìm địa chỉ PostgreSQL và mở cơ sở dữ liệu cho máy chủ và các lệnh. Biến môi trường DATABASE_URL được ưu tiên hơn file. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { codeOf, openDb, type Db } from "./db.ts";
import { DB_URL_PATH } from "./paths.ts";

/** Lỗi do máy chưa chuẩn bị xong; chỉ cần in câu này, không cần in chỗ lỗi trong mã. */
export class SetupError extends Error {}

export function readDbUrl(path = DB_URL_PATH, env: string | undefined = process.env.DATABASE_URL): string | null {
  if (env?.trim()) return env.trim();
  try { return readFileSync(path, "utf8").trim() || null; }
  catch { return null; }
}
/** Chỉ chủ của máy đọc được file (Windows thì theo quyền của thư mục). */
export function writeDbUrl(url: string, path = DB_URL_PATH): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${url}\n`, { mode: 0o600 });
}
/** Bản chạy thử dùng cơ sở dữ liệu bên cạnh, tên thêm _demo. */
export function demoUrl(url: string): string {
  const demo = new URL(url);
  demo.pathname += "_demo";
  return demo.href;
}
/** Nơi đang nối tới, bỏ mật khẩu, để in ra được. */
export const placeOf = (url: string): string => {
  const { hostname, port, pathname } = new URL(url);
  return `${pathname.slice(1)} ở ${hostname}:${port || 5432}`;
};
/** Câu giải thích cho những lỗi người dùng tự sửa được; null là lỗi lạ. */
export function explain(e: unknown, url: string): string | null {
  // Tên localhost ứng với nhiều địa chỉ thì Node gom các lỗi lại.
  const code = codeOf(e) || codeOf(e instanceof AggregateError ? e.errors[0] : null);
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "ETIMEDOUT") return `Không nối được PostgreSQL (${placeOf(url)}). Hãy xem dịch vụ PostgreSQL có đang chạy không.`;
  if (code === "28P01" || code === "28000") return "PostgreSQL không nhận tên hoặc mật khẩu.";
  if (code === "3D000") return `Chưa có cơ sở dữ liệu ${placeOf(url)}. Hãy chạy: npm run db:setup`;
  return null;
}
export async function connect(demo = false): Promise<Db> {
  const real = readDbUrl();
  if (!real) throw new SetupError("Chưa có cơ sở dữ liệu. Hãy chạy: npm run db:setup");
  let url: string;
  try { url = demo ? demoUrl(real) : real; new URL(url); }
  catch { throw new SetupError("Địa chỉ PostgreSQL không đúng dạng postgres://tên:mật-khẩu@máy:cổng/cơ-sở-dữ-liệu."); }
  try { return await openDb(url); }
  catch (e) {
    const why = explain(e, url);
    throw why ? new SetupError(why, { cause: e }) : e;
  }
}
/** Chạy một lệnh ở cửa sổ dòng lệnh: lỗi có chủ ý thì in một câu, lỗi lạ thì để hiện nguyên. */
export async function command(work: () => Promise<void>, known: (e: unknown) => boolean): Promise<void> {
  try { await work(); }
  catch (e) {
    if (!(e instanceof SetupError) && !known(e)) throw e;
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
