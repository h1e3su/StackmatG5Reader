/** Tạo vai trò và hai cơ sở dữ liệu của web bằng tài khoản quản trị PostgreSQL. */
import { randomBytes } from "node:crypto";
import pg from "pg";
import { demoUrl, SetupError } from "./connect.ts";
import { openDb } from "./db.ts";

export const DB_NAME = "cubetimer";

/**
 * Trả về địa chỉ để web dùng. Vai trò mới không phải quản trị, chỉ sở hữu đúng hai cơ sở dữ liệu này.
 * @param mayReset hỏi trước khi đổi mật khẩu của vai trò đã có
 */
export async function createDatabases(adminUrl: string, mayReset: () => Promise<boolean>): Promise<string> {
  const admin = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 10_000 });
  const password = randomBytes(24).toString("base64url");
  await admin.connect();
  try {
    const has = async (sql: string, name: string): Promise<boolean> => (await admin.query(sql, [name])).rowCount !== 0;
    const exists = await has("SELECT 1 FROM pg_roles WHERE rolname = $1", DB_NAME);
    if (exists && !await mayReset()) throw new SetupError("Đã dừng, chưa thay đổi gì.");
    await admin.query(`${exists ? "ALTER" : "CREATE"} ROLE ${DB_NAME} LOGIN PASSWORD ${admin.escapeLiteral(password)}`);
    for (const name of [DB_NAME, `${DB_NAME}_demo`]) {
      if (await has("SELECT 1 FROM pg_database WHERE datname = $1", name)) continue;
      await admin.query(`CREATE DATABASE ${name} OWNER ${DB_NAME} ENCODING 'UTF8' TEMPLATE template0`);
      await admin.query(`REVOKE ALL ON DATABASE ${name} FROM PUBLIC`);
    }
  } finally { await admin.end(); }
  const url = new URL(adminUrl);
  url.username = DB_NAME;
  url.password = password;
  url.pathname = `/${DB_NAME}`;
  for (const each of [url.href, demoUrl(url.href)]) await (await openDb(each)).close();
  return url.href;
}
