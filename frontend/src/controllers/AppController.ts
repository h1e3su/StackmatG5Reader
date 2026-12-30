import { BackupError, DataStore } from "../models/DataStore";
import type { SettingsModel } from "../models/SettingsModel";
import type { AppData } from "../models/types";
import type { AppView } from "../views/AppView";
import { confirmAction } from "../views/dialogs";
import { askSettings, downloadFile, onOpenSettings } from "../views/settingsDialog";
import type { ToastView } from "../views/ToastView";
import type { AccountController } from "./AccountController";
import type { AdminController } from "./AdminController";
import type { CfopController } from "./CfopController";
import type { ClassController } from "./ClassController";
import type { ReviewController } from "./ReviewController";
import type { TimerController } from "./TimerController";
import type { WebcamController } from "./WebcamController";

const decode = (part: string): string => { try { return decodeURIComponent(part); } catch { return ""; } };

/** Chuyển trang theo địa chỉ, cài đặt, sao lưu và đồng bộ giữa các tab. */
export class AppController {
  constructor(
    private readonly store: DataStore,
    private readonly settings: SettingsModel,
    private readonly timer: TimerController,
    private readonly cfop: CfopController,
    private readonly webcam: WebcamController,
    private readonly account: AccountController,
    private readonly classroom: ClassController,
    private readonly review: ReviewController,
    private readonly admin: AdminController,
    private readonly view: AppView,
    private readonly toast: ToastView,
  ) {
    store.on("error", (kind) => view.warnStorage(kind));
    if (store.readFailed) view.warnStorage("read");
    window.addEventListener("storage", (e) => store.syncFromOutside(e.key));
    onOpenSettings(() => void this.editSettings());
    window.addEventListener("hashchange", () => this.route());
    this.route();
  }

  private route(): void {
    const [page, set, id, more] = location.hash.slice(1).split("/").map(decode);
    if (page !== "webcam") this.webcam.leave();
    if (page !== "admin") this.admin.leave();
    const video = page === "video" || (page === "teacher" && id === "video");
    if (!video) this.review.leave();
    if (video) {
      this.timer.leave();
      this.view.showPage("video");
      if (page === "video") this.review.show(null, set);
      else this.review.show(set || null, more);
    } else if (page === "teacher") {
      this.timer.leave();
      this.view.showPage("class");
      this.classroom.show(set || null, id, more);
    } else if (page === "cfop" || page === "webcam" || page === "class" || page === "admin" || page === "login") {
      this.timer.leave();
      this.view.showPage(page);
      if (page === "cfop") this.cfop.show(set, id);
      else if (page === "webcam") this.webcam.show();
      else if (page === "class") this.classroom.show(null, set, id);
      else if (page === "admin") this.admin.show();
      else if (!this.account.show(set)) location.replace("#timer");
    } else this.view.showPage("timer");
  }
  private async editSettings(): Promise<void> {
    const answer = await askSettings(this.settings.value, this.store.account !== null, () =>
      downloadFile(`cube-timer-${new Date().toISOString().slice(0, 10)}.json`, this.store.exportBackup()));
    if (answer?.kind === "save") this.settings.update(answer.settings);
    else if (answer?.kind === "restore") await this.restore(answer.file);
  }
  private async restore(file: File): Promise<void> {
    let next: AppData;
    try { next = DataStore.parseBackup(await file.text()); }
    catch (e) {
      if (!(e instanceof BackupError)) throw e;
      this.toast.show(e.message);
      return;
    }
    const solves = next.sessions.list.reduce((n, s) => n + s.solves.length, 0);
    const algs = Object.values(next.cfop.algs).reduce((n, a) => n + a.length, 0);
    const ok = await confirmAction("Thay dữ liệu hiện tại?",
      `File này có ${solves} lượt giải và ${algs} công thức. Toàn bộ dữ liệu đang có ${this.store.account === null ? "trên trình duyệt này" : "trong tài khoản này"} sẽ bị thay thế.`, "Thay dữ liệu");
    if (!ok) return;
    this.store.replaceAll(next);
    this.toast.show("Đã khôi phục từ bản sao lưu.");
  }
}
