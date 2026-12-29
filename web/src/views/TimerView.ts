import { parseAlg } from "../models/cube/algorithm";
import { applyMoves, solvedState } from "../models/cube/cube";
import type { TimerPhase } from "../models/TimerModel";
import { DEFAULT_LOOK } from "../models/look";
import type { Look, Penalty, Solve } from "../models/types";
import { netSvg } from "./cubeSvg";
import { buttonOf, byId, esc } from "./html";
import { paintStage, timeHtml } from "./timerLook";

export interface TimerViewHandlers {
  onNewScramble(): void;
  onPenalty(id: string, penalty: Penalty): void;
  onDelete(id: string): void;
}
const PENALTIES: readonly [Penalty, string][] = [[0, "OK"], [2, "+2"], [-1, "DNF"]];

/** Đồng hồ, scramble và các nút cho lượt vừa giải. */
export class TimerView {
  readonly page = byId("page-timer");
  /** Vùng chạm để giữ tay trên màn hình cảm ứng. */
  readonly pad = byId("mat");
  private readonly lcd = byId("lcd");
  private readonly hint = byId("hint");
  private readonly spoken = byId("spoken");
  private readonly after = byId("after");
  private readonly scramble = byId("scramble");
  private readonly net = byId("net");
  private look: Look = DEFAULT_LOOK;
  private time = "";

  bind(h: TimerViewHandlers): void {
    byId("new-scramble").addEventListener("click", () => h.onNewScramble());
    this.after.addEventListener("click", (e) => {
      const { penalty, remove, id } = buttonOf(e)?.dataset ?? {};
      if (!id) return;
      if (penalty !== undefined) h.onPenalty(id, Number(penalty) as Penalty);
      else if (remove !== undefined) h.onDelete(id);
    });
    // Bấm chuột vào nút xong thì trả phím cách lại cho đồng hồ.
    this.page.addEventListener("click", (e) => {
      if (e.detail > 0 && buttonOf(e)) (document.activeElement as HTMLElement | null)?.blur();
    });
    this.pad.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  get visible(): boolean {
    return !this.page.hidden;
  }
  get isTouchDevice(): boolean {
    return matchMedia("(hover: none)").matches;
  }

  showTime(text: string): void {
    this.time = text;
    this.lcd.innerHTML = timeHtml(text, this.look.digitFont);
  }
  applyLook(look: Look): void {
    this.look = look;
    paintStage(byId("stage"), look);
    this.showTime(this.time);
  }
  onOpenLook(open: () => void): void {
    byId("open-look").addEventListener("click", open);
  }
  /** focused: ẩn mọi thứ trừ đồng hồ. */
  showPhase(phase: TimerPhase, focused: boolean): void {
    document.body.dataset.timer = phase;
    document.body.classList.toggle("busy", focused);
  }
  showHint(text: string, alert = false): void {
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.classList.toggle("alert", alert);
  }
  showScramble(text: string | null): void {
    this.scramble.textContent = text ?? "Đang tạo scramble…";
    this.scramble.classList.toggle("soft", text === null);
    if (text !== null) this.net.innerHTML = netSvg(applyMoves(solvedState(), parseAlg(text).moves));
  }
  showScrambleError(): void {
    this.scramble.textContent = "Không tạo được scramble. Hãy tải lại trang.";
  }
  showLastSolve(solve: Solve | undefined): void {
    if (!solve) { this.after.innerHTML = ""; return; }
    const id = esc(solve.id);
    this.after.innerHTML =
      `<div class="seg" role="group" aria-label="Phạt">${PENALTIES.map(([p, t]) =>
        `<button type="button" data-penalty="${p}" data-id="${id}" aria-pressed="${solve.penalty === p}">${t}</button>`).join("")}</div>
       <button type="button" data-remove data-id="${id}">Xoá lượt này</button>`;
  }
  /** Đọc kết quả cho người dùng trình đọc màn hình. */
  announce(text: string): void {
    this.spoken.textContent = text;
  }
}
