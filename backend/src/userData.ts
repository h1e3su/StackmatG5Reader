/** Phiên bấm giờ, lượt giải, công thức và cài đặt của một người. Mọi câu lệnh đều khoá theo user_id. */
import type { Changes, Pulled, Pushed, Snapshot } from "../../shared/api.ts";
import type { Alg, CfopData, Penalty, SessionData, Settings } from "../../shared/types.ts";
import { list, object, oneOf, text, whole, type Loose } from "./clean.ts";
import type { Db, Sql } from "./db.ts";
import { badRequest } from "./errors.ts";

const MAX_ROWS = 200_000, MAX_ID = 40, MAX_ALG = 600, MAX_SETTINGS = 4000;

function id(v: unknown): string {
  const s = text(v, "mã", MAX_ID);
  if (!s || s === "__proto__") throw badRequest("Mã không hợp lệ.");
  return s;
}
const ids = (v: unknown, what: string): string[] => list(v, what, MAX_ROWS).map(id);
const rows = <T>(v: unknown, what: string, read: (row: Loose) => T): T[] => list(v, what, MAX_ROWS).map((x) => read(object(x, what)));
function byId<T>(v: unknown, what: string, read: (value: unknown) => T): Record<string, T> {
  const entries = Object.entries(object(v, what));
  if (entries.length > MAX_ROWS) throw badRequest(`Danh sách ${what} không hợp lệ.`);
  return Object.fromEntries(entries.map(([key, value]) => [id(key), read(value)]));
}

export function cleanChanges(raw: unknown): Changes {
  const v = object(raw, "thay đổi");
  const settings = v.settings === undefined ? undefined : object(v.settings, "cài đặt");
  if (settings && JSON.stringify(settings).length > MAX_SETTINGS) throw badRequest("Cài đặt quá dài.");
  return {
    ...(settings && { settings: settings as unknown as Settings }),
    ...(v.current !== undefined && { current: id(v.current) }),
    sessions: rows(v.sessions, "phiên", (s) => ({ id: id(s.id), name: text(s.name, "tên phiên", 60), position: whole(s.position, "Thứ tự") })),
    removedSessions: ids(v.removedSessions, "phiên đã xoá"),
    solves: rows(v.solves, "lượt giải", (s) => ({
      id: id(s.id), session: id(s.session), ms: whole(s.ms, "Thời gian giải"), at: whole(s.at, "Thời điểm giải"),
      penalty: oneOf<Penalty>(s.penalty, [0, 2, -1], "Phạt"), scramble: text(s.scramble, "scramble", 400),
    })),
    removedSolves: ids(v.removedSolves, "lượt giải đã xoá"),
    algs: byId(v.algs, "công thức", (items) => rows(items, "công thức", (a): Alg =>
      ({ id: id(a.id), text: text(a.text, "công thức", MAX_ALG), note: text(a.note, "ghi chú", 200) }))),
    status: byId(v.status, "trạng thái học", (s) => oneOf(s, ["new", "learning", "done"], "Trạng thái học")),
    custom: rows(v.custom, "hình riêng", (c) =>
      ({ id: id(c.id), name: text(c.name, "tên hình", 60), base: text(c.base, "công thức", MAX_ALG), position: whole(c.position, "Thứ tự") })),
    removedCustom: ids(v.removedCustom, "hình đã xoá"),
  };
}

/** Một câu lệnh không ghi được một dòng hai lần: trùng mã thì bản sau thắng, như khi ghi lần lượt. */
const lastOf = <T>(all: T[], key: (row: T) => string): T[] => [...new Map(all.map((row) => [key(row), row])).values()];

export class UserData {
  private readonly db: Db;
  constructor(db: Db) { this.db = db; }

  pull(userId: string, known: number | null): Promise<Pulled> {
    return this.db.read(async (sql) => {
      const own = await sql.get("SELECT rev, settings FROM user_data WHERE user_id = $1", userId), rev = Number(own?.rev ?? 0);
      if (known === rev) return { rev, data: null };
      const data: Snapshot = { settings: (own?.settings ?? null) as Settings | null, sessions: await this.sessions(sql, userId), cfop: await this.cfop(sql, userId) };
      return { rev, data };
    });
  }
  /** Lượt giải xếp theo lúc giải; cùng lúc thì theo thứ tự được ghi vào. */
  async sessions(sql: Sql, userId: string): Promise<SessionData> {
    const sessions: SessionData["list"] = (await sql.all(`SELECT id, name FROM solve_sessions WHERE user_id = $1 ORDER BY position, id COLLATE "C"`, userId))
      .map((s) => ({ id: String(s.id), name: String(s.name), solves: [] }));
    const home = new Map(sessions.map((s) => [s.id, s.solves]));
    for (const s of await sql.all("SELECT id, session_id, ms, penalty, scramble, solved_at FROM solves WHERE user_id = $1 ORDER BY solved_at, seq", userId)) {
      home.get(String(s.session_id))?.push({
        id: String(s.id), ms: Number(s.ms), penalty: Number(s.penalty) as Penalty, scramble: String(s.scramble), at: Number(s.solved_at),
      });
    }
    const current = (await sql.get("SELECT current_session FROM user_data WHERE user_id = $1", userId))?.current_session;
    return { list: sessions, current: String(current ?? sessions[0]?.id ?? "") };
  }
  private async cfop(sql: Sql, userId: string): Promise<CfopData> {
    const cfop: CfopData = { algs: {}, status: {}, custom: [] };
    for (const a of await sql.all(`SELECT case_id, id, alg, note FROM algs WHERE user_id = $1 ORDER BY case_id COLLATE "C", position`, userId))
      (cfop.algs[String(a.case_id)] ??= []).push({ id: String(a.id), text: String(a.alg), note: String(a.note) });
    for (const s of await sql.all(`SELECT case_id, status FROM case_status WHERE user_id = $1 ORDER BY case_id COLLATE "C"`, userId))
      cfop.status[String(s.case_id)] = s.status as "learning" | "done";
    cfop.custom = (await sql.all(`SELECT id, name, base FROM custom_cases WHERE user_id = $1 ORDER BY position, id COLLATE "C"`, userId))
      .map((c) => ({ id: String(c.id), name: String(c.name), base: String(c.base) }));
    return cfop;
  }

