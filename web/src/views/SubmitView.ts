import type { NewReview, ReviewList, SolveMeasures } from "../models/account/api";
import { MAX_SOLVE_MS } from "../models/video/limits";
import { MARK_ORDER, NO_MARKS, readMarks, type DraftMarks, type MarkName } from "../models/video/marks";
import type { Marks } from "../models/video/SolveWatcher";
import type { CameraSide } from "../models/types";
import { buttonOf, byId, esc, find } from "./html";
import { measuresHtml, megabytes } from "./reviewParts";
import { openVideo } from "./videoReader";

export interface SubmitHandlers {
  onFile(file: File): void;
  /** @param track đầu video có quay cảnh đưa sáu mặt vào camera */
  onRead(marks: Marks, track: boolean, side: CameraSide): void;
  onStop(): void;
  onSubmit(rest: Pick<NewReview, "scramble" | "note" | "consent">): void;
}
const MARK_LABEL: Readonly<Record<MarkName, string>> = { start: "Bắt đầu giải", cross: "Xong cross", f2l: "Xong F2L", oll: "Xong OLL", end: "Giải xong" };
const FRAME = 1 / 30;
const clockOf = (ms: number): string => `${Math.floor(ms / 60_000)}:${((ms % 60_000) / 1000).toFixed(2).padStart(5, "0")}`;

/** Trang nộp video: chọn file, đánh dấu các mốc, để web đo, xem lại đúng thứ sẽ gửi rồi mới nộp. */
export class SubmitView {
  private readonly page = byId("page-video");
  private marks: DraftMarks = { ...NO_MARKS };
  /** Địa chỉ tạm của video gốc và của bản đã nén; phải thu hồi khi xong để trả lại bộ nhớ. */
  private source = "";
  private result = "";
  private handlers: SubmitHandlers | null = null;

  bind(handlers: SubmitHandlers): void {
    this.handlers = handlers;
    this.page.addEventListener("click", (e) => {
      const { act, id = "" } = buttonOf(e)?.dataset ?? {}, name = id as MarkName;
      switch (act) {
        case "mark": this.setMark(name, this.player.currentTime * 1000); return;
        case "unmark": this.setMark(name, null); return;
        case "go": this.player.pause(); this.player.currentTime = this.marks[name]! / 1000; return;
        case "step": this.player.pause(); this.player.currentTime += Number(id) * FRAME; return;
        case "read": this.read(); return;
        case "stop": handlers.onStop(); return;
        case "back": this.showMarks(); return;
        case "send": this.send(); return;
      }
    });
    this.page.addEventListener("change", (e) => {
      const input = e.target as HTMLInputElement | HTMLSelectElement;
      if (input.name === "video") { const file = (input as HTMLInputElement).files?.[0]; if (file) handlers.onFile(file); }
      else if (input.name === "speed") this.player.playbackRate = Number(input.value);
      else if (input.name === "track") find("[data-part=side]", this.page).hidden = !(input as HTMLInputElement).checked;
    });
  }
  /** Thẻ đang phát video gốc. */
  get player(): HTMLVideoElement {
    return find<HTMLVideoElement>("[data-part=player]", this.page);
  }
  private part(name: string): HTMLElement {
    return find(`[data-part=${name}]`, this.page);
  }

