import type { AccountModel } from "../models/account/AccountModel";
import type { NewReview, SolveMeasures } from "../models/account/api";
import { ApiError } from "../models/account/ApiClient";
import type { ReviewModel } from "../models/account/ReviewModel";
import type { SettingsModel } from "../models/SettingsModel";
import type { CameraSide } from "../models/types";
import { SolveWatcher, type Marks, type TrackProblem } from "../models/video/SolveWatcher";
import { confirmAction } from "../views/dialogs";
import { askAdults, askFeedback } from "../views/reviewDialogs";
import type { ReviewView } from "../views/ReviewView";
import type { SubmitView } from "../views/SubmitView";
import type { ToastView } from "../views/ToastView";
import { readVideo, VideoError } from "../views/videoReader";

/** Đang chờ AI thì hỏi lại máy chủ sau chừng này. */
const ASK_AGAIN_MS = 3000;
const WHY: Readonly<Record<TrackProblem, string>> = {
  off: "vì video không có cảnh đưa sáu mặt vào camera.",
  noScan: "vì web chưa đọc được đủ sáu mặt trước lúc bắt đầu giải.",
  badColors: "vì màu đọc được ở sáu mặt không ghép thành một khối đúng.",
  lost: "vì web bị mất dấu khối giữa lượt giải.",
  unsolved: "vì theo những bước web thấy thì khối chưa giải xong, tức là đã sót bước.",
};

