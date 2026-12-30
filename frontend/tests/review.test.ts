import { describe, expect, test } from "vitest";
import type { ApiClient } from "../src/models/account/ApiClient";
import type { NewReview, Review, StudentInfo, User } from "../src/models/account/api";
import { ReviewModel } from "../src/models/account/ReviewModel";
import { MAX_SOLVE_MS } from "../src/models/video/limits";
import { NO_MARKS, readMarks } from "../src/models/video/marks";

describe("đánh dấu các mốc", () => {
  test("phải có lúc bắt đầu và lúc giải xong, các mốc giữa thì không bắt buộc", () => {
    expect(readMarks(NO_MARKS)).toHaveProperty("problem");
    expect(readMarks({ ...NO_MARKS, start: 500 })).toHaveProperty("problem");
    expect(readMarks({ ...NO_MARKS, start: 500, end: 20_000 })).toEqual({ marks: { start: 500, cross: null, f2l: null, oll: null, end: 20_000 } });
    expect(readMarks({ start: 0, cross: 3000, f2l: null, oll: 15_000, end: 20_000 })).toHaveProperty("marks");
  });
  test("sai thứ tự, quá ngắn hoặc quá dài thì nói rõ", () => {
    const problem = (draft: Parameters<typeof readMarks>[0]): string => { const r = readMarks(draft); return "problem" in r ? r.problem : ""; };
    expect(problem({ start: 0, cross: 9000, f2l: 8000, oll: null, end: 20_000 })).toMatch(/thứ tự/);
    expect(problem({ ...NO_MARKS, start: 5000, end: 1000 })).toMatch(/thứ tự/);
    expect(problem({ ...NO_MARKS, start: 0, end: 400 })).toMatch(/quá ngắn/);
    expect(problem({ ...NO_MARKS, start: 0, end: MAX_SOLVE_MS + 1 })).toMatch(/dài nhất/);
  });
});

/** Máy chủ giả: ghi lại các lần gọi, và chỉ trả lời khi được cho phép. */
function server() {
  const calls: string[] = [], state = { reviews: [] as Pick<Review, "id" | "status">[], students: [] as Pick<StudentInfo, "id" | "aiAllowed">[] };
  let gate: Promise<void> = Promise.resolve();
  const desk = (teacher: string | null) => ({
    videoUrl: (id: string) => `/api/reviews/${id}/video`,
    list: async () => { calls.push(`list ${teacher ?? "mình"}`); const reviews = [...state.reviews]; await gate; return { ai: {}, reviews }; },
    add: async () => { calls.push("add"); return { id: "bai1" }; },
    upload: async (id: string) => { calls.push(`upload ${id}`); state.reviews = [{ id, status: "asking" }]; },
    ask: async (id: string, consent: boolean) => { calls.push(`ask ${id} ${consent}`); },
    allow: async (id: string, allowed: boolean) => { calls.push(`allow ${id} ${allowed}`); if (id === "hong") throw new Error("mất mạng"); state.students = state.students.map((s) => (s.id === id ? { ...s, aiAllowed: allowed } : s)); },
  });
  const api = { reviews: desk, teacher: () => ({ classroom: async () => ({ students: state.students }) }) } as unknown as ApiClient;
  return { calls, state, model: new ReviewModel(api), hold: () => { let open = (): void => {}; gate = new Promise((done) => { open = done; }); return () => { gate = Promise.resolve(); open(); }; } };
}
const student = { id: "an", role: "student" } as User, teacher = { id: "thay", role: "teacher" } as User;

describe("bài giải nộp bằng video", () => {
  test("nộp bài: tạo bài, gửi video, rồi thấy AI đang xem", async () => {
    const { calls, model } = server();
    model.setUser(student);
    expect(await model.submit({} as NewReview, new Blob())).toBe("bai1");
    expect(calls).toEqual(["add", "upload bai1", "list mình"]);
    expect(model.waiting).toBe(true);
  });
  test("đổi người giữa lúc đang tải thì không hiện bài của người trước", async () => {
    const { state, model, hold } = server();
    state.reviews = [{ id: "cua-an", status: "done" }];
    model.setUser(student);
    const open = hold(), loading = model.load();
    model.setUser({ ...student, id: "binh" });
    open();
    await loading;
    expect(model.data).toBeNull();
  });
  test("mở lớp của thầy cô khác thì bỏ dữ liệu cũ và hỏi đúng lớp đó", async () => {
    const { calls, state, model } = server();
    state.reviews = [{ id: "a", status: "done" }];
    model.setUser(teacher);
    await model.load();
    expect(model.find("a")).toBeDefined();
    model.openTeacher("co-lan");
    expect(model.data).toBeNull();
    await model.load();
    expect(calls).toEqual(["list mình", "list co-lan"]);
  });
  test("chọn ai được dùng AI: chỉ gửi những em thay đổi, hỏng giữa chừng vẫn tải lại đúng thực tế", async () => {
    const { calls, state, model } = server();
    state.students = [{ id: "a", aiAllowed: true }, { id: "b", aiAllowed: false }, { id: "c", aiAllowed: true }];
    model.setUser(teacher);
    await model.load();
    calls.length = 0;
    await model.allowOnly(new Set(["a", "b"]));
    expect(calls).toEqual(["allow b true", "allow c false", "list mình"]);
    state.students = [{ id: "a", aiAllowed: true }, { id: "hong", aiAllowed: false }];
    await model.load();
    await expect(model.allowOnly(new Set(["hong"]))).rejects.toThrow("mất mạng");
    expect(model.students.map((s) => s.aiAllowed)).toEqual([false, false]);
  });
});
