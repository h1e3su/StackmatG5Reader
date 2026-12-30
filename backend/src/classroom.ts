/**
 * Lớp, học sinh và bài tập. Mọi hàm nhận teacherId và tự kiểm tra quyền: chỉ đụng được tới lớp của thầy cô này
 * và học sinh có teacher_id là thầy cô này. Ai được dùng teacherId nào thì app.ts quyết định.
 */
import type { ClassInfo, Classroom, Homework, NewPassword, StudentInfo, StudentResults } from "../../shared/api.ts";
import type { Auth } from "./auth.ts";
import { list, name, object, text, whole } from "./clean.ts";
import { newId, type Db, type Row, type Sql } from "./db.ts";
import { badRequest, notFound } from "./errors.ts";
import type { UserData } from "./userData.ts";

const NO_CLASS = "Không tìm thấy lớp này.", NO_STUDENT = "Không tìm thấy học sinh này.";
const numberOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export class ClassroomStore {
  private readonly db: Db;
  private readonly auth: Auth;
  private readonly data: UserData;
  private readonly now: () => number;
  constructor(db: Db, auth: Auth, data: UserData, now: () => number) {
    this.db = db;
    this.auth = auth;
    this.data = data;
    this.now = now;
  }

  // ---------- Kiểm tra quyền ----------
  private async ownClass(teacherId: string, classId: string): Promise<void> {
    if (!await this.db.get("SELECT 1 FROM classes WHERE id = $1 AND teacher_id = $2", classId, teacherId)) throw notFound(NO_CLASS);
  }
  private async ownStudent(teacherId: string, studentId: string): Promise<Row> {
    const row = await this.db.get("SELECT id, name, username FROM users WHERE id = $1 AND teacher_id = $2 AND role = 'student'", studentId, teacherId);
    if (!row) throw notFound(NO_STUDENT);
    return row;
  }

  // ---------- Thầy đọc ----------
  overview(teacherId: string): Promise<Classroom> {
    return this.db.read(async (sql) => {
      const classes: ClassInfo[] = (await sql.all("SELECT id, name FROM classes WHERE teacher_id = $1 ORDER BY created_at, seq", teacherId))
        .map((c) => ({ id: String(c.id), name: String(c.name), studentIds: [] }));
      const members = new Map(classes.map((c) => [c.id, c.studentIds]));
      for (const m of await sql.all("SELECT class_id, student_id FROM class_members WHERE teacher_id = $1 ORDER BY joined_at, seq", teacherId))
        members.get(String(m.class_id))?.push(String(m.student_id));
      const teacher = { id: teacherId, name: String((await sql.get("SELECT name FROM users WHERE id = $1", teacherId))?.name) };
      return { teacher, classes, students: await this.students(sql, teacherId), homework: await this.homework(sql, "c.teacher_id = $1", teacherId) };
    });
  }
  /** @param teacherId null là học sinh của mọi thầy cô, chỉ dành cho quản trị */
  async students(sql: Sql, teacherId: string | null): Promise<StudentInfo[]> {
    return (await sql.all(`
      SELECT u.id, u.teacher_id, u.name, u.username, u.must_change_password, u.reset_requested_at, u.adult_confirmed_at,
        (SELECT count(*) FROM solves s WHERE s.user_id = u.id) AS solves,
        (SELECT max(solved_at) FROM solves s WHERE s.user_id = u.id) AS last
      FROM users u WHERE u.role = 'student' AND ($1::text IS NULL OR u.teacher_id = $1)`, teacherId))
      .map((s): StudentInfo => ({
        id: String(s.id), teacherId: String(s.teacher_id), name: String(s.name), username: String(s.username),
        mustChangePassword: s.must_change_password === true, resetRequestedAt: numberOrNull(s.reset_requested_at),
        solves: Number(s.solves), lastSolveAt: numberOrNull(s.last), aiAllowed: s.adult_confirmed_at !== null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }
  async results(teacherId: string, studentId: string): Promise<StudentResults> {
    const s = await this.ownStudent(teacherId, studentId);
    return this.db.read(async (sql) => {
      const status = await sql.get(`SELECT count(*) FILTER (WHERE status = 'learning') AS learning, count(*) FILTER (WHERE status = 'done') AS done
        FROM case_status WHERE user_id = $1`, studentId);
      return {
        student: { id: String(s.id), name: String(s.name), username: String(s.username) },
        sessions: await this.data.sessions(sql, studentId), learning: Number(status?.learning), done: Number(status?.done),
      };
    });
  }

  // ---------- Thầy ghi ----------
  async addClass(teacherId: string, raw: unknown): Promise<{ id: string }> {
    const id = newId(), title = name(object(raw, "lớp").name, "tên lớp", 60);
    await this.db.run("INSERT INTO classes (id, teacher_id, name, created_at) VALUES ($1, $2, $3, $4)", id, teacherId, title, this.now());
    return { id };
  }
  async renameClass(teacherId: string, classId: string, raw: unknown): Promise<void> {
    await this.ownClass(teacherId, classId);
    await this.db.run("UPDATE classes SET name = $1 WHERE id = $2", name(object(raw, "lớp").name, "tên lớp", 60), classId);
  }
  /** Bài tập của lớp mất theo; tài khoản và kết quả của học sinh thì còn. */
  async removeClass(teacherId: string, classId: string): Promise<void> {
    await this.ownClass(teacherId, classId);
    await this.db.run("DELETE FROM classes WHERE id = $1", classId);
  }
  async addStudent(teacherId: string, raw: unknown): Promise<NewPassword> {
    const v = object(raw, "học sinh");
    const title = name(v.name, "tên học sinh", 60), username = text(v.username ?? "", "tên đăng nhập", 60).trim().toLowerCase();
    const classId = v.classId === null || v.classId === undefined ? null : text(v.classId, "lớp", 40);
    if (classId) await this.ownClass(teacherId, classId);
    const made = await this.auth.invite(teacherId, title, username);
    if (classId) await this.join(teacherId, classId, made.userId);
    return made;
  }
  async renameStudent(teacherId: string, studentId: string, raw: unknown): Promise<void> {
    await this.ownStudent(teacherId, studentId);
    await this.db.run("UPDATE users SET name = $1 WHERE id = $2", name(object(raw, "học sinh").name, "tên học sinh", 60), studentId);
  }
  /** Thầy cô xác nhận em này đủ 18 tuổi, hoặc rút lại. Rút lại thì từ lúc đó không video nào của em được gửi cho AI nữa. */
  async allowAi(teacherId: string, studentId: string, allowed: boolean, by: string): Promise<void> {
    await this.ownStudent(teacherId, studentId);
    await this.db.run("UPDATE users SET adult_confirmed_at = $1, adult_confirmed_by = $2 WHERE id = $3", allowed ? this.now() : null, allowed ? by : null, studentId);
  }
  async resetPassword(teacherId: string, studentId: string): Promise<NewPassword> {
    const s = await this.ownStudent(teacherId, studentId);
    return { userId: studentId, name: String(s.name), username: String(s.username), password: await this.auth.resetPassword(studentId) };
  }
  async join(teacherId: string, classId: string, studentId: string): Promise<void> {
    await this.ownClass(teacherId, classId);
    await this.ownStudent(teacherId, studentId);
    await this.db.run("INSERT INTO class_members (class_id, student_id, teacher_id, joined_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
      classId, studentId, teacherId, this.now());
  }
  async leave(teacherId: string, classId: string, studentId: string): Promise<void> {
    await this.ownClass(teacherId, classId);
    await this.db.run("DELETE FROM class_members WHERE class_id = $1 AND student_id = $2", classId, studentId);
  }

  // ---------- Bài tập ----------
  async addHomework(teacherId: string, classId: string, raw: unknown): Promise<{ id: string }> {
    await this.ownClass(teacherId, classId);
    const v = object(raw, "bài tập");
    if ((v.algs === undefined) === (v.solveCount === undefined)) throw badRequest("Bài tập phải là học công thức hoặc giải đủ số lượt.");
    const algs = v.algs === undefined ? null : list(v.algs, "công thức", 200).map((x) => {
      const a = object(x, "công thức"), caseId = name(a.caseId, "hình", 40);
      // Hình riêng chỉ có trong tài khoản của thầy, học sinh không mở được.
      if (caseId.startsWith("OWN-")) throw badRequest("Chưa giao được hình riêng, chỉ giao được hình F2L, OLL, PLL và VLS.");
      return { caseId, caseName: name(a.caseName, "tên hình", 60), alg: name(a.alg, "công thức", 600) };
    });
    if (algs && !algs.length) throw badRequest("Hãy thêm ít nhất một công thức.");
    const count = v.solveCount === undefined ? null : whole(v.solveCount, "Số lượt giải", 1000);
    if (count === 0) throw badRequest("Số lượt giải phải từ 1 trở lên.");
    const due = v.dueAt === null || v.dueAt === undefined ? null : whole(v.dueAt, "Hạn nộp");
    const id = newId(), title = name(v.title, "tên bài", 80), note = text(v.note ?? "", "ghi chú", 500).trim();
    await this.db.write(async (sql) => {
      await sql.run("INSERT INTO homework (id, class_id, kind, title, note, solve_count, due_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        id, classId, algs ? "algs" : "solves", title, note, count, due, this.now());
      if (algs) await sql.run("INSERT INTO homework_algs (homework_id, position, case_id, case_name, alg) SELECT $1::text, * FROM unnest($2::bigint[], $3::text[], $4::text[], $5::text[])",
        id, algs.map((_, i) => i), algs.map((a) => a.caseId), algs.map((a) => a.caseName), algs.map((a) => a.alg));
    });
    return { id };
  }
  async removeHomework(teacherId: string, homeworkId: string): Promise<void> {
    if (!await this.db.run("DELETE FROM homework WHERE id = $1 AND class_id IN (SELECT id FROM classes WHERE teacher_id = $2)", homeworkId, teacherId)) throw notFound("Không tìm thấy bài tập này.");
  }
  /** Bài của mọi lớp mà học sinh đang ở, chỉ kèm tiến độ của chính em. */
  homeworkOf(studentId: string): Promise<Homework[]> {
    return this.db.read((sql) => this.homework(sql, "c.id IN (SELECT class_id FROM class_members WHERE student_id = $1)", studentId, studentId));
  }
  /** `where` chỉ được là chuỗi viết sẵn trong file này; $1 trong đó là `key`. */
  private async homework(sql: Sql, where: string, key: string, onlyStudent: string | null = null): Promise<Homework[]> {
    const from = `FROM homework h JOIN classes c ON c.id = h.class_id`;
    const all = new Map((await sql.all(`SELECT h.*, c.name AS class_name ${from} WHERE ${where} ORDER BY h.created_at DESC, h.seq DESC`, key))
      .map((h): [string, Homework] => [String(h.id), {
        id: String(h.id), classId: String(h.class_id), className: String(h.class_name), kind: h.kind as Homework["kind"], title: String(h.title),
        note: String(h.note), dueAt: numberOrNull(h.due_at), createdAt: Number(h.created_at), algs: [], total: Number(h.solve_count ?? 0), done: {},
      }]));
    for (const a of await sql.all(`SELECT a.* ${from} JOIN homework_algs a ON a.homework_id = h.id WHERE ${where} ORDER BY a.position`, key))
      all.get(String(a.homework_id))?.algs.push({ caseId: String(a.case_id), caseName: String(a.case_name), alg: String(a.alg) });
    for (const h of all.values()) if (h.kind === "algs") h.total = new Set(h.algs.map((a) => a.caseId)).size;
    const progress = await sql.all(`
      SELECT h.id, m.student_id, CASE h.kind
        WHEN 'solves' THEN (SELECT count(*) FROM solves s WHERE s.user_id = m.student_id AND s.penalty <> -1
          AND s.solved_at >= h.created_at AND (h.due_at IS NULL OR s.solved_at <= h.due_at))
        ELSE (SELECT count(*) FROM case_status k WHERE k.user_id = m.student_id AND k.status = 'done'
          AND k.case_id IN (SELECT case_id FROM homework_algs a WHERE a.homework_id = h.id))
        END AS done
      ${from} JOIN class_members m ON m.class_id = h.class_id
      WHERE ${where} AND ($2::text IS NULL OR m.student_id = $2) ORDER BY m.joined_at, m.seq`, key, onlyStudent);
    for (const p of progress) {
      const h = all.get(String(p.id));
      if (h) h.done[String(p.student_id)] = Math.min(Number(p.done), h.total);
    }
    return [...all.values()];
  }
}