/** Trang #video: học sinh nộp video bài giải và đọc nhận xét, thầy cô xem và sửa nhận xét của học sinh mình. */
export class ReviewController {
  /** Trang con đang mở: "" là danh sách, "new" là nộp bài, còn lại là mã của bài. */
  private part = "";
  private reading: AbortController | null = null;
  private ready: { video: Blob; measures: SolveMeasures } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly account: AccountModel,
    private readonly model: ReviewModel,
    private readonly settings: SettingsModel,
    private readonly view: ReviewView,
    private readonly submit: SubmitView,
    private readonly toast: ToastView,
    /** Mở trang đăng nhập rồi quay lại địa chỉ này. */
    private readonly signIn: (hash: string) => void,
  ) {
    account.on("change", () => this.onAccount());
    model.on("change", () => this.render());
    view.bind({
      onRetry: () => void this.load(),
      onSignIn: () => this.signIn(location.hash),
      onAsk: (id) => void this.ask(id),
      onEdit: (id) => void this.edit(id),
      onUseAi: (id) => void this.confirm("Dùng lại bản của AI?", "Bản thầy cô đã sửa sẽ mất. Học sinh sẽ thấy lại đúng những gì AI viết.", "Dùng bản của AI", () => model.edit(id, null)),
      onRemoveVideo: (id) => void this.confirm("Xoá video?", "Video sẽ mất hẳn trên máy chủ. Số đo và nhận xét vẫn còn.", "Xoá video", () => model.removeVideo(id)),
      onRemove: (id) => void this.confirm("Xoá bài?", "Video, số đo và nhận xét của bài này sẽ mất hẳn.", "Xoá bài", async () => { await model.remove(id); location.hash = view.base; }),
      onChooseStudents: () => void this.chooseStudents(),
    });
    submit.bind({
      onFile: (file) => void this.openFile(file),
      onRead: (marks, track, side) => void this.read(marks, track, side),
      onStop: () => this.reading?.abort(),
      onSubmit: (rest) => void this.send(rest),
    });
  }

  /** Được gọi khi địa chỉ là #video, #video/new, #video/<bài>, hoặc #teacher/<mã>/video[/<bài>]. */
  show(teacherId: string | null, part: string | undefined): void {
    this.leave();
    scrollTo(0, 0); // mỗi trang con dài ngắn khác nhau
    this.part = part ?? "";
    this.view.base = teacherId === null ? "#video" : `#teacher/${encodeURIComponent(teacherId)}/video`;
    this.model.openTeacher(teacherId);
    const { user, ready } = this.account;
    if (!user) {
      if (ready) this.signIn(location.hash);
      else this.view.showLoading();
      return;
    }
    if (this.submitting) this.submit.showPick(this.settings.value.cameraSide);
    else this.render();
    void this.load();
  }
  leave(): void {
    clearTimeout(this.timer);
    this.reading?.abort();
    this.ready = null;
    this.submit.release();
    this.view.clear();
  }
  private get submitting(): boolean {
    return this.part === "new" && this.account.user?.role === "student";
  }

  private onAccount(): void {
    const { user, ready } = this.account, before = this.model.user;
    this.model.setUser(user);
    if (user?.id === before?.id) {
      if (!user && ready && this.view.visible) this.signIn(location.hash);
      return;
    }
    if (this.view.visible) this.show(this.model.teacherId, this.part);
    else this.view.clear(); // trang đang ẩn cũng không được giữ bài của người trước
  }
  private async load(): Promise<void> {
    try { await this.model.load(); } catch (e) { this.fail(e); }
  }
  /** Còn dữ liệu cũ để xem thì chỉ báo nhỏ, chưa có gì thì báo ngay giữa trang. */
  private fail(e: unknown): void {
    if (!(e instanceof ApiError)) throw e;
    const signedOut = e.kind === "signedOut";
    if (signedOut) void this.account.sync.refresh();
    if (this.view.visible && !this.submitting && (!this.model.data || signedOut)) this.view.showProblem(e.message, signedOut);
    else this.toast.show(e.message);
  }
  private render(): void {
    clearTimeout(this.timer);
    const { data, user } = this.model, { view, part } = this;
    if (!view.visible || !user || this.submitting) return;
    if (!data) { view.showLoading(); return; }
    const teacher = user.role === "teacher", review = this.model.find(part);
    if (review) view.showReview(review, data.ai, teacher, review.videoSize === null ? "" : this.model.videoUrl(review.id));
    else if (part) view.showMissing();
    else view.showList(data, teacher);
    if (this.model.waiting) this.timer = setTimeout(() => void this.load(), ASK_AGAIN_MS);
  }

  // ---------- Nộp bài ----------
  private async openFile(file: File): Promise<void> {
    this.submit.showPickProblem("");
    try { await this.submit.open(file); }
    catch (e) {
      if (!(e instanceof VideoError)) throw e;
      this.submit.showPickProblem(e.message);
    }
  }
  private async read(marks: Marks, track: boolean, side: CameraSide): Promise<void> {
    const { submit } = this, reading = this.reading = new AbortController(), watcher = new SolveWatcher(marks, track, side);
    submit.showReading();
    try {
      const video = await readVideo(submit.player, {
        from: track ? 0 : marks.start, start: marks.start, end: marks.end, signal: reading.signal,
        onFrame: (frame, time) => watcher.see(frame, time), onProgress: (part) => submit.showProgress(part),
      });
      if (!this.model.data) await this.model.load(); // cần biết AI có dùng được không
      if (reading.signal.aborted) return;
      const measures = watcher.measure(marks), { problem } = watcher;
      this.ready = { video, measures };
      submit.showConfirm(video, measures, this.model.data!.ai, problem ? WHY[problem] : "", watcher.solution);
    } catch (e) {
      if (!this.submitting || !this.view.visible || this.reading !== reading) return; // đã rời trang
      if (reading.signal.aborted) submit.showMarks();
      else if (e instanceof VideoError || e instanceof ApiError) submit.showMarks(e.message);
      else throw e;
    } finally {
      if (this.reading === reading) this.reading = null;
    }
  }
  private async send(rest: Pick<NewReview, "scramble" | "note" | "consent">): Promise<void> {
    const { ready, submit } = this;
    if (!ready) return;
    submit.showSending(true);
    try {
      const id = await this.model.submit({ ...rest, measures: ready.measures }, ready.video);
      this.toast.show("Đã nộp bài.");
      if (this.ready === ready) location.hash = `#video/${id}`;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      if (e.kind === "signedOut") void this.account.sync.refresh();
      if (this.ready === ready) submit.showSending(false, e.message);
      else this.toast.show(e.message);
    }
  }

  // ---------- Việc với một bài ----------
  private async run(work: () => Promise<unknown>): Promise<void> {
    try { await work(); } catch (e) { this.fail(e); }
  }
  private async confirm(title: string, text: string, label: string, work: () => Promise<unknown>): Promise<void> {
    if (await confirmAction(title, text, label)) await this.run(work);
  }
  private async ask(id: string): Promise<void> {
    const review = this.model.find(id), ai = this.model.data?.ai;
    if (!review || !ai) return;
    // Lúc nộp chưa đồng ý thì bây giờ phải hỏi, không coi việc bấm nút là đã đồng ý.
    if (!review.consent && !ai.fake && !await confirmAction("Gửi video cho AI?",
      `Video này, số đo, scramble và lời nhắn sẽ được gửi cho ${ai.name}. Google có thể giữ chúng tới 55 ngày để chống lạm dụng. Tên của bạn không được gửi.`, "Đồng ý gửi")) return;
    await this.run(() => this.model.ask(id, true));
  }
  private async edit(id: string): Promise<void> {
    const review = this.model.find(id);
    if (!review) return;
    const feedback = await askFeedback(review.feedback);
    if (feedback) await this.run(async () => { await this.model.edit(id, feedback); this.toast.show("Đã lưu nhận xét."); });
  }
  private async chooseStudents(): Promise<void> {
    const allowed = await askAdults(this.model.students, this.model.data?.ai.fake ?? false);
    if (allowed) await this.run(async () => { await this.model.allowOnly(allowed); this.toast.show("Đã lưu."); });
  }
}
