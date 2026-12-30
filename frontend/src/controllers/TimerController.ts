import type { ScrambleModel } from "../models/ScrambleModel";
import type { SessionModel } from "../models/SessionModel";
import type { SettingsModel } from "../models/SettingsModel";
import type { SolveRecord, StackmatPhase, StackmatStatus } from "../models/stackmat/protocol";
import type { StackmatModel } from "../models/StackmatModel";
import { formatSolve, formatTime, resultOf } from "../models/stats";
import { INSPECTION_MS, inspectionPenalty, type TimerModel, type TimerPhase, type TimerResult } from "../models/TimerModel";
import type { Penalty } from "../models/types";
import { askText, confirmAction, isDialogOpen } from "../views/dialogs";
import type { ResultsView } from "../views/ResultsView";
import { STACKMAT_ERRORS, type StackmatView } from "../views/StackmatView";
import type { TimerView } from "../views/TimerView";
import type { ToastView } from "../views/ToastView";
import type { VoiceView } from "../views/VoiceView";

/** Pha của timer Stackmat vẽ giống pha nào của đồng hồ trên web. */
const DRAWN_AS: Readonly<Record<StackmatPhase, TimerPhase>> = {
  noSignal: "idle", idle: "idle", hands: "hold", ready: "ready", running: "run", stopped: "idle",
};

/** Nối phím, cảm ứng và timer Stackmat với đồng hồ, ghi kết quả vào phiên hiện tại. */
export class TimerController {
  private frame = 0;
  /** Scramble đang hiện lúc bắt đầu chạy; scramble mới có thể tới trong khi đang giải. */
  private usedScramble: string | null = null;
  /** Phạt quan sát của lượt đang chạy trên timer Stackmat. */
  private stackmatPenalty: Penalty = 0;

  constructor(
    private readonly timer: TimerModel,
    private readonly stackmat: StackmatModel,
    private readonly sessions: SessionModel,
    private readonly scrambles: ScrambleModel,
    private readonly settings: SettingsModel,
    private readonly view: TimerView,
    private readonly stackmatView: StackmatView,
    private readonly results: ResultsView,
    private readonly toast: ToastView,
    private readonly voice: VoiceView,
  ) {
    timer.on("phase", (p) => this.onPhase(p));
    timer.on("finish", (r) => this.onFinish(r));
    timer.on("call", (seconds) => { if (settings.value.speakInspection) voice.saySeconds(seconds); });
    timer.on("abandon", () => toast.show("Quá 30 giây chưa giải nên đã bỏ lượt quan sát này."));
    sessions.on("change", () => this.renderResults());
    settings.on("change", () => this.renderClock());
    scrambles.on("change", (s) => view.showScramble(s));
    scrambles.on("error", () => view.showScrambleError());
    stackmat.on("change", () => this.renderStackmat());
    stackmat.on("run", () => this.onStackmatRun());
    stackmat.on("reset", () => { if (this.active) timer.inspect(performance.now()); });
    stackmat.on("solve", (s) => this.onStackmatSolve(s));
    stackmat.on("missed", (m) => this.addMissed(m.solves, m.reconnected));
    stackmat.on("error", (kind) => toast.show(STACKMAT_ERRORS[kind]));

    view.bind({
      onNewScramble: () => scrambles.next(),
      onPenalty: (id, penalty) => sessions.setPenalty(id, penalty),
      onDelete: (id) => this.removeSolve(id),
    });
    stackmatView.bind(() => {
      if (stackmat.connection === "off") void stackmat.connect();
      else stackmat.disconnect();
    });
    results.bind({
      onSelectSession: (id) => sessions.select(id),
      onNewSession: () => void this.newSession(),
      onEditSession: () => void this.editSession(),
      onOpenSolve: (id) => void this.editSolve(id),
    });
    this.listen();
    view.showScramble(scrambles.current);
    this.renderStackmat();
    this.renderResults();
  }

  /** Rời trang bấm giờ: bỏ lượt đang chuẩn bị. */
  leave(): void {
    this.timer.cancel();
  }

