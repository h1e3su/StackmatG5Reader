/**
 * Gọi Google Gemini qua Interactions API (https://aistudio.google.com/docs/interactions). Khoá chỉ đi trong một header
 * của yêu cầu gửi tới Google: không ghi ra màn hình, không nằm trong câu báo lỗi, không gửi về trình duyệt.
 */
import { VIDEO_TYPE } from "../src/models/video/limits.ts";
import { ANSWER_SCHEMA, describe, INSTRUCTIONS, readVerdict, ReviewerError, type Reviewer, type ReviewJob, type Verdict } from "./reviewer.ts";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1/interactions";
export const DEFAULT_MODEL = "gemini-helium";
/** Mỗi hình ở mức "high" tốn 280 token, nên lấy tối đa chừng này hình: khoảng 67.000 token cho một video. */
const MAX_FRAMES = 240, MAX_FPS = 8;
const TIMEOUT_MS = 180_000, TRIES = 3;

interface Answer {
  status?: string;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
  error?: { code?: string; message?: string };
}
export interface GeminiOptions {
  key: () => string | null;
  model?: string;
  send?: typeof fetch;
  /** Chờ trước khi thử lại (ms). */
  wait?: (ms: number) => Promise<unknown>;
}

const BUSY = "AI đang quá tải hoặc tạm hỏng. Hãy thử lại sau ít phút.";
const SETUP = "Người quản lý máy chủ cần xem lại khoá: chạy npm run ai:key.";
const BLOCKED = "AI từ chối xem video này vì bộ lọc an toàn của Google. Thầy cô vẫn nhận xét được.";
/** Mã lỗi của Gemini thành câu tiếng Việt. Không đưa nguyên văn lỗi ra vì có thể lộ thông tin của dự án. */
const MESSAGES: Readonly<Record<string, string>> = {
  authentication: `Google không nhận khoá Gemini. ${SETUP}`,
  permission_denied: `Khoá Gemini không có quyền dùng mẫu AI này. ${SETUP}`,
  payment_required: "Tài khoản Google của máy chủ đã hết tiền hoặc chưa bật thanh toán. Người quản lý máy chủ cần xem lại.",
  failed_precondition: "Dự án Google của khoá chưa bật thanh toán, hoặc nơi đặt máy chủ không dùng được Gemini. Người quản lý máy chủ cần xem lại.",
  model_not_found: "Mẫu AI đang chọn không còn nữa. Người quản lý máy chủ cần đổi biến GEMINI_MODEL.",
  rate_limit_exceeded: "Đang có quá nhiều video chờ AI. Hãy thử lại sau ít phút.",
  too_many_requests: "Đang có quá nhiều video chờ AI. Hãy thử lại sau ít phút.",
  quota_exceeded: "Đã dùng hết lượt AI của máy chủ. Hãy thử lại vào ngày mai.",
  ...Object.fromEntries(["safety", "prohibited_content", "spii", "recitation", "blocklist", "content_blocked"].map((code) => [code, BLOCKED])),
};
const byStatus = (status: number): string =>
  status === 401 ? MESSAGES.authentication : status === 402 ? MESSAGES.payment_required : status === 403 ? MESSAGES.permission_denied
    : status === 404 ? MESSAGES.model_not_found : status === 429 ? MESSAGES.rate_limit_exceeded
      : status >= 500 || status === 408 ? BUSY : "AI không nhận video này. Hãy thử nộp lại video khác, hoặc chờ thầy cô nhận xét.";

export class Gemini implements Reviewer {
  readonly name: string;
  readonly fake = false;
  private readonly key: () => string | null;
  private readonly model: string;
  private readonly send: typeof fetch;
  private readonly wait: (ms: number) => Promise<unknown>;
  constructor({ key, model = DEFAULT_MODEL, send = fetch, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }: GeminiOptions) {
    this.name = `Google Gemini (${model})`;
    this.key = key;
    this.model = model;
    this.send = send;
    this.wait = wait;
  }
  ready(): boolean {
    return this.key() !== null;
  }

  async review(job: ReviewJob): Promise<Verdict> {
    const length = job.measures.total / 1000, fps = Math.max(1, Math.min(MAX_FPS, Math.floor((10 * MAX_FRAMES) / length) / 10));
    const answer = await this.ask({
      system_instruction: INSTRUCTIONS,
      input: [
        { type: "video", data: job.video.toString("base64"), mime_type: VIDEO_TYPE, resolution: "high", processing: { type: "static", fps, content_layers: ["frames"] } },
        { type: "text", text: describe(job) },
      ],
      response_format: { type: "text", mime_type: "application/json", schema: ANSWER_SCHEMA },
      generation_config: { thinking_level: "medium" },
    });
    let raw: unknown;
    try { raw = JSON.parse(answer); }
    catch { throw new ReviewerError("AI trả lời sai dạng. Hãy thử lại."); }
    return readVerdict(raw, job.measures);
  }
  /** Thử khoá bằng một câu hỏi ngắn, không gửi video hay dữ liệu của ai. */
  async check(): Promise<void> {
    await this.ask({ input: "Trả lời đúng một từ: được", generation_config: { thinking_level: "low" } });
  }

  private async ask(body: Record<string, unknown>): Promise<string> {
    const key = this.key();
    if (!key) throw new ReviewerError("Máy chủ chưa có khoá AI.");
    // store: false để Google không lưu lượt hỏi này vào lịch sử của dự án.
    const payload = JSON.stringify({ model: this.model, store: false, ...body });
    for (let attempt = 1; ; attempt++) {
      let res: Response | null = null, answer: Answer = {};
      try {
        res = await this.send(ENDPOINT, {
          method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: payload, signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        answer = (await res.json() ?? {}) as Answer;
      } catch (e) {
        // Quá giờ thì không tự gửi lại: Google có thể vẫn đang làm và tính tiền cho lần trước.
        if ((e as Error).name === "TimeoutError") throw new ReviewerError("AI xem quá lâu mà chưa xong. Hãy thử lại sau.");
        // Mất mạng, hoặc câu trả lời không phải JSON: xử lý như máy chủ của Google hỏng.
      }
      if (res?.ok) return this.read(answer);
      const code = answer.error?.code ?? "", status = res?.status ?? 0;
      console.error(`Gemini báo lỗi: ${status || "không nối được"} ${/^\w{1,40}$/.test(code) ? code : ""}`);
      const again = status === 0 || status === 408 || status >= 500 || (status === 429 && code !== "quota_exceeded");
      if (!again || attempt === TRIES) throw new ReviewerError(MESSAGES[code] ?? (status ? byStatus(status) : "Máy chủ không nối được tới Google. Hãy thử lại sau."));
      await this.wait(2000 * 4 ** (attempt - 1));
    }
  }
  private read(answer: Answer): string {
    const code = answer.error?.code ?? "";
    if (code) throw new ReviewerError(MESSAGES[code] ?? BUSY);
    if (answer.status !== "completed") throw new ReviewerError(answer.status === "incomplete" ? "AI trả lời chưa xong thì dừng. Hãy thử lại." : BUSY);
    const text = (answer.steps ?? []).filter((s) => s.type === "model_output").flatMap((s) => s.content ?? [])
      .map((c) => (c.type === "text" ? c.text ?? "" : "")).join("");
    if (!text) throw new ReviewerError("AI không trả lời gì. Hãy thử lại.");
    return text;
  }
}