  showPick(side: CameraSide): void {
    this.release();
    this.marks = { ...NO_MARKS };
    this.page.innerHTML = `
      <p><a href="#video">Về các bài đã nộp</a></p>
      <h1>Nộp video bài giải</h1>
      <section class="panel" data-part="pick">
        <p>Chọn video quay một lượt giải, thấy rõ khối và hai tay. Trong hình chỉ nên có tay và khối, tránh quay mặt người.</p>
        <p class="soft">Video gốc ở lại trên máy bạn. Web chỉ gửi đi đoạn bạn chọn, dài tối đa ${MAX_SOLVE_MS / 60_000} phút, đã thu nhỏ, bỏ tiếng và bỏ thông tin về máy quay hay nơi quay.</p>
        <label class="button primary file">Chọn video<input type="file" name="video" accept="video/*" class="sr"></label>
        <p class="verdict bad" data-part="pick-problem" role="alert" hidden></p>
      </section>
      <section class="review" data-part="work" hidden>
        <div class="review-video"><video data-part="player" controls playsinline muted></video>
          <div class="row" data-part="player-tools"><button type="button" data-act="step" data-id="-1">Lùi một hình</button><button type="button" data-act="step" data-id="1">Tới một hình</button>
            <label class="row"><span>Tốc độ</span><select name="speed" class="short"><option value="0.25">0.25</option><option value="0.5">0.5</option><option value="1" selected>1</option><option value="2">2</option></select></label></div></div>
        <div class="panel review-text">
          <div data-part="marking" class="stack">
            <h2>Đánh dấu các mốc</h2>
            <p class="soft">Phát hoặc tua tới đúng lúc, rồi bấm tên mốc. Phải có lúc bắt đầu và lúc giải xong; ba mốc giữa thì tuỳ bạn, có thì mới đo được từng giai đoạn.</p>
            <ol class="marks" data-part="marks"></ol>
            <label class="check"><input type="checkbox" name="track"><span>Đầu video có cảnh đưa lần lượt sáu mặt vào camera như ở trang Webcam. Web sẽ thử tự đếm bước.</span></label>
            <div class="seg radios" data-part="side" role="radiogroup" aria-label="Camera ở đâu" hidden>${([["front", "Camera đối diện"], ["behind", "Camera cùng phía với bạn"]] as const).map(([value, label]) =>
    `<label><input type="radio" name="side" value="${value}"${value === side ? " checked" : ""}><span>${label}</span></label>`).join("")}</div>
            <p class="verdict bad" data-part="mark-problem" role="alert" hidden></p>
            <div class="row end"><button type="button" class="primary" data-act="read">Đo và xem trước</button></div>
          </div>
          <div data-part="reading" class="stack" hidden>
            <h2>Đang đo video</h2>
            <p class="soft">Web xem lại từng hình để đo và nén, có thể mất gấp vài lần độ dài đoạn đã chọn. Hãy để trang này mở và đừng che cửa sổ.</p>
            <progress max="1" value="0" aria-label="Đã đo"></progress>
            <div class="row end"><button type="button" data-act="stop">Dừng</button></div>
          </div>
        </div>
      </section>
      <section class="review" data-part="confirm" hidden></section>`;
    this.drawMarks();
  }
  /** Mở file vừa chọn để đánh dấu. Ném VideoError nếu trình duyệt không đọc được. */
  async open(file: File): Promise<void> {
    this.release();
    this.marks = { ...NO_MARKS };
    this.source = URL.createObjectURL(file);
    await openVideo(this.player, this.source);
    this.showMarks();
  }
  showPickProblem(text: string): void {
    const p = this.part("pick-problem");
    p.textContent = text;
    p.hidden = !text;
    find<HTMLInputElement>("[name=video]", this.page).value = ""; // chọn lại đúng file đó vẫn phải nhận ra
  }

  // ---------- Đánh dấu ----------
  showMarks(problem = ""): void {
    this.dropResult();
    this.part("pick").hidden = this.part("confirm").hidden = this.part("reading").hidden = true;
    this.part("work").hidden = this.part("marking").hidden = this.part("player-tools").hidden = false;
    this.player.controls = true;
    this.drawMarks();
    this.markProblem(problem);
  }
  private setMark(name: MarkName, ms: number | null): void {
    this.marks = { ...this.marks, [name]: ms };
    this.markProblem("");
    this.drawMarks();
    find<HTMLButtonElement>(`[data-act=mark][data-id=${name}]`, this.page).focus({ preventScroll: true });
  }
  private drawMarks(): void {
    this.part("marks").innerHTML = MARK_ORDER.map((name) => {
      const at = this.marks[name], label = MARK_LABEL[name];
      return `<li><button type="button" data-act="mark" data-id="${name}"${at === null ? "" : ' class="on"'}>${label}</button>${at === null
        ? `<span class="soft">${name === "start" || name === "end" ? "bắt buộc" : "không bắt buộc"}</span>`
        : `<button type="button" class="link mono" data-act="go" data-id="${name}" aria-label="Tua tới lúc ${label.toLowerCase()}">${clockOf(at)}</button><button type="button" class="plain" data-act="unmark" data-id="${name}" aria-label="Bỏ mốc ${label.toLowerCase()}">Bỏ</button>`}</li>`;
    }).join("");
  }
  private markProblem(text: string): void {
    const p = this.part("mark-problem");
    p.textContent = text;
    p.hidden = !text;
  }
  private read(): void {
    const answer = readMarks(this.marks);
    if ("problem" in answer) { this.markProblem(answer.problem); return; }
    const track = find<HTMLInputElement>("[name=track]", this.page).checked, side = find<HTMLInputElement>("[name=side]:checked", this.page).value as CameraSide;
    this.handlers!.onRead(answer.marks, track, side);
  }

