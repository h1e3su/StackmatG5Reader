import { Observable } from "../Observable";
import type { AdminOverview, NewPassword, StudentInfo } from "./api";
import type { ApiClient } from "./ApiClient";

/** Mọi thầy cô và học sinh, dành cho quản trị. Máy chủ kiểm tra quyền ở từng yêu cầu. */
export class AdminModel extends Observable<{ change: undefined }> {
  overview: AdminOverview | null = null;
  private userId: string | null = null;

  constructor(private readonly api: ApiClient) { super(); }

  /** Đổi người thì bỏ hết dữ liệu của người trước. Trả về false nếu vẫn là người đó. */
  setUser(id: string | null): boolean {
    if (id === this.userId) return false;
    this.userId = id;
    this.overview = null;
    return true;
  }
  async load(): Promise<void> {
    const { userId } = this, overview = await this.api.admin();
    if (this.userId !== userId) return;
    this.overview = overview;
    this.emit("change", undefined);
  }
  addTeacher = (name: string, username: string): Promise<NewPassword> => this.then(this.api.addTeacher(name, username));
  renameTeacher = (id: string, name: string): Promise<unknown> => this.then(this.api.renameTeacher(id, name));
  resetTeacher = (id: string): Promise<NewPassword> => this.then(this.api.resetTeacher(id));
  resetStudent = ({ id, teacherId }: StudentInfo): Promise<NewPassword> => this.then(this.api.teacher(teacherId).resetPassword(id));

  /** Làm xong thì tải lại để thấy kết quả. Tải lại lỗi thì thôi: mật khẩu tạm vừa cấp vẫn phải hiện ra được. */
  private async then<T>(work: Promise<T>): Promise<T> {
    const result = await work;
    await this.load().catch(() => { /* lần mở trang sau sẽ báo */ });
    return result;
  }
}
