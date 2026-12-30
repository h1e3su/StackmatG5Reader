import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApi, type ApiHandler } from "../src/app.ts";
import { Auth } from "../src/auth.ts";
import { ClassroomStore } from "../src/classroom.ts";
import type { Db } from "../src/db.ts";
import { fakeReviewer } from "../src/fakeReviewer.ts";
import { ReviewerError, type Reviewer, type ReviewJob } from "../src/reviewer.ts";
import { AI_PER_STUDENT, cleanMeasures } from "../src/reviews.ts";
import { UserData } from "../src/userData.ts";
import { readRange } from "../src/videoFile.ts";
import { freshDb } from "./freshDb.ts";
import type { Classroom, Feedback, NewReview, Review, ReviewList, SolveMeasures } from "../../shared/api.ts";
import { MAX_KEPT_VIDEOS, MAX_VIDEO_BYTES } from "../../shared/limits.ts";

const FAST = 10, PASSWORD = "mat khau thu nghiem"; // scrypt nhẹ cho bài kiểm tra
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(Array.from({ length: 2000 }, (_, i) => i % 251))]);
const MEASURES: SolveMeasures = {
  total: 30_000, cross: 4000, f2l: 18_000, oll: 23_000, stagesBy: "student", pauses: [{ at: 9000, length: 1200 }], pausesBy: "motion", moves: null, wasted: null, rotations: null,
};
const FEEDBACK: Feedback = { summary: "Tốt.", stages: { cross: "", f2l: "Nhìn trước cặp sau.", oll: "", pll: "" }, pauses: "", moves: "", good: ["Đều tay"], improve: [], practice: [] };

let db: Db, server: Server, base: string, folder: string, clock: number, api: ApiHandler;
/** AI giả của từng bài: ghi lại đã nhận gì, và trả lời theo ý bài kiểm tra. */
let jobs: ReviewJob[], reply: Reviewer["review"], hasKey: boolean;
let hoa: Browser, nam: Browser, an: Browser, binh: Browser;
const ids: Record<string, string> = {};

class Browser {
  cookie = "";
  async raw(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
    const res = await fetch(`${base}/api/${path}`, { method, headers: { cookie: this.cookie, ...headers }, ...(body !== undefined && { body }) });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    return res;
  }
  async call<T = { error?: string; message?: string }>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const res = await this.raw(method, path, body === undefined ? undefined : JSON.stringify(body), body === undefined ? {} : { "content-type": "application/json" });
    return { status: res.status, body: await res.json() as T };
  }
  upload(id: string, video: Uint8Array | string = WEBM, type = "video/webm"): Promise<Response> {
    return this.raw("PUT", `reviews/${id}/video`, video as BodyInit, { "content-type": type });
  }
  async list(query = ""): Promise<ReviewList> { return (await this.call<ReviewList>("GET", `reviews${query}`)).body; }
  async start(part: Partial<NewReview> = {}): Promise<string> {
    const { status, body } = await this.call<{ id: string }>("POST", "reviews", { measures: MEASURES, scramble: "R U R'", note: "Xem giúp F2L", consent: true, ...part });
    expect(status).toBe(200);
    return body.id;
  }
  /** Nộp trọn một bài rồi chờ AI xong. */
  async submit(part: Partial<NewReview> = {}): Promise<Review> {
    const id = await this.start(part);
    expect((await this.upload(id)).status).toBe(200);
    await api.settled();
    return (await this.list()).reviews.find((r) => r.id === id)!;
  }
}
async function signedIn(username: string): Promise<Browser> {
  const b = new Browser();
  expect((await b.call("POST", "login", { username, password: PASSWORD })).status).toBe(200);
  return b;
}
const reviewer: Reviewer = {
  name: "AI thử", fake: true, ready: () => hasKey,
  review: (job) => { jobs.push(job); return reply(job); },
};
async function open(): Promise<void> {
  api = await createApi({ db, now: () => clock, hashCost: FAST, reviews: { folder, reviewer } });
}
const files = (): string[] => readdirSync(folder);