  // ---------- Timer Stackmat ----------
  /** Timer Stackmat đang có tín hiệu, trừ khi đồng hồ trên web đang chạy dở. */
  private get external(): StackmatStatus | null {
    return this.timer.phase === "run" ? null : this.stackmat.live;
  }
  private renderStackmat(): void {
    this.stackmatView.show(this.stackmat.connection, this.stackmat.live);
    this.renderClock();
  }
  private onStackmatRun(): void {
    const { timer, stackmat } = this;
    if (timer.phase === "run") return;
    this.usedScramble = this.scrambles.current;
    const now = performance.now(), startedAt = now - stackmat.elapsed(now);
    this.stackmatPenalty = timer.inspecting ? inspectionPenalty(timer.inspected(startedAt)) : 0;
    timer.cancel();
    this.animate();
  }
  private onStackmatSolve({ ms, simulated }: SolveRecord): void {
    if (simulated) {
      this.usedScramble = null;
      this.toast.show(`Lượt thử ${formatTime(ms)}: không ghi vào kết quả.`);
      return;
    }
    this.usedScramble ??= this.scrambles.current;
    this.onFinish({ ms, penalty: this.stackmatPenalty });
    this.stackmatPenalty = 0;
  }
  /** Chỉ biết chắc scramble của lượt đầu tiên, khi trang vẫn mở lúc mất kết nối. */
  private addMissed(records: readonly SolveRecord[], reconnected: boolean): void {
    const real = records.filter((r) => !r.simulated);
    if (!real.length) return;
    const added = real.map((r, i) => this.sessions.addSolve(r.ms, 0, (reconnected && i === 0 && this.scrambles.current) || ""));
    if (reconnected) this.scrambles.next();
    this.toast.show(`Đã thêm ${added.length} lượt giải lúc chưa kết nối.`, () => {
      for (const solve of added) this.sessions.removeSolve(solve.id);
    });
  }

