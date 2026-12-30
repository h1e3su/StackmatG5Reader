import type { AdminOverview, Changes, Classroom, ErrorBody, Feedback, Homework, NewHomework, NewPassword, NewReview, Pulled, Pushed, ReviewList, StudentResults, User } from "./api";

/** offline: không nối được máy chủ. signedOut: phiên đăng nhập đã hết. */
export type ApiFailure = "offline" | "signedOut" | "refused" | "server";
export class ApiError extends Error {
  constructor(
    readonly kind: ApiFailure,
    message: string,
    /** Mã lỗi của máy chủ, ví dụ "wrong_password". */
    readonly code = "",
    /** Số giây phải chờ rồi mới được thử lại. */
    readonly retryAfter = 0,
  ) {
    super(message);
  }
}
const OFFLINE = "Không nối được máy chủ. Hãy kiểm tra mạng, hoặc xem máy chủ có đang chạy không.";
/** Video vài MB qua mạng chậm mất lâu hơn nhiều so với một yêu cầu thường. */
const TIMEOUT = 20_000, UPLOAD_TIMEOUT = 10 * 60_000;
const at = (id: string): string => encodeURIComponent(id);

/** Gọi máy chủ. Khoá đăng nhập nằm trong cookie mà trang web không đọc được, nên ở đây không có gì để giữ. */
export class ApiClient {
  constructor(private readonly send: typeof fetch = (...args) => fetch(...args)) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.send(`/api/${path}`, {
        method, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(body instanceof Blob ? UPLOAD_TIMEOUT : TIMEOUT),
        ...(body instanceof Blob ? { headers: { "content-type": body.type }, body }
          : body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
    } catch { throw new ApiError("offline", OFFLINE); }
    let answer: unknown;
    try { answer = await res.json(); } catch { answer = null; }
    // Không phải JSON: đang nói chuyện với máy chủ khác, hoặc proxy báo máy chủ đã tắt.
    if (answer === null || typeof answer !== "object") throw new ApiError("offline", OFFLINE);
    if (res.ok) return answer as T;
    const { error = "", message = "Máy chủ gặp lỗi. Hãy thử lại sau.", retryAfter = 0 } = answer as Partial<ErrorBody>;
    throw new ApiError(error === "signed_out" ? "signedOut" : res.status >= 500 ? "server" : "refused", message, error, retryAfter);
  }

  me = (): Promise<{ user: User | null }> => this.call("GET", "me");
  login = (username: string, password: string, remember: boolean): Promise<{ user: User }> =>
    this.call("POST", "login", { username, password, remember });
  logout = (): Promise<unknown> => this.call("POST", "logout", {});
  forgot = (username: string): Promise<unknown> => this.call("POST", "forgot", { username });
  changePassword = (current: string, next: string): Promise<{ user: User }> => this.call("POST", "password", { current, next });

  pull = (user: string, rev: number | null): Promise<Pulled> => this.call("GET", `data?user=${at(user)}${rev === null ? "" : `&rev=${rev}`}`);
  push = (user: string, rev: number, changes: Changes): Promise<Pushed> => this.call("POST", "data", { user, rev, changes });

  homework = (): Promise<Homework[]> => this.call("GET", "homework");
  /** Bài giải nộp bằng video. @param teacher như ở hàm `teacher`; học sinh thì luôn là null */
  reviews(teacher: string | null) {
    const who = teacher === null ? "" : `?teacher=${at(teacher)}`, path = (rest = ""): string => `reviews${rest}${who}`;
    return {
      list: () => this.call<ReviewList>("GET", path()),
      add: (review: NewReview) => this.call<{ id: string }>("POST", path(), review),
      upload: (id: string, video: Blob) => this.call("PUT", path(`/${at(id)}/video`), video),
      videoUrl: (id: string) => `/api/${path(`/${at(id)}/video`)}`,
      ask: (id: string, consent: boolean) => this.call("POST", path(`/${at(id)}/ask`), { consent }),
      edit: (id: string, feedback: Feedback | null) => this.call("PATCH", path(`/${at(id)}`), { feedback }),
      remove: (id: string) => this.call("DELETE", path(`/${at(id)}`)),
      removeVideo: (id: string) => this.call("DELETE", path(`/${at(id)}/video`)),
      allow: (studentId: string, allowed: boolean) => this.call(allowed ? "PUT" : "DELETE", `students/${at(studentId)}/ai${who}`),
    };
  }
  /** Việc ở lớp học. @param teacher thầy cô mà quản trị đang làm thay, null là chính người đăng nhập */
  teacher(teacher: string | null) {
    const call = <T>(method: string, path: string, body?: unknown): Promise<T> =>
      this.call(method, teacher === null ? path : `${path}?teacher=${at(teacher)}`, body);
    return {
      classroom: () => call<Classroom>("GET", "classroom"),
      addClass: (name: string) => call<{ id: string }>("POST", "classes", { name }),
      renameClass: (id: string, name: string) => call("PATCH", `classes/${at(id)}`, { name }),
      removeClass: (id: string) => call("DELETE", `classes/${at(id)}`),
      join: (classId: string, studentId: string) => call("PUT", `classes/${at(classId)}/students/${at(studentId)}`),
      leave: (classId: string, studentId: string) => call("DELETE", `classes/${at(classId)}/students/${at(studentId)}`),
      addStudent: (name: string, username: string, classId: string | null) => call<NewPassword>("POST", "students", { name, username, classId }),
      renameStudent: (id: string, name: string) => call("PATCH", `students/${at(id)}`, { name }),
      resetPassword: (id: string) => call<NewPassword>("POST", `students/${at(id)}/password`, {}),
      results: (id: string) => call<StudentResults>("GET", `students/${at(id)}/results`),
      addHomework: (classId: string, homework: NewHomework) => call<{ id: string }>("POST", `classes/${at(classId)}/homework`, homework),
      removeHomework: (id: string) => call("DELETE", `homework/${at(id)}`),
    };
  }

  admin = (): Promise<AdminOverview> => this.call("GET", "admin");
  addTeacher = (name: string, username: string): Promise<NewPassword> => this.call("POST", "teachers", { name, username });
  renameTeacher = (id: string, name: string): Promise<unknown> => this.call("PATCH", `teachers/${at(id)}`, { name });
  resetTeacher = (id: string): Promise<NewPassword> => this.call("POST", `teachers/${at(id)}/password`, {});
}
export type TeacherApi = ReturnType<ApiClient["teacher"]>;
export type ReviewApi = ReturnType<ApiClient["reviews"]>;
