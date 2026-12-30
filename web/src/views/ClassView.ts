import type { ClassInfo, Classroom, Homework, HomeworkAlg, StudentInfo, StudentResults } from "../models/account/api";
import { stateOf, type HomeworkState } from "../models/account/ClassroomModel";
import { formatSolve, summarize } from "../models/stats";
import type { LearnStatus, Session } from "../models/types";
import { buttonOf, byId, esc } from "./html";
import { statsHtml } from "./ResultsView";

export interface ClassViewHandlers {
  onRetry(): void;
  onSignIn(): void;
  onNewClass(): void;
  onRenameClass(classId: string): void;
  onRemoveClass(classId: string): void;
  onAddStudents(classId: string): void;
  onLeave(classId: string, studentId: string): void;
  onResetPassword(studentId: string): void;
  onRenameStudent(studentId: string): void;
  onNewHomework(classId: string): void;
  onRemoveHomework(homeworkId: string): void;
  onSession(sessionId: string): void;
  onAddAlg(alg: HomeworkAlg): void;
  onLearned(caseId: string, learned: boolean): void;
}
/** Một hình trong bài, theo trạng thái học của chính học sinh. */
export interface MyAlg extends HomeworkAlg {
  href: string;
  status: LearnStatus;
  /** Đã có công thức này trong danh sách của mình. */
  owned: boolean;
}
export interface MyHomework {
  homework: Homework;
  done: number;
  algs: MyAlg[];
}

/** Mục dành cho học sinh chưa nằm trong lớp nào. */
export const NO_CLASS = "none";
const MAX_ROWS = 200;
const day = (at: number): string => new Date(at).toLocaleDateString("vi-VN");
const badge = (kind: "ok" | "warn" | "bad", text: string): string => `<span class="badge ${kind}">${text}</span>`;
const STATE: Readonly<Record<HomeworkState, string>> = { done: badge("ok", "Đã xong"), late: badge("bad", "Quá hạn"), open: badge("warn", "Đang làm") };
const button = (action: string, id: string, label: string, extra = ""): string =>
  `<button type="button" data-act="${action}" data-id="${esc(id)}" data-key="${action}:${esc(id)}"${extra}>${label}</button>`;
const meter = (done: number, total: number): string =>
  `<div class="meter" aria-hidden="true"><i style="width:${total ? Math.round((100 * done) / total) : 0}%"></i></div>`;
const goal = (h: Homework): string =>
  `${h.kind === "solves" ? `Giải ${h.total} lượt` : `Học ${h.total} hình`}${h.dueAt === null ? "" : `, hạn hết ngày ${day(h.dueAt)}`}`;

/** Trang lớp học của thầy và trang bài tập của học sinh. */
export class ClassView {
  private readonly page = byId("page-class");
  private readonly strip = byId("assigned");

  bind(h: ClassViewHandlers): void {
    const { page } = this;
    page.addEventListener("click", (e) => {
      const { act, id = "", second = "" } = buttonOf(e)?.dataset ?? {};
      switch (act) {
        case "retry": return h.onRetry();
        case "sign-in": return h.onSignIn();
        case "new-class": return h.onNewClass();
        case "rename-class": return h.onRenameClass(id);
        case "remove-class": return h.onRemoveClass(id);
        case "add-students": return h.onAddStudents(id);
        case "leave": return h.onLeave(second, id);
        case "reset": return h.onResetPassword(id);
        case "rename-student": return h.onRenameStudent(id);
        case "new-homework": return h.onNewHomework(id);
        case "remove-homework": return h.onRemoveHomework(id);
        case "add-alg": return h.onAddAlg(JSON.parse(second) as HomeworkAlg);
      }
    });
    page.addEventListener("change", (e) => {
      const input = e.target as HTMLInputElement | HTMLSelectElement;
      if (input.name === "session") h.onSession(input.value);
      else if (input.dataset.learned) h.onLearned(input.dataset.learned, (input as HTMLInputElement).checked);
    });
  }
  get visible(): boolean {
    return !this.page.hidden;
  }

  showLoading(): void {
    this.draw(`<p class="empty" role="status">Đang tải…</p>`);
  }
  showProblem(text: string, signedOut: boolean): void {
    this.draw(`<section class="panel"><p role="alert">${esc(text)}</p><div class="row">${signedOut ? button("sign-in", "", "Đăng nhập lại") : button("retry", "", "Thử lại")}</div></section>`);
  }