  // ---------- Đồng hồ ----------
  private onPhase(phase: TimerPhase): void {
    if (phase === "run") this.usedScramble = this.scrambles.current;
    this.renderClock();
    if (phase === "run" || phase === "inspect") this.animate();
    if (phase === "inspect" && this.settings.value.speakInspection) this.voice.prepare();
  }
  private onFinish({ ms, penalty }: TimerResult): void {
    const solve = this.sessions.addSolve(ms, penalty, this.usedScramble ?? "");
    this.usedScramble = null;
    this.scrambles.next();
    this.renderClock();
    this.view.announce("Kết quả: " + formatSolve(solve));
  }
  private animate(): void {
    cancelAnimationFrame(this.frame);
    const step = (now: number): void => {
      if (this.timer.phase !== "run" && !this.timer.inspecting && this.external?.phase !== "running") return;
      this.renderClock(now);
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
  private renderClock(now = performance.now()): void {
    const { timer, view, external } = this;
    const phase = external ? DRAWN_AS[external.phase] : timer.phase;
    // Ở trang khác thì timer vẫn ghi giờ nhưng không được che thanh điều hướng.
    view.showPhase(phase, view.visible && (phase === "run" || timer.inspecting));
    view.showTime(this.clockText(now));
    const { text, alert } = this.hint(now);
    view.showHint(text, alert);
  }
  private clockText(now: number): string {
    const { timer, external } = this;
    if (timer.phase === "run" || external?.phase === "running")
      return this.settings.value.hideRunning ? "-.---" : formatTime((external ? this.stackmat : timer).elapsed(now));
    if (timer.inspecting) return String(Math.max(0, Math.ceil((INSPECTION_MS - timer.inspected(now)) / 1000)));
    if (timer.phase === "hold" || timer.phase === "ready") return formatTime(0);
    const last = this.sessions.lastSolve;
    // Lượt vừa ghi thì hiện kèm phạt; còn lại hiện đúng số trên timer.
    if (external && (external.simulated || last?.ms !== external.ms)) return formatTime(external.ms);
    return formatTime(last ? resultOf(last) : 0);
  }
  private hint(now: number): { text: string; alert?: boolean } {
    const { external } = this;
    const { inspecting } = this.timer;
    const phase = external ? DRAWN_AS[external.phase] : this.timer.phase;
    const touch = this.view.isTouchDevice;
    if (phase === "run") return { text: "" };
    if (inspecting) {
      const t = this.timer.inspected(now);
      if (t > INSPECTION_MS + 2000) return { text: "Quá 17 giây: DNF", alert: true };
      if (t > INSPECTION_MS) return { text: "Quá 15 giây: +2", alert: true };
      if (t > 12000) return { text: "12 giây!", alert: true };
      if (t > 8000) return { text: "8 giây!", alert: true };
      return { text: `Đang quan sát. ${external ? "Đặt hai tay lên timer" : touch ? "Chạm giữ" : "Giữ phím cách"} rồi thả để bắt đầu.` };
    }
    if (phase === "ready") return { text: "Thả ra để bắt đầu" };
    if (phase === "hold") return { text: "Giữ thêm chút nữa…" };
    if (external?.phase === "stopped") {
      if (external.simulated) return { text: "Lượt thử, không ghi vào kết quả" };
      return { text: `Bấm reset trên timer để ${this.settings.value.inspection ? "bắt đầu 15 giây quan sát" : "giải lượt mới"}` };
    }
    if (external && !this.settings.value.inspection) return { text: "Đặt hai tay lên timer, thả ra để bắt đầu" };
    if (this.settings.value.inspection)
      return { text: `${touch ? "Chạm vào đồng hồ" : "Bấm phím cách"} để quan sát 15 giây` };
    return { text: `${touch ? "Chạm giữ đồng hồ" : "Giữ phím cách"}, thả ra để bắt đầu` };
  }

  // ---------- Kết quả ----------
  private renderResults(): void {
    this.results.render(this.sessions.list, this.sessions.current, this.sessions.summary());
    this.view.showLastSolve(this.sessions.lastSolve);
    this.renderClock();
  }
  private removeSolve(id: string): void {
    const removed = this.sessions.removeSolve(id);
    if (removed) this.toast.show(`Đã xoá lượt ${formatSolve(removed.solve)}.`, removed.undo);
  }
  private async editSolve(id: string): Promise<void> {
    const found = this.sessions.findSolve(id);
    if (!found) return;
    const answer = await this.results.editSolve(found.solve, found.number);
    if (!answer) return;
    if ("remove" in answer) this.removeSolve(id);
    else this.sessions.setPenalty(id, answer.penalty);
  }
  private async newSession(): Promise<void> {
    const name = await askText("Phiên mới", `Phiên ${this.sessions.list.length + 1}`, "Tạo phiên");
    if (name) this.sessions.create(name);
  }
  private async editSession(): Promise<void> {
    const session = this.sessions.current;
    const answer = await this.results.editSession(session, this.sessions.list.length > 1);
    if (!answer) return;
    if ("name" in answer) this.sessions.rename(answer.name);
    else if (await confirmAction("Xoá phiên?", `Phiên “${session.name}” và ${session.solves.length} lượt giải sẽ mất hẳn.`, "Xoá phiên"))
      this.sessions.deleteCurrent();
  }

  // ---------- Phím và cảm ứng ----------
  private get active(): boolean {
    return this.view.visible && !isDialogOpen();
  }
  /** Khi timer Stackmat có tín hiệu, phím chỉ còn dùng để bắt đầu quan sát. */
  private press(time: number): void {
    const { timer, external } = this;
    const canInspect = this.settings.value.inspection && timer.phase === "idle" && external?.phase !== "running";
    if (!external || canInspect) timer.press(time);
  }
  private listen(): void {
    const { timer, view } = this;
    document.addEventListener("keydown", (e) => {
      if (!this.active) return;
      if (timer.phase === "run") {
        if (e.repeat || ["Alt", "Control", "Meta"].includes(e.key)) return;
        e.preventDefault();
        this.press(e.timeStamp);
      } else if (e.key === "Escape") timer.cancel();
      else if (e.code === "Space") {
        // Nút đang được chọn bằng bàn phím vẫn dùng phím cách như bình thường.
        if (timer.phase === "idle" && document.activeElement?.matches("button, a, input, select, textarea")) return;
        e.preventDefault();
        if (!e.repeat) this.press(e.timeStamp);
      }
    });
    document.addEventListener("keyup", (e) => {
      if (!this.active || (timer.phase !== "lock" && e.code !== "Space")) return;
      if (timer.phase !== "idle") e.preventDefault();
      timer.release(e.timeStamp);
    });

    const byFinger = (e: PointerEvent): boolean => this.active && e.pointerType !== "mouse";
    document.addEventListener("pointerdown", (e) => {
      if (!byFinger(e)) return;
      // Đang chạy thì chạm đâu cũng dừng; lúc khác chỉ tính khi chạm vào đồng hồ.
      if (timer.phase === "run" || view.pad.contains(e.target as Node)) this.press(e.timeStamp);
    });
    document.addEventListener("pointerup", (e) => { if (byFinger(e)) timer.release(e.timeStamp); });
    document.addEventListener("pointercancel", (e) => { if (byFinger(e)) this.abandon(); });
    window.addEventListener("blur", () => { if (timer.phase !== "inspect") this.abandon(); });
  }
  /** Mất dấu ngón tay hoặc cửa sổ: không bao giờ tự bắt đầu chạy. */
  private abandon(): void {
    this.timer.cancel();
  }
}
