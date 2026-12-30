/** Chép dữ liệu của bản cũ (một file SQLite) sang PostgreSQL. File cũ chỉ được đọc. */
import { DatabaseSync } from "node:sqlite";
import { SetupError } from "./connect.ts";
import type { Db } from "./db.ts";

/** Bản cũ cuối cùng dừng ở phiên bản 3. */
const LAST_VERSION = 3, AT_ONCE = 5000;
/** Theo thứ tự ghi được: bảng được trỏ tới đứng trước. Không chép login_attempts vì chỉ có tác dụng trong 15 phút. */
const TABLES: readonly [table: string, columns: string][] = [
  ["users", "id role is_admin teacher_id username name password_hash must_change_password reset_requested_at adult_confirmed_at adult_confirmed_by created_at"],
  ["logins", "token_hash user_id remember created_at expires_at"],
  ["user_data", "user_id rev settings current_session"],
  ["solve_sessions", "user_id id name position"],
  ["solves", "user_id id session_id ms penalty scramble solved_at"],
  ["algs", "user_id case_id position id alg note"],
  ["case_status", "user_id case_id status"],
  ["custom_cases", "user_id id name base position"],
  ["classes", "id teacher_id name created_at"],
  ["class_members", "class_id student_id teacher_id joined_at"],
  ["homework", "id class_id kind title note solve_count due_at created_at"],
  ["homework_algs", "homework_id position case_id case_name alg"],
  ["reviews", "id student_id created_at scramble note measures consent video_size status problem ai ai_name edited edited_by edited_at"],
  ["ai_requests", "student_id asked_at"],
];
/** SQLite giữ đúng sai bằng 0 và 1, giữ JSON bằng chữ. */
const FLAGS = new Set(["is_admin", "must_change_password", "remember", "consent"]), JSONS = new Set(["settings", "measures", "ai", "edited"]);

function convert(column: string, value: unknown): unknown {
  if (value === null) return null;
  if (FLAGS.has(column)) return value === 1;
  if (JSONS.has(column)) return JSON.parse(String(value));
  return typeof value === "string" ? value.replaceAll("\0", "") : value;
}

/** Chép hết hoặc không chép gì. Trả về số dòng của từng bảng. */
export async function importSqlite(path: string, db: Db): Promise<Record<string, number>> {
  const old = new DatabaseSync(path, { readOnly: true });
  try {
    old.exec("BEGIN"); // bản cũ có đang chạy thì vẫn đọc mọi bảng ở cùng một thời điểm
    const version = Number(old.prepare("PRAGMA user_version").get()?.user_version);
    if (version < 1 || version > LAST_VERSION) throw new SetupError(`${path} không phải dữ liệu của Cube Timer bản cũ.`);
    const copied: Record<string, number> = {};
    await db.write(async (sql) => {
      // Giữ khoá tới khi chép xong, để không ai tạo tài khoản xen vào.
      await sql.run("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
      if (await sql.get("SELECT 1 FROM users LIMIT 1")) throw new SetupError("PostgreSQL đã có tài khoản nên không chép, để khỏi trộn hai bên. Lệnh này chỉ dùng cho cơ sở dữ liệu còn trống.");
      for (const [table, all] of TABLES) {
        const there = new Set(old.prepare("SELECT name FROM pragma_table_info(?)").all(table).map((c) => c.name));
        // Bản cũ hơn chưa có một số cột và bảng.
        const columns = all.split(" ").filter((c) => there.has(c));
        if (!columns.length) continue;
        const list = columns.join(", ");
        // Thầy cô trước học sinh, vì học sinh trỏ tới thầy cô. Còn lại giữ đúng thứ tự đã ghi vào.
        const from = old.prepare(`SELECT ${list} FROM ${table} ORDER BY ${table === "users" ? "role = 'student', " : ""}rowid`).iterate();
        let part: Record<string, unknown>[] = [], count = 0;
        const flush = async (): Promise<void> => {
          if (part.length) count += await sql.run(`INSERT INTO ${table} (${list}) SELECT ${list} FROM json_populate_recordset(null::${table}, $1::json) WITH ORDINALITY ORDER BY ordinality`, JSON.stringify(part));
          part = [];
        };
        for (const row of from) {
          part.push(Object.fromEntries(columns.map((c) => [c, convert(c, row[c])])));
          if (part.length === AT_ONCE) await flush();
        }
        await flush();
        const expected = Number(old.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n);
        if (count !== expected) throw new Error(`Bảng ${table} có ${expected} dòng nhưng chỉ chép được ${count}.`);
        copied[table] = count;
      }
    });
    return copied;
  } finally { old.close(); }
}
