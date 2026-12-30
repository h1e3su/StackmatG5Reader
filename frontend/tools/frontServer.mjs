/** Phục vụ bản đã build và chuyển /api sang máy chủ dữ liệu, để trình duyệt chỉ thấy một địa chỉ. */
import { createReadStream, statSync } from "node:fs";
import { createServer, request } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json", ".wasm": "application/wasm",
};
const CSP = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
export const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
const plain = (res, status, message) => res.writeHead(status, { "content-type": "text/plain; charset=utf-8" }).end(message);

/**
 * @param {{ dist: string, api: string, behindProxy?: boolean }} options
 * behindProxy: đứng sau proxy https nên tin X-Forwarded-For của nó. Không thì ghi đè, để người dùng không tự khai địa chỉ được.
 */
export function frontServer({ dist, api, behindProxy = false }) {
  const root = resolve(dist), target = new URL(api);
  const forward = (req, res) => {
    const from = (behindProxy && req.headers["x-forwarded-for"]) || req.socket.remoteAddress;
    const out = request({ host: target.hostname, port: target.port, method: req.method, path: req.url, headers: { ...req.headers, "x-forwarded-for": from } }, (answer) => {
      res.writeHead(answer.statusCode, answer.headers);
      answer.on("error", () => res.destroy()).pipe(res);
    });
    out.on("error", () => { if (res.headersSent) res.destroy(); else plain(res, 502, "Máy chủ dữ liệu không trả lời."); });
    res.on("close", () => out.destroy());
    req.pipe(out);
  };
  return createServer((req, res) => {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "same-origin");
    res.setHeader("content-security-policy", CSP);
    let path;
    try { path = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
    catch { return plain(res, 400, "Địa chỉ không hợp lệ"); }
    if (path === "/api" || path.startsWith("/api/")) return forward(req, res);
    if (req.method !== "GET" && req.method !== "HEAD") return plain(res, 405, "Chỉ hỗ trợ GET");
    path = resolve(join(root, path));
    if (path === root) path = join(root, "index.html");
    if (!path.startsWith(root + sep) || !isFile(path)) return plain(res, 404, "Không có trang này");
    res.setHeader("content-type", TYPES[extname(path)] ?? "application/octet-stream");
    // Tên file trong assets/ có mã băm nội dung nên giữ mãi được; index.html thì luôn hỏi lại.
    res.setHeader("cache-control", path.startsWith(join(root, "assets") + sep) ? "public, max-age=31536000, immutable" : "no-cache");
    if (req.method === "HEAD") return res.end();
    createReadStream(path).on("error", () => res.destroy()).pipe(res);
  });
}
