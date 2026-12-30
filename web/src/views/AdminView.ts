import type { AdminOverview, StudentInfo, TeacherInfo } from "../models/account/api";
import { openDialog, textOf } from "./dialogs";
import { buttonOf, byId, esc, find } from "./html";
import { actionButton, badge, day, LOADING, problemHtml, redraw } from "./pageParts";

export interface AdminViewHandlers {
  onRetry(): void;
  onSignIn(): void;
  onNewTeacher(): void;
  onRenameTeacher(teacherId: string): void;
  onResetTeacher(teacherId: string): void;
  onResetStudent(studentId: string): void;
}
/** Bỏ dấu để gõ "nguyen" cũng tìm ra "Nguyễn". */
const plain = (s: string): string => s.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/\p{M}/gu, "");
const teacherHref = (id: string): string => `#teacher/${encodeURIComponent(id)}`;

/** Trang quản trị: mọi thầy cô, mọi học sinh. */
export class AdminView {
  private readonly page = byId("page-admin");
  private search = "";

  bind(h: AdminViewHandlers): void {
    const { page } = this;
    page.addEventListener("click", (e) => {
      const { act, id = "" } = buttonOf(e)?.dataset ?? {};
      switch (act) {
        case "retry": return h.onRetry();
        case "sign-in": return h.onSignIn();
        case "new-teacher": return h.onNewTeacher();
        case "rename-teacher": return h.onRenameTeacher(id);
        case "reset-teacher": return h.onResetTeacher(id);
        case "reset-student": return h.onResetStudent(id);
      }
    });
    page.addEventListener("input", (e) => {
      const input = e.target as HTMLInputElement;
      if (input.name === "search") { this.search = input.value; this.filter(); }
    });
  }
  get visible(): boolean {
    return !this.page.hidden;
  }
  clear(): void {
    this.search = "";
    this.page.replaceChildren();
  }
  showLoading(): void {
    redraw(this.page, LOADING);
  }
  showProblem(text: string, signedOut: boolean): void {
    redraw(this.page, problemHtml(text, signedOut));
  }

