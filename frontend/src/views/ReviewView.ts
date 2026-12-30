import type { Review, ReviewList } from "../models/account/api";
import { formatTime } from "../models/stats";
import { buttonOf, byId, esc, find } from "./html";
import { actionButton, LOADING, problemHtml, redraw } from "./pageParts";
import { feedbackHtml, measuresHtml, megabytes, statusBadge } from "./reviewParts";

export interface ReviewViewHandlers {
  onRetry(): void;
  onSignIn(): void;
  onAsk(id: string): void;
  onEdit(id: string): void;
  onUseAi(id: string): void;
  onRemove(id: string): void;
  onRemoveVideo(id: string): void;
  onChooseStudents(): void;
}
const when = (at: number): string => new Date(at).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });

/** Danh sách bài giải nộp bằng video, và trang của từng bài. */
export class ReviewView {
  private readonly page = byId("page-video");
  /** Phần đầu địa chỉ của trang đang mở; bài ở lớp của thầy cô khác nằm ở #teacher/<mã>/video. */
  base = "#video";
  /** Bài đang mở. Vẽ lại phần chữ thì không đụng tới thẻ video, để video đang phát không bị ngắt. */
  private open = "";

  bind(h: ReviewViewHandlers): void {
    this.page.addEventListener("click", (e) => {
      const { act, id = "" } = buttonOf(e)?.dataset ?? {};
      switch (act) {
        case "retry": return h.onRetry();
        case "sign-in": return h.onSignIn();
        case "ask": return h.onAsk(id);
        case "edit": return h.onEdit(id);
        case "use-ai": return h.onUseAi(id);
        case "remove": return h.onRemove(id);
        case "remove-video": return h.onRemoveVideo(id);
        case "choose-students": return h.onChooseStudents();
        case "seek": return this.seek(Number(id));
      }
    });
  }
  get visible(): boolean {
    return !this.page.hidden;
  }
  private draw(html: string): void {
    this.open = "";
    redraw(this.page, html);
  }
  clear(): void {
    this.open = "";
    this.page.replaceChildren();
  }
  showLoading(): void {
    this.draw(LOADING);
  }
  showProblem(text: string, signedOut: boolean): void {
    this.draw(problemHtml(text, signedOut));
  }
  showMissing(): void {
    this.draw(`<p><a href="${this.base}">Về các bài đã nộp</a></p><p class="empty">Không có bài này, hoặc bài đã bị xoá.</p>`);
  }
  private seek(ms: number): void {
    const video = this.page.querySelector<HTMLVideoElement>("video");
    if (!video) return;
    video.currentTime = ms / 1000;
    video.scrollIntoView({ block: "nearest" });
  }

