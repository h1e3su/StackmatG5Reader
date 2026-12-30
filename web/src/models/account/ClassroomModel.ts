import { Observable } from "../Observable";
import type { SessionData } from "../types";
import type { ApiClient } from "./ApiClient";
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

  constructor(private readonly api: ApiClient) { super(); }

  /** Đổi người thì bỏ hết dữ liệu của người trước. */
  setUser(user: User | null): void {
    if (user?.id === this.user?.id) return;
    this.user = user;
    this.classroom = this.homework = null;
    this.emit("change", undefined);
  }
  async load(): Promise<void> {
    const { user } = this;
    if (!user) return;
    if (user.role === "teacher") {
      const classroom = await this.api.classroom();
      if (this.user === user) this.classroom = classroom;
    } else {
      const homework = await this.api.homework();
      if (this.user === user) this.homework = homework;
    }
    this.emit("change", undefined);
  }
  results(studentId: string): Promise<StudentResults> {
    return this.api.results(studentId);
  }

  // ---------- Việc của thầy. Máy chủ kiểm tra quyền ----------
  addClass = (name: string): Promise<{ id: string }> => this.then(this.api.addClass(name));
  renameClass = (id: string, name: string): Promise<unknown> => this.then(this.api.renameClass(id, name));
  removeClass = (id: string): Promise<unknown> => this.then(this.api.removeClass(id));
  leave = (classId: string, studentId: string): Promise<unknown> => this.then(this.api.leave(classId, studentId));
  renameStudent = (id: string, name: string): Promise<unknown> => this.then(this.api.renameStudent(id, name));
  resetPassword = (id: string): Promise<NewPassword> => this.then(this.api.resetPassword(id));
  addHomework = (classId: string, homework: NewHomework): Promise<unknown> => this.then(this.api.addHomework(classId, homework));
  removeHomework = (id: string): Promise<unknown> => this.then(this.api.removeHomework(id));
  /**
   * Tạo tài khoản cho từng tên, rồi xếp thêm các em đã có tài khoản vào lớp.
   * Lỡ dừng giữa chừng thì vẫn trả về mật khẩu của những em đã tạo xong, vì không xem lại được.
   */
  async addStudents(classId: string | null, names: readonly string[], existing: readonly string[]): Promise<{ made: NewPassword[]; error: unknown }> {
    const made: NewPassword[] = [];
    let error: unknown = null;
    try {
      for (const name of names) made.push(await this.api.addStudent(name, "", classId));
      if (classId) for (const id of existing) await this.api.join(classId, id);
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
