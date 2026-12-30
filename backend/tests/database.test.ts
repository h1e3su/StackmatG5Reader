import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, inject, test } from "vitest";
import { Auth } from "../src/auth.ts";
import { demoUrl, explain, placeOf, readDbUrl, writeDbUrl } from "../src/connect.ts";
import { createDatabases } from "../src/createDatabases.ts";
import { openDb, type Db } from "../src/db.ts";
import { importSqlite } from "../src/importSqlite.ts";
import { UserData } from "../src/userData.ts";
import { freshDb, newDatabase, rowsOf } from "./freshDb.ts";

let folder: string;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "cubetimer-")); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("mở cơ sở dữ liệu", () => {
  test("hai máy chủ khởi động cùng lúc trên cơ sở dữ liệu trống: chỉ một bên tạo bảng", async () => {
    const url = await newDatabase(), all = await Promise.all([openDb(url), openDb(url), openDb(url)]);
    expect(await all[0].all("SELECT version FROM schema_version")).toEqual([{ version: 1 }]);
    await Promise.all(all.map((db) => db.close()));
  });
  test("mở lại thì dữ liệu còn nguyên; bản web cũ không mở cơ sở dữ liệu của bản mới hơn", async () => {
    const url = await newDatabase(), first = await openDb(url);
    await new Auth(first, { hashCost: 10 }).addTeacher("Thầy", "thay", "mat khau cua thay");
    await first.close();
    const again = await openDb(url);
    expect(await again.get("SELECT name FROM users")).toEqual({ name: "Thầy" });
    await again.run("UPDATE schema_version SET version = 99");
    await again.close();
    await expect(openDb(url)).rejects.toThrow("bản web mới hơn");
  });
  test("lỗi giữa chừng thì không ghi gì, và kết nối vẫn dùng tiếp được", async () => {
    const db = await freshDb();
    for (let i = 0; i < 15; i++) await expect(db.write(async (sql) => {
      await sql.run("INSERT INTO login_attempts VALUES ('x', 1, 0, 0)");
      throw new Error("hỏng");
    })).rejects.toThrow("hỏng");
    expect(await db.all("SELECT * FROM login_attempts")).toEqual([]);
    await expect(db.read((sql) => sql.run("DELETE FROM users"))).rejects.toMatchObject({ code: "25006" }); // chỉ đọc
    await db.close();
  });
});

describe("địa chỉ PostgreSQL", () => {
  test("biến môi trường được ưu tiên hơn file; câu in ra không có mật khẩu", () => {
    const path = join(folder, "con", "postgres.url"), url = "postgres://cubetimer:bi-mat@localhost:5432/cubetimer";
    expect(readDbUrl(path, "")).toBeNull();
    writeDbUrl(url, path);
    expect(readDbUrl(path, "")).toBe(url);
    expect(readDbUrl(path, " postgres://khac/x ")).toBe("postgres://khac/x");
    expect(demoUrl(url)).toBe("postgres://cubetimer:bi-mat@localhost:5432/cubetimer_demo");
    expect(placeOf(url)).toBe("cubetimer ở localhost:5432");
  });
  test("lỗi hay gặp thành câu chỉ cách sửa", async () => {
    const reason = async (url: string): Promise<string | null> => openDb(url).then(() => "mở được", (e: unknown) => explain(e, url));
    expect(await reason("postgres://a:bi-mat@localhost:1/x")).toBe("Không nối được PostgreSQL (x ở localhost:1). Hãy xem dịch vụ PostgreSQL có đang chạy không.");
    const missing = new URL(inject("postgres"));
    missing.pathname = "/khong_co";
    expect(await reason(missing.href)).toContain("npm run db:setup");
  });
  test.runIf(inject("ours"))("tạo vai trò riêng chỉ sở hữu hai cơ sở dữ liệu của web; làm lại thì phải hỏi", async () => {
    const admin = inject("postgres"), first = await createDatabases(admin, async () => { throw new Error("chưa có thì không hỏi"); });
    expect(new URL(first).password).toMatch(/^[\w-]{32}$/);
    const db = await openDb(first);
    expect(await db.get("SELECT rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = current_user")).toEqual({ rolsuper: false, rolcreatedb: false, rolcreaterole: false });
    await new Auth(db, { hashCost: 10 }).addTeacher("Thầy", "thay", "mat khau cua thay");
    await db.close();
    await expect(createDatabases(admin, async () => false)).rejects.toThrow("chưa thay đổi gì");
    const second = await createDatabases(admin, async () => true), again = await openDb(second);
    expect(second).not.toBe(first);
    expect(await again.get("SELECT name FROM users")).toEqual({ name: "Thầy" }); // dữ liệu còn nguyên
    await again.close();
    const boss = new pg.Client({ connectionString: admin });
    await boss.connect();
    for (const name of ["cubetimer", "cubetimer_demo"]) await boss.query(`DROP DATABASE ${name}`);
    await boss.query("DROP ROLE cubetimer");
    await boss.end();
  });
});

