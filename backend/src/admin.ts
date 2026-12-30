/** Việc của quản trị: thấy mọi thầy cô và học sinh, tạo thầy cô, cấp lại mật khẩu thầy cô. */
import type { AdminOverview, NewPassword, TeacherInfo } from "../../shared/api.ts";
import type { Auth } from "./auth.ts";
import type { ClassroomStore } from "./classroom.ts";
import { name, object, text } from "./clean.ts";
import type { Db, Row } from "./db.ts";
import { HttpError, notFound } from "./errors.ts";

export class AdminStore {
  private readonly db: Db;
  private readonly auth: Auth;
  private readonly classroom: ClassroomStore;
  constructor(db: Db, auth: Auth, classroom: ClassroomStore) {
    this.db = db;
    this.auth = auth;
    this.classroom = classroom;
  }

  /** Ném lỗi nếu mã này không phải của một thầy cô. */
  async teacher(id: string): Promise<Row> {
    const row = await this.db.get("SELECT id, name, username, is_admin FROM users WHERE id = $1 AND role = 'teacher'", id);
    if (!row) throw notFound("Không tìm thấy thầy cô này.");
    return row;
  }
  /** Quản trị không sửa được tài khoản quản trị, kể cả của mình ở đây: ai mất mật khẩu thì dùng lệnh trên máy chạy web. */
  private async ordinary(id: string): Promise<Row> {
    const row = await this.teacher(id);
    if (row.is_admin) throw new HttpError(403, "is_admin", "Không sửa được tài khoản quản trị ở đây.");
    return row;
  }

  overview(): Promise<AdminOverview> {
    return this.db.read(async (sql) => {
      const teachers = (await sql.all(`
        SELECT u.*, (SELECT count(*) FROM classes c WHERE c.teacher_id = u.id) AS classes,
          (SELECT count(*) FROM users s WHERE s.teacher_id = u.id) AS students
        FROM users u WHERE u.role = 'teacher'`))
        .map((t): TeacherInfo => ({
          id: String(t.id), name: String(t.name), username: String(t.username), admin: t.is_admin === true,
          mustChangePassword: t.must_change_password === true, resetRequestedAt: t.reset_requested_at === null ? null : Number(t.reset_requested_at),
          classes: Number(t.classes), students: Number(t.students),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "vi"));
      return { teachers, students: await this.classroom.students(sql, null) };
    });
  }
  addTeacher(raw: unknown): Promise<NewPassword> {
    const v = object(raw, "thầy cô");
    return this.auth.invite(null, name(v.name, "tên thầy cô", 60), text(v.username ?? "", "tên đăng nhập", 60).trim().toLowerCase());
  }
  async renameTeacher(id: string, raw: unknown): Promise<void> {
    await this.ordinary(id);
    await this.db.run("UPDATE users SET name = $1 WHERE id = $2", name(object(raw, "thầy cô").name, "tên thầy cô", 60), id);
  }
  async resetPassword(id: string): Promise<NewPassword> {
    const t = await this.ordinary(id);
    return { userId: id, name: String(t.name), username: String(t.username), password: await this.auth.resetPassword(id) };
  }
}
