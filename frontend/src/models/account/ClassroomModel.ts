import { Observable } from "../Observable";
import type { SessionData } from "../types";
import type { ApiClient, TeacherApi } from "./ApiClient";
import type { AccountData, Classroom, Homework, NewHomework, NewPassword, StudentResults, User } from "./api";

/** Bài đã làm tới đâu, tính từ dữ liệu trên máy nên đúng ngay cả khi chưa gửi kịp. Cùng cách tính với máy chủ. */
export function progressOf(h: Homework, data: { sessions: SessionData; cfop: AccountData["cfop"] }): number {
  const done = h.kind === "algs"
    ? new Set(h.algs.map((a) => a.caseId).filter((id) => data.cfop.status[id] === "done")).size
    : data.sessions.list.flatMap((s) => s.solves).filter((s) => s.penalty !== -1 && s.at >= h.createdAt && s.at <= (h.dueAt ?? Infinity)).length;
  return Math.min(done, h.total);
}
export type HomeworkState = "done" | "late" | "open";
export const stateOf = (h: Homework, done: number, now: number): HomeworkState =>
  done >= h.total ? "done" : h.dueAt !== null && now > h.dueAt ? "late" : "open";

/** Dữ liệu lớp học lấy từ máy chủ: thầy có lớp và học sinh, học sinh có bài tập của mình. */
export class ClassroomModel extends Observable<{ change: undefined }> {
  classroom: Classroom | null = null;
  homework: Homework[] | null = null;
  user: User | null = null;
  /** Thầy cô mà quản trị đang làm thay; null là lớp của chính mình. */
  teacherId: string | null = null;
  private desk: TeacherApi;

  constructor(private readonly api: ApiClient) {
    super();
    this.desk = api.teacher(null);
  }

  /** Đổi người thì bỏ hết dữ liệu của người trước. */
  setUser(user: User | null): void {
    if (user?.id === this.user?.id) return;
    this.user = user;
    this.classroom = this.homework = null;
    this.emit("change", undefined);
  }
  /** Chuyển sang lớp học của thầy cô khác. */
  openTeacher(teacherId: string | null): void {
    if (teacherId === this.teacherId) return;
    this.teacherId = teacherId;
    this.desk = this.api.teacher(teacherId);
    this.classroom = null;
  }
  async load(): Promise<void> {
    const { user, desk } = this;
    if (!user) return;
    if (user.role === "teacher") {
      const classroom = await desk.classroom();
      if (this.user === user && this.desk === desk) this.classroom = classroom;
    } else {
      const homework = await this.api.homework();
      if (this.user === user) this.homework = homework;
    }
    this.emit("change", undefined);
  }
  results(studentId: string): Promise<StudentResults> {
    return this.desk.results(studentId);
  }

  // ---------- Việc của thầy. Máy chủ kiểm tra quyền ----------
  addClass = (name: string): Promise<{ id: string }> => this.then(this.desk.addClass(name));
  renameClass = (id: string, name: string): Promise<unknown> => this.then(this.desk.renameClass(id, name));
  removeClass = (id: string): Promise<unknown> => this.then(this.desk.removeClass(id));
  leave = (classId: string, studentId: string): Promise<unknown> => this.then(this.desk.leave(classId, studentId));
  renameStudent = (id: string, name: string): Promise<unknown> => this.then(this.desk.renameStudent(id, name));
  resetPassword = (id: string): Promise<NewPassword> => this.then(this.desk.resetPassword(id));
  addHomework = (classId: string, homework: NewHomework): Promise<unknown> => this.then(this.desk.addHomework(classId, homework));
  removeHomework = (id: string): Promise<unknown> => this.then(this.desk.removeHomework(id));
  /**
   * Tạo tài khoản cho từng tên, rồi xếp thêm các em đã có tài khoản vào lớp.
   * Lỡ dừng giữa chừng thì vẫn trả về mật khẩu của những em đã tạo xong, vì không xem lại được.
   */
  async addStudents(classId: string | null, names: readonly string[], existing: readonly string[]): Promise<{ made: NewPassword[]; error: unknown }> {
    // Giữ đúng thầy cô lúc bắt đầu, dù người dùng chuyển trang giữa chừng.
    const made: NewPassword[] = [], { desk } = this;
    let error: unknown = null;
    try {
      for (const name of names) made.push(await desk.addStudent(name, "", classId));
      if (classId) for (const id of existing) await desk.join(classId, id);
    } catch (e) { error = e; }
    await this.load().catch(() => { /* lỗi đầu tiên quan trọng hơn */ });
    return { made, error };
  }
  /** Làm xong thì tải lại để thấy kết quả. */
  private async then<T>(work: Promise<T>): Promise<T> {
    const result = await work;
    await this.load();
    return result;
  }
}
