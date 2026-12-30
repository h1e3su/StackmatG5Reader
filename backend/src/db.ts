/** Nối PostgreSQL, tạo bảng lần đầu và nâng cấp khi có phiên bản mới. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

export type Row = Record<string, unknown>;
type Plain = string | number | boolean | null;
/** Mảng dùng với unnest() và = ANY(). */
export type Value = Plain | readonly Plain[];

/** Bước thứ n đưa cơ sở dữ liệu từ phiên bản n lên n + 1. Chỉ được thêm vào cuối. */
const MIGRATIONS: readonly (() => string)[] = [
  () => readFileSync(new URL("./schema.sql", import.meta.url), "utf8"),
];
/** Khoá để hai máy chủ khởi động cùng lúc không cùng tạo bảng. Số nào cũng được, miễn là cố định. */
const MIGRATION_LOCK = 51785179;
const INT8 = 20;

/** Nơi chạy câu lệnh: cả cơ sở dữ liệu, hoặc một giao dịch đang mở. */
export interface Sql {
  all(sql: string, ...values: Value[]): Promise<Row[]>;
  get(sql: string, ...values: Value[]): Promise<Row | undefined>;
  /** Trả về số dòng đã đổi. */
  run(sql: string, ...values: Value[]): Promise<number>;
}

/** PostgreSQL không nhận ký tự NUL trong chữ, mà trình duyệt thì gửi được. */
const clean = (v: Plain): Plain => (typeof v === "string" ? v.replaceAll("\0", "") : v);
function runner(target: pg.Pool | pg.PoolClient): Sql {
  const query = (sql: string, values: Value[]): Promise<pg.QueryResult<Row>> =>
    target.query<Row>(sql, values.length ? values.map((v) => (Array.isArray(v) ? v.map(clean) : clean(v as Plain))) : undefined);
  return {
    all: async (sql, ...values) => (await query(sql, values)).rows,
    get: async (sql, ...values) => (await query(sql, values)).rows[0],
    run: async (sql, ...values) => (await query(sql, values)).rowCount ?? 0,
  };
}

export class Db implements Sql {
  closed = false;
  readonly all: Sql["all"];
  readonly get: Sql["get"];
  readonly run: Sql["run"];
  private readonly pool: pg.Pool;

  constructor(url: string) {
    this.pool = new pg.Pool({
      connectionString: url, connectionTimeoutMillis: 10_000, application_name: "cube-timer",
      // Thời điểm và số đếm là BIGINT; pg trả chúng về dạng chữ, nhưng số ở đây luôn vừa với number.
      types: { getTypeParser: ((oid: number, format?: "text") => (oid === INT8 ? Number : pg.types.getTypeParser(oid, format))) as typeof pg.types.getTypeParser },
    });
    // PostgreSQL khởi động lại thì kết nối đang rảnh báo lỗi ở đây; lần hỏi sau tự nối lại.
    this.pool.on("error", (e) => console.error("Mất kết nối PostgreSQL:", e.message));
    ({ all: this.all, get: this.get, run: this.run } = runner(this.pool));
  }

  /** Hoặc ghi hết, hoặc không ghi gì. Trong `work` chỉ được dùng `sql` nhận vào, không dùng lại Db. */
  write<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
    return this.transaction("BEGIN", work);
  }
  /** Nhiều câu đọc cùng thấy một thời điểm, dù lúc đó có người đang ghi. */
  read<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
    return this.transaction("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", work);
  }
  private async transaction<T>(begin: string, work: (sql: Sql) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query(begin);
      const result = await work(runner(client));
      await client.query("COMMIT");
      return result;
    } catch (e) {
      // Không quay lui được thì kết nối đã hỏng: bỏ hẳn, đừng trả về cho người khác dùng.
      await client.query("ROLLBACK").catch(() => { broken = true; });
      throw e;
    } finally { client.release(broken); }
  }
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.pool.end();
  }
}

/** @param url dạng postgres://tên:mật-khẩu@máy:cổng/cơ-sở-dữ-liệu */
export async function openDb(url: string): Promise<Db> {
  const db = new Db(url);
  try {
    await db.write(async (sql) => {
      await sql.run("SELECT pg_advisory_xact_lock($1)", MIGRATION_LOCK);
      await sql.run("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
      const version = Number((await sql.get("SELECT version FROM schema_version"))?.version ?? 0);
      if (version > MIGRATIONS.length) throw new Error(`Cơ sở dữ liệu do bản web mới hơn tạo ra (phiên bản ${version}).`);
      if (version === MIGRATIONS.length) return;
      for (const step of MIGRATIONS.slice(version)) await sql.run(step());
      await sql.run("DELETE FROM schema_version");
      await sql.run("INSERT INTO schema_version VALUES ($1)", MIGRATIONS.length);
    });
    return db;
  } catch (e) {
    await db.close();
    throw e;
  }
}
/** Mã lỗi của PostgreSQL, ví dụ "23503"; rỗng nếu lỗi không đến từ đó. */
export const codeOf = (e: unknown): string => (e instanceof Error && "code" in e ? String(e.code) : "");
export const newId = (): string => randomBytes(12).toString("base64url");
