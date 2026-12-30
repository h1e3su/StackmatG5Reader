import type { Role } from "../models/account/api";
import { buttonOf, byId, esc, find } from "./html";

/** newPassword: vừa vào bằng mật khẩu tạm. changePassword: đang đăng nhập và muốn đổi. */
export type LoginStep = "signIn" | "forgot" | "newPassword" | "changePassword";
export interface LoginViewHandlers {
  onSignIn(username: string, password: string, remember: boolean): void;
  onForgot(username: string): void;
  onNewPassword(current: string, next: string): void;
  onStep(step: "signIn" | "forgot"): void;
  onLeave(): void;
}

const BUSY: Readonly<Record<LoginStep, string>> = {
  signIn: "Đang đăng nhập…", forgot: "Đang gửi…", newPassword: "Đang lưu…", changePassword: "Đang lưu…",
};
const NO_ACCOUNT: Readonly<Record<Role, string>> = {
  student: "Chưa có tài khoản? Hãy hỏi thầy cô của bạn, thầy cô sẽ tạo cho bạn.",
  teacher: "Chưa có tài khoản? Hãy hỏi quản trị viên. Tài khoản đầu tiên được tạo trên máy chạy web, bằng lệnh <code>npm run teacher:add</code>.",
};
const secret = (name: string, label: string, autocomplete: string): string =>
  `<div class="field"><span id="${name}-label">${label}</span><div class="secret">
     <input type="password" name="${name}" aria-labelledby="${name}-label" aria-describedby="login-error" autocomplete="${autocomplete}" maxlength="128" autocapitalize="off" spellcheck="false">
     <button type="button" data-reveal="${name}" aria-pressed="false" aria-label="Hiện mật khẩu">Hiện</button>
   </div></div>`;
const username = (value: string): string =>
  `<label class="field"><span>Tên đăng nhập</span><input name="username" value="${esc(value)}" aria-describedby="login-error" autocomplete="username" maxlength="60" autocapitalize="none" spellcheck="false"></label>`;
const submit = (label: string): string => `<p class="form-error" id="login-error" role="alert"></p><button class="primary" type="submit">${label}</button>`;

/** Trang đăng nhập, quên mật khẩu và đổi mật khẩu. */
export class LoginView {
  private readonly form = byId<HTMLFormElement>("login-form");
  private step: LoginStep | null = null;
  private door: Role = "student";
  /** Giữ lại khi chuyển qua lại giữa đăng nhập và quên mật khẩu. */
  private username = "";
  private busy = false;
  private countdown: ReturnType<typeof setInterval> | undefined;

