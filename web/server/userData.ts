/** Phiên bấm giờ, lượt giải, công thức và cài đặt của một người. Mọi câu lệnh đều khoá theo user_id. */
import type { Changes, Pulled, Pushed, Snapshot } from "../src/models/account/api.ts";
import type { Alg, CfopData, Penalty, SessionData, Settings } from "../src/models/types.ts";
import { list, object, oneOf, text, whole, type Loose } from "./clean.ts";
import { transaction, type Db } from "./db.ts";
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

export class UserData {
  private readonly db: Db;
  constructor(db: Db) { this.db = db; }

  rev(userId: string): number {
    return Number(this.db.prepare("SELECT rev FROM user_data WHERE user_id = ?").get(userId)?.rev ?? 0);
  }
  pull(userId: string, known: number | null): Pulled {
    const rev = this.rev(userId);
    return { rev, data: known === rev ? null : this.snapshot(userId) };
  }
  private snapshot(userId: string): Snapshot {
    const own = this.db.prepare("SELECT settings FROM user_data WHERE user_id = ?").get(userId);
    return {
      settings: typeof own?.settings === "string" ? JSON.parse(own.settings) as Settings : null,
      sessions: this.sessions(userId),
      cfop: this.cfop(userId),
    };
  }
  /** Lượt giải xếp theo lúc giải; cùng lúc thì theo thứ tự được ghi vào. */
  sessions(userId: string): SessionData {
    const sessions: SessionData["list"] = this.db.prepare("SELECT id, name FROM solve_sessions WHERE user_id = ? ORDER BY position, id").all(userId)
      .map((s) => ({ id: String(s.id), name: String(s.name), solves: [] }));
    const home = new Map(sessions.map((s) => [s.id, s.solves]));
    for (const s of this.db.prepare("SELECT id, session_id, ms, penalty, scramble, solved_at FROM solves WHERE user_id = ? ORDER BY solved_at, rowid").all(userId)) {
      home.get(String(s.session_id))?.push({
        id: String(s.id), ms: Number(s.ms), penalty: Number(s.penalty) as Penalty, scramble: String(s.scramble), at: Number(s.solved_at),
      });
    }
    const current = this.db.prepare("SELECT current_session FROM user_data WHERE user_id = ?").get(userId)?.current_session;
    return { list: sessions, current: String(current ?? sessions[0]?.id ?? "") };
  }
  private cfop(userId: string): CfopData {
    const cfop: CfopData = { algs: {}, status: {}, custom: [] };
    for (const a of this.db.prepare("SELECT case_id, id, alg, note FROM algs WHERE user_id = ? ORDER BY case_id, position").all(userId))
      (cfop.algs[String(a.case_id)] ??= []).push({ id: String(a.id), text: String(a.alg), note: String(a.note) });
    for (const s of this.db.prepare("SELECT case_id, status FROM case_status WHERE user_id = ?").all(userId))
      cfop.status[String(s.case_id)] = s.status as "learning" | "done";
    cfop.custom = this.db.prepare("SELECT id, name, base FROM custom_cases WHERE user_id = ? ORDER BY position, id").all(userId)
      .map((c) => ({ id: String(c.id), name: String(c.name), base: String(c.base) }));
    return cfop;
  }

  /** Ghi hết trong một lần, hoặc không ghi gì. Gửi lại cùng một thay đổi không tạo ra bản trùng. */
  push(userId: string, known: number, c: Changes): Pushed {
    const { db } = this;
    return transaction(db, () => {
      const stale = this.rev(userId) !== known;
      db.prepare("INSERT INTO user_data (user_id, rev) VALUES (?, 1) ON CONFLICT (user_id) DO UPDATE SET rev = rev + 1").run(userId);
      if (c.settings) db.prepare("UPDATE user_data SET settings = ? WHERE user_id = ?").run(JSON.stringify(c.settings), userId);
      if (c.current !== undefined) db.prepare("UPDATE user_data SET current_session = ? WHERE user_id = ?").run(c.current, userId);

      const removeSession = db.prepare("DELETE FROM solve_sessions WHERE user_id = ? AND id = ?");
      for (const gone of c.removedSessions) removeSession.run(userId, gone);
      const putSession = db.prepare(`INSERT INTO solve_sessions (user_id, id, name, position) VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, position = excluded.position`);
      for (const s of c.sessions) putSession.run(userId, s.id, s.name || "Phiên", s.position);

      const removeSolve = db.prepare("DELETE FROM solves WHERE user_id = ? AND id = ?");
      for (const gone of c.removedSolves) removeSolve.run(userId, gone);
      // Phiên có thể vừa bị xoá ở máy khác: dựng lại phiên thay vì làm mất lượt giải.
      const keepSession = db.prepare("INSERT INTO solve_sessions (user_id, id, name, position) VALUES (?, ?, 'Phiên khôi phục', 9999) ON CONFLICT DO NOTHING");
      for (const session of new Set(c.solves.map((s) => s.session))) keepSession.run(userId, session);
      const putSolve = db.prepare(`INSERT INTO solves (user_id, id, session_id, ms, penalty, scramble, solved_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, id) DO UPDATE SET session_id = excluded.session_id, ms = excluded.ms, penalty = excluded.penalty,
          scramble = excluded.scramble, solved_at = excluded.solved_at`);
      for (const s of c.solves) putSolve.run(userId, s.id, s.session, s.ms, s.penalty, s.scramble, s.at);

      const clearAlgs = db.prepare("DELETE FROM algs WHERE user_id = ? AND case_id = ?");
      const putAlg = db.prepare("INSERT INTO algs (user_id, case_id, position, id, alg, note) VALUES (?, ?, ?, ?, ?, ?)");
      for (const [caseId, algs] of Object.entries(c.algs)) {
        clearAlgs.run(userId, caseId);
        algs.forEach((a, i) => putAlg.run(userId, caseId, i, a.id, a.text, a.note));
      }
      const clearStatus = db.prepare("DELETE FROM case_status WHERE user_id = ? AND case_id = ?");
      const putStatus = db.prepare("INSERT INTO case_status (user_id, case_id, status) VALUES (?, ?, ?) ON CONFLICT (user_id, case_id) DO UPDATE SET status = excluded.status");
      for (const [caseId, status] of Object.entries(c.status)) {
        if (status === "new") clearStatus.run(userId, caseId);
        else putStatus.run(userId, caseId, status);
      }
      const removeCustom = db.prepare("DELETE FROM custom_cases WHERE user_id = ? AND id = ?");
      for (const gone of c.removedCustom) removeCustom.run(userId, gone);
      const putCustom = db.prepare(`INSERT INTO custom_cases (user_id, id, name, base, position) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, base = excluded.base, position = excluded.position`);
      for (const x of c.custom) putCustom.run(userId, x.id, x.name || "Hình riêng", x.base, x.position);
      return { rev: this.rev(userId), stale };
    });
  }
}
