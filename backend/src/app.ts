/** Các đường dẫn /api. Mỗi đường dẫn phải khai báo ai được gọi; quyền được kiểm tra ở đây, trước khi chạy. */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ErrorBody, User } from "../../shared/api.ts";
import { AdminStore } from "./admin.ts";
import { Auth, type AuthOptions, type Login, LONG_LOGIN } from "./auth.ts";
import { ClassroomStore } from "./classroom.ts";
import { object, text, whole } from "./clean.ts";
import { codeOf, type Db } from "./db.ts";
import { badRequest, HttpError, notFound } from "./errors.ts";
import { ReviewStore, type ReviewOptions, type Viewer } from "./reviews.ts";
import { cleanChanges, UserData } from "./userData.ts";
import { sendVideo } from "./videoFile.ts";
import { VIDEO_TYPE } from "../../shared/limits.ts";

export interface ApiOptions extends AuthOptions {
  db: Db;
  /** Chỉ giao diện gọi được máy chủ này: địa chỉ người dùng lấy ở X-Forwarded-For do giao diện ghi. */
  behindFrontend?: boolean;
  /** Người dùng vào bằng https: cookie chỉ được đi qua https. */
  https?: boolean;
  /** Chỗ giữ video và AI nhận xét. Không có thì không mở các đường dẫn /api/reviews. */
  reviews?: ReviewOptions;
}
export interface ApiHandler {
  /** Trả về false nếu đường dẫn không thuộc /api. */
  (req: IncomingMessage, res: ServerResponse): boolean;
  /** Chờ tới khi AI xem hết các bài đang xếp hàng. */
  settled(): Promise<void>;
}

/** anyone: chưa đăng nhập cũng được. signedIn: kể cả khi còn dùng mật khẩu tạm. */
type Access = "anyone" | "signedIn" | "user" | "teacher" | "student" | "admin";
interface Call {
  /** Người đang đăng nhập. Chỉ đọc được ở đường dẫn không phải "anyone". */
  user: User;
  token: string;
  address: string;
  params: string[];
  query: URLSearchParams;
  body: unknown;
  req: IncomingMessage;
  signIn: (login: Login) => { user: User };
  signOut: () => void;
}
/** Trả về hàm nghĩa là tự gửi câu trả lời, không phải JSON. */
type Handler = (call: Call) => unknown;
type Reply = (res: ServerResponse) => void;

const ADMIN_ONLY = "Chỉ quản trị viên làm được việc này.";
const SMALL_BODY = 64 * 1024, DATA_BODY = 16 * 1024 * 1024;

async function readBody(req: IncomingMessage, limit: number): Promise<unknown> {
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) throw new HttpError(415, "not_json", "Yêu cầu phải là JSON.");
  const parts: Buffer[] = [];
  let size = 0;
  // Quá lớn thì vẫn phải trả lời được, nên không để vòng lặp tự đóng kết nối.
  for await (const part of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > limit) throw new HttpError(413, "too_large", "Dữ liệu gửi lên quá lớn.");
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")); }
  catch { throw badRequest("Yêu cầu không phải JSON hợp lệ."); }
}
function cookieOf(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}
/** Trang web khác mở trong cùng trình duyệt không được gửi lệnh thay người dùng. */
function refuseOtherSites(req: IncomingMessage): void {
  const { origin, host } = req.headers, site = req.headers["sec-fetch-site"];
  const foreign = (site !== undefined && site !== "same-origin" && site !== "none") ||
    (origin !== undefined && (!URL.canParse(origin) || new URL(origin).host !== host));
  if (foreign) throw new HttpError(403, "other_site", "Yêu cầu đến từ trang khác nên bị từ chối.");
}

