/** Lệnh `npm run db:import [file]`: chép dữ liệu của bản cũ sang PostgreSQL. */
import { existsSync } from "node:fs";
import { command, connect, placeOf, readDbUrl, SetupError } from "./connect.ts";
import { importSqlite } from "./importSqlite.ts";
import { OLD_DB_PATH, VIDEO_DIR } from "./paths.ts";

const NAMES: Readonly<Record<string, string>> = { users: "tài khoản", solves: "lượt giải", algs: "công thức", classes: "lớp", homework: "bài tập", reviews: "bài nộp bằng video" };
await command(async () => {
  const path = process.argv[2] ?? OLD_DB_PATH;
  if (!existsSync(path)) throw new SetupError(`Không có file ${path}.`);
  const db = await connect();
  try {
    const copied = await importSqlite(path, db);
    console.log(`Đã chép sang ${placeOf(readDbUrl()!)}: ${Object.entries(NAMES).map(([table, name]) => `${copied[table] ?? 0} ${name}`).join(", ")}.`);
    console.log(`File cũ còn nguyên ở ${path}. Video vẫn dùng ở ${VIDEO_DIR}.`);
  } finally { await db.close(); }
}, () => false);
