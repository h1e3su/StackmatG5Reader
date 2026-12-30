import type { DataStore } from "../DataStore";
import { Observable } from "../Observable";
import type { User } from "./api";
import { ApiError, type ApiClient } from "./ApiClient";
import { extras, mergeLocal, type LocalExtras } from "./changes";
import type { SyncModel, SyncStorage } from "./SyncModel";

/** Người đang dùng máy này. Chỉ có tên và vai trò để vẽ giao diện; mật khẩu và khoá đăng nhập không bao giờ nằm ở đây. */
export const ACCOUNT_KEY = "cubetimer.account";
/** Những tài khoản đã được hỏi có đưa dữ liệu trên máy lên không. */
const ASKED_KEY = "cubetimer.asked";
/** Đánh dấu tab này đã đăng nhập, mất khi đóng trình duyệt. */
const TAB_KEY = "cubetimer.tab";

interface SavedAccount extends User {
  /** Đã chọn "nhớ đăng nhập". */
  remember: boolean;
}

/**
 * Ai đang đăng nhập. Vai trò ở đây chỉ để chọn giao diện: máy chủ tự kiểm tra quyền ở từng yêu cầu,
 * nên sửa giá trị này trong trình duyệt không mở thêm được gì.
 */
export class AccountModel extends Observable<{ change: undefined }> {
  user: User | null = null;
  /** Đã đăng nhập bằng mật khẩu tạm, phải đặt mật khẩu mới rồi mới vào được. */
  newcomer: User | null = null;
  /** Đã biết ai đang đăng nhập, hoặc đã hỏi máy chủ mà không được. */
  ready = false;
  private remember = false;

  constructor(
    private readonly store: DataStore,
    private readonly storage: SyncStorage,
    /** Bộ nhớ riêng của tab. */
    private readonly tab: Pick<Storage, "getItem" | "setItem">,
    private readonly api: ApiClient,
    readonly sync: SyncModel,
  ) {
    super();
    sync.on("change", () => this.emit("change", undefined));
  }

  /** Phiên đăng nhập đã hết. Dữ liệu vẫn mở và vẫn ghi được trên máy, chờ đăng nhập lại để gửi. */
  get expired(): boolean {
    return this.user !== null && this.sync.state === "signedOut";
  }

  /** Lúc mở trang: vào ngay bằng dữ liệu trên máy, rồi mới hỏi máy chủ. */
  async start(): Promise<void> {
    const saved = this.readAccount();
    this.remember = saved?.remember ?? false;
    // Không chọn nhớ đăng nhập thì sau khi đóng trình duyệt, người dùng máy kế tiếp không được thấy gì cho tới khi máy chủ xác nhận.
    const trusted = saved && (saved.remember || this.tabUser() === saved.id);
    if (trusted && this.sync.resume(saved.id)) this.setUser(saved);
    try {
      const { user } = await this.api.me();
      if (user) await this.enter(user);
      else if (this.user) await this.sync.refresh(); // máy chủ sẽ báo là phiên đã hết
      else if (saved) {
        this.sync.forget(saved.id);
        this.storage.removeItem(ACCOUNT_KEY);
      }
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      await this.sync.refresh(); // cho phần đồng bộ tự hẹn giờ thử lại
    }
    this.ready = true;
    this.emit("change", undefined);
  }
  /** Tab khác vừa đăng nhập hoặc đăng xuất. */
  async followOtherTab(): Promise<void> {
    const saved = this.readAccount();
    if (saved?.id === this.user?.id) return;
    if (!saved) { this.close(); return; }
    await this.start();
  }

  async login(username: string, password: string, remember: boolean): Promise<User> {
    const { user } = await this.api.login(username, password, remember);
    this.remember = remember;
    await this.enter(user);
    return user;
  }
  async changePassword(current: string, next: string): Promise<User> {
    const { user } = await this.api.changePassword(current, next);
    await this.enter(user);
    return user;
  }
  forgot(username: string): Promise<unknown> {
    return this.api.forgot(username);
  }
  /** Gửi nốt thay đổi rồi đăng xuất. Mất mạng thì ném ApiError và vẫn còn đăng nhập, vì khoá trên máy chủ chưa bị huỷ. */
  async logout(): Promise<{ kept: number }> {
    await this.sync.refresh();
    await this.api.logout();
    this.newcomer = null;
    return this.close();
  }

  // ---------- Dữ liệu có từ trước khi đăng nhập ----------
  localExtras(): LocalExtras {
    return extras(this.store.data, this.store.readLocal());
  }
  /** Chỉ hỏi một lần cho mỗi tài khoản trên máy này. */
  shouldAskImport(): boolean {
    const { solves, algs } = this.localExtras();
    if (!this.user || solves + algs === 0 || this.asked().includes(this.user.id)) return false;
    this.write(ASKED_KEY, [...this.asked(), this.user.id]);
    return true;
  }
  /** Chép vào tài khoản. Dữ liệu dùng khi chưa đăng nhập vẫn còn nguyên trên máy. */
  importLocal(): void {
    this.store.replaceAll({ ...this.store.data, ...mergeLocal(this.store.data, this.store.readLocal()) });
  }

  private async enter(user: User): Promise<void> {
    if (user.mustChangePassword) {
      this.close();
      this.newcomer = user;
      this.emit("change", undefined);
      return;
    }
    if (this.user && this.user.id !== user.id) this.close();
    await this.sync.start(user.id);
    this.newcomer = null;
    this.write(ACCOUNT_KEY, { ...user, remember: this.remember } satisfies SavedAccount);
    try { this.tab.setItem(TAB_KEY, user.id); } catch { /* bị chặn */ }
    this.setUser(user);
  }
  private close(): { kept: number } {
    const left = this.sync.stop();
    try { this.storage.removeItem(ACCOUNT_KEY); } catch { /* bị chặn */ }
    this.setUser(null);
    return left;
  }
  private setUser(user: User | null): void {
    this.user = user;
    this.emit("change", undefined);
  }
  private readAccount(): SavedAccount | null {
    const v = this.read(ACCOUNT_KEY) as Partial<SavedAccount> | null;
    return typeof v?.id === "string" && typeof v.name === "string" && typeof v.username === "string" && (v.role === "teacher" || v.role === "student")
      ? { id: v.id, name: v.name, username: v.username, role: v.role, admin: v.role === "teacher" && v.admin === true, mustChangePassword: false, remember: v.remember === true } : null;
  }
  private tabUser(): string | null {
    try { return this.tab.getItem(TAB_KEY); } catch { return null; }
  }
  private asked(): string[] {
    const v = this.read(ASKED_KEY);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  }
  private read(key: string): unknown {
    try { return JSON.parse(this.storage.getItem(key) ?? "null"); } catch { return null; }
  }
  private write(key: string, value: unknown): void {
    try { this.storage.setItem(key, JSON.stringify(value)); } catch { /* bị chặn: lần sau mở trang phải đăng nhập lại */ }
  }
}