  bind(h: LoginViewHandlers): void {
    const { form } = this;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (this.busy || this.countdown !== undefined) return;
      this.clearError();
      const name = this.value("username").trim(), password = this.value("password"), next = this.value("next");
      if (this.step === "signIn" || this.step === "forgot") {
        if (!name) return this.showError("Hãy nhập tên đăng nhập.", "username");
        this.username = name;
        if (this.step === "forgot") return h.onForgot(name);
        if (!password) return this.showError("Hãy nhập mật khẩu.", "password");
        return h.onSignIn(name, password, find<HTMLInputElement>("[name=remember]", form).checked);
      }
      if (this.step === "changePassword" && !password) return this.showError("Hãy nhập mật khẩu đang dùng.", "password");
      if (next.length < 8) return this.showError("Mật khẩu mới cần ít nhất 8 ký tự.", "next");
      if (next !== this.value("again")) return this.showError("Hai lần nhập mật khẩu mới không giống nhau.", "again");
      h.onNewPassword(password, next);
    });
    form.addEventListener("click", (e) => {
      const { reveal, step, leave } = buttonOf(e)?.dataset ?? {};
      if (reveal) this.reveal(reveal, buttonOf(e)!);
      else if (step === "signIn" || step === "forgot") { this.username = this.value("username").trim() || this.username; h.onStep(step); }
      else if (leave !== undefined) h.onLeave();
    });
    form.addEventListener("change", (e) => {
      const input = e.target as HTMLInputElement;
      if (input.name !== "door") return;
      this.door = input.value as Role;
      this.renderDoor();
    });
    form.addEventListener("input", (e) => (e.target as Element).removeAttribute("aria-invalid"));
  }

  /** @param who tên người dùng, khi đang đổi mật khẩu */
  show(step: LoginStep, door: Role | null, who = ""): void {
    if (door) this.door = door;
    this.step = step;
    this.busy = false;
    this.stopCountdown();
    const choice = (role: Role, label: string): string =>
      `<label><input type="radio" name="door" value="${role}"${this.door === role ? " checked" : ""}><span>${label}</span></label>`;
    const doors = `<div class="seg radios" role="radiogroup" aria-label="Bạn là">${choice("student", "Học sinh")}${choice("teacher", "Thầy cô")}</div>`;
    const twice = secret("next", "Mật khẩu mới (ít nhất 8 ký tự)", "new-password") + secret("again", "Nhập lại mật khẩu mới", "new-password");
    this.form.innerHTML = {
      signIn: () => `<h1>Đăng nhập</h1>${doors}
        ${username(this.username)}${secret("password", "Mật khẩu", "current-password")}
        <label class="check"><input type="checkbox" name="remember"><span>Nhớ đăng nhập trên máy này</span></label>
        ${submit("Đăng nhập")}
        <button type="button" class="link" data-step="forgot">Quên mật khẩu?</button>
        <div class="login-foot soft"><p data-door></p><p>Không đăng nhập vẫn <a href="#timer">bấm giờ</a> được như thường.</p></div>`,
      forgot: () => `<h1>Quên mật khẩu</h1>${doors}<div data-door class="login-card-part"></div>
        <button type="button" class="link" data-step="signIn">Quay lại đăng nhập</button>`,
      newPassword: () => `<h1>Đặt mật khẩu của bạn</h1>
        <p>Chào ${esc(who)}. Bạn đang dùng mật khẩu tạm, hãy đặt mật khẩu riêng. Mật khẩu tạm sẽ hết dùng được.</p>${twice}${submit("Lưu và vào")}`,
      changePassword: () => `<h1>Đổi mật khẩu</h1>
        <input name="account" value="${esc(who)}" autocomplete="username" hidden>
        ${secret("password", "Mật khẩu đang dùng", "current-password")}${twice}
        <p class="soft">Đổi xong thì các máy khác đang đăng nhập tài khoản này sẽ bị đăng xuất.</p>
        ${submit("Đổi mật khẩu")}<button type="button" class="link" data-leave>Huỷ</button>`,
    }[step]();
    this.renderDoor();
    this.focusFirst();
  }
  /** Phần chữ thay đổi theo lối vào của thầy hay học sinh. */
  private renderDoor(): void {
    const box = this.form.querySelector<HTMLElement>("[data-door]");
    if (!box) return;
    if (this.step === "signIn") { box.innerHTML = NO_ACCOUNT[this.door]; return; }
    this.username = this.value("username").trim() || this.username;
    box.innerHTML = this.door === "student"
      ? `<p>Nhập tên đăng nhập rồi báo cho thầy cô. Thầy cô sẽ cấp cho bạn một mật khẩu tạm.</p>${username(this.username)}${submit("Báo cho thầy cô")}`
      : `<p>Nhập tên đăng nhập rồi báo cho quản trị viên. Quản trị viên sẽ cấp cho bạn một mật khẩu tạm.</p>${username(this.username)}${submit("Báo cho quản trị viên")}
         <p class="soft">Bạn là quản trị viên, hoặc web chưa có ai làm quản trị? Hãy mở thư mục <code>web</code> trên máy chạy web rồi chạy <code>npm run teacher:password</code>.</p>`;
  }
  showForgotSent(): void {
    this.setBusy(false);
    find("[data-door]", this.form).innerHTML =
      `<p role="status" tabindex="-1"><strong>Đã báo.</strong> Nếu tên đăng nhập “${esc(this.username)}” đúng, ${this.door === "student" ? "thầy cô sẽ thấy lời nhắn ở trang lớp học" : "quản trị viên sẽ thấy lời nhắn"} và cấp mật khẩu tạm cho bạn.</p>`;
    find("[role=status]", this.form).focus();
  }

  /** Vào được rồi thì quên tên và mật khẩu vừa gõ, để người dùng máy kế tiếp không thấy. */
  clear(): void {
    this.username = "";
    this.step = null;
    this.stopCountdown();
    this.form.replaceChildren();
  }

  /** Không khoá hẳn nút: khoá thì người dùng bàn phím bị mất chỗ đang đứng. */
  setBusy(busy: boolean): void {
    this.busy = busy;
    const button = this.form.querySelector<HTMLButtonElement>("[type=submit]");
    if (!button || !this.step) return;
    button.dataset.label ??= button.textContent ?? "";
    button.textContent = busy ? BUSY[this.step] : button.dataset.label;
    button.setAttribute("aria-disabled", String(busy));
    this.form.setAttribute("aria-busy", String(busy));
    this.form.querySelectorAll<HTMLInputElement>("input").forEach((i) => { i.readOnly = busy; });
  }
  showError(text: string, field?: "username" | "password" | "next" | "again"): void {
    this.setBusy(false);
    find("#login-error", this.form).textContent = text;
    if (!field) return;
    const input = find<HTMLInputElement>(`[name=${field}]`, this.form);
    input.setAttribute("aria-invalid", "true");
    input.focus();
    input.select();
  }
  /** Thử sai quá nhiều: đếm ngược tới lúc được thử lại. */
  showWait(text: string, seconds: number): void {
    this.showError(text);
    const button = find<HTMLButtonElement>("[type=submit]", this.form), until = Date.now() + seconds * 1000;
    const tick = (): void => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left <= 0) { this.stopCountdown(); this.clearError(); this.setBusy(false); return; }
      button.setAttribute("aria-disabled", "true");
      button.textContent = `Thử lại sau ${left >= 60 ? `${Math.floor(left / 60)} phút ${left % 60} giây` : `${left} giây`}`;
    };
    this.countdown = setInterval(tick, 500);
    tick();
  }

  private stopCountdown(): void {
    clearInterval(this.countdown);
    this.countdown = undefined;
  }
  private clearError(): void {
    find("#login-error", this.form).textContent = "";
    this.form.querySelectorAll("[aria-invalid]").forEach((i) => i.removeAttribute("aria-invalid"));
  }
  private value(name: string): string {
    return this.form.querySelector<HTMLInputElement>(`[name=${name}]`)?.value ?? "";
  }
  private reveal(name: string, button: HTMLButtonElement): void {
    const input = find<HTMLInputElement>(`[name=${name}]`, this.form), show = input.type === "password";
    input.type = show ? "text" : "password";
    button.textContent = show ? "Ẩn" : "Hiện";
    button.setAttribute("aria-pressed", String(show));
  }
  private focusFirst(): void {
    const fields = [...this.form.querySelectorAll<HTMLInputElement>("input:not([type=radio], [type=checkbox], [hidden])")];
    (fields.find((i) => !i.value) ?? fields[0])?.focus();
  }
}
