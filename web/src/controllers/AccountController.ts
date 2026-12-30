import type { AccountModel } from "../models/account/AccountModel";
import type { Role, User } from "../models/account/api";
import { ApiError } from "../models/account/ApiClient";
import { askImport, extrasText, onOpenAccount, renderAccountBar, showAccount } from "../views/accountDialog";
import type { LoginView } from "../views/LoginView";
import type { ToastView } from "../views/ToastView";

/** Trang đăng nhập, nút tài khoản và việc đưa dữ liệu trên máy lên tài khoản. */
export class AccountController {
  /** Trang định mở trước khi bị yêu cầu đăng nhập. */
  private wanted = "";
  private submitting = false;
  /** Trang đăng nhập đang vẽ cho ai. */
  private shownFor = "";

  constructor(
    private readonly account: AccountModel,
    private readonly view: LoginView,
    private readonly toast: ToastView,
  ) {
    view.bind({
      onSignIn: (username, password, remember) => void this.submit(async () => this.welcome(await account.login(username, password, remember))),
      onForgot: (username) => void this.submit(async () => { await account.forgot(username); view.showForgotSent(); }),
      onNewPassword: (current, next) => void this.submit(async () => {
        const first = account.newcomer !== null, user = await account.changePassword(current, next);
        if (first) return this.welcome(user);
        view.clear();
        toast.show("Đã đổi mật khẩu.");
        this.go("#timer");
      }),
      onStep: (step) => this.go(step === "forgot" ? "#login/forgot" : "#login"),
      onLeave: () => history.back(),
    });
    account.on("change", () => {
      this.renderBar();
      // Mở thẳng trang đăng nhập thì lúc vẽ chưa biết là đã đăng nhập hay còn phải đặt mật khẩu.
      if (this.submitting || !location.hash.startsWith("#login") || this.shownFor === this.who) return;
      if (!this.show(undefined)) location.replace("#timer");
    });
    onOpenAccount(() => void this.open());
    // Máy khác hoặc tab khác có thể đã ghi thêm trong lúc trang này nằm yên.
    window.addEventListener("online", () => void account.sync.refresh());
    window.addEventListener("focus", () => void account.sync.refresh());
    window.addEventListener("storage", (e) => { if (e.key === "cubetimer.account" || e.key === null) void account.followOtherTab(); });
    this.renderBar();
  }

  /** Được gọi khi địa chỉ là #login/<phần>. Trả về false nếu đã đăng nhập rồi, không có gì để làm ở đây. */
  show(part: string | undefined): boolean {
    const { user, newcomer, expired } = this.account;
    this.shownFor = this.who;
    if (newcomer) this.view.show("newPassword", null, newcomer.name);
    else if (user && !expired) {
      if (part !== "password") return false;
      this.view.show("changePassword", null, user.username);
    } else this.view.show(part === "forgot" ? "forgot" : "signIn", part === "teacher" || part === "student" ? part satisfies Role : null);
    return true;
  }
  /** Mở trang đăng nhập, xong thì quay lại trang đang định mở. */
  require(hash: string): void {
    this.wanted = hash;
    this.go("#login");
  }

  private get who(): string {
    const { user, newcomer, expired } = this.account;
    return newcomer?.id ?? (expired ? "" : user?.id ?? "");
  }
  private go(hash: string): void {
    location.hash = hash;
  }
  private renderBar(): void {
    const { user, newcomer, expired } = this.account;
    renderAccountBar(user, newcomer !== null, expired);
  }
  /** Chạy một việc của trang đăng nhập và đổi lỗi thành lời nhắn tại chỗ. */
  private async submit(work: () => Promise<unknown>): Promise<void> {
    this.view.setBusy(true);
    this.submitting = true;
    try { await work(); }
    catch (e) {
      if (!(e instanceof ApiError)) { this.view.showError("Có lỗi trong trang web. Hãy tải lại trang rồi thử lại."); throw e; }
      if (e.retryAfter) this.view.showWait(e.message, e.retryAfter);
      else if (e.kind === "offline") this.view.showError(`${e.message} Bạn vẫn bấm giờ được mà không cần đăng nhập.`);
      else this.view.showError(e.message, e.code === "wrong_password" ? "password" : undefined);
    } finally { this.submitting = false; }
  }
  private async welcome(user: User): Promise<void> {
    if (this.account.newcomer) { this.show(undefined); return; }
    this.view.clear();
    this.go(this.wanted || (user.admin ? "#admin" : user.role === "teacher" ? "#class" : "#timer"));
    this.wanted = "";
    this.toast.show(`Đã đăng nhập: ${user.name}.`);
    if (!this.account.shouldAskImport()) return;
    if (await askImport(user, this.account.localExtras())) this.importLocal();
  }
  private importLocal(): void {
    const extras = this.account.localExtras();
    this.account.importLocal();
    this.toast.show(`Đã đưa ${extrasText(extras)} vào tài khoản.`);
  }
  private async open(): Promise<void> {
    const { account } = this, { user, sync } = account;
    if (!user) return this.go("#login");
    const action = await showAccount(user, sync.state, sync.pending, sync.problem, account.localExtras());
    if (action === "signIn") this.go("#login");
    else if (action === "password") this.go("#login/password");
    else if (action === "import") this.importLocal();
    else if (action === "logout") await this.logout();
  }
  private async logout(): Promise<void> {
    try {
      const { kept } = await this.account.logout();
      this.toast.show(kept ? `Đã đăng xuất. Còn ${kept} thay đổi chưa gửi, web giữ trên máy này cho lần đăng nhập sau.` : "Đã đăng xuất.");
      this.wanted = "";
      this.go("#timer");
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      this.toast.show(`Chưa đăng xuất được. ${e.message}`);
    }
  }
}