  /** Ghi hết trong một lần, hoặc không ghi gì. Gửi lại cùng một thay đổi không tạo ra bản trùng. */
  push(userId: string, known: number, c: Changes): Promise<Pushed> {
    return this.db.write(async (sql) => {
      // Câu đầu tiên khoá dòng của người này: hai máy gửi cùng lúc thì ghi lần lượt từng máy.
      const row = await sql.get("INSERT INTO user_data AS d (user_id, rev) VALUES ($1, 1) ON CONFLICT (user_id) DO UPDATE SET rev = d.rev + 1 RETURNING rev", userId);
      const rev = Number(row?.rev);
      if (c.settings) await sql.run("UPDATE user_data SET settings = $1 WHERE user_id = $2", JSON.stringify(c.settings), userId);
      if (c.current !== undefined) await sql.run("UPDATE user_data SET current_session = $1 WHERE user_id = $2", c.current, userId);

      if (c.removedSessions.length) await sql.run("DELETE FROM solve_sessions WHERE user_id = $1 AND id = ANY($2)", userId, c.removedSessions);
      const sessions = lastOf(c.sessions, (s) => s.id);
      if (sessions.length) await sql.run(`INSERT INTO solve_sessions (user_id, id, name, position) SELECT $1::text, * FROM unnest($2::text[], $3::text[], $4::bigint[])
        ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, position = excluded.position`,
        userId, sessions.map((s) => s.id), sessions.map((s) => s.name || "Phiên"), sessions.map((s) => s.position));

      if (c.removedSolves.length) await sql.run("DELETE FROM solves WHERE user_id = $1 AND id = ANY($2)", userId, c.removedSolves);
      const solves = lastOf(c.solves, (s) => s.id);
      if (solves.length) {
        // Phiên có thể vừa bị xoá ở máy khác: dựng lại phiên thay vì làm mất lượt giải.
        await sql.run("INSERT INTO solve_sessions (user_id, id, name, position) SELECT $1::text, id, 'Phiên khôi phục', 9999 FROM unnest($2::text[]) AS id ON CONFLICT DO NOTHING",
          userId, [...new Set(solves.map((s) => s.session))]);
        await sql.run(`INSERT INTO solves (user_id, id, session_id, ms, penalty, scramble, solved_at)
          SELECT $1::text, id, session_id, ms, penalty, scramble, solved_at
          FROM unnest($2::text[], $3::text[], $4::bigint[], $5::smallint[], $6::text[], $7::bigint[]) WITH ORDINALITY AS s (id, session_id, ms, penalty, scramble, solved_at, n) ORDER BY n
          ON CONFLICT (user_id, id) DO UPDATE SET session_id = excluded.session_id, ms = excluded.ms, penalty = excluded.penalty,
            scramble = excluded.scramble, solved_at = excluded.solved_at`,
          userId, solves.map((s) => s.id), solves.map((s) => s.session), solves.map((s) => s.ms), solves.map((s) => s.penalty), solves.map((s) => s.scramble), solves.map((s) => s.at));
      }

      const changed = Object.keys(c.algs), algs = Object.entries(c.algs).flatMap(([caseId, list]) => list.map((a, i) => ({ caseId, i, ...a })));
      if (changed.length) await sql.run("DELETE FROM algs WHERE user_id = $1 AND case_id = ANY($2)", userId, changed);
      if (algs.length) await sql.run(`INSERT INTO algs (user_id, case_id, position, id, alg, note) SELECT $1::text, * FROM unnest($2::text[], $3::bigint[], $4::text[], $5::text[], $6::text[])`,
        userId, algs.map((a) => a.caseId), algs.map((a) => a.i), algs.map((a) => a.id), algs.map((a) => a.text), algs.map((a) => a.note));

      const forgotten = Object.keys(c.status).filter((k) => c.status[k] === "new"), learnt = Object.entries(c.status).filter(([, s]) => s !== "new");
      if (forgotten.length) await sql.run("DELETE FROM case_status WHERE user_id = $1 AND case_id = ANY($2)", userId, forgotten);
      if (learnt.length) await sql.run(`INSERT INTO case_status (user_id, case_id, status) SELECT $1::text, * FROM unnest($2::text[], $3::text[])
        ON CONFLICT (user_id, case_id) DO UPDATE SET status = excluded.status`, userId, learnt.map(([k]) => k), learnt.map(([, s]) => s));

      if (c.removedCustom.length) await sql.run("DELETE FROM custom_cases WHERE user_id = $1 AND id = ANY($2)", userId, c.removedCustom);
      const custom = lastOf(c.custom, (x) => x.id);
      if (custom.length) await sql.run(`INSERT INTO custom_cases (user_id, id, name, base, position) SELECT $1::text, * FROM unnest($2::text[], $3::text[], $4::text[], $5::bigint[])
        ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, base = excluded.base, position = excluded.position`,
        userId, custom.map((x) => x.id), custom.map((x) => x.name || "Hình riêng"), custom.map((x) => x.base), custom.map((x) => x.position));
      return { rev, stale: rev - 1 !== known };
    });
  }
}