describe("chuyển dữ liệu từ bản cũ", () => {
  const OLD = readFileSync(new URL("./oldSqlite.sql", import.meta.url), "utf8");
  const SETTINGS = '{"inspection":true,"hold":550,"cameraSide":"front","hideRunning":false}', MEASURES = '{"total":30000,"cross":4000,"f2l":null}';
  let db: Db, path: string;
  beforeEach(async () => { db = await freshDb(); path = join(folder, "cu.db"); });
  afterEach(() => db.close());

  /** File cũ có đủ mọi bảng. Trò đứng trước thầy, và mã không theo thứ tự ghi, để thử cả hai thứ tự. */
  function makeOld(): void {
    const old = new DatabaseSync(path);
    old.exec(`${OLD}
      PRAGMA user_version = 3; PRAGMA foreign_keys = OFF;
      INSERT INTO users (id, role, teacher_id, username, name, password_hash, must_change_password, created_at, adult_confirmed_at, adult_confirmed_by, is_admin) VALUES
        ('s', 'student', 't', 'tro', 'Trò "Ngoặc" {x}, \\n', 'x', 1, 1767000000000, 1767000000001, 't', 0), ('t', 'teacher', NULL, 'thay', 'Thầy', 'y', 0, 1767000000000, NULL, NULL, 1);
      INSERT INTO logins VALUES ('bam', 's', 1, 5, 1999999999999);
      INSERT INTO login_attempts VALUES ('pair:x', 3, 0, 0);
      INSERT INTO user_data VALUES ('s', 7, '${SETTINGS}', 'p');
      INSERT INTO solve_sessions VALUES ('s', 'p', '3x3', 0);
      INSERT INTO solves VALUES ('s', 'z', 'p', 9007199254740991, 2, 'R U', 5), ('s', 'a', 'p', 1, -1, '', 5), ('s', 'm', 'p', 1, 0, '', 4);
      INSERT INTO algs VALUES ('s', 'PLL-T', 0, 'x', 'R U', 'nhớ'); INSERT INTO case_status VALUES ('s', 'PLL-T', 'done'); INSERT INTO custom_cases VALUES ('s', 'OWN-1', 'Riêng', 'R', 0);
      INSERT INTO classes VALUES ('c', 't', 'Lớp', 0); INSERT INTO class_members VALUES ('c', 's', 't', 0);
      INSERT INTO homework VALUES ('h', 'c', 'algs', 'Bài', '', NULL, NULL, 0); INSERT INTO homework_algs VALUES ('h', 0, 'PLL-T', 'T', 'R U');
      INSERT INTO reviews VALUES ('r', 's', 1, 'R', '', '${MEASURES}', 1, 10, 'done', '', '{"summary":"Tốt"}', 'AI', NULL, NULL, NULL);
      INSERT INTO ai_requests VALUES ('s', 1);`);
    old.close();
  }

  test("đủ mọi bảng, đúng kiểu, đúng thứ tự; file cũ không đổi một byte", async () => {
    makeOld();
    const before = readFileSync(path);
    expect(await importSqlite(path, db)).toEqual({ users: 2, logins: 1, user_data: 1, solve_sessions: 1, solves: 3, algs: 1, case_status: 1, custom_cases: 1,
      classes: 1, class_members: 1, homework: 1, homework_algs: 1, reviews: 1, ai_requests: 1 });
    expect(readFileSync(path)).toEqual(before);
    expect(await db.all("SELECT id, is_admin, must_change_password, name, adult_confirmed_at, adult_confirmed_by FROM users ORDER BY id")).toEqual([
      { id: "s", is_admin: false, must_change_password: true, name: 'Trò "Ngoặc" {x}, \\n', adult_confirmed_at: 1767000000001, adult_confirmed_by: "t" },
      { id: "t", is_admin: true, must_change_password: false, name: "Thầy", adult_confirmed_at: null, adult_confirmed_by: null }]);
    expect(await db.all("SELECT * FROM logins")).toEqual([{ token_hash: "bam", user_id: "s", remember: true, created_at: 5, expires_at: 1999999999999 }]);
    const { rev, data } = await new UserData(db).pull("s", null);
    expect([rev, JSON.stringify(data!.settings), data!.cfop.status]).toEqual([7, SETTINGS, { "PLL-T": "done" }]);
    expect(data!.sessions.list[0].solves.map((s) => [s.id, s.ms, s.penalty])).toEqual([["m", 1, 0], ["z", Number.MAX_SAFE_INTEGER, 2], ["a", 1, -1]]);
    const review = await db.get("SELECT measures, ai, edited, consent FROM reviews");
    expect([JSON.stringify(review!.measures), review!.ai, review!.edited, review!.consent]).toEqual([MEASURES, { summary: "Tốt" }, null, true]);
  });
  test("chép được cả bản đầu tiên, khi chưa có quản trị và video", async () => {
    const old = new DatabaseSync(path);
    old.exec(`${OLD.slice(0, OLD.indexOf("ALTER TABLE users ADD COLUMN is_admin"))}; PRAGMA user_version = 1;
      INSERT INTO users (id, role, username, name, password_hash, created_at) VALUES ('t', 'teacher', 'thay', 'Thầy', 'x', 0)`);
    old.close();
    expect(await importSqlite(path, db)).toMatchObject({ users: 1, solves: 0 });
    expect(await db.get("SELECT is_admin, adult_confirmed_at FROM users")).toEqual({ is_admin: false, adult_confirmed_at: null });
  });
  test("đã có tài khoản thì không trộn; file lạ hoặc hỏng thì không chép gì", async () => {
    makeOld();
    await importSqlite(path, db);
    const before = await rowsOf(db, "users", "solves");
    await expect(importSqlite(path, db)).rejects.toThrow("đã có tài khoản");
    expect(await rowsOf(db, "users", "solves")).toBe(before);
    await db.run("TRUNCATE users CASCADE");
    const strange = join(folder, "la.db");
    new DatabaseSync(strange).close();
    await expect(importSqlite(strange, db)).rejects.toThrow("không phải dữ liệu");
    writeFileSync(strange, "không phải SQLite, chỉ là chữ".repeat(50));
    await expect(importSqlite(strange, db)).rejects.toThrow();
    const broken = new DatabaseSync(path);
    broken.exec("PRAGMA foreign_keys = OFF; UPDATE homework_algs SET homework_id = 'mat'");
    broken.close();
    await expect(importSqlite(path, db)).rejects.toMatchObject({ code: "23503" });
    expect(await rowsOf(db, "users", "solves")).toBe("[[],[]]");
  });
});
