import type { AccountModel } from "../models/account/AccountModel";
import type { StudentResults } from "../models/account/api";
import { ApiError } from "../models/account/ApiClient";
import { progressOf, type ClassroomModel } from "../models/account/ClassroomModel";
import type { CfopModel } from "../models/CfopModel";
import { parseAlg } from "../models/cube/algorithm";
import type { DataStore } from "../models/DataStore";
import { caseHref } from "../views/CaseListView";
import { NO_CLASS, type ClassView, type MyAlg } from "../views/ClassView";
import { askText, confirmAction } from "../views/dialogs";
import { askHomework, askStudents, showPasswords, type CaseChoice, type ReadLine } from "../views/homeworkDialog";
import type { ToastView } from "../views/ToastView";

/** Trang #class: lớp học với thầy, bài tập với học sinh. Quản trị mở lớp của thầy cô khác ở #teacher/<mã>. */
export class ClassController {
  private teacherId: string | null = null;
  private part: string | undefined;
  private studentId: string | undefined;
  private sessionId = "";
  private results: StudentResults | null = null;

  constructor(
    private readonly account: AccountModel,
    private readonly model: ClassroomModel,
    private readonly cfop: CfopModel,
    private readonly store: DataStore,
    private readonly view: ClassView,
    private readonly toast: ToastView,
    /** Mở trang đăng nhập rồi quay lại địa chỉ này. */
    private readonly signIn: (hash: string) => void,
  ) {
    account.on("change", () => this.onAccount());
    model.on("change", () => this.render());
    // Bấm giờ và đánh dấu đã thuộc làm bài tập tiến thêm.
    for (const event of ["save", "reload"] as const) store.on(event, () => { if (account.user?.role === "student") this.render(); });
    view.bind({
      onRetry: () => void this.load(),
      onSignIn: () => this.signIn(location.hash),
      onNewClass: () => void this.ask("Tạo lớp", "", "Tạo lớp", async (name) => { location.hash = `${view.base}/${(await model.addClass(name)).id}`; }),
      onRenameClass: (id) => void this.ask("Đổi tên lớp", this.className(id), "Lưu", (name) => model.renameClass(id, name)),
      onRemoveClass: (id) => void this.confirm("Xoá lớp?",
        `Lớp “${this.className(id)}” và các bài đã giao sẽ mất hẳn. Tài khoản và kết quả của học sinh vẫn còn.`, "Xoá lớp", () => model.removeClass(id)),
      onAddStudents: (id) => void this.addStudents(id),
      onLeave: (classId, id) => void this.confirm("Bỏ khỏi lớp?",
        `${this.studentName(id)} sẽ không còn thấy bài của lớp này. Tài khoản và kết quả vẫn còn.`, "Bỏ khỏi lớp", () => model.leave(classId, id)),
      onResetPassword: (id) => void this.resetPassword(id),
      onRenameStudent: (id) => void this.ask("Đổi tên học sinh", this.studentName(id), "Lưu", async (name) => { await model.renameStudent(id, name); await this.loadResults(); }),
      onNewHomework: (id) => void this.giveHomework(id),
      onRemoveHomework: (id) => {
        const title = model.classroom?.homework.find((h) => h.id === id)?.title ?? "";
        void this.confirm("Xoá bài?", `Bài “${title}” sẽ mất hẳn với cả lớp. Kết quả của học sinh vẫn còn.`, "Xoá bài", () => model.removeHomework(id));
      },
      onSession: (id) => { this.sessionId = id; this.render(); },
      onAddAlg: ({ caseId, caseName, alg }) =>
        toast.show(cfop.addAlg(caseId, alg, "Thầy cô giao") ? `Đã thêm vào ${caseName}.` : "Hình này đã có công thức đó rồi."),
      onLearned: (caseId, learned) => cfop.setStatus(caseId, learned ? "done" : "learning"),
    });
  }

  /** Được gọi khi địa chỉ là #class, #class/<lớp> hoặc #class/student/<học sinh>; #teacher/<mã> cũng có các phần đó. */
  show(teacherId: string | null, part: string | undefined, id: string | undefined): void {
    this.teacherId = teacherId;
    this.view.base = teacherId === null ? "#class" : `#teacher/${encodeURIComponent(teacherId)}`;
    this.model.openTeacher(teacherId);
    this.part = part;
    this.studentId = part === "student" ? id : undefined;
    if (this.results?.student.id !== this.studentId) { this.results = null; this.sessionId = ""; }
    if (!this.account.user) {
      if (this.account.ready) this.signIn(location.hash);
      else this.view.showLoading();
      return;
    }
    this.render();
    void this.load();
  }

