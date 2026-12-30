/**
 * Bài giải nộp bằng video và nhận xét cho chúng. Học sinh chỉ đụng được tới bài của mình, thầy cô chỉ đụng được tới bài
 * của học sinh mình. Video chỉ được gửi cho AI khi có đủ ba điều: máy chủ có khoá, thầy cô đã xác nhận em đủ 18 tuổi,
 * và em đồng ý gửi đúng video đó.
 */
import { createWriteStream, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import type { Feedback, Pause, Review, ReviewList, SolveMeasures } from "../../shared/api.ts";
import { MAX_KEPT_VIDEOS, MAX_SOLVE_MS, MAX_VIDEO_BYTES, MIN_SOLVE_MS } from "../../shared/limits.ts";
import { list, object, oneOf, text, whole, type Loose } from "./clean.ts";
import { newId, type Db, type Row, type Sql } from "./db.ts";
import { badRequest, HttpError, notFound } from "./errors.ts";
import { cleanFeedback, isEmpty, ReviewerError, type Reviewer } from "./reviewer.ts";

/** Ai đang gọi: học sinh, hoặc thầy cô quản lý học sinh. */
export interface Viewer { role: "student" | "teacher"; id: string }
export interface VideoFile { path: string; size: number }
export interface ReviewOptions {
  /** Thư mục chứa video. */
  folder: string;
  reviewer: Reviewer;
}

const NO_REVIEW = "Không tìm thấy bài này.", HOUR = 3_600_000, DAY = 24 * HOUR;
/** Mỗi lần nhờ AI đều tốn tiền của người giữ khoá. */
export const AI_PER_STUDENT = 5, AI_PER_DAY = 200;
/** Số video AI xem cùng lúc. */
const AT_ONCE = 2;
/** Bốn byte đầu của mọi file WebM. */
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
const numberOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export function cleanMeasures(raw: unknown): SolveMeasures {
  const v = object(raw, "số đo"), total = whole(v.total, "Thời gian giải", MAX_SOLVE_MS);
  if (total < MIN_SOLVE_MS) throw badRequest("Đoạn video quá ngắn.");
  const optional = (x: unknown, what: string, max: number): number | null => (x === null || x === undefined ? null : whole(x, what, max));
  const [cross, f2l, oll] = [v.cross, v.f2l, v.oll].map((x) => optional(x, "Mốc giai đoạn", total));
  const marks = [cross, f2l, oll, total].filter((x) => x !== null);
  if (marks.some((x, i) => i > 0 && x < marks[i - 1])) throw badRequest("Các mốc giai đoạn không theo thứ tự.");
  const pauses = v.pauses === null || v.pauses === undefined ? null : list(v.pauses, "chỗ dừng", 100).map((p): Pause => {
    const o = object(p, "chỗ dừng"), at = whole(o.at, "Chỗ dừng", total);
    return { at, length: whole(o.length, "Chỗ dừng", total - at) };
  });
  return {
    total, cross, f2l, oll, pauses,
    stagesBy: cross === null && f2l === null && oll === null ? null : oneOf(v.stagesBy, ["web", "student"], "Cách đo giai đoạn"),
    pausesBy: pauses === null ? null : oneOf(v.pausesBy, ["moves", "motion"], "Cách đo chỗ dừng"),
    moves: optional(v.moves, "Số bước", 2000), wasted: optional(v.wasted, "Số bước thừa", 2000), rotations: optional(v.rotations, "Số lần xoay khối", 2000),
  };
}

export class ReviewStore {
  private readonly db: Db;
  private readonly now: () => number;
  private readonly folder: string;
  private readonly reviewer: Reviewer;
  private readonly queue: string[] = [];
  private running = 0;
  /** Xong khi không còn bài nào chờ AI; bài kiểm tra dùng để đợi. */
  private idle: (() => void)[] = [];

  constructor(db: Db, now: () => number, { folder, reviewer }: ReviewOptions) {
    this.db = db;
    this.now = now;
    this.folder = folder;
    this.reviewer = reviewer;
  }
  private path(id: string): string {
    return join(this.folder, `${id}.webm`);
  }
  /** Gọi một lần lúc máy chủ vừa chạy lên: bài đang hỏi dở thì lượt hỏi đó đã mất; file không còn bài nào thì bỏ. */
  async tidy(): Promise<void> {
    mkdirSync(this.folder, { recursive: true });
    await this.db.run("UPDATE reviews SET status = 'failed', problem = $1 WHERE status = 'asking'", "Máy chủ khởi động lại khi AI đang xem. Hãy thử lại.");
    const known = new Set((await this.db.all("SELECT id FROM reviews WHERE video_size IS NOT NULL")).map((r) => r.id));
    for (const file of readdirSync(this.folder)) {
      const id = /^([\w-]+)\.webm((\.[\w-]+)?\.part)?$/.exec(file)?.[1];
      if (!id || (file.endsWith(".webm") && known.has(id))) continue;
      // File còn mới có thể là của một máy chủ khác đang nhận video vào cùng thư mục.
      const path = join(this.folder, file), at = statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Infinity;
      if (Date.now() - at > HOUR) rmSync(path, { force: true });
    }
  }

  // ---------- Đọc ----------
  private async find(who: Viewer, id: string): Promise<Row> {
    const row = await this.db.get(`SELECT r.*, u.adult_confirmed_at FROM reviews r JOIN users u ON u.id = r.student_id
      WHERE r.id = $1 AND ${who.role === "student" ? "r.student_id" : "u.teacher_id"} = $2`, id, who.id);
    if (!row) throw notFound(NO_REVIEW);
    return row;
  }
  async list(who: Viewer): Promise<ReviewList> {
    const student = who.role === "student";
    const rows = await this.db.all(`SELECT r.*, u.name AS student_name, e.name AS editor FROM reviews r JOIN users u ON u.id = r.student_id
      LEFT JOIN users e ON e.id = r.edited_by WHERE ${student ? "r.student_id" : "u.teacher_id"} = $1 AND r.status <> 'upload' ORDER BY r.created_at DESC, r.seq DESC`, who.id);
    const { name, fake } = this.reviewer;
    return {
      ai: { name, fake, ready: this.reviewer.ready(), allowed: !student || await this.allowed(who.id), left: student ? await this.left(this.db, who.id) : null },
      reviews: rows.map((r): Review => {
        const ai = r.ai as Feedback | null, edited = r.edited as Feedback | null;
        return {
          id: String(r.id), studentId: String(r.student_id), studentName: String(r.student_name), createdAt: Number(r.created_at),
          scramble: String(r.scramble), note: String(r.note), measures: r.measures as SolveMeasures, consent: r.consent === true,
          videoSize: numberOrNull(r.video_size), status: r.status as Review["status"], problem: String(r.problem),
          feedback: edited ?? ai, aiName: ai ? String(r.ai_name) : "", editedBy: edited ? String(r.editor ?? "Thầy cô") : "", editedAt: edited ? numberOrNull(r.edited_at) : null,
          ...(!student && edited && ai && { aiFeedback: ai }),
        };
      }),
    };
  }
  async video(who: Viewer, id: string): Promise<VideoFile> {
    const size = numberOrNull((await this.find(who, id)).video_size);
    if (size === null) throw notFound("Video của bài này đã bị xoá.");
    return { path: this.path(id), size };
  }

  // ---------- Học sinh nộp ----------
  async add(studentId: string, raw: unknown): Promise<{ id: string }> {
    const v = object(raw, "bài nộp"), measures = cleanMeasures(v.measures);
    const scramble = text(v.scramble ?? "", "scramble", 300).trim(), note = text(v.note ?? "", "lời nhắn", 500).trim();
    const id = newId();
    await this.db.write(async (sql) => {
      // Khoá dòng của học sinh: gửi dồn nhiều bài một lúc thì đếm lần lượt, không vượt được giới hạn.
      await sql.run("SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE", studentId);
      // Những lần gửi dở từ trước thì bỏ.
      await sql.run("DELETE FROM reviews WHERE student_id = $1 AND status = 'upload' AND created_at < $2", studentId, this.now() - HOUR);
      const kept = Number((await sql.get("SELECT count(*) AS n FROM reviews WHERE student_id = $1 AND (video_size IS NOT NULL OR status = 'upload')", studentId))?.n);
      if (kept >= MAX_KEPT_VIDEOS) throw new HttpError(409, "too_many_videos", `Mỗi người giữ được nhiều nhất ${MAX_KEPT_VIDEOS} video. Hãy xoá bớt video cũ rồi nộp lại.`);
      await sql.run("INSERT INTO reviews (id, student_id, created_at, scramble, note, measures, consent, status) VALUES ($1, $2, $3, $4, $5, $6, $7, 'upload')",
        id, studentId, this.now(), scramble, note, JSON.stringify(measures), v.consent === true);
    });
    return { id };
  }
  /** Nhận video của bài vừa tạo. Ghi ra file tạm trước, nên gửi dở thì gửi lại được. */
  async receive(studentId: string, id: string, body: AsyncIterable<Buffer>): Promise<void> {
    const me: Viewer = { role: "student", id: studentId }, sent = (): HttpError => new HttpError(409, "already_sent", "Bài này đã có video rồi.");
    if ((await this.find(me, id)).status !== "upload") throw sent();
    const part = `${this.path(id)}.${newId()}.part`, out = createWriteStream(part);
    let size = 0, head = Buffer.alloc(0);
    try {
      await new Promise<void>((done, fail) => { out.once("open", () => done()); out.once("error", fail); });
      for await (const chunk of body) {
        size += chunk.length;
        if (size > MAX_VIDEO_BYTES) throw new HttpError(413, "too_large", `Video quá lớn, tối đa ${MAX_VIDEO_BYTES / 1024 / 1024} MB.`);
        if (head.length < WEBM.length) {
          head = Buffer.concat([head, chunk.subarray(0, WEBM.length)]);
          if (!head.subarray(0, WEBM.length).equals(WEBM.subarray(0, Math.min(head.length, WEBM.length)))) throw badRequest("File gửi lên không phải video WebM.");
        }
        await new Promise<void>((done, fail) => out.write(chunk, (e) => (e ? fail(e) : done())));
      }
      if (head.length < WEBM.length) throw badRequest("Video gửi lên bị trống.");
      await new Promise<void>((done, fail) => out.close((e) => (e ? fail(e) : done())));
      await this.db.write(async (sql) => {
        // Trong lúc nhận, tab khác có thể đã gửi xong hoặc xoá bài này. Giành được bài rồi mới đặt file vào chỗ.
        if (!await sql.run("UPDATE reviews SET video_size = $1, status = 'manual' WHERE id = $2 AND status = 'upload'", size, id))
          throw await sql.get("SELECT 1 FROM reviews WHERE id = $1", id) ? sent() : notFound(NO_REVIEW);
        await rename(part, this.path(id));
      });
    } catch (e) {
      out.destroy();
      await new Promise<void>((done) => { if (out.closed) done(); else out.once("close", () => done()); });
      rmSync(part, { force: true });
      throw e;
    }
    const row = await this.find(me, id);
    if (row.consent !== true || row.adult_confirmed_at === null || !this.reviewer.ready()) return; // thầy cô nhận xét
    try { await this.ask(row); }
    catch (e) {
      if (!(e instanceof HttpError)) throw e;
      await this.fail(id, e.message);
    }
  }

  // ---------- Xoá ----------
  /** Chỉ xoá video; số đo và nhận xét còn lại. */
  async removeVideo(who: Viewer, id: string): Promise<void> {
    await this.find(who, id);
    await this.db.run("UPDATE reviews SET video_size = NULL WHERE id = $1", id);
    rmSync(this.path(id), { force: true });
  }
  async remove(who: Viewer, id: string): Promise<void> {
    await this.find(who, id);
    await this.db.run("DELETE FROM reviews WHERE id = $1", id);
    rmSync(this.path(id), { force: true });
  }

  // ---------- Thầy cô sửa ----------
  /** `feedback` là null thì bỏ bản sửa, quay về bản của AI. */
  async edit(teacherId: string, id: string, raw: unknown, by: string): Promise<void> {
    await this.find({ role: "teacher", id: teacherId }, id);
    const { feedback } = object(raw, "nội dung") as Loose;
    const edited = feedback === null ? null : cleanFeedback(feedback);
    if (edited && isEmpty(edited)) throw badRequest("Hãy viết ít nhất một mục.");
    await this.db.run("UPDATE reviews SET edited = $1, edited_by = $2, edited_at = $3 WHERE id = $4",
      edited && JSON.stringify(edited), edited && by, edited && this.now(), id);
  }

  // ---------- Nhờ AI ----------
  private async allowed(studentId: string): Promise<boolean> {
    return (await this.db.get("SELECT adult_confirmed_at AS at FROM users WHERE id = $1", studentId))?.at != null;
  }
  private async left(sql: Sql, studentId: string): Promise<number> {
    const used = Number((await sql.get("SELECT count(*) AS n FROM ai_requests WHERE student_id = $1 AND asked_at > $2", studentId, this.now() - DAY))?.n);
    return Math.max(0, AI_PER_STUDENT - used);
  }
  /** Nhờ lại, hoặc nhờ lần đầu cho bài đã nộp mà chưa nhờ. Chỉ chính học sinh mới đồng ý gửi video của mình được. */
  async askAgain(who: Viewer, id: string, raw: unknown): Promise<void> {
    const row = await this.find(who, id);
    if (row.consent !== true) {
      if (who.role !== "student" || object(raw, "nội dung").consent !== true)
        throw new HttpError(403, "no_consent", "Học sinh chưa đồng ý gửi video này cho AI.");
      await this.db.run("UPDATE reviews SET consent = true WHERE id = $1", id);
    }
    await this.ask(row);
  }
  /** Ghi nhận rồi xếp hàng; kết quả tới sau. */
  private async ask(row: Row): Promise<void> {
    const id = String(row.id), studentId = String(row.student_id), asking = (): HttpError => new HttpError(409, "already_asking", "AI đang xem bài này rồi.");
    if (row.status === "asking") throw asking();
    if (row.video_size === null) throw new HttpError(409, "no_video", "Video của bài này đã bị xoá nên AI không xem được nữa.");
    if (!this.reviewer.ready()) throw new HttpError(409, "no_key", "Máy chủ chưa có khoá AI. Người quản lý máy chủ cần chạy npm run ai:key.");
    if (!await this.allowed(studentId)) throw new HttpError(403, "not_adult", "Chỉ gửi được video cho AI khi thầy cô đã xác nhận học sinh đủ 18 tuổi.");
    await this.db.write(async (sql) => {
      // Mỗi lúc một người đếm, để nhờ dồn cùng lúc cũng không vượt được giới hạn.
      await sql.run("LOCK TABLE ai_requests IN SHARE ROW EXCLUSIVE MODE");
      if (await this.left(sql, studentId) === 0) throw new HttpError(429, "ai_limit", `Mỗi người được nhờ AI ${AI_PER_STUDENT} lần trong 24 giờ. Hãy thử lại sau.`);
      const total = Number((await sql.get("SELECT count(*) AS n FROM ai_requests WHERE asked_at > $1", this.now() - DAY))?.n);
      if (total >= AI_PER_DAY) throw new HttpError(429, "ai_limit", "Hôm nay máy chủ đã nhờ AI hết số lần cho phép. Hãy thử lại vào ngày mai.");
      if (!await sql.run("UPDATE reviews SET status = 'asking', problem = '' WHERE id = $1 AND status <> 'asking'", id)) throw asking();
      await sql.run("DELETE FROM ai_requests WHERE asked_at <= $1", this.now() - DAY);
      await sql.run("INSERT INTO ai_requests (student_id, asked_at) VALUES ($1, $2)", studentId, this.now());
    });
    this.queue.push(id);
    this.next();
  }
  private async fail(id: string, problem: string): Promise<void> {
    await this.db.run("UPDATE reviews SET status = 'failed', problem = $1 WHERE id = $2", problem, id);
  }
  private next(): void {
    while (this.running < AT_ONCE && this.queue.length) {
      this.running++;
      void this.work(this.queue.shift()!).finally(() => { this.running--; this.next(); });
    }
    if (!this.running && !this.queue.length) for (const done of this.idle.splice(0)) done();
  }
  /** Không bao giờ ném lỗi: không ai đứng chờ để bắt. */
  private async work(id: string): Promise<void> {
    try {
      const row = await this.db.get("SELECT * FROM reviews WHERE id = $1 AND status = 'asking'", id);
      if (!row) return; // đã bị xoá trong lúc chờ
      const video = row.video_size === null ? null : await readFile(this.path(id)).catch(() => null);
      // Trong lúc chờ, thầy cô có thể đã rút lại xác nhận. Hỏi ngay trước khi gửi.
      if (!await this.allowed(String(row.student_id))) return await this.fail(id, "Thầy cô đã tắt AI cho tài khoản này.");
      if (!video) return await this.fail(id, "Video của bài này đã bị xoá nên AI không xem được nữa.");
      const verdict = await this.reviewer.review({ video, measures: row.measures as SolveMeasures, scramble: String(row.scramble), note: String(row.note) });
      if (this.db.closed) return;
      if ("unusable" in verdict) return await this.fail(id, `AI không nhận xét được: ${verdict.unusable}`);
      await this.db.run("UPDATE reviews SET status = 'done', problem = '', ai = $1, ai_name = $2 WHERE id = $3", JSON.stringify(verdict.feedback), this.reviewer.name, id);
    } catch (e) {
      if (!(e instanceof ReviewerError)) console.error("Lỗi khi nhờ AI:", e);
      if (this.db.closed) return;
      await this.fail(id, e instanceof ReviewerError ? e.message : "Máy chủ gặp lỗi khi nhờ AI. Hãy thử lại sau.")
        .catch((again: unknown) => console.error("Không ghi được lỗi của AI:", again));
    }
  }
  /** Chờ tới khi AI xem hết các bài đang xếp hàng. */
  settled(): Promise<void> {
    return this.running || this.queue.length ? new Promise((done) => this.idle.push(done)) : Promise.resolve();
  }
}
