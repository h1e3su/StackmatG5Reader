import type { AccountModel } from "../models/account/AccountModel";
import type { AdminModel } from "../models/account/AdminModel";
import { ApiError } from "../models/account/ApiClient";
import { askTeacher, type AdminView } from "../views/AdminView";
import { askText, confirmAction } from "../views/dialogs";
import { showPasswords } from "../views/homeworkDialog";
import type { ToastView } from "../views/ToastView";

/** Trang #admin: mọi thầy cô và học sinh. */
export class AdminController {
  /** Trang đang vẽ cho ai, để không tải lại mỗi khi trạng thái đồng bộ thay đổi. */
  private shownFor: string | null = null;

  constructor(
    private readonly account: AccountModel,
    private readonly model: AdminModel,
    private readonly view: AdminView,
    private readonly toast: ToastView,
    /** Mở trang đăng nhập rồi quay lại địa chỉ này. */
    private readonly signIn: (hash: string) => void,
  ) {
    account.on("change", () => {
      this.followUser();
      if (view.visible) this.show();
    });
    model.on("change", () => this.render());
    view.bind({
      onRetry: () => void this.load(),
      onSignIn: () => this.signIn("#admin"),
      onNewTeacher: () => void this.addTeacher(),
      onRenameTeacher: (id) => void this.renameTeacher(id),
      onResetTeacher: (id) => {
        const teacher = model.overview?.teachers.find((t) => t.id === id);
        if (teacher) void this.reset(teacher.name, () => model.resetTeacher(id));
      },
      onResetStudent: (id) => {
        const student = model.overview?.students.find((s) => s.id === id);
        if (student) void this.reset(student.name, () => model.resetStudent(student));
      },
    });
  }

  /** Trả về mã của quản trị đang đăng nhập. Đổi người thì xoá luôn danh sách đã vẽ, kể cả khi trang đang ẩn. */
  private followUser(): string | null {
    const { user } = this.account, id = user?.admin ? user.id : null;
    if (this.model.setUser(id)) this.view.clear();
    return id;
  }
  show(): void {
    const { user, ready } = this.account, id = this.followUser();
    if (!user) {
      this.shownFor = null;
      if (ready) this.signIn("#admin");
      else this.view.showLoading();
    } else if (!id) {
      this.shownFor = null;
      // Trình duyệt có thể còn nhớ quyền cũ trong lúc chờ máy chủ trả lời.
      if (ready) this.view.showProblem("Trang này chỉ dành cho quản trị viên.", false);
      else this.view.showLoading();
    } else if (this.shownFor !== id) {
      this.shownFor = id;
      this.render();
      void this.load();
    }
  }
  leave(): void {
    this.shownFor = null;
  }

  private render(): void {
    if (!this.view.visible || !this.account.user) return;
    if (this.model.overview) this.view.show(this.model.overview, this.account.user.id);
    else this.view.showLoading();
  }
  private async load(): Promise<void> {
    try { await this.model.load(); } catch (e) { this.fail(e); }
  }
  private fail(e: unknown): void {
    if (!(e instanceof ApiError)) throw e;
    const signedOut = e.kind === "signedOut";
    if (signedOut) void this.account.sync.refresh();
    if (this.view.visible && (signedOut || !this.model.overview)) this.view.showProblem(e.message, signedOut);
    else this.toast.show(e.message);
  }
  private async addTeacher(): Promise<void> {
    const answer = await askTeacher();
    if (!answer) return;
    try { await showPasswords("Đã tạo tài khoản thầy cô", [await this.model.addTeacher(answer.name, answer.username)]); }
    catch (e) { this.fail(e); }
  }
  private async renameTeacher(id: string): Promise<void> {
    const before = this.model.overview?.teachers.find((t) => t.id === id)?.name ?? "";
    const name = await askText("Đổi tên thầy cô", before, "Lưu");
    if (!name || name === before) return;
    try { await this.model.renameTeacher(id, name); } catch (e) { this.fail(e); }
  }
  private async reset(name: string, work: () => ReturnType<AdminModel["resetTeacher"]>): Promise<void> {
    if (!await confirmAction("Cấp mật khẩu tạm?", `Mật khẩu hiện tại của ${name} sẽ hết dùng được, và tài khoản này bị đăng xuất khỏi mọi máy.`, "Cấp mật khẩu tạm")) return;
    try { await showPasswords(`Mật khẩu tạm của ${name}`, [await work()]); } catch (e) { this.fail(e); }
  }
}