  private onAccount(): void {
    const { user, ready } = this.account, before = this.model.user;
    this.model.setUser(user);
    if (user?.id === before?.id) {
      if (!user && ready && this.view.visible) this.signIn(location.hash);
      return;
    }
    this.results = null;
    this.view.clear(); // trang đang ẩn cũng không được giữ tên học sinh của người trước
    if (this.view.visible) this.show(this.teacherId, this.part, this.studentId);
    else if (user?.role === "student") void this.model.load().catch(() => { /* chỉ để nhắc ở trang CFOP */ });
  }
  private async load(): Promise<void> {
    try { await (this.studentId && this.account.user?.role === "teacher" ? Promise.all([this.model.load(), this.loadResults()]) : this.model.load()); }
    catch (e) { this.fail(e); }
  }
  private async loadResults(): Promise<void> {
    const { studentId } = this;
    if (!studentId) return;
    const results = await this.model.results(studentId);
    if (this.studentId !== studentId) return;
    this.results = results;
    this.render();
  }
  /** Còn dữ liệu cũ để xem thì chỉ báo nhỏ, chưa có gì thì báo ngay giữa trang. */
  private fail(e: unknown): void {
    if (!(e instanceof ApiError)) throw e;
    const signedOut = e.kind === "signedOut";
    if (signedOut) void this.account.sync.refresh();
    const empty = this.account.user?.role === "teacher" ? !(this.studentId ? this.results : this.model.classroom) : !this.model.homework;
    if (this.view.visible && (empty || signedOut)) this.view.showProblem(e.message, signedOut);
    else this.toast.show(e.message);
  }

  private render(): void {
    const { user } = this.account, { classroom, homework } = this.model;
    const mine = (homework ?? []).map((h) => ({
      homework: h, done: progressOf(h, this.store.data),
      algs: h.algs.map((a): MyAlg => {
        const c = this.cfop.find(a.caseId);
        return { ...a, href: c ? caseHref(c) : "#cfop", status: this.cfop.status(a.caseId), owned: this.cfop.algs(a.caseId).some((x) => x.text === a.alg) };
      }),
    }));
    this.view.showAssigned(mine.flatMap((m) => m.algs));
    if (!this.view.visible || !user) return;
    if (user.role === "student") {
      if (homework) this.view.showHomework(mine);
      else this.view.showLoading();
    } else if (this.studentId) {
      const { results } = this, list = results?.sessions.list ?? [];
      const busiest = [...list].sort((a, b) => b.solves.length - a.solves.length)[0];
      if (results) this.view.showResults(results, list.find((s) => s.id === this.sessionId) ?? busiest);
      else this.view.showLoading();
    } else if (classroom) {
      const known = this.part === NO_CLASS || classroom.classes.some((c) => c.id === this.part);
      this.view.showClasses(classroom, known ? this.part! : classroom.classes[0]?.id ?? NO_CLASS, this.teacherId !== null);
    } else this.view.showLoading();
  }

  // ---------- Việc của thầy ----------
  private className(id: string): string {
    return this.model.classroom?.classes.find((c) => c.id === id)?.name ?? "";
  }
  private studentName(id: string): string {
    return this.model.classroom?.students.find((s) => s.id === id)?.name ?? this.results?.student.name ?? "";
  }
  private async run(work: () => Promise<unknown>): Promise<void> {
    try { await work(); } catch (e) { this.fail(e); }
  }
  private async ask(title: string, value: string, label: string, work: (text: string) => Promise<unknown>): Promise<void> {
    const text = await askText(title, value, label);
    if (text && text !== value) await this.run(() => work(text));
  }
  private async confirm(title: string, text: string, label: string, work: () => Promise<unknown>): Promise<void> {
    if (await confirmAction(title, text, label)) await this.run(work);
  }
  private async addStudents(classId: string): Promise<void> {
    const { classroom } = this.model, here = classroom?.classes.find((c) => c.id === classId);
    if (!classroom || !here) return;
    const answer = await askStudents(here.name, classroom.students.filter((s) => !here.studentIds.includes(s.id)));
    if (!answer) return;
    this.toast.show(answer.names.length ? `Đang tạo ${answer.names.length} tài khoản…` : "Đang xếp lớp…");
    const { made, error } = await this.model.addStudents(classId, answer.names, answer.existing);
    if (made.length) await showPasswords(`Đã tạo ${made.length} tài khoản`, made);
    if (error) this.fail(error);
    else if (!made.length) this.toast.show("Đã xếp vào lớp.");
  }
  private async resetPassword(id: string): Promise<void> {
    const name = this.studentName(id);
    if (!await confirmAction("Cấp mật khẩu tạm?", `Mật khẩu hiện tại của ${name} sẽ hết dùng được, và em sẽ bị đăng xuất khỏi mọi máy.`, "Cấp mật khẩu tạm")) return;
    await this.run(async () => showPasswords(`Mật khẩu tạm của ${name}`, [await this.model.resetPassword(id)]));
  }
  private async giveHomework(classId: string): Promise<void> {
    const { cfop } = this;
    const choices = (["F2L", "OLL", "PLL", "VLS"] as const).flatMap((set) => cfop.cases(set).flatMap((c): CaseChoice[] => {
      const alg = cfop.algs(c.id)[0]?.text ?? c.suggestion;
      return alg ? [{ set, name: c.name, alg }] : [];
    }));
    const homework = await askHomework(this.className(classId), choices, (line) => this.readLine(line));
    if (!homework) return;
    await this.run(async () => { await this.model.addHomework(classId, homework); this.toast.show("Đã giao bài."); });
  }
  private readLine(line: string): ReadLine {
    const r = this.cfop.recognize(line);
    switch (r.kind) {
      case "known": return { ok: { caseId: r.case.id, caseName: r.case.name, alg: parseAlg(line).text } };
      case "error": return { error: r.message };
      case "nothing": return { error: "Công thức này không làm thay đổi khối Rubik." };
      case "unknown": return { error: "Không trùng hình F2L, OLL, PLL hay VLS nào." };
    }
  }
}