beforeEach(async () => {
  clock = Date.UTC(2026, 11, 30);
  jobs = [];
  hasKey = true;
  reply = async () => ({ feedback: FEEDBACK });
  folder = mkdtempSync(join(tmpdir(), "cube-video-"));
  db = await freshDb();
  await open();
  server = createServer((req, res) => { if (!api(req, res)) res.writeHead(404).end(); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const auth = new Auth(db, { hashCost: FAST, now: () => clock }), classroom = new ClassroomStore(db, auth, new UserData(db), () => clock);
  for (const [name, teacher] of [["hoa", ""], ["nam", ""], ["an", "hoa"], ["binh", "nam"]]) {
    if (!teacher) ids[name] = (await auth.addTeacher(`Thầy cô ${name}`, name, PASSWORD)).id;
    else {
      ids[name] = (await classroom.addStudent(ids[teacher], { name: `Em ${name}`, username: `em.${name}` })).userId;
      await auth.setPassword(`em.${name}`, PASSWORD);
    }
  }
  [hoa, nam, an, binh] = await Promise.all(["hoa", "nam", "em.an", "em.binh"].map(signedIn));
  await hoa.call("PUT", `students/${ids.an}/ai`);
});
afterEach(async () => {
  await api.settled();
  await new Promise((done) => { server.close(done); server.closeAllConnections(); });
  await db.close();
  rmSync(folder, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("nộp video", () => {
  test("nộp xong thì AI xem đúng video và số đo, học sinh thấy nhận xét ngay", async () => {
    const r = await an.submit();
    expect(r).toMatchObject({ status: "done", feedback: FEEDBACK, aiName: "AI thử", editedBy: "", videoSize: WEBM.length, measures: MEASURES, note: "Xem giúp F2L", problem: "" });
    expect(jobs).toEqual([{ video: WEBM, measures: MEASURES, scramble: "R U R'", note: "Xem giúp F2L" }]);
    expect(JSON.stringify(jobs[0].measures)).not.toContain("Em an");
    expect(files()).toEqual([`${r.id}.webm`]);
  });
  test("bài chưa gửi xong video thì chưa hiện, gửi dở thì gửi lại được", async () => {
    const id = await an.start();
    expect((await an.list()).reviews).toEqual([]);
    expect((await an.upload(id, "không phải video")).status).toBe(400);
    expect(files()).toEqual([]);
    expect((await an.upload(id)).status).toBe(200);
    expect((await an.upload(id)).status).toBe(409);
    expect((await an.list()).reviews).toHaveLength(1);
  });
  test("từ chối file quá lớn, sai loại, trống, và không để lại gì trên đĩa", async () => {
    const id = await an.start(), big = Buffer.alloc(MAX_VIDEO_BYTES + 1);
    WEBM.copy(big);
    expect((await an.upload(id, WEBM, "video/mp4")).status).toBe(415);
    expect((await an.upload(id, new Uint8Array(0))).status).toBe(400);
    expect((await an.upload(id, WEBM.subarray(0, 3))).status).toBe(400);
    const res = await an.upload(id, big);
    expect(res.status).toBe(413);
    expect((await res.json() as { message: string }).message).toContain("14 MB");
    expect(files()).toEqual([]);
    expect(jobs).toEqual([]);
  });
  test("số đo vô lý bị từ chối", async () => {
    for (const bad of [{ total: 100 }, { total: 10 ** 9 }, { cross: 20_000 }, { oll: 31_000 }, { pauses: [{ at: 29_000, length: 5000 }] }, { moves: -1 }, { stagesBy: "ai" }])
      expect((await an.call("POST", "reviews", { measures: { ...MEASURES, ...bad }, consent: true })).status, JSON.stringify(bad)).toBe(400);
    expect(cleanMeasures({ total: 5000 })).toEqual({ total: 5000, cross: null, f2l: null, oll: null, stagesBy: null, pauses: null, pausesBy: null, moves: null, wasted: null, rotations: null });
  });
  test("giữ được có hạn số video; xoá bớt thì nộp tiếp được", async () => {
    await db.run(`INSERT INTO reviews (id, student_id, created_at, scramble, note, measures, consent, video_size, status)
      SELECT 'r' || i, $1, $2, '', '', $3, false, 10, 'manual' FROM generate_series(0, $4::int - 1) AS i`, ids.an, clock, JSON.stringify(MEASURES), MAX_KEPT_VIDEOS);
    expect((await an.call("POST", "reviews", { measures: MEASURES })).status).toBe(409);
    for (const id of ["r0", "r1"]) expect((await an.call("DELETE", `reviews/${id}/video`)).status).toBe(200);
    const all = await Promise.all(Array.from({ length: 6 }, () => an.call("POST", "reviews", { measures: MEASURES })));
    expect(all.filter((r) => r.status === 200)).toHaveLength(2); // gửi dồn cũng không vượt được
  });
  test("hai tab gửi video của cùng một bài thì chỉ một bên được nhận, file không bị hỏng", async () => {
    const id = await an.start({ consent: false });
    const all = await Promise.all(Array.from({ length: 4 }, () => an.upload(id)));
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    expect(files()).toEqual([`${id}.webm`]);
    expect(Buffer.from(await (await an.raw("GET", `reviews/${id}/video`)).arrayBuffer())).toEqual(WEBM);
  });
});

describe("ai xem được gì", () => {
  test("học sinh chỉ thấy bài của mình, thầy cô chỉ thấy bài của học sinh mình", async () => {
    const { id } = await an.submit();
    expect((await hoa.list()).reviews.map((r) => [r.id, r.studentName])).toEqual([[id, "Em an"]]);
    expect((await nam.list()).reviews).toEqual([]);
    expect((await binh.list()).reviews).toEqual([]);
    for (const other of [nam, binh]) {
      expect((await other.raw("GET", `reviews/${id}/video`)).status).toBe(404);
      expect((await other.call("DELETE", `reviews/${id}`)).status).toBe(404);
      expect((await other.call("DELETE", `reviews/${id}/video`)).status).toBe(404);
      expect((await other.call("POST", `reviews/${id}/ask`, { consent: true })).status).toBe(404);
    }
    expect((await nam.call("PATCH", `reviews/${id}`, { feedback: FEEDBACK })).status).toBe(404);
    expect((await an.call("PATCH", `reviews/${id}`, { feedback: FEEDBACK })).status).toBe(403);
    expect((await hoa.call("POST", "reviews", { measures: MEASURES })).status).toBe(403);
    expect((await nam.call("GET", `reviews?teacher=${ids.hoa}`)).status).toBe(403);
    const stranger = new Browser();
    for (const path of ["reviews", `reviews/${id}/video`]) expect((await stranger.raw("GET", path)).status).toBe(401);
    expect(files()).toEqual([`${id}.webm`]);
  });
  test("quản trị xem được bài ở lớp của thầy cô khác", async () => {
    const { id } = await an.submit();
    await new Auth(db, { hashCost: FAST }).setAdmin("nam", true);
    expect((await nam.list(`?teacher=${ids.hoa}`)).reviews.map((r) => r.id)).toEqual([id]);
    expect((await nam.raw("GET", `reviews/${id}/video?teacher=${ids.hoa}`)).status).toBe(200);
  });
  test("video tải được từng đoạn để tua", async () => {
    const { id } = await an.submit();
    const whole = await hoa.raw("GET", `reviews/${id}/video`);
    expect([whole.status, whole.headers.get("content-type"), whole.headers.get("cache-control")]).toEqual([200, "video/webm", "private, no-store"]);
    expect(Buffer.from(await whole.arrayBuffer())).toEqual(WEBM);
    const part = await hoa.raw("GET", `reviews/${id}/video`, undefined, { range: "bytes=10-19" });
    expect([part.status, part.headers.get("content-range")]).toEqual([206, `bytes 10-19/${WEBM.length}`]);
    expect(Buffer.from(await part.arrayBuffer())).toEqual(WEBM.subarray(10, 20));
    expect((await hoa.raw("GET", `reviews/${id}/video`, undefined, { range: "bytes=9999999-" })).status).toBe(416);
    expect([readRange(undefined, 100), readRange("bytes=-10", 100), readRange("bytes=90-500", 100), readRange("bytes=5-2", 100), readRange("lines=1-2", 100)])
      .toEqual([undefined, { start: 90, end: 99 }, { start: 90, end: 99 }, null, undefined]);
  });
  test("lệnh gửi video từ trang web khác bị từ chối", async () => {
    const id = await an.start();
    expect((await an.raw("PUT", `reviews/${id}/video`, WEBM, { "content-type": "video/webm", origin: "https://khac.example" })).status).toBe(403);
  });
});

describe("chỉ gửi cho AI khi được phép", () => {
  test("thầy cô chưa xác nhận đủ 18 tuổi thì video không rời máy chủ", async () => {
    expect((await hoa.call<Classroom>("GET", "classroom")).body.students.map((s) => s.aiAllowed)).toEqual([true]);
    expect((await nam.call<Classroom>("GET", "classroom")).body.students.map((s) => s.aiAllowed)).toEqual([false]);
    const r = await binh.submit();
    expect(r).toMatchObject({ status: "manual", feedback: null });
    expect((await binh.list()).ai).toMatchObject({ ready: true, allowed: false });
    expect((await binh.call("POST", `reviews/${r.id}/ask`, { consent: true })).body.error).toBe("not_adult");
    expect((await nam.call("POST", `reviews/${r.id}/ask`, {})).body.error).toBe("not_adult");
    expect((await hoa.call("PUT", `students/${ids.binh}/ai`)).status).toBe(404);
    expect((await binh.call("PUT", `students/${ids.binh}/ai`)).status).toBe(403);
    expect(jobs).toEqual([]);
    await nam.call("PUT", `students/${ids.binh}/ai`);
    expect((await binh.call("POST", `reviews/${r.id}/ask`, {})).status).toBe(200);
    await api.settled();
    expect(jobs).toHaveLength(1);
  });
  test("học sinh không đồng ý thì thầy cô cũng không gửi thay được", async () => {
    const r = await an.submit({ consent: false });
    expect(r).toMatchObject({ status: "manual", consent: false });
    expect((await hoa.call("POST", `reviews/${r.id}/ask`, { consent: true })).body.error).toBe("no_consent");
    expect((await an.call("POST", `reviews/${r.id}/ask`, {})).body.error).toBe("no_consent");
    expect(jobs).toEqual([]);
    expect((await an.call("POST", `reviews/${r.id}/ask`, { consent: true })).status).toBe(200);
    await api.settled();
    expect(jobs).toHaveLength(1);
  });
  test("rút lại xác nhận thì bài đang chờ cũng không được gửi", async () => {
    let release = (): void => {};
    reply = () => new Promise((done) => { release = () => done({ feedback: FEEDBACK }); });
    const waiting: string[] = [];
    for (let i = 0; i < 3; i++) { const id = await an.start(); await an.upload(id); waiting.push(id); }
    await vi.waitFor(() => expect(jobs).toHaveLength(2)); // chỉ xem hai video cùng lúc
    await hoa.call("DELETE", `students/${ids.an}/ai`);
    reply = async () => ({ feedback: FEEDBACK });
    release();
    await vi.waitFor(async () => expect((await an.list()).reviews.find((r) => r.id === waiting[2])).toMatchObject({ status: "failed", problem: "Thầy cô đã tắt AI cho tài khoản này." }));
    expect(jobs).toHaveLength(2);
    // Lượt còn treo: khởi động lại máy chủ thì báo thử lại, không treo mãi.
    await open();
    expect((await an.list()).reviews.filter((r) => r.status === "asking")).toEqual([]);
  });
  test("chưa có khoá thì bài vẫn nộp được, thầy cô tự nhận xét", async () => {
    hasKey = false;
    const r = await an.submit();
    expect(r.status).toBe("manual");
    expect((await an.list()).ai.ready).toBe(false);
    expect((await an.call("POST", `reviews/${r.id}/ask`, {})).body.message).toContain("chưa có khoá");
    expect((await hoa.call("PATCH", `reviews/${r.id}`, { feedback: FEEDBACK })).status).toBe(200);
    expect((await an.list()).reviews[0]).toMatchObject({ feedback: FEEDBACK, aiName: "", editedBy: "Thầy cô hoa" });
  });
  test("mỗi em có hạn số lần trong một ngày; xoá bài không được trả lại lượt", async () => {
    for (let i = 0; i < AI_PER_STUDENT; i++) await an.call("DELETE", `reviews/${(await an.submit()).id}`);
    expect((await an.list()).ai.left).toBe(0);
    const r = await an.submit();
    expect(r).toMatchObject({ status: "failed", videoSize: WEBM.length });
    expect(r.problem).toContain("24 giờ");
    expect((await an.call("POST", `reviews/${r.id}/ask`, {})).status).toBe(429);
    clock += 25 * 3_600_000;
    an = await signedIn("em.an");
    expect((await an.call("POST", `reviews/${r.id}/ask`, {})).status).toBe(200);
    await api.settled();
    expect(jobs).toHaveLength(AI_PER_STUDENT + 1);
  });
});

describe("nhờ dồn cùng lúc", () => {
  test("không vượt được số lần cho phép, và một bài chỉ được gửi một lần", async () => {
    const made: string[] = [];
    for (let i = 0; i < AI_PER_STUDENT + 3; i++) made.push((await an.submit({ consent: false })).id);
    const same = await Promise.all(Array.from({ length: 4 }, () => an.call("POST", `reviews/${made[0]}/ask`, { consent: true })));
    await api.settled();
    expect(same.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    const used = jobs.length;
    const rest = await Promise.all(made.slice(1).map((id) => an.call("POST", `reviews/${id}/ask`, { consent: true })));
    await api.settled();
    expect(rest.filter((r) => r.status === 200)).toHaveLength(AI_PER_STUDENT - used);
    expect(jobs).toHaveLength(AI_PER_STUDENT);
    expect((await an.list()).ai.left).toBe(0);
  });
});

describe("AI hỏng", () => {
  test("lỗi của AI thành câu dễ hiểu và thử lại được; lỗi lạ thì không lộ chi tiết", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    reply = async () => { throw new ReviewerError("AI đang quá tải."); };
    const { id, ...first } = await an.submit();
    expect(first).toMatchObject({ status: "failed", problem: "AI đang quá tải.", feedback: null });
    reply = async () => { throw new Error("khoá bí mật ABC"); };
    await hoa.call("POST", `reviews/${id}/ask`, {});
    await api.settled();
    expect((await an.list()).reviews[0].problem).toBe("Máy chủ gặp lỗi khi nhờ AI. Hãy thử lại sau.");
    reply = async () => ({ unusable: "video chỉ quay mặt bàn" });
    await an.call("POST", `reviews/${id}/ask`, {});
    await api.settled();
    expect((await an.list()).reviews[0].problem).toContain("video chỉ quay mặt bàn");
    reply = async () => ({ feedback: FEEDBACK });
    await an.call("POST", `reviews/${id}/ask`, {});
    await api.settled();
    expect((await an.list()).reviews[0]).toMatchObject({ status: "done", problem: "", feedback: FEEDBACK });
  });
  test("AI giả của bản chạy thử chỉ nói số có thật", async () => {
    reply = (job) => fakeReviewer(0).review(job);
    const { feedback } = await an.submit();
    expect(feedback!.summary).toContain("30.0 giây");
    expect(feedback!.stages.f2l).toContain("14.0 giây");
    expect(feedback!.moves).toBe("");
  });
});

describe("thầy cô sửa và xoá", () => {
  test("bản của thầy cô thay bản của AI; bỏ bản sửa thì quay về bản của AI", async () => {
    const { id } = await an.submit(), edited: Feedback = { ...FEEDBACK, summary: "Cô thấy F2L còn chậm.", practice: ["Luyện slow turning"] };
    expect((await hoa.call("PATCH", `reviews/${id}`, { feedback: edited })).status).toBe(200);
    const mine = (await an.list()).reviews[0];
    expect(mine).toMatchObject({ feedback: edited, editedBy: "Thầy cô hoa", aiName: "AI thử" });
    expect(mine.aiFeedback).toBeUndefined();
    expect((await hoa.list()).reviews[0].aiFeedback).toEqual(FEEDBACK);
    expect((await hoa.call("PATCH", `reviews/${id}`, { feedback: { summary: "  " } })).status).toBe(400);
    expect((await hoa.call("PATCH", `reviews/${id}`, { feedback: null })).status).toBe(200);
    expect((await an.list()).reviews[0]).toMatchObject({ feedback: FEEDBACK, editedBy: "", editedAt: null });
  });
  test("xoá video thì nhận xét còn; xoá bài thì mất hẳn cả file", async () => {
    const { id } = await an.submit();
    expect((await an.call("DELETE", `reviews/${id}/video`)).status).toBe(200);
    expect(files()).toEqual([]);
    expect((await an.list()).reviews[0]).toMatchObject({ videoSize: null, feedback: FEEDBACK });
    expect((await an.raw("GET", `reviews/${id}/video`)).status).toBe(404);
    expect((await an.call("POST", `reviews/${id}/ask`, {})).body.error).toBe("no_video");
    const second = await an.submit();
    expect((await an.call("DELETE", `reviews/${second.id}`)).status).toBe(200);
    expect(files()).toEqual([]);
    expect((await hoa.list()).reviews.map((r) => r.id)).toEqual([id]);
  });
  test("khởi động lại thì dọn file không còn thuộc bài nào, giữ file của bài đang có và file lạ", async () => {
    const { id } = await an.submit(), old = new Date(Date.now() - 2 * 3_600_000);
    for (const name of ["mo-coi.webm", `${id}.webm.part`, "ghi-chu.txt", `${id}.webm`]) {
      const path = join(folder, name);
      if (!existsSync(path)) writeFileSync(path, "x");
      utimesSync(path, old, old);
    }
    writeFileSync(join(folder, "dang-gui.webm.part"), "x");
    await open();
    expect(files().sort()).toEqual([`${id}.webm`, "dang-gui.webm.part", "ghi-chu.txt"].sort());
  });
});
