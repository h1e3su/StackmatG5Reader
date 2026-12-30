/** Các đường dẫn /api. Mỗi đường dẫn phải khai báo ai được gọi; quyền được kiểm tra ở đây, trước khi chạy. */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ErrorBody, User } from "../src/models/account/api.ts";
import { Auth, type AuthOptions, type Login, LONG_LOGIN } from "./auth.ts";
import { ClassroomStore } from "./classroom.ts";
import { object, text, whole } from "./clean.ts";
import type { Db } from "./db.ts";
import { badRequest, HttpError, notFound } from "./errors.ts";
import { cleanChanges, UserData } from "./userData.ts";

export interface ApiOptions extends AuthOptions {
  db: Db;
  /** Đứng sau proxy https: tin X-Forwarded-For và chỉ gửi cookie qua https. */
  behindProxy?: boolean;
}
/** Trả về false nếu đường dẫn không thuộc /api. */
export type ApiHandler = (req: IncomingMessage, res: ServerResponse) => boolean;

/** anyone: chưa đăng nhập cũng được. signedIn: kể cả khi còn dùng mật khẩu tạm. */
type Access = "anyone" | "signedIn" | "user" | "teacher" | "student";
interface Call {
  /** Người đang đăng nhập. Chỉ đọc được ở đường dẫn không phải "anyone". */
  user: User;
  token: string;
  address: string;
  params: string[];
  query: URLSearchParams;
  body: unknown;
  signIn: (login: Login) => { user: User };
  signOut: () => void;
}
type Handler = (call: Call) => unknown;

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

export function createApi({ db, behindProxy = false, ...options }: ApiOptions): ApiHandler {
  const now = options.now ?? Date.now;
  const auth = new Auth(db, options), data = new UserData(db), classroom = new ClassroomStore(db, auth, data, now);
  // Tiền tố __Host- buộc trình duyệt chỉ nhận cookie qua https và đúng tên miền này.
  const cookie = behindProxy ? "__Host-cubetimer" : "cubetimer_login";
  const setCookie = (res: ServerResponse, value: string, age: number | null): void => {
    res.setHeader("set-cookie", `${cookie}=${value}; Path=/; HttpOnly; SameSite=Strict${behindProxy ? "; Secure" : ""}${age === null ? "" : `; Max-Age=${age}`}`);
  };
  const field = (body: unknown, key: string, what: string): string => text(object(body, "nội dung")[key], what, 1000);

  const routes: { method: string; path: RegExp; access: Access; run: Handler }[] = [];
  /** `*` trong đường dẫn khớp với một mã. */
  const on = (method: string, path: string, access: Access, run: Handler): void => {
    routes.push({ method, path: new RegExp(`^/api/${path.replaceAll("*", "([\\w-]+)")}$`), access, run });
  };

  on("GET", "me", "anyone", ({ token }) => ({ user: auth.whoIs(token) }));
  on("POST", "login", "anyone", async ({ body, address, signIn }) =>
    signIn(await auth.login(field(body, "username", "tên đăng nhập"), field(body, "password", "mật khẩu"), object(body, "nội dung").remember === true, address)));
  on("POST", "logout", "anyone", ({ token, signOut }) => { auth.logout(token); signOut(); });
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

  on("GET", "classroom", "teacher", ({ user }) => classroom.overview(user.id));
  on("POST", "classes", "teacher", ({ user, body }) => classroom.addClass(user.id, body));
  on("PATCH", "classes/*", "teacher", ({ user, params, body }) => classroom.renameClass(user.id, params[0], body));
  on("DELETE", "classes/*", "teacher", ({ user, params }) => classroom.removeClass(user.id, params[0]));
  on("PUT", "classes/*/students/*", "teacher", ({ user, params }) => classroom.join(user.id, params[0], params[1]));
  on("DELETE", "classes/*/students/*", "teacher", ({ user, params }) => classroom.leave(user.id, params[0], params[1]));
  on("POST", "classes/*/homework", "teacher", ({ user, params, body }) => classroom.addHomework(user.id, params[0], body));
  on("DELETE", "homework/*", "teacher", ({ user, params }) => classroom.removeHomework(user.id, params[0]));
  on("POST", "students", "teacher", ({ user, body }) => classroom.addStudent(user.id, body));
  on("PATCH", "students/*", "teacher", ({ user, params, body }) => classroom.renameStudent(user.id, params[0], body));
  on("POST", "students/*/password", "teacher", ({ user, params }) => classroom.resetPassword(user.id, params[0]));
  on("GET", "students/*/results", "teacher", ({ user, params }) => classroom.results(user.id, params[0]));

  /** Trả về người dùng nếu được phép, ném lỗi nếu không. */
  const admit = (access: Access, token: string): User | null => {
    if (access === "anyone") return null;
    const user = auth.whoIs(token);
    if (!user) throw new HttpError(401, "signed_out", "Phiên đăng nhập đã hết. Hãy đăng nhập lại.");
    if (access === "signedIn") return user;
    if (user.mustChangePassword) throw new HttpError(403, "must_change_password", "Hãy đổi mật khẩu tạm trước.");
    if (access !== "user" && user.role !== access)
      throw new HttpError(403, "wrong_role", access === "teacher" ? "Chỉ tài khoản thầy cô làm được việc này." : "Chỉ tài khoản học sinh làm được việc này.");
    return user;
  };
  const answer = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<unknown> => {
    const same = routes.filter((r) => r.path.test(url.pathname));
    const found = same.find((r) => r.method === req.method);
    if (!found) throw same.length ? new HttpError(405, "bad_method", "Không hỗ trợ cách gọi này.") : notFound("Không có đường dẫn này.");
    if (req.method !== "GET") refuseOtherSites(req);
    const token = cookieOf(req, cookie) ?? "", user = admit(found.access, token);
    const hasBody = req.method === "POST" || req.method === "PATCH";
    const forwarded = behindProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim() : "";
    return found.run({
      get user() { if (!user) throw new Error("Đường dẫn này không yêu cầu đăng nhập"); return user; },
      token, address: forwarded || req.socket.remoteAddress || "?",
      params: found.path.exec(url.pathname)!.slice(1), query: url.searchParams,
      body: hasBody ? await readBody(req, url.pathname === "/api/data" ? DATA_BODY : SMALL_BODY) : undefined,
      signIn: (login) => { setCookie(res, login.token, login.remember ? LONG_LOGIN / 1000 : null); return { user: login.user }; },
      signOut: () => setCookie(res, "", 0),
    });
  };

  return (req, res) => {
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
    answer(req, res, url).then((body) => send(200, body), (e: unknown) => {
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
}
