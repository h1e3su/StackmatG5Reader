/** Lỗi có chủ ý gửi về trình duyệt. Mọi lỗi khác đều thành 500 và không lộ chi tiết. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number | undefined;
  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}
export const badRequest = (message: string): HttpError => new HttpError(400, "bad_request", message);
/** Cũng dùng khi thứ đó có thật nhưng thuộc người khác, để không lộ là nó tồn tại. */
export const notFound = (message: string): HttpError => new HttpError(404, "not_found", message);