  /** @param teacher thầy cô đang xem; học sinh thì là false */
  showList({ ai, reviews }: ReviewList, teacher: boolean): void {
    const rows = reviews.map((r) => `<tr>
      <th scope="row"><a href="${this.base}/${esc(r.id)}">${teacher ? esc(r.studentName) : when(r.createdAt)}</a></th>
      ${teacher ? `<td class="soft">${when(r.createdAt)}</td>` : ""}<td>${formatTime(r.measures.total)}</td><td>${statusBadge(r)}</td>
      <td class="soft">${r.videoSize === null ? "Đã xoá video" : megabytes(r.videoSize)}</td></tr>`).join("");
    this.draw(`
      <p><a href="${teacher ? this.base.replace(/\/video$/, "").replace("#video", "#class") : "#class"}">${teacher ? "Về lớp học" : "Về bài tập"}</a></p>
      <div class="class-head"><h1>${teacher ? "Video học sinh nộp" : "Video bài giải của bạn"}</h1>
        ${teacher ? actionButton("choose-students", "", "Ai được dùng AI") : `<a class="button primary" href="#video/new">Nộp video</a>`}</div>
      ${teacher ? this.aiNote(ai) : ""}
      ${reviews.length ? `<div class="panel table-wrap"><table class="students">
        <thead><tr><th scope="col">${teacher ? "Tên" : "Nộp lúc"}</th>${teacher ? `<th scope="col">Nộp lúc</th>` : ""}<th scope="col">Thời gian</th><th scope="col">Nhận xét</th><th scope="col">Video</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
      : `<p class="empty">${teacher ? "Chưa có học sinh nào nộp video." : "Bạn chưa nộp video nào. Quay một lượt giải, nộp lên đây để được nhận xét từng giai đoạn."}</p>`}`);
  }
  private aiNote({ name, fake, ready }: ReviewList["ai"]): string {
    if (fake) return `<p class="soft">Đang dùng ${esc(name)}: không gửi gì ra ngoài, nhận xét chỉ là câu mẫu.</p>`;
    return ready ? `<p class="soft">AI đang dùng: ${esc(name)}. Chỉ video của em được bạn xác nhận đủ 18 tuổi, và em đó đồng ý, mới được gửi đi.</p>`
      : `<p class="soft">Máy chủ chưa có khoá AI nên thầy cô tự nhận xét. Muốn dùng AI, người quản lý máy chủ chạy lệnh <code>npm run ai:key</code>.</p>`;
  }

  /** @param videoUrl rỗng khi video đã bị xoá */
  showReview(r: Review, ai: ReviewList["ai"], teacher: boolean, videoUrl: string): void {
    const key = `${r.id}|${videoUrl}`;
    if (this.open !== key) {
      this.draw(`<div data-part="head"></div><div class="review">
        <div class="review-video">${videoUrl ? `<video controls playsinline preload="metadata" src="${esc(videoUrl)}"></video>` : `<p class="panel soft">Video đã bị xoá. Số đo và nhận xét vẫn còn.</p>`}<div class="panel" data-part="numbers"></div></div>
        <div class="review-text" data-part="text"></div></div>`);
      this.open = key;
    }
    const seek = videoUrl !== "", canAsk = videoUrl !== "" && ai.ready && r.status !== "asking" && (teacher ? r.consent : ai.allowed && !r.editedBy);
    redraw(find("[data-part=head]", this.page), `
      <p><a href="${this.base}">Về các bài đã nộp</a></p>
      <div class="class-head"><div><h1>${teacher ? esc(r.studentName) : "Bài giải"} <span class="mono">${formatTime(r.measures.total)}</span></h1><p class="soft">Nộp lúc ${when(r.createdAt)}</p></div>
        <div class="row">${r.videoSize === null ? "" : actionButton("remove-video", r.id, "Xoá video")}${actionButton("remove", r.id, "Xoá bài")}</div></div>`);
    redraw(find("[data-part=numbers]", this.page), `<h2>Số đo</h2>${measuresHtml(r.measures, seek)}
      ${r.scramble ? `<p class="soft small">Scramble: <span class="alg" lang="en">${esc(r.scramble)}</span></p>` : ""}${r.note ? `<p class="soft small">Lời nhắn: ${esc(r.note)}</p>` : ""}`);
    redraw(find("[data-part=text]", this.page), `<section class="panel feedback" aria-live="polite">
      <div class="class-head"><h2>Nhận xét</h2>${statusBadge(r)}</div>
      ${r.status === "asking" ? `<p role="status">${esc(ai.name)} đang xem video, thường mất chừng một phút. Bạn có thể rời trang rồi quay lại.</p>` : ""}
      ${r.status === "failed" ? `<p class="verdict bad">${esc(r.problem)}</p>` : ""}
      ${r.feedback ? `${this.author(r)}${feedbackHtml(r.feedback, r.measures.total, seek)}` : r.status === "asking" ? "" : `<p class="empty">${teacher ? "Bài này chưa có nhận xét." : "Thầy cô sẽ xem và viết nhận xét ở đây."}</p>`}
      <div class="row">${teacher ? actionButton("edit", r.id, r.feedback ? "Sửa nhận xét" : "Viết nhận xét", ' class="primary"') : ""}
        ${r.aiFeedback ? actionButton("use-ai", r.id, "Dùng lại bản của AI") : ""}
        ${canAsk ? actionButton("ask", r.id, r.status === "failed" ? "Thử lại" : r.aiName ? "Nhờ AI xem lại" : "Nhờ AI nhận xét") : ""}</div>
      ${this.whyNoAi(r, ai, teacher, seek)}
      ${r.aiFeedback ? `<details data-open="ai"><summary>Bản gốc của AI</summary>${feedbackHtml(r.aiFeedback, r.measures.total, seek)}</details>` : ""}</section>`);
  }
  private author(r: Review): string {
    if (r.editedBy) return `<p class="soft small">${esc(r.editedBy)} ${r.aiName ? `đã sửa lại nhận xét của ${esc(r.aiName)}` : "viết"}${r.editedAt === null ? "" : `, ${when(r.editedAt)}`}.</p>`;
    return `<p class="ai-note small">Do ${esc(r.aiName)} viết, chưa có thầy cô xem lại. AI có thể nhìn nhầm hoặc nói sai; các con số ở phần Số đo mới là số web đo hoặc người nộp đánh dấu.</p>`;
  }
  private whyNoAi(r: Review, ai: ReviewList["ai"], teacher: boolean, hasVideo: boolean): string {
    if (!ai.ready || !hasVideo || r.aiName || r.status === "asking") return "";
    if (teacher) return r.consent ? "" : `<p class="soft small">Học sinh chưa đồng ý gửi video này cho AI.</p>`;
    return ai.allowed ? "" : `<p class="soft small">Bài này không được gửi cho AI: AI chỉ dành cho học sinh đã được thầy cô xác nhận đủ 18 tuổi.</p>`;
  }
}