export async function createApi({ db, behindFrontend = false, https = false, reviews: reviewOptions, ...options }: ApiOptions): Promise<ApiHandler> {
  const now = options.now ?? Date.now;
  const auth = new Auth(db, options), data = new UserData(db), classroom = new ClassroomStore(db, auth, data, now);
  const admin = new AdminStore(db, auth, classroom);
  // Tiền tố __Host- buộc trình duyệt chỉ nhận cookie qua https và đúng tên miền này.
  const cookie = https ? "__Host-cubetimer" : "cubetimer_login";
  const setCookie = (res: ServerResponse, value: string, age: number | null): void => {
    res.setHeader("set-cookie", `${cookie}=${value}; Path=/; HttpOnly; SameSite=Strict${https ? "; Secure" : ""}${age === null ? "" : `; Max-Age=${age}`}`);
  };
  const field = (body: unknown, key: string, what: string): string => text(object(body, "nội dung")[key], what, 1000);

  const routes: { method: string; path: RegExp; access: Access; run: Handler }[] = [];
  /** `*` trong đường dẫn khớp với một mã. */
  const on = (method: string, path: string, access: Access, run: Handler): void => {
    routes.push({ method, path: new RegExp(`^/api/${path.replaceAll("*", "([\\w-]+)")}$`), access, run });
  };

  on("GET", "me", "anyone", async ({ token }) => ({ user: await auth.whoIs(token) }));
  on("POST", "login", "anyone", async ({ body, address, signIn }) =>
    signIn(await auth.login(field(body, "username", "tên đăng nhập"), field(body, "password", "mật khẩu"), object(body, "nội dung").remember === true, address)));
  on("POST", "logout", "anyone", async ({ token, signOut }) => { await auth.logout(token); signOut(); });
  on("POST", "forgot", "anyone", ({ body, address }) => auth.requestReset(field(body, "username", "tên đăng nhập"), address));
  on("POST", "password", "signedIn", async ({ user, token, body, signIn }) =>
    signIn(await auth.changePassword(user, token, String(object(body, "nội dung").current ?? ""), field(body, "next", "mật khẩu mới"))));

  /** Tab khác có thể vừa đăng nhập người khác, khi đó cookie đã đổi: không được ghi dữ liệu của người này vào tài khoản kia. */
  const sameUser = (user: User, claimed: unknown): void => {
    if (claimed !== user.id) throw new HttpError(401, "signed_out", "Trình duyệt này đã chuyển sang tài khoản khác.");
  };
  on("GET", "data", "user", ({ user, query }) => {
    sameUser(user, query.get("user"));
    return data.pull(user.id, query.has("rev") ? Number(query.get("rev")) : null);
  });
  on("POST", "data", "user", ({ user, body }) => {
    const v = object(body, "nội dung");
    sameUser(user, v.user);
    return data.push(user.id, whole(v.rev, "Phiên bản"), cleanChanges(v.changes));
  });

  on("GET", "homework", "student", ({ user }) => classroom.homeworkOf(user.id));

  /** Thầy cô mà lời gọi này làm việc cho: chính người gọi, hoặc người mà quản trị ghi ở ?teacher=<mã>. */
  const teacherOf = async ({ user, query }: Call): Promise<string> => {
    const id = query.get("teacher") ?? user.id;
    if (id !== user.id) {
      if (!user.admin) throw new HttpError(403, "wrong_role", ADMIN_ONLY);
      await admin.teacher(id);
    }
    return id;
  };
  /** Việc ở lớp học, luôn làm cho đúng một thầy cô. */
  const forTeacher = (method: string, path: string, run: (teacherId: string, call: Call) => unknown): void =>
    on(method, path, "teacher", async (call) => run(await teacherOf(call), call));
  forTeacher("GET", "classroom", (id) => classroom.overview(id));
  forTeacher("POST", "classes", (id, { body }) => classroom.addClass(id, body));
  forTeacher("PATCH", "classes/*", (id, { params, body }) => classroom.renameClass(id, params[0], body));
  forTeacher("DELETE", "classes/*", (id, { params }) => classroom.removeClass(id, params[0]));
  forTeacher("PUT", "classes/*/students/*", (id, { params }) => classroom.join(id, params[0], params[1]));
  forTeacher("DELETE", "classes/*/students/*", (id, { params }) => classroom.leave(id, params[0], params[1]));
  forTeacher("POST", "classes/*/homework", (id, { params, body }) => classroom.addHomework(id, params[0], body));
  forTeacher("DELETE", "homework/*", (id, { params }) => classroom.removeHomework(id, params[0]));
  forTeacher("POST", "students", (id, { body }) => classroom.addStudent(id, body));
  forTeacher("PATCH", "students/*", (id, { params, body }) => classroom.renameStudent(id, params[0], body));
  forTeacher("POST", "students/*/password", (id, { params }) => classroom.resetPassword(id, params[0]));
  forTeacher("GET", "students/*/results", (id, { params }) => classroom.results(id, params[0]));
  forTeacher("PUT", "students/*/ai", (id, { params, user }) => classroom.allowAi(id, params[0], true, user.id));
  forTeacher("DELETE", "students/*/ai", (id, { params, user }) => classroom.allowAi(id, params[0], false, user.id));

  const reviews = reviewOptions && new ReviewStore(db, now, reviewOptions);
  await reviews?.tidy();
  if (reviews) {
    /** Việc mà cả học sinh lẫn thầy cô làm được, mỗi bên trong phần của mình. */
    const forBoth = (method: string, path: string, run: (who: Viewer, call: Call) => unknown): void =>
      on(method, path, "user", async (call) => run(call.user.role === "student" ? { role: "student", id: call.user.id } : { role: "teacher", id: await teacherOf(call) }, call));
    forBoth("GET", "reviews", (who) => reviews.list(who));
    on("POST", "reviews", "student", ({ user, body }) => reviews.add(user.id, body));
    on("PUT", "reviews/*/video", "student", ({ user, params, req }) => {
      if (req.headers["content-type"] !== VIDEO_TYPE) throw new HttpError(415, "not_video", "Chỉ nhận video WebM do trang nộp bài tạo ra.");
      return reviews.receive(user.id, params[0], req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>);
    });
    forBoth("GET", "reviews/*/video", async (who, { params, req }): Promise<Reply> => {
      const file = await reviews.video(who, params[0]);
      return (res) => sendVideo(req, res, file);
    });
    forBoth("DELETE", "reviews/*/video", (who, { params }) => reviews.removeVideo(who, params[0]));
    forBoth("DELETE", "reviews/*", (who, { params }) => reviews.remove(who, params[0]));
    forBoth("POST", "reviews/*/ask", (who, { params, body }) => reviews.askAgain(who, params[0], body));
    forTeacher("PATCH", "reviews/*", (id, { params, body, user }) => reviews.edit(id, params[0], body, user.id));
  }

  on("GET", "admin", "admin", () => admin.overview());
  on("POST", "teachers", "admin", ({ body }) => admin.addTeacher(body));
  on("PATCH", "teachers/*", "admin", ({ params, body }) => admin.renameTeacher(params[0], body));
  on("POST", "teachers/*/password", "admin", ({ params }) => admin.resetPassword(params[0]));

  /** Trả về người dùng nếu được phép, ném lỗi nếu không. */
  const admit = async (access: Access, token: string): Promise<User | null> => {
    if (access === "anyone") return null;
    const user = await auth.whoIs(token);
    if (!user) throw new HttpError(401, "signed_out", "Phiên đăng nhập đã hết. Hãy đăng nhập lại.");
    if (access === "signedIn") return user;
    if (user.mustChangePassword) throw new HttpError(403, "must_change_password", "Hãy đổi mật khẩu tạm trước.");
    if (access === "admin") {
      if (!user.admin) throw new HttpError(403, "wrong_role", ADMIN_ONLY);
    } else if (access !== "user" && user.role !== access)
      throw new HttpError(403, "wrong_role", access === "teacher" ? "Chỉ tài khoản thầy cô làm được việc này." : "Chỉ tài khoản học sinh làm được việc này.");
    return user;
  };
  const answer = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<unknown> => {
    const same = routes.filter((r) => r.path.test(url.pathname));
    const found = same.find((r) => r.method === req.method);
    if (!found) throw same.length ? new HttpError(405, "bad_method", "Không hỗ trợ cách gọi này.") : notFound("Không có đường dẫn này.");
    if (req.method !== "GET") refuseOtherSites(req);
    const token = cookieOf(req, cookie) ?? "", user = await admit(found.access, token);
    const hasBody = req.method === "POST" || req.method === "PATCH";
    const forwarded = behindFrontend ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim() : "";
    return found.run({
      get user() { if (!user) throw new Error("Đường dẫn này không yêu cầu đăng nhập"); return user; },
      req, token, address: forwarded || req.socket.remoteAddress || "?",
      params: found.path.exec(url.pathname)!.slice(1), query: url.searchParams,
      body: hasBody ? await readBody(req, url.pathname === "/api/data" ? DATA_BODY : SMALL_BODY) : undefined,
      signIn: (login) => { setCookie(res, login.token, login.remember ? LONG_LOGIN / 1000 : null); return { user: login.user }; },
      signOut: () => setCookie(res, "", 0),
    });
  };

  const handle = (req: IncomingMessage, res: ServerResponse): boolean => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/")) return false;
    const send = (status: number, body: unknown): void => {
      if (res.destroyed) return;
      res.statusCode = status;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      res.setHeader("x-content-type-options", "nosniff");
      // Bỏ phần thân chưa đọc hết thì không dùng lại kết nối được.
      if (!req.complete) res.setHeader("connection", "close");
      res.end(JSON.stringify(body ?? {}));
    };
    answer(req, res, url).then((body) => { if (typeof body === "function") (body as Reply)(res); else send(200, body); }).catch((e: unknown) => {
      // Thứ vừa kiểm tra xong đã bị xoá ở nơi khác trước khi kịp ghi: khoá ngoại chặn lại.
      if (codeOf(e) === "23503") e = new HttpError(409, "changed", "Dữ liệu vừa được sửa ở nơi khác. Hãy tải lại trang.");
      if (!(e instanceof HttpError)) {
        console.error("Lỗi máy chủ:", req.method, url.pathname, e);
        e = new HttpError(500, "server_error", "Máy chủ gặp lỗi. Hãy thử lại sau.");
      }
      const { status, code, message, retryAfter } = e as HttpError;
      if (retryAfter) res.setHeader("retry-after", String(retryAfter));
      send(status, { error: code, message, ...(retryAfter && { retryAfter }) } satisfies ErrorBody);
    });
    return true;
  };
  return Object.assign(handle, { settled: async () => { await reviews?.settled(); } });
}
