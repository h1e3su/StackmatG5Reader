/** Mở file SQLite, tạo bảng lần đầu và nâng cấp khi có phiên bản mới. */
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";

export type Db = DatabaseSync;
export type Row = Record<string, unknown>;

/** Bước thứ n đưa cơ sở dữ liệu từ phiên bản n lên n + 1. Chỉ được thêm vào cuối. */
const MIGRATIONS: readonly (() => string)[] = [
  () => readFileSync(new URL("./schema.sql", import.meta.url), "utf8"),
  // Quản trị là thầy cô có thêm quyền. Thêm cột chứ không đổi cột role: đổi role phải dựng lại bảng users,
  // mà xoá bảng cũ thì mọi thứ gắn với tài khoản mất theo.
  () => `ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0
    CHECK (is_admin = 0 OR (is_admin = 1 AND role = 'teacher'))`,
  () => readFileSync(new URL("./reviews.sql", import.meta.url), "utf8"),
];

/** @param path đường dẫn file, hoặc ":memory:" cho bài kiểm tra */
export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  transaction(db, () => {
    const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
    if (version > MIGRATIONS.length) throw new Error(`File ${path} do bản web mới hơn tạo ra (phiên bản ${version}).`);
    for (const step of MIGRATIONS.slice(version)) db.exec(step());
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
  });
  return db;
}
/** Hoặc ghi hết, hoặc không ghi gì. */
export function transaction<T>(db: Db, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export const newId = (): string => randomBytes(12).toString("base64url");