  // ---------- Thầy ----------
  /** @param open id của lớp đang mở, hoặc NO_CLASS */
  showClasses({ classes, students, homework }: Classroom, open: string): void {
    const placed = new Set(classes.flatMap((c) => c.studentIds)), loose = students.filter((s) => !placed.has(s.id));
    const forgot = students.filter((s) => s.resetRequestedAt !== null), current = classes.find((c) => c.id === open);
    const tab = (id: string, name: string, count: number): string =>
      `<a href="#class/${esc(id)}"${id === open ? ' aria-current="page"' : ""}>${esc(name)} <span>${count}</span></a>`;
    this.draw(`
      <h1 class="sr">Lớp học</h1>
      ${forgot.map((s) => `<div class="panel class-head"><p><strong>${esc(s.name)}</strong> báo quên mật khẩu (${esc(s.username)}).</p>${button("reset", s.id, "Cấp mật khẩu tạm", ' class="primary"')}</div>`).join("")}
      <div class="class-head">
        <nav class="tabs" aria-label="Các lớp">${classes.map((c) => tab(c.id, c.name, c.studentIds.length)).join("")}${loose.length ? tab(NO_CLASS, "Chưa có lớp", loose.length) : ""}</nav>
        ${button("new-class", "", "Tạo lớp", classes.length ? "" : ' class="primary"')}
      </div>
      ${current ? this.classHtml(current, students.filter((s) => current.studentIds.includes(s.id)), homework.filter((h) => h.classId === current.id))
        : open === NO_CLASS && loose.length ? `<section><p class="soft">Các em này chưa ở trong lớp nào. Mở một lớp rồi bấm Thêm học sinh để xếp vào.</p>${this.studentsHtml(loose, null)}</section>`
          : `<p class="empty">Chưa có lớp nào. Tạo lớp đầu tiên rồi thêm học sinh.</p>`}`);
  }
  private classHtml(c: ClassInfo, students: readonly StudentInfo[], homework: readonly Homework[]): string {
    return `
      <section aria-label="Học sinh">
        <div class="class-head"><h2>Học sinh</h2><div class="row">${button("rename-class", c.id, "Đổi tên lớp")}${button("remove-class", c.id, "Xoá lớp")}${button("add-students", c.id, "Thêm học sinh", ' class="primary"')}</div></div>
        ${students.length ? this.studentsHtml(students, c.id) : `<p class="empty">Lớp này chưa có học sinh.</p>`}
      </section>
      <section aria-label="Bài tập">
        <div class="class-head"><h2>Bài tập</h2>${button("new-homework", c.id, "Giao bài", ' class="primary"')}</div>
        ${homework.length ? homework.map((h) => this.taskHtml(h, students)).join("") : `<p class="empty">Chưa giao bài nào.</p>`}
      </section>`;
  }
  private studentsHtml(students: readonly StudentInfo[], classId: string | null): string {
    return `<div class="panel table-wrap"><table class="students">
      <thead><tr><th scope="col">Tên</th><th scope="col">Tên đăng nhập</th><th scope="col">Lượt giải</th><th scope="col">Lần cuối</th><th scope="col"><span class="sr">Thao tác</span></th></tr></thead><tbody>
      ${students.map((s) => `<tr>
        <th scope="row"><a href="#class/student/${esc(s.id)}">${esc(s.name)}</a> ${s.mustChangePassword ? badge("warn", "Mật khẩu tạm") : ""}</th>
        <td class="soft">${esc(s.username)}</td><td>${s.solves} <span class="soft">lượt</span></td><td class="soft">${s.lastSolveAt === null ? "Chưa giải" : day(s.lastSolveAt)}</td>
        <td><div class="row">${button("reset", s.id, "Cấp lại mật khẩu", ` aria-label="Cấp lại mật khẩu cho ${esc(s.name)}"`)}${classId ? button("leave", s.id, "Bỏ khỏi lớp", ` data-second="${esc(classId)}" aria-label="Bỏ ${esc(s.name)} khỏi lớp"`) : ""}</div></td></tr>`).join("")}
      </tbody></table></div>`;
  }
  private taskHtml(h: Homework, students: readonly StudentInfo[]): string {
    const now = Date.now(), rows = students.map((s) => ({ name: s.name, done: h.done[s.id] ?? 0 }));
    const finished = rows.filter((r) => r.done >= h.total).length;
    return `<article class="panel homework">
      <div class="class-head"><div><h3>${esc(h.title)}</h3><p class="soft">${goal(h)}</p></div>${button("remove-homework", h.id, "Xoá bài", ` aria-label="Xoá bài ${esc(h.title)}"`)}</div>
      ${h.note ? `<p>${esc(h.note)}</p>` : ""}
      ${meter(finished, rows.length)}
      <details data-open="${esc(h.id)}"><summary>${finished}/${rows.length} em đã xong</summary>
        ${h.algs.length ? `<p class="soft">${h.algs.map((a) => `${esc(a.caseName)}: <span class="alg" lang="en">${esc(a.alg)}</span>`).join("<br>")}</p>` : ""}
        <table><thead><tr><th scope="col">Tên</th><th scope="col">Đã làm</th><th scope="col"><span class="sr">Trạng thái</span></th></tr></thead><tbody>
        ${rows.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td>${r.done}/${h.total}</td><td>${STATE[stateOf(h, r.done, now)]}</td></tr>`).join("")}</tbody></table></details>
    </article>`;
  }
  showResults({ student, sessions, learning, done }: StudentResults, session: Session | undefined): void {
    const solves = session?.solves ?? [], hidden = Math.max(0, solves.length - MAX_ROWS);
    this.draw(`
      <p><a href="#class">Về lớp học</a></p>
      <div class="class-head"><div><h1>${esc(student.name)}</h1><p class="soft">Tên đăng nhập ${esc(student.username)}. CFOP: đã thuộc ${done} hình, đang học ${learning} hình.</p></div>
        <div class="row">${button("rename-student", student.id, "Đổi tên")}${button("reset", student.id, "Cấp lại mật khẩu")}</div></div>
      ${session && solves.length ? `
        <label class="field"><span>Phiên</span><select name="session" data-key="session">${sessions.list.map((s) =>
        `<option value="${esc(s.id)}"${s.id === session.id ? " selected" : ""}>${esc(s.name)} (${s.solves.length})</option>`).join("")}</select></label>
        <div class="one-result"><div class="panel table-wrap"><table>${statsHtml(summarize(solves))}</table></div>
        <div class="panel table-wrap scroll" tabindex="0" role="region" aria-label="Các lượt giải"><table><thead><tr><th scope="col">#</th><th scope="col">Giờ</th><th scope="col">Lúc</th></tr></thead><tbody>
        ${solves.slice(hidden).map((s, i) => `<tr><td class="soft">${hidden + i + 1}</td><td title="${esc(s.scramble)}">${formatSolve(s)}</td><td class="soft">${s.at ? new Date(s.at).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : ""}</td></tr>`).reverse().join("")}
        </tbody></table>${hidden ? `<p class="soft">Chỉ hiện ${MAX_ROWS} lượt gần nhất.</p>` : ""}</div></div>` : `<p class="empty">Em này chưa có lượt giải nào trong tài khoản.</p>`}`);
  }

  // ---------- Học sinh ----------
  showHomework(items: readonly MyHomework[]): void {
    const now = Date.now();
    this.draw(`<h1>Bài thầy cô giao</h1>${items.length ? "" : `<p class="empty">Chưa có bài nào. Khi thầy cô giao bài, bài sẽ hiện ở đây.</p>`}
      ${items.map(({ homework: h, done, algs }) => `<article class="panel homework">
        <div class="class-head"><div><h2>${esc(h.title)}</h2><p class="soft">${esc(h.className)}. ${goal(h)}.</p></div>${STATE[stateOf(h, done, now)]}</div>
        ${h.note ? `<p>${esc(h.note)}</p>` : ""}
        ${meter(done, h.total)}<p>${done}/${h.total} ${h.kind === "solves" ? `lượt, không tính DNF. <a href="#timer">Bấm giờ</a>` : "hình đã thuộc"}</p>
        ${algs.length ? `<ul class="homework-algs">${algs.map((a) => `<li><div><a href="${esc(a.href)}">${esc(a.caseName)}</a><p class="alg" lang="en">${esc(a.alg)}</p></div>
          <div class="row">${a.owned ? "" : button("add-alg", `${h.id}:${a.caseId}`, "Thêm vào công thức của tôi", ` data-second="${esc(JSON.stringify({ caseId: a.caseId, caseName: a.caseName, alg: a.alg }))}"`)}
          <label class="check"><input type="checkbox" data-learned="${esc(a.caseId)}" data-key="learned:${esc(h.id)}:${esc(a.caseId)}"${a.status === "done" ? " checked" : ""}><span>Đã thuộc</span></label></div></li>`).join("")}</ul>` : ""}
      </article>`).join("")}`);
  }
  /** Dòng nhắc ở trang CFOP. */
  showAssigned(algs: readonly MyAlg[]): void {
    const left = [...new Map(algs.filter((a) => a.status !== "done").map((a) => [a.caseId, a])).values()];
    this.strip.hidden = !left.length;
    this.strip.innerHTML = `Thầy cô giao, còn ${left.length} hình chưa thuộc: ${left.slice(0, 12).map((a) => `<a href="${esc(a.href)}">${esc(a.caseName)}</a>`).join(", ")}${left.length > 12 ? "…" : "."} <a href="#class">Xem bài</a>`;
  }

  /** Vẽ lại nhưng giữ chỗ đang chọn bằng bàn phím và những mục đang mở. */
  private draw(html: string): void {
    const { page } = this, active = document.activeElement;
    const key = active instanceof HTMLElement && page.contains(active) ? active.dataset.key : undefined;
    const open = new Set([...page.querySelectorAll<HTMLDetailsElement>("details[open]")].map((d) => d.dataset.open));
    page.innerHTML = html;
    page.querySelectorAll<HTMLDetailsElement>("details").forEach((d) => { d.open = open.has(d.dataset.open); });
    if (key) [...page.querySelectorAll<HTMLElement>("[data-key]")].find((e) => e.dataset.key === key)?.focus({ preventScroll: true });
  }
}
