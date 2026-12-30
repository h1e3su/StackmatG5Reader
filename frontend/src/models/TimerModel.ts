import { Observable } from "./Observable";
import type { Penalty, Settings } from "./types";

/**
 * idle: chờ · arm: đã bấm để vào quan sát · inspect: đang quan sát · hold: đang giữ, chưa đủ lâu
 * ready: thả ra là chạy · run: đang chạy · lock: vừa dừng, chờ nhấc tay
 */
export type TimerPhase = "idle" | "arm" | "inspect" | "hold" | "ready" | "run" | "lock";
export interface TimerResult {
  ms: number;
  penalty: Penalty;
}
interface TimerEvents {
  phase: TimerPhase;
  finish: TimerResult;
  /** Đã quan sát được chừng này giây, tới lúc nhắc người giải. */
  call: number;
  /** Quan sát quá lâu mà không giải nên lượt này bị bỏ. */
  abandon: undefined;
}

export const INSPECTION_MS = 15000;
/** Các mốc nhắc theo luật thi, tính bằng giây. */
const CALLS = [8, 12] as const;
/** Lâu hơn nhiều so với mức DNF (17 giây) thì coi như không định giải, chẳng hạn bấm reset rồi mới xáo khối. */
export const ABANDON_MS = 30000;
export const inspectionPenalty = (waited: number): Penalty =>
  waited > INSPECTION_MS + 2000 ? -1 : waited > INSPECTION_MS ? 2 : 0;

/**
 * Máy trạng thái của đồng hồ, không biết gì về bàn phím hay màn hình.
 * Mọi mốc thời gian là mili giây của performance.now().
 */
export class TimerModel extends Observable<TimerEvents> {
  phase: TimerPhase = "idle";
  private startedAt = 0;
  private inspectionStart: number | null = null;
  private inspectionTimers: ReturnType<typeof setTimeout>[] = [];
  private holdTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly settings: () => Pick<Settings, "hold" | "inspection">) {
    super();
  }

  get inspecting(): boolean {
    return this.inspectionStart !== null;
  }
  elapsed(now: number): number {
    return Math.max(0, now - this.startedAt);
  }
  inspected(now: number): number {
    return this.inspectionStart === null ? 0 : Math.max(0, now - this.inspectionStart);
  }

  press(time: number): void {
    const { hold, inspection } = this.settings();
    if (this.phase === "run") {
      const penalty = this.inspectionStart === null ? 0 : inspectionPenalty(this.startedAt - this.inspectionStart);
      this.endInspection();
      this.enter("lock");
      this.emit("finish", { ms: time - this.startedAt, penalty });
    } else if (this.phase === "idle" && inspection) {
      this.enter("arm");
    } else if (this.phase === "idle" || this.phase === "inspect") {
      if (hold) this.holdTimer = setTimeout(() => { if (this.phase === "hold") this.enter("ready"); }, hold);
      this.enter(hold ? "hold" : "ready");
    }
  }

  release(time: number): void {
    clearTimeout(this.holdTimer);
    switch (this.phase) {
      case "lock": this.enter("idle"); break;
      case "arm": this.startInspection(time); break;
      case "hold": this.enter(this.inspecting ? "inspect" : "idle"); break;
      case "ready":
        this.startedAt = time;
        this.stopCalls();
        this.enter("run");
        break;
    }
  }

  /** Bắt đầu quan sát ngay, không qua bấm rồi thả phím. */
  inspect(time: number): void {
    if (this.phase === "idle" && this.settings().inspection) this.startInspection(time);
  }

  /** Bỏ lượt đang chuẩn bị. Không có tác dụng khi đồng hồ đang chạy. */
  cancel(): void {
    if (this.phase === "run" || this.phase === "idle") return;
    clearTimeout(this.holdTimer);
    this.endInspection();
    this.enter("idle");
  }

  private startInspection(time: number): void {
    this.inspectionStart = time;
    // Hẹn giờ thay vì đợi vẽ hình, để vẫn nhắc đúng lúc khi trang nằm ở tab khuất.
    this.inspectionTimers = [
      ...CALLS.map((s) => setTimeout(() => this.emit("call", s), s * 1000)),
      setTimeout(() => {
        if (this.phase !== "inspect") return; // đang đặt tay, sắp giải
        this.cancel();
        this.emit("abandon", undefined);
      }, ABANDON_MS),
    ];
    this.enter("inspect");
  }
  private endInspection(): void {
    this.stopCalls();
    this.inspectionStart = null;
  }
  private stopCalls(): void {
    this.inspectionTimers.forEach(clearTimeout);
    this.inspectionTimers = [];
  }

  private enter(phase: TimerPhase): void {
    this.phase = phase;
    this.emit("phase", phase);
  }
}
