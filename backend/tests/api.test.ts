import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createApi } from "../src/app.ts";
import { Auth, SHORT_LOGIN, toUsername } from "../src/auth.ts";
import type { Db } from "../src/db.ts";
import { hashPassword, passwordProblem, temporaryPassword, verifyPassword } from "../src/password.ts";
import { freshDb, rowsOf } from "./freshDb.ts";
import type { AdminOverview, Changes, Classroom, Homework, NewPassword, Pulled, StudentResults, User } from "../../shared/api.ts";

const FAST = 10; // scrypt nhẹ cho bài kiểm tra; máy chủ thật dùng 17
const TEACHER = "mat khau cua thay", STUDENT = "mat khau cua em";

let db: Db, auth: Auth, server: Server, base: string, clock: number;

/** Một trình duyệt: giữ cookie giữa các lần gọi. */
class Browser {
  cookie = "";
  setCookie = "";
  async call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: T }> {
    const res = await fetch(`${base}/api/${path}`, {
      method, headers: { cookie: this.cookie, ...(body !== undefined && { "content-type": "application/json" }), ...headers },
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    const set = res.headers.get("set-cookie");
    if (set) { this.setCookie = set; this.cookie = set.split(";")[0]; }
    return { status: res.status, body: await res.json() as T };
  }
  login(username: string, password: string, remember = false) {
    return this.call<{ user: User; error?: string; message?: string; retryAfter?: number }>("POST", "login", { username, password, remember });
  }
}
const signedIn = async (username: string, password: string): Promise<Browser> => {
  const b = new Browser();
  expect((await b.login(username, password)).status).toBe(200);
  return b;
};
/** Học sinh do `teacher` tạo, đã đổi mật khẩu tạm. */
async function newStudent(teacher: Browser, name: string, classId?: string): Promise<{ id: string; username: string; browser: Browser }> {
  const { body } = await teacher.call<NewPassword>("POST", "students", { name, classId });
  const browser = await signedIn(body.username, body.password);
  expect((await browser.call("POST", "password", { next: STUDENT })).status).toBe(200);
  return { id: body.userId, username: body.username, browser };
}
/** Cho cô Hoa quyền quản trị rồi đăng nhập. */
const signedInAdmin = async (): Promise<Browser> => {
  await auth.setAdmin("hoa", true);
  return signedIn("hoa", TEACHER);
};
const newClass = async (teacher: Browser, name = "Lớp A"): Promise<string> => (await teacher.call<{ id: string }>("POST", "classes", { name })).body.id;
const changes = (part: Partial<Changes>): Changes =>
  ({ sessions: [], removedSessions: [], solves: [], removedSolves: [], algs: {}, status: {}, custom: [], removedCustom: [], ...part });
const solve = (id: string, at: number, extra: Partial<Changes["solves"][number]> = {}): Changes["solves"][number] =>
  ({ id, session: "s1", ms: 12345, penalty: 0, scramble: "R U R'", at, ...extra });
const idOf = async (b: Browser): Promise<string> => (await b.call<{ user: User }>("GET", "me")).body.user.id;
const push = async (b: Browser, part: Partial<Changes>, rev = 0) =>
  b.call<{ rev: number; stale: boolean }>("POST", "data", { user: await idOf(b), rev, changes: changes(part) });
const pull = async (b: Browser, rev = "") => b.call<Pulled>("GET", `data?user=${await idOf(b)}${rev}`);

beforeEach(async () => {
  clock = 1_800_000_000_000;
  db = await freshDb();
  const options = { hashCost: FAST, now: () => clock };
  auth = new Auth(db, options);
  await auth.addTeacher("Thầy Minh", "minh", TEACHER);
  await auth.addTeacher("Cô Hoa", "hoa", TEACHER);
  const api = await createApi({ db, ...options });
  server = createServer((req, res) => { if (!api(req, res)) res.writeHead(404).end("{}"); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await db.close();
});

describe("mật khẩu", () => {
  test("băm có muối, kiểm tra lại được, mặc định theo khuyến nghị OWASP", async () => {
    const [a, b] = await Promise.all([hashPassword("đúng rồi nhé"), hashPassword("đúng rồi nhé")]);
    expect(a).toMatch(/^scrypt\$17\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword("đúng rồi nhé", a)).toBe(true);
    expect(await verifyPassword("đúng rồi nhé".normalize("NFD"), a)).toBe(true); // bộ gõ khác
    expect(await verifyPassword("dung roi nhe", a)).toBe(false);
  }, 60_000); // năm lần băm thật, máy bận thì lâu
  test("từ chối mật khẩu ngắn, dễ đoán hoặc trùng tên đăng nhập", () => {
    for (const bad of ["", "ngan", "12345678", "Password", "aaaaaaaa", "nguyenvanan"]) expect(passwordProblem(bad, "nguyenvanan"), bad).not.toBeNull();
    expect(passwordProblem("con mèo xanh", "nguyenvanan")).toBeNull();
    expect(passwordProblem(temporaryPassword(), "nguyenvanan")).toBeNull();
  });
  test("tên đăng nhập suy ra từ tên tiếng Việt", () => {
    expect(toUsername("Đặng Thị Ngọc Ánh")).toBe("dangthingocanh");
    expect(toUsername("李")).toBe("hocsinh");
  });
});

describe("đăng nhập", () => {
  test("thầy và học sinh đều vào được, máy chủ cho biết vai trò", async () => {
    const teacher = new Browser();
    expect((await teacher.login(" MINH ", TEACHER)).body.user).toMatchObject({ role: "teacher", name: "Thầy Minh", mustChangePassword: false });
    const { browser } = await newStudent(teacher, "Nguyễn Văn An");
    expect((await browser.call<{ user: User }>("GET", "me")).body.user).toMatchObject({ role: "student", username: "nguyenvanan", mustChangePassword: false });
  });
  test("sai mật khẩu và sai tên trả lời giống hệt nhau", async () => {
    const wrong = await new Browser().login("minh", "sai bét"), unknown = await new Browser().login("khongco", "sai bét");
    expect(wrong.status).toBe(401);
    expect(unknown).toEqual(wrong);
  });
  test("cookie không đọc được từ trang, không gửi từ trang khác; máy chủ chỉ giữ mã băm", async () => {
    const b = new Browser();
    await b.login("minh", TEACHER);
    expect(b.setCookie).toMatch(/HttpOnly/);
    expect(b.setCookie).toMatch(/SameSite=Strict/);
    expect(b.setCookie).not.toMatch(/Max-Age/);
    const stored = await rowsOf(db, "logins", "users");
    expect(stored).not.toContain(b.cookie.split("=")[1]);
    expect(stored).not.toContain(TEACHER);
    await b.login("minh", TEACHER, true);
    expect(b.setCookie).toMatch(/Max-Age=2592000/);
  });
  test("đăng xuất thì khoá cũ hết dùng được, kể cả khi ai đó đã chép cookie", async () => {
    const b = await signedIn("minh", TEACHER), copied = new Browser();
    copied.cookie = b.cookie;
    await b.call("POST", "logout", {});
    expect((await copied.call("GET", "me")).body.user).toBeNull();
    expect((await copied.call("GET", "classroom")).status).toBe(401);
  });
  test("phiên tự hết hạn", async () => {
    const b = await signedIn("minh", TEACHER);
    clock += SHORT_LOGIN - 1;
    expect((await b.call("GET", "classroom")).status).toBe(200);
    clock += 1;
    expect((await b.call("GET", "classroom")).status).toBe(401);
  });
  test("thử sai nhiều lần thì phải chờ, gửi dồn cùng lúc cũng không lách được", async () => {
    const all = await Promise.all(Array.from({ length: 12 }, () => new Browser().login("minh", "đoán mò")));
    expect(all.filter((r) => r.status === 401)).toHaveLength(5);
    const blocked = all.find((r) => r.status === 429)!;
    expect(blocked.body.retryAfter).toBe(30);
    // Đang bị chặn thì mật khẩu đúng cũng chưa vào được; người khác không bị ảnh hưởng.
    expect((await new Browser().login("minh", TEACHER)).status).toBe(429);
    expect((await new Browser().login("hoa", TEACHER)).status).toBe(200);
    clock += 30_000;
    expect((await new Browser().login("minh", TEACHER)).status).toBe(200);
  });
  test("đứng sau giao diện: đếm lần thử theo địa chỉ người dùng mà giao diện ghi lại, không gộp mọi người làm một", async () => {
    const api = await createApi({ db, behindFrontend: true, https: true, hashCost: FAST, now: () => clock });
    const behind = createServer((req, res) => void api(req, res));
    await new Promise<void>((done) => behind.listen(0, "127.0.0.1", done));
    const login = (password: string, from: string): Promise<Response> => fetch(`http://127.0.0.1:${(behind.address() as AddressInfo).port}/api/login`, {
      method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": from }, body: JSON.stringify({ username: "minh", password }),
    });
    try {
      for (let i = 0; i < 5; i++) expect((await login("đoán mò", "10.0.0.1")).status).toBe(401);
      expect((await login(TEACHER, "10.0.0.1")).status).toBe(429);
      expect((await login(TEACHER, "10.0.0.2, 10.0.0.1")).status).toBe(429); // phần người dùng tự khai không được tính
      const ok = await login(TEACHER, "10.0.0.2");
      expect(ok.status).toBe(200);
      expect(ok.headers.get("set-cookie")).toMatch(/^__Host-cubetimer=.*; Secure/);
    } finally { behind.closeAllConnections(); await new Promise((done) => behind.close(done)); }
  });
  test("lệnh gửi từ trang web khác bị từ chối", async () => {
    const b = await signedIn("minh", TEACHER);
    expect((await b.call("POST", "classes", { name: "X" }, { origin: "https://xau.example" })).status).toBe(403);
    expect((await b.call("POST", "classes", { name: "X" }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await b.call("POST", "classes", "name=X", { "content-type": "text/plain" })).status).toBe(415);
    expect((await b.call("POST", "classes", { name: "X" }, { origin: base })).status).toBe(200);
  });
});

describe("đổi và quên mật khẩu", () => {
  test("còn mật khẩu tạm thì chưa làm được việc gì khác", async () => {
    const teacher = await signedIn("minh", TEACHER);
    const { body: made } = await teacher.call<NewPassword>("POST", "students", { name: "An" });
    const b = new Browser();
    expect((await b.login(made.username, made.password)).body.user.mustChangePassword).toBe(true);
    for (const path of ["data", "homework"]) expect((await b.call("GET", path)).body).toMatchObject({ error: "must_change_password" });
    expect((await b.call("POST", "password", { next: made.password })).status).toBe(400);
    expect((await b.call("POST", "password", { next: "ngan" })).status).toBe(400);
    expect((await b.call("POST", "password", { next: STUDENT })).status).toBe(200);
    expect((await pull(b)).status).toBe(200);
    expect((await new Browser().login(made.username, made.password)).status).toBe(401);
  });
  test("đổi mật khẩu cần mật khẩu cũ và đăng xuất các máy khác", async () => {
    const here = await signedIn("minh", TEACHER), other = await signedIn("minh", TEACHER);
    expect((await here.call("POST", "password", { current: "sai", next: "mật khẩu mới" })).status).toBe(403);
    expect((await here.call("POST", "password", { current: TEACHER, next: "mật khẩu mới" })).status).toBe(200);
    expect((await here.call("GET", "classroom")).status).toBe(200);
    expect((await other.call("GET", "classroom")).status).toBe(401);
  });
  test("học sinh báo quên, thầy thấy và cấp mật khẩu tạm", async () => {
    const teacher = await signedIn("minh", TEACHER), an = await newStudent(teacher, "An");
    const known = await new Browser().call("POST", "forgot", { username: an.username });
    expect(await new Browser().call("POST", "forgot", { username: "khongco" })).toEqual(known);
    expect((await teacher.call<Classroom>("GET", "classroom")).body.students[0].resetRequestedAt).toBe(clock);
    const { body } = await teacher.call<NewPassword>("POST", `students/${an.id}/password`, {});
    expect((await an.browser.call("GET", "data")).status).toBe(401); // máy cũ bị đăng xuất
    expect((await new Browser().login(an.username, STUDENT)).status).toBe(401);
    expect((await new Browser().login(an.username, body.password)).body.user.mustChangePassword).toBe(true);
    expect((await teacher.call<Classroom>("GET", "classroom")).body.students[0].resetRequestedAt).toBeNull();
  });
});

describe("phân quyền", () => {
  const TEACHER_ONLY = (classId: string, studentId: string, homeworkId: string): [method: string, path: string, body?: unknown][] => [
    ["GET", "classroom"], ["POST", "classes", { name: "X" }], ["PATCH", `classes/${classId}`, { name: "X" }], ["DELETE", `classes/${classId}`],
    ["PUT", `classes/${classId}/students/${studentId}`], ["DELETE", `classes/${classId}/students/${studentId}`],
    ["POST", `classes/${classId}/homework`, { title: "X", solveCount: 5 }], ["DELETE", `homework/${homeworkId}`],
    ["POST", "students", { name: "X", classId }], ["PATCH", `students/${studentId}`, { name: "X" }],
    ["POST", `students/${studentId}/password`, {}], ["GET", `students/${studentId}/results`],
  ];
  const setUp = async () => {
    const teacher = await signedIn("minh", TEACHER), classId = await newClass(teacher), an = await newStudent(teacher, "An", classId);
    const { body } = await teacher.call<{ id: string }>("POST", `classes/${classId}/homework`, { title: "Bài 1", solveCount: 5 });
    return { teacher, classId, an, homeworkId: body.id };
  };
  const everything = (): Promise<string> => rowsOf(db, "users", "classes", "class_members", "homework");

  test("học sinh và người chưa đăng nhập không gọi được việc của thầy", async () => {
    const { classId, an, homeworkId } = await setUp(), before = await everything();
    for (const [method, path, body] of TEACHER_ONLY(classId, an.id, homeworkId)) {
      expect((await an.browser.call(method, path, body)).status, `${method} ${path}`).toBe(403);
      expect((await new Browser().call(method, path, body)).status, `${method} ${path}`).toBe(401);
    }
    expect((await new Browser().call("GET", "data")).status).toBe(401);
    expect(await everything()).toBe(before);
  });
  test("thầy khác không xem, không sửa được lớp và học sinh của mình", async () => {
    const { classId, an, homeworkId } = await setUp(), before = await everything(), other = await signedIn("hoa", TEACHER);
    for (const [method, path, body] of TEACHER_ONLY(classId, an.id, homeworkId)) {
      if (path === "classroom" || path === "classes") continue;
      expect((await other.call(method, path, body)).status, `${method} ${path}`).toBe(404);
    }
    expect((await other.call<Classroom>("GET", "classroom")).body).toEqual({ teacher: { id: await idOf(other), name: "Cô Hoa" }, classes: [], students: [], homework: [] });
    const theirs = await newClass(other, "Lớp cô Hoa");
    expect((await other.call("PUT", `classes/${theirs}/students/${an.id}`)).status).toBe(404);
    await other.call("DELETE", `classes/${theirs}`);
    expect(await everything()).toBe(before);
  });
  test("cơ sở dữ liệu cũng chặn xếp học sinh vào lớp của thầy khác", async () => {
    const { an } = await setUp(), other = await signedIn("hoa", TEACHER), theirs = await newClass(other);
    const teacherId = String((await db.get("SELECT teacher_id FROM classes WHERE id = $1", theirs))?.teacher_id);
    await expect(db.run("INSERT INTO class_members VALUES ($1, $2, $3, 0)", theirs, an.id, teacherId)).rejects.toMatchObject({ code: "23503" });
  });
  test("thầy xem được kết quả của học sinh mình nhưng dữ liệu của ai người nấy ghi", async () => {
    const { teacher, an } = await setUp();
    await push(an.browser, { sessions: [{ id: "s1", name: "3x3", position: 0 }], solves: [solve("a", 5), solve("b", 6, { penalty: -1 })], status: { "PLL-T": "done" } });
    const { body } = await teacher.call<StudentResults>("GET", `students/${an.id}/results`);
    expect(body).toMatchObject({ student: { name: "An" }, done: 1, learning: 0, sessions: { list: [{ name: "3x3", solves: [{ id: "a" }, { id: "b", penalty: -1 }] }] } });
    expect(JSON.stringify(body)).not.toMatch(/scrypt|password/);
    // Cùng mã lượt giải, khác tài khoản: không đụng nhau.
    await push(teacher, { sessions: [{ id: "s1", name: "Của thầy", position: 0 }], removedSolves: ["a"], solves: [solve("b", 7)] });
    const { body: own } = await pull(an.browser);
    expect(own.data?.sessions.list[0].solves.map((s) => [s.id, s.at])).toEqual([["a", 5], ["b", 6]]);
  });
});

describe("quản trị", () => {
  const ADMIN_ONLY = (teacherId: string): [method: string, path: string, body?: unknown][] =>
    [["GET", "admin"], ["POST", "teachers", { name: "X" }], ["PATCH", `teachers/${teacherId}`, { name: "X" }], ["POST", `teachers/${teacherId}/password`, {}]];

  test("chỉ quản trị gọi được, thầy cô thường không làm thay người khác", async () => {
    const minh = await signedIn("minh", TEACHER), classId = await newClass(minh), an = await newStudent(minh, "An", classId);
    const hoa = await signedIn("hoa", TEACHER), minhId = await idOf(minh), before = await rowsOf(db, "users");
    for (const [method, path, body] of ADMIN_ONLY(minhId)) {
      expect((await hoa.call(method, path, body)).status, `${method} ${path}`).toBe(403);
      expect((await an.browser.call(method, path, body)).status, `${method} ${path}`).toBe(403);
      expect((await new Browser().call(method, path, body)).status, `${method} ${path}`).toBe(401);
    }
    const instead: [string, string, unknown?][] = [["GET", "classroom"], ["POST", "students", { name: "X" }], ["DELETE", `classes/${classId}`],
      ["GET", `students/${an.id}/results`], ["POST", `students/${an.id}/password`, {}]];
    for (const [method, path, body] of instead) {
      expect((await hoa.call(method, `${path}?teacher=${minhId}`, body)).status, `${method} ${path}`).toBe(403);
      expect((await an.browser.call(method, `${path}?teacher=${minhId}`, body)).status, `${method} ${path}`).toBe(403);
    }
    expect(await rowsOf(db, "users")).toBe(before);
  });
  test("thấy mọi thầy cô và học sinh, không lộ mã băm mật khẩu", async () => {
    const minh = await signedIn("minh", TEACHER), classId = await newClass(minh), an = await newStudent(minh, "An", classId), admin = await signedInAdmin();
    await newStudent(admin, "Bình");
    const { body } = await admin.call<AdminOverview>("GET", "admin");
    expect(body.teachers.map((t) => [t.name, t.admin, t.classes, t.students])).toEqual([["Cô Hoa", true, 0, 1], ["Thầy Minh", false, 1, 1]]);
    expect(body.students.map((s) => [s.name, s.teacherId])).toEqual([["An", await idOf(minh)], ["Bình", await idOf(admin)]]);
    expect(JSON.stringify(body)).not.toMatch(/scrypt|password_hash/);
    // Lớp của chính mình vẫn chỉ có học sinh của mình.
    expect((await admin.call<Classroom>("GET", "classroom")).body.students.map((s) => s.name)).toEqual(["Bình"]);
    expect((await admin.call("GET", `students/${an.id}/results`)).status).toBe(404);
  });
  test("làm thay được mọi việc ở lớp của thầy cô khác, nhưng không trộn học sinh giữa hai thầy cô", async () => {
    const minh = await signedIn("minh", TEACHER), classId = await newClass(minh), an = await newStudent(minh, "An", classId), admin = await signedInAdmin();
    const as = `?teacher=${await idOf(minh)}`;
    await push(an.browser, { sessions: [{ id: "s1", name: "3x3", position: 0 }], solves: [solve("a", 5)] });
    expect((await admin.call<Classroom>("GET", `classroom${as}`)).body).toMatchObject({ teacher: { name: "Thầy Minh" }, classes: [{ id: classId, studentIds: [an.id] }], students: [{ solves: 1 }] });
    expect((await admin.call<StudentResults>("GET", `students/${an.id}/results${as}`)).body.sessions.list[0].solves).toHaveLength(1);
    expect((await admin.call("PATCH", `classes/${classId}${as}`, { name: "Lớp mới" })).status).toBe(200);
    expect((await admin.call("POST", `classes/${classId}/homework${as}`, { title: "Bài", solveCount: 5 })).status).toBe(200);
    const { body: made } = await admin.call<NewPassword>("POST", `students${as}`, { name: "Chi", classId });
    const { body: seen } = await minh.call<Classroom>("GET", "classroom");
    expect([seen.classes[0].name, seen.homework[0].title, seen.students.map((s) => s.name)]).toEqual(["Lớp mới", "Bài", ["An", "Chi"]]);
    expect(seen.classes[0].studentIds).toEqual([an.id, made.userId]);
    const mine = await newStudent(admin, "Bình");
    expect((await admin.call("PUT", `classes/${classId}/students/${mine.id}${as}`)).status).toBe(404);
    expect((await admin.call("PUT", `classes/${classId}/students/${mine.id}`)).status).toBe(404);
    // Mã lạ, hoặc mã của học sinh, không phải là thầy cô.
    for (const id of ["khongco", an.id]) expect((await admin.call("GET", `classroom?teacher=${id}`)).status).toBe(404);
  });
  test("tạo thầy cô bằng mật khẩu tạm", async () => {
    const admin = await signedInAdmin();
    const { body: made } = await admin.call<NewPassword>("POST", "teachers", { name: "Nguyễn Văn Nam" });
    expect(made.username).toBe("nguyenvannam");
    const nam = new Browser();
    expect((await nam.login(made.username, made.password)).body.user).toMatchObject({ role: "teacher", admin: false, mustChangePassword: true });
    expect((await nam.call("GET", "classroom")).body).toMatchObject({ error: "must_change_password" });
    await nam.call("POST", "password", { next: "mật khẩu của Nam" });
    expect((await nam.call("GET", "classroom")).status).toBe(200);
    expect((await nam.call("GET", "admin")).status).toBe(403);
    expect((await admin.call("POST", "teachers", { name: "Khác", username: "minh" })).status).toBe(409);
    expect((await admin.call("POST", "teachers", { name: " " })).status).toBe(400);
  });
  test("thầy cô quên mật khẩu thì quản trị cấp lại; tài khoản quản trị thì không ai sửa được ở web", async () => {
    const minh = await signedIn("minh", TEACHER), minhId = await idOf(minh), admin = await signedInAdmin();
    for (const username of ["minh", "hoa"]) await new Browser().call("POST", "forgot", { username });
    const asked = async () => (await admin.call<AdminOverview>("GET", "admin")).body.teachers.map((t) => t.resetRequestedAt);
    expect(await asked()).toEqual([null, clock]);
    const { body } = await admin.call<NewPassword>("POST", `teachers/${minhId}/password`, {});
    expect((await minh.call("GET", "classroom")).status).toBe(401);
    expect((await new Browser().login("minh", TEACHER)).status).toBe(401);
    expect((await new Browser().login("minh", body.password)).body.user.mustChangePassword).toBe(true);
    expect(await asked()).toEqual([null, null]);
    await auth.setAdmin("minh", true);
    for (const id of [minhId, await idOf(admin)]) {
      expect((await admin.call("POST", `teachers/${id}/password`, {})).status).toBe(403);
      expect((await admin.call("PATCH", `teachers/${id}`, { name: "X" })).status).toBe(403);
    }
  });
  test("bỏ quyền thì mất ngay, không cần đăng nhập lại; học sinh không thành quản trị được", async () => {
    const minh = await signedIn("minh", TEACHER), an = await newStudent(minh, "An"), admin = await signedInAdmin();
    expect((await admin.call("GET", "admin")).status).toBe(200);
    await auth.setAdmin("hoa", false);
    expect((await admin.call("GET", "admin")).status).toBe(403);
    expect((await admin.call("GET", `classroom?teacher=${await idOf(minh)}`)).status).toBe(403);
    expect((await admin.call("GET", "classroom")).status).toBe(200);
    await expect(auth.setAdmin(an.username, true)).rejects.toThrow("Không có tài khoản");
    await expect(db.run("UPDATE users SET is_admin = true WHERE username = $1", an.username)).rejects.toMatchObject({ code: "23514" });
  });
});

describe("lớp và bài tập", () => {
  test("tiến độ tính từ lượt giải trong hạn và hình đã thuộc; học sinh chỉ thấy của mình", async () => {
    const teacher = await signedIn("minh", TEACHER), classId = await newClass(teacher);
    const an = await newStudent(teacher, "An", classId), binh = await newStudent(teacher, "Bình", classId), ngoai = await newStudent(teacher, "Ngoài lớp");
    const due = clock + 1000;
    expect((await teacher.call("POST", `classes/${classId}/homework`, { title: "Giải 3 lượt", solveCount: 3, dueAt: due })).status).toBe(200);
    clock += 1;
    await teacher.call("POST", `classes/${classId}/homework`, {
      title: "Hai hình PLL", algs: [{ caseId: "PLL-T", caseName: "T", alg: "R U" }, { caseId: "PLL-T", caseName: "T", alg: "U R" }, { caseId: "PLL-Y", caseName: "Y", alg: "F R" }],
    });
    await push(an.browser, {
      sessions: [{ id: "s1", name: "3x3", position: 0 }], status: { "PLL-T": "done", "PLL-Y": "learning" },
      solves: [solve("cu", due - 5000), solve("a", due - 500), solve("dnf", due - 400, { penalty: -1 }), solve("b", due), solve("tre", due + 1)],
    });
    const { body } = await teacher.call<Classroom>("GET", "classroom");
    expect(body.homework.map((h) => [h.title, h.total, h.done])).toEqual([
      ["Hai hình PLL", 2, { [an.id]: 1, [binh.id]: 0 }],
      ["Giải 3 lượt", 3, { [an.id]: 2, [binh.id]: 0 }],
    ]);
    const { body: mine } = await an.browser.call<Homework[]>("GET", "homework");
    expect(mine.map((h) => h.done)).toEqual([{ [an.id]: 1 }, { [an.id]: 2 }]);
    expect(mine[0].algs).toHaveLength(3);
    expect((await ngoai.browser.call<Homework[]>("GET", "homework")).body).toEqual([]);
  });
  test("bớt khỏi lớp hoặc xoá lớp không làm mất tài khoản và kết quả", async () => {
    const teacher = await signedIn("minh", TEACHER), classId = await newClass(teacher), an = await newStudent(teacher, "An", classId);
    await push(an.browser, { sessions: [{ id: "s1", name: "3x3", position: 0 }], solves: [solve("a", 1)] });
    await teacher.call("DELETE", `classes/${classId}`);
    const { body } = await teacher.call<Classroom>("GET", "classroom");
    expect(body).toMatchObject({ classes: [], students: [{ id: an.id, solves: 1, lastSolveAt: 1 }] });
  });
  test("bài tập sai dạng bị từ chối", async () => {
    const teacher = await signedIn("minh", TEACHER), classId = await newClass(teacher);
    for (const bad of [{ title: "" , solveCount: 5 }, { title: "X" }, { title: "X", solveCount: 0 }, { title: "X", algs: [] }, { title: "X", solveCount: 5, algs: [] },
      { title: "X", algs: [{ caseId: "OWN-1", caseName: "Riêng", alg: "R" }] }])
      expect((await teacher.call("POST", `classes/${classId}/homework`, bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await teacher.call<Classroom>("GET", "classroom")).body.homework).toEqual([]);
  });
  test("hai học sinh trùng tên có tên đăng nhập khác nhau", async () => {
    const teacher = await signedIn("minh", TEACHER);
    const names = [];
    for (let i = 0; i < 3; i++) names.push((await teacher.call<NewPassword>("POST", "students", { name: "Lê Văn Đức" })).body.username);
    expect(names).toEqual(["levanduc", "levanduc2", "levanduc3"]);
    const many = await Promise.all(Array.from({ length: 8 }, () => teacher.call<NewPassword>("POST", "students", { name: "Lê Văn Đức" })));
    expect(new Set([...names, ...many.map((m) => m.body.username)]).size).toBe(11); // tạo cùng lúc cũng vậy
    expect((await teacher.call("POST", "students", { name: "Khác", username: "levanduc" })).status).toBe(409);
    expect((await teacher.call("POST", "students", { name: "Khác", username: "có dấu" })).status).toBe(400);
  });
});

describe("dữ liệu của tài khoản", () => {
  test("ghi rồi đọc lại đúng, gửi lại không tạo bản trùng, chỉ tải khi có gì mới", async () => {
    const b = await signedIn("minh", TEACHER);
    expect((await pull(b)).body).toEqual({ rev: 0, data: { settings: null, sessions: { list: [], current: "" }, cfop: { algs: {}, status: {}, custom: [] } } });
    const part: Partial<Changes> = {
      settings: { hold: 550, inspection: true, speakInspection: true, hideRunning: false, cameraSide: "front" }, current: "s2",
      sessions: [{ id: "s1", name: "3x3", position: 0 }, { id: "s2", name: "Một tay", position: 1 }],
      solves: [solve("sau", 20), solve("truoc", 10, { penalty: 2 })],
      algs: { "PLL-T": [{ id: "x", text: "R U", note: "nhớ" }, { id: "y", text: "U R", note: "" }] }, status: { "PLL-T": "learning" },
      custom: [{ id: "OWN-1", name: "Riêng", base: "R U R'", position: 0 }],
    };
    expect((await push(b, part)).body).toEqual({ rev: 1, stale: false });
    expect((await push(b, part)).body).toEqual({ rev: 2, stale: true });
    const { body } = await pull(b);
    expect(body.data).toMatchObject({
      settings: part.settings, cfop: { algs: part.algs, status: part.status, custom: [{ id: "OWN-1", name: "Riêng", base: "R U R'" }] },
      sessions: { current: "s2", list: [{ id: "s1", solves: [{ id: "truoc", penalty: 2 }, { id: "sau" }] }, { id: "s2", solves: [] }] },
    });
    expect((await pull(b, "&rev=2")).body).toEqual({ rev: 2, data: null });
  });
  test("có một dòng sai thì không ghi gì, kể cả những dòng đúng", async () => {
    const b = await signedIn("minh", TEACHER);
    expect((await push(b, { sessions: [{ id: "s1", name: "3x3", position: 0 }], solves: [solve("a", 1), solve("b", 2, { ms: -5 })] })).status).toBe(400);
    expect((await push(b, { sessions: "x" as unknown as [] })).status).toBe(400);
    expect((await pull(b)).body.rev).toBe(0);
  });
  test("lượt giải của một phiên đã bị xoá ở máy khác vẫn được giữ", async () => {
    const b = await signedIn("minh", TEACHER);
    await push(b, { solves: [solve("a", 1)] });
    expect((await pull(b)).body.data?.sessions.list).toMatchObject([{ id: "s1", name: "Phiên khôi phục", solves: [{ id: "a" }] }]);
  });
  test("cookie đã chuyển sang người khác thì không ghi nhầm vào tài khoản đó", async () => {
    const b = await signedIn("minh", TEACHER), minh = await idOf(b);
    await b.login("hoa", TEACHER);
    expect((await b.call("POST", "data", { user: minh, rev: 0, changes: changes({ solves: [solve("a", 1)] }) })).status).toBe(401);
    expect((await b.call("GET", `data?user=${minh}`)).status).toBe(401);
    expect((await pull(b)).body.rev).toBe(0);
  });
  test("cài đặt trả về giữ nguyên thứ tự các khoá: trình duyệt so cả thứ tự để biết có gì đổi", async () => {
    const b = await signedIn("minh", TEACHER), settings = { inspection: true, zz: 1, hold: 550, a: { d: 1, b: 2 }, hideRunning: false, cameraSide: "front" };
    await push(b, { settings: settings as unknown as Changes["settings"] });
    expect(JSON.stringify((await pull(b)).body.data?.settings)).toBe(JSON.stringify(settings));
  });
  test("hai máy ghi cùng lúc: đủ cả hai, và chỉ máy ghi trước được coi là đang ở bản mới nhất", async () => {
    const b = await signedIn("minh", TEACHER), user = await idOf(b);
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) =>
      b.call<{ rev: number; stale: boolean }>("POST", "data", { user, rev: 0, changes: changes({ solves: [solve(`a${i}`, i), solve("chung", 100, { ms: i })] }) })));
    expect(all.map((r) => r.body.rev).sort((x, y) => x - y)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(all.filter((r) => !r.body.stale).map((r) => r.body.rev)).toEqual([1]);
    expect((await pull(b)).body.data?.sessions.list[0].solves).toHaveLength(13);
  });
  test("một lần gửi có mã trùng thì bản sau thắng, cùng lúc giải thì giữ thứ tự gửi", async () => {
    const b = await signedIn("minh", TEACHER);
    await push(b, { sessions: [{ id: "s1", name: "cũ", position: 0 }, { id: "s1", name: "mới", position: 0 }], solves: [solve("z", 5), solve("a", 5), solve("m", 5), solve("z", 5, { penalty: 2 })] });
    expect((await pull(b)).body.data?.sessions.list).toMatchObject([{ name: "mới", solves: [{ id: "z", penalty: 2 }, { id: "a" }, { id: "m" }] }]);
  });
  test("đưa lên một lúc hai mươi nghìn lượt giải", async () => {
    const b = await signedIn("minh", TEACHER);
    expect((await push(b, { solves: Array.from({ length: 20_000 }, (_, i) => solve(`x${i}`, i, { scramble: `R U' "F2", {B} \\ ${i}` })) })).status).toBe(200);
    const solves = (await pull(b)).body.data!.sessions.list[0].solves;
    expect([solves.length, solves[19_999]]).toEqual([20_000, { id: "x19999", ms: 12345, penalty: 0, scramble: `R U' "F2", {B} \\ 19999`, at: 19_999 }]);
  }, 20_000);
  test("ký tự NUL, thứ PostgreSQL không nhận, bị bỏ thay vì làm máy chủ lỗi", async () => {
    const b = await signedIn("minh", TEACHER);
    expect((await push(b, { sessions: [{ id: "s1", name: "3x\0x3", position: 0 }], custom: [{ id: "OWN-1", name: "\0", base: "R\0", position: 0 }] })).status).toBe(200);
    expect((await pull(b)).body.data).toMatchObject({ sessions: { list: [{ name: "3xx3" }] }, cfop: { custom: [{ base: "R" }] } });
    expect((await b.call("GET", "classroom?teacher=%00")).status).toBe(403);
    expect((await new Browser().login("mi\0nh", "sai bét")).status).toBe(401);
  });
  test("nhiều người mở trang cùng lúc hơn số kết nối tới cơ sở dữ liệu", async () => {
    const b = await signedIn("minh", TEACHER);
    const all = await Promise.all(Array.from({ length: 60 }, (_, i) => (i % 2 ? pull(b) : b.call("GET", "classroom"))));
    expect(all.every((r) => r.status === 200)).toBe(true);
  });
  test("yêu cầu quá lớn nhận được câu trả lời rõ ràng", async () => {
    const b = await signedIn("minh", TEACHER);
    expect(await b.call("POST", "classes", { name: "x".repeat(70_000) })).toMatchObject({ status: 413, body: { error: "too_large" } });
  });
});
