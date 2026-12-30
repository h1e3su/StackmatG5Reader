/**
 * Lớp, học sinh và bài tập. Mọi hàm nhận teacherId và tự kiểm tra quyền: chỉ đụng được tới lớp của thầy cô này
 * và học sinh có teacher_id là thầy cô này. Ai được dùng teacherId nào thì app.ts quyết định.
 */
import type { ClassInfo, Classroom, Homework, NewPassword, StudentInfo, StudentResults } from "../src/models/account/api.ts";
import type { Auth } from "./auth.ts";
import { list, name, object, text, whole } from "./clean.ts";
import { newId, transaction, type Db, type Row } from "./db.ts";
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
  private ownClass(teacherId: string, classId: string): void {
    if (!this.db.prepare("SELECT 1 FROM classes WHERE id = ? AND teacher_id = ?").get(classId, teacherId)) throw notFound(NO_CLASS);
  }
  private ownStudent(teacherId: string, studentId: string): Row {
    const row = this.db.prepare("SELECT id, name, username FROM users WHERE id = ? AND teacher_id = ? AND role = 'student'").get(studentId, teacherId);
    if (!row) throw notFound(NO_STUDENT);
    return row;
  }

  // ---------- Thầy đọc ----------
  overview(teacherId: string): Classroom {
    const classes: ClassInfo[] = this.db.prepare("SELECT id, name FROM classes WHERE teacher_id = ? ORDER BY created_at, rowid").all(teacherId)
      .map((c) => ({ id: String(c.id), name: String(c.name), studentIds: [] }));
    const members = new Map(classes.map((c) => [c.id, c.studentIds]));
    for (const m of this.db.prepare("SELECT class_id, student_id FROM class_members WHERE teacher_id = ? ORDER BY joined_at, rowid").all(teacherId))
      members.get(String(m.class_id))?.push(String(m.student_id));
    const teacher = { id: teacherId, name: String(this.db.prepare("SELECT name FROM users WHERE id = ?").get(teacherId)?.name) };
    return { teacher, classes, students: this.students(teacherId), homework: this.homework("c.teacher_id = ?", teacherId) };
  }
  /** @param teacherId null là học sinh của mọi thầy cô, chỉ dành cho quản trị */
  students(teacherId: string | null): StudentInfo[] {
    return this.db.prepare(`
      SELECT u.id, u.teacher_id, u.name, u.username, u.must_change_password, u.reset_requested_at, u.adult_confirmed_at,
        (SELECT count(*) FROM solves s WHERE s.user_id = u.id) AS solves,
        (SELECT max(solved_at) FROM solves s WHERE s.user_id = u.id) AS last
      FROM users u WHERE u.role = 'student' AND (? IS NULL OR u.teacher_id = ?)`).all(teacherId, teacherId)
      .map((s): StudentInfo => ({
        id: String(s.id), teacherId: String(s.teacher_id), name: String(s.name), username: String(s.username),
        mustChangePassword: s.must_change_password === 1, resetRequestedAt: numberOrNull(s.reset_requested_at),
        solves: Number(s.solves), lastSolveAt: numberOrNull(s.last), aiAllowed: s.adult_confirmed_at !== null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }
  results(teacherId: string, studentId: string): StudentResults {
    const s = this.ownStudent(teacherId, studentId);
    const status = this.db.prepare("SELECT ifnull(sum(status = 'learning'), 0) AS learning, ifnull(sum(status = 'done'), 0) AS done FROM case_status WHERE user_id = ?").get(studentId);
    return {
      student: { id: String(s.id), name: String(s.name), username: String(s.username) },
      sessions: this.data.sessions(studentId), learning: Number(status?.learning), done: Number(status?.done),
    };
  }

  // ---------- Thầy ghi ----------
  addClass(teacherId: string, raw: unknown): { id: string } {
    const id = newId(), title = name(object(raw, "lớp").name, "tên lớp", 60);
    this.db.prepare("INSERT INTO classes (id, teacher_id, name, created_at) VALUES (?, ?, ?, ?)").run(id, teacherId, title, this.now());
    return { id };
  }
  renameClass(teacherId: string, classId: string, raw: unknown): void {
    this.ownClass(teacherId, classId);
    this.db.prepare("UPDATE classes SET name = ? WHERE id = ?").run(name(object(raw, "lớp").name, "tên lớp", 60), classId);
  }
  /** Bài tập của lớp mất theo; tài khoản và kết quả của học sinh thì còn. */
  removeClass(teacherId: string, classId: string): void {
    this.ownClass(teacherId, classId);
    this.db.prepare("DELETE FROM classes WHERE id = ?").run(classId);
  }
  async addStudent(teacherId: string, raw: unknown): Promise<NewPassword> {
    const v = object(raw, "học sinh");
    const title = name(v.name, "tên học sinh", 60), username = text(v.username ?? "", "tên đăng nhập", 60).trim().toLowerCase();
    const classId = v.classId === null || v.classId === undefined ? null : text(v.classId, "lớp", 40);
    if (classId) this.ownClass(teacherId, classId);
    const made = await this.auth.invite(teacherId, title, username);
    if (classId) this.join(teacherId, classId, made.userId);
    return made;
  }
  renameStudent(teacherId: string, studentId: string, raw: unknown): void {
    this.ownStudent(teacherId, studentId);
    this.db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name(object(raw, "học sinh").name, "tên học sinh", 60), studentId);
  }
  /** Thầy cô xác nhận em này đủ 18 tuổi, hoặc rút lại. Rút lại thì từ lúc đó không video nào của em được gửi cho AI nữa. */
  allowAi(teacherId: string, studentId: string, allowed: boolean, by: string): void {
    this.ownStudent(teacherId, studentId);
    this.db.prepare("UPDATE users SET adult_confirmed_at = ?, adult_confirmed_by = ? WHERE id = ?").run(allowed ? this.now() : null, allowed ? by : null, studentId);
  }
  async resetPassword(teacherId: string, studentId: string): Promise<NewPassword> {
    const s = this.ownStudent(teacherId, studentId);
    return { userId: studentId, name: String(s.name), username: String(s.username), password: await this.auth.resetPassword(studentId) };
  }
  join(teacherId: string, classId: string, studentId: string): void {
    this.ownClass(teacherId, classId);
    this.ownStudent(teacherId, studentId);
    this.db.prepare("INSERT INTO class_members (class_id, student_id, teacher_id, joined_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .run(classId, studentId, teacherId, this.now());
  }
  leave(teacherId: string, classId: string, studentId: string): void {
    this.ownClass(teacherId, classId);
    this.db.prepare("DELETE FROM class_members WHERE class_id = ? AND student_id = ?").run(classId, studentId);
  }

  // ---------- Bài tập ----------
  addHomework(teacherId: string, classId: string, raw: unknown): { id: string } {
    this.ownClass(teacherId, classId);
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
    transaction(this.db, () => {
      this.db.prepare("INSERT INTO homework (id, class_id, kind, title, note, solve_count, due_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, classId, algs ? "algs" : "solves", title, note, count, due, this.now());
      const put = this.db.prepare("INSERT INTO homework_algs (homework_id, position, case_id, case_name, alg) VALUES (?, ?, ?, ?, ?)");
      algs?.forEach((a, i) => put.run(id, i, a.caseId, a.caseName, a.alg));
    });
    return { id };
  }
  removeHomework(teacherId: string, homeworkId: string): void {
    const { changes } = this.db.prepare("DELETE FROM homework WHERE id = ? AND class_id IN (SELECT id FROM classes WHERE teacher_id = ?)").run(homeworkId, teacherId);
    if (!changes) throw notFound("Không tìm thấy bài tập này.");
  }
  /** Bài của mọi lớp mà học sinh đang ở, chỉ kèm tiến độ của chính em. */
  homeworkOf(studentId: string): Homework[] {
    return this.homework("c.id IN (SELECT class_id FROM class_members WHERE student_id = ?)", studentId, studentId);
  }
  /** `where` chỉ được là chuỗi viết sẵn trong file này. */
  private homework(where: string, key: string, onlyStudent: string | null = null): Homework[] {
    const from = `FROM homework h JOIN classes c ON c.id = h.class_id`;
    const all = new Map(this.db.prepare(`SELECT h.*, c.name AS class_name ${from} WHERE ${where} ORDER BY h.created_at DESC, h.rowid DESC`).all(key)
      .map((h): [string, Homework] => [String(h.id), {
        id: String(h.id), classId: String(h.class_id), className: String(h.class_name), kind: h.kind as Homework["kind"], title: String(h.title),
        note: String(h.note), dueAt: numberOrNull(h.due_at), createdAt: Number(h.created_at), algs: [], total: Number(h.solve_count ?? 0), done: {},
      }]));
    for (const a of this.db.prepare(`SELECT a.* ${from} JOIN homework_algs a ON a.homework_id = h.id WHERE ${where} ORDER BY a.position`).all(key))
      all.get(String(a.homework_id))?.algs.push({ caseId: String(a.case_id), caseName: String(a.case_name), alg: String(a.alg) });
    for (const h of all.values()) if (h.kind === "algs") h.total = new Set(h.algs.map((a) => a.caseId)).size;
    const progress = this.db.prepare(`
      SELECT h.id, m.student_id, CASE h.kind
        WHEN 'solves' THEN (SELECT count(*) FROM solves s WHERE s.user_id = m.student_id AND s.penalty <> -1
          AND s.solved_at >= h.created_at AND s.solved_at <= ifnull(h.due_at, 9007199254740991))
        ELSE (SELECT count(*) FROM case_status k WHERE k.user_id = m.student_id AND k.status = 'done'
          AND k.case_id IN (SELECT case_id FROM homework_algs a WHERE a.homework_id = h.id))
        END AS done
      ${from} JOIN class_members m ON m.class_id = h.class_id
      WHERE ${where} AND (? IS NULL OR m.student_id = ?)`).all(key, onlyStudent, onlyStudent);
    for (const p of progress) {
      const h = all.get(String(p.id));
      if (h) h.done[String(p.student_id)] = Math.min(Number(p.done), h.total);
    }
    return [...all.values()];
  }
}