  // ---------- Đo ----------
  showReading(): void {
    this.part("marking").hidden = this.part("player-tools").hidden = true;
    this.part("reading").hidden = false;
    this.player.controls = false;
    this.showProgress(0);
  }
  showProgress(part: number): void {
    find<HTMLProgressElement>("progress", this.page).value = part;
  }

  // ---------- Xem lại rồi nộp ----------
  /** @param why vì sao web không đếm được bước; @param solution các bước web đọc được */
  showConfirm(video: Blob, measures: SolveMeasures, ai: ReviewList["ai"], why: string, solution: string): void {
    this.dropResult();
    this.result = URL.createObjectURL(video);
    this.part("work").hidden = true;
    const box = this.part("confirm");
    box.hidden = false;
    box.innerHTML = `
      <div class="review-video"><video controls playsinline src="${this.result}"></video><p class="soft small">Đây là đúng thứ sẽ được gửi đi: ${megabytes(video.size)}, không có tiếng.</p></div>
      <div class="review-text stack">
        <div class="panel"><h2>Số đo</h2>${measuresHtml(measures, false, why)}${solution ? `<details><summary>Các bước web đọc được</summary><p class="alg" lang="en">${esc(solution)}</p></details>` : ""}</div>
        <div class="panel stack">
          <label class="field"><span>Scramble (không bắt buộc)</span><input name="scramble" class="mono" maxlength="300" lang="en" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
          <label class="field"><span>Muốn hỏi gì về lượt này? (không bắt buộc)</span><textarea name="note" rows="2" maxlength="500"></textarea></label>
          <p>Thầy cô của bạn xem được video này. Video nằm trên máy chủ của web tới khi bạn hoặc thầy cô xoá.</p>
          ${this.consentHtml(ai)}
          <p class="verdict bad" data-part="send-problem" role="alert" hidden></p>
          <div class="row end"><button type="button" data-act="back">Chọn lại đoạn</button><button type="button" class="primary" data-act="send">Nộp bài</button></div>
        </div></div>`;
    box.scrollIntoView({ block: "start" });
  }
  private consentHtml(ai: ReviewList["ai"]): string {
    if (!ai.ready) return `<p class="soft">Thầy cô sẽ xem và nhận xét. Máy chủ chưa bật AI.</p>`;
    if (!ai.allowed) return `<p class="soft">Thầy cô sẽ xem và nhận xét. Video này không được gửi cho AI: AI chỉ dành cho học sinh đã được thầy cô xác nhận đủ 18 tuổi.</p>`;
    if (ai.left === 0) return `<p class="soft">Bạn đã nhờ AI đủ số lần trong 24 giờ. Thầy cô vẫn xem được bài này, và ngày mai bạn nhờ AI được tiếp.</p>`;
    return `<label class="check top"><input type="checkbox" name="consent"><span>${ai.fake
      ? `Nhờ ${esc(ai.name)} nhận xét. Bản chạy thử không gửi gì ra ngoài.`
      : `Tôi đồng ý gửi video này, số đo, scramble và lời nhắn cho ${esc(ai.name)} để nhận xét. Google xử lý chúng trên máy chủ của họ và có thể giữ tới 55 ngày để chống lạm dụng. Tên của bạn không được gửi.`} Còn ${ai.left} lần trong 24 giờ.</span></label>`;
  }
  private send(): void {
    const box = this.part("confirm"), consent = box.querySelector<HTMLInputElement>("[name=consent]");
    this.handlers!.onSubmit({ scramble: find<HTMLInputElement>("[name=scramble]", box).value.trim(), note: find<HTMLTextAreaElement>("[name=note]", box).value.trim(), consent: consent?.checked ?? false });
  }
  showSending(on: boolean, problem = ""): void {
    this.part("confirm").querySelectorAll<HTMLButtonElement>("[data-act]").forEach((b) => { b.disabled = on; });
    find("[data-act=send]", this.page).textContent = on ? "Đang gửi…" : "Nộp bài";
    const p = this.part("send-problem");
    p.textContent = problem;
    p.hidden = !problem;
  }

  private dropResult(): void {
    if (this.result) URL.revokeObjectURL(this.result);
    this.result = "";
  }
  /** Rời trang: bỏ video khỏi bộ nhớ. */
  release(): void {
    this.dropResult();
    const player = this.page.querySelector<HTMLVideoElement>("[data-part=player]");
    if (player?.src) { player.onerror = null; player.removeAttribute("src"); player.load(); }
    if (this.source) URL.revokeObjectURL(this.source);
    this.source = "";
  }
}
