/** Cơ sở dữ liệu trống cho từng bài kiểm tra. Mỗi file có một cơ sở dữ liệu riêng, nên các file chạy cùng lúc được. */
import { randomBytes } from "node:crypto";
import pg from "pg";
import { inject } from "vitest";
import { openDb, type Db } from "../src/db.ts";

export async function newDatabase(): Promise<string> {
  const url = new URL(inject("postgres")), name = `t_${randomBytes(6).toString("hex")}`, admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  try { await admin.query(`CREATE DATABASE ${name}`); }
  finally { await admin.end(); }
  url.pathname = `/${name}`;
  return url.href;
}
let mine: string | undefined;
export async function freshDb(): Promise<Db> {
  const db = await openDb(mine ??= await newDatabase());
  await db.run("TRUNCATE users, login_attempts RESTART IDENTITY CASCADE");
  return db;
}
/** Nguyên văn mọi dòng của một bảng, để so trước và sau. */
export const rowsOf = async (db: Db, ...tables: string[]): Promise<string> => {
  const all = [];
  for (const table of tables) all.push(await db.all(`SELECT * FROM ${table} ORDER BY 1, 2`));
  return JSON.stringify(all);
};