  /** @param me mã của người đang xem */
  show({ teachers, students }: AdminOverview, me: string): void {
    const names = new Map(teachers.map((t) => [t.id, t.name]));
    redraw(this.page, `
      <h1>Quản trị</h1>
      ${teachers.filter((t) => t.resetRequestedAt !== null).map((t) => `<div class="panel class-head"><p><strong>${esc(t.name)}</strong> báo quên mật khẩu (${esc(t.username)}).</p>${actionButton("reset-teacher", t.id, "Cấp mật khẩu tạm", ' class="primary"')}</div>`).join("")}
      <section aria-label="Thầy cô">
        <div class="class-head"><h2>Thầy cô (${teachers.length})</h2>${actionButton("new-teacher", "", "Thêm thầy cô", ' class="primary"')}</div>
        <div class="panel table-wrap"><table class="students">
        <thead><tr><th scope="col">Tên</th><th scope="col">Tên đăng nhập</th><th scope="col">Lớp</th><th scope="col">Học sinh</th><th scope="col"><span class="sr">Thao tác</span></th></tr></thead>
        <tbody>${teachers.map((t) => this.teacherRow(t, me)).join("")}</tbody></table></div>
        <p class="soft">Bấm vào tên để mở lớp học của thầy cô đó và làm thay mọi việc.</p>
      </section>
      <section aria-label="Học sinh">
        <div class="class-head"><h2>Mọi học sinh (${students.length})</h2>
          ${students.length ? `<input name="search" type="search" data-key="search" value="${esc(this.search)}" placeholder="Tìm học sinh, thầy cô" aria-label="Tìm học sinh theo tên, tên đăng nhập hoặc thầy cô" autocomplete="off">` : ""}</div>
        ${students.length ? `<div class="panel table-wrap"><table class="students">
        <thead><tr><th scope="col">Tên</th><th scope="col">Tên đăng nhập</th><th scope="col">Thầy cô</th><th scope="col">Lượt giải</th><th scope="col">Lần cuối</th><th scope="col"><span class="sr">Thao tác</span></th></tr></thead>
        <tbody>${students.map((s) => this.studentRow(s, names.get(s.teacherId) ?? "", me)).join("")}</tbody></table></div>
        <p class="empty" id="no-match" role="status" hidden>Không có em nào khớp.</p>` : `<p class="empty">Chưa có học sinh nào.</p>`}
      </section>`);
    this.filter();
  }
  private teacherRow(t: TeacherInfo, me: string): string {
    const marks = `${t.admin ? badge("ok", "Quản trị") : ""} ${t.mustChangePassword ? badge("warn", "Mật khẩu tạm") : ""}`;
    return `<tr><th scope="row"><a href="${t.id === me ? "#class" : teacherHref(t.id)}">${esc(t.name)}</a>${t.id === me ? " (bạn)" : ""} ${marks}</th>
      <td class="soft">${esc(t.username)}</td><td>${t.classes} <span class="soft">lớp</span></td><td>${t.students} <span class="soft">học sinh</span></td>
      <td><div class="row">${t.admin ? "" : actionButton("reset-teacher", t.id, "Cấp lại mật khẩu", ` aria-label="Cấp lại mật khẩu cho ${esc(t.name)}"`) + actionButton("rename-teacher", t.id, "Đổi tên", ` aria-label="Đổi tên ${esc(t.name)}"`)}</div></td></tr>`;
  }
  private studentRow(s: StudentInfo, teacher: string, me: string): string {
    const marks = `${s.resetRequestedAt !== null ? badge("bad", "Quên mật khẩu") : ""} ${s.mustChangePassword ? badge("warn", "Mật khẩu tạm") : ""}`;
    return `<tr data-find="${esc(plain(`${s.name} ${s.username} ${teacher}`))}">
      <th scope="row"><a href="${s.teacherId === me ? "#class" : teacherHref(s.teacherId)}/student/${esc(s.id)}">${esc(s.name)}</a> ${marks}</th>
      <td class="soft">${esc(s.username)}</td><td>${esc(teacher)}</td><td>${s.solves} <span class="soft">lượt</span></td><td class="soft">${s.lastSolveAt === null ? "Chưa giải" : day(s.lastSolveAt)}</td>
      <td><div class="row">${actionButton("reset-student", s.id, "Cấp lại mật khẩu", ` aria-label="Cấp lại mật khẩu cho ${esc(s.name)}"`)}</div></td></tr>`;
  }
  /** Chỉ ẩn hiện dòng, không vẽ lại, để ô tìm kiếm không mất chỗ đang gõ. */
  private filter(): void {
    const words = plain(this.search).split(/\s+/).filter(Boolean), rows = [...this.page.querySelectorAll<HTMLElement>("[data-find]")];
    if (!rows.length) return;
    for (const row of rows) row.hidden = !words.every((w) => row.dataset.find!.includes(w));
    find("#no-match", this.page).hidden = rows.some((r) => !r.hidden);
  }
}

/** Tên và tên đăng nhập của thầy cô mới; để trống tên đăng nhập thì máy chủ tự đặt. */
export async function askTeacher(): Promise<{ name: string; username: string } | null> {
  const { action, form } = await openDialog(
    `<h2>Thêm thầy cô</h2>
     <label class="field"><span>Tên hiện trên web</span><input name="name" maxlength="60" autocomplete="off"></label>
     <label class="field"><span>Tên đăng nhập (để trống thì web tự đặt theo tên)</span><input name="username" maxlength="30" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
     <p class="soft">Web sẽ cấp một mật khẩu tạm. Thầy cô tự đặt mật khẩu riêng khi đăng nhập lần đầu.</p>
     <div class="row end"><button value="">Huỷ</button><button class="primary" value="ok" disabled>Tạo tài khoản</button></div>`,
    (d) => {
      const name = find<HTMLInputElement>("[name=name]", d);
      name.oninput = () => { find<HTMLButtonElement>(".primary", d).disabled = !name.value.trim(); };
      name.focus();
    });
  const name = textOf(form, "name");
  return action === "ok" && name ? { name, username: textOf(form, "username").toLowerCase() } : null;
}
