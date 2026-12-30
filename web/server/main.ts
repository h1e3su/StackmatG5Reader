/**
 * Máy chủ thật: phục vụ bản đã build trong dist/ và /api, chỉ nghe ở máy này.
 * Muốn đưa lên mạng: đặt một proxy https (ví dụ Caddy) trên cùng máy, trỏ vào cổng này, và đặt CUBETIMER_PROXY=1.
 */
import { createReadStream, statSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { realReviewer } from "./aiKey.ts";
import { createApi } from "./app.ts";
import { openDb } from "./db.ts";
import { DB_PATH, VIDEO_DIR } from "./paths.ts";

const dist = resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const port = Number(process.env.PORT || 5178), behindProxy = process.env.CUBETIMER_PROXY === "1";
const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json", ".wasm": "application/wasm",
};
const isFile = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
const plain = (res: ServerResponse, status: number, message: string): void => {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8" }).end(message);
};

if (!isFile(join(dist, "index.html"))) {
  console.error("Chưa có bản build. Hãy chạy: npm run build");
  process.exit(1);
}
const db = openDb(DB_PATH), reviewer = realReviewer(), api = createApi({ db, behindProxy, reviews: { folder: VIDEO_DIR, reviewer } });
if (!db.prepare("SELECT 1 FROM users WHERE role = 'teacher' LIMIT 1").get()) console.log("Chưa có tài khoản thầy cô. Tạo bằng lệnh: npm run teacher:add");

const server = createServer((req, res) => {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "same-origin");
  res.setHeader("content-security-policy",
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  if (api(req, res)) return;
  if (req.method !== "GET" && req.method !== "HEAD") return plain(res, 405, "Chỉ hỗ trợ GET");
  let path: string;
  try { path = resolve(join(dist, decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname))); }
  catch { return plain(res, 400, "Địa chỉ không hợp lệ"); }
  if (path === dist) path = join(dist, "index.html");
  if (!path.startsWith(dist + sep) || !isFile(path)) return plain(res, 404, "Không có trang này");
  res.setHeader("content-type", TYPES[extname(path)] ?? "application/octet-stream");
  // Tên file trong assets/ có mã băm nội dung nên giữ mãi được; index.html thì luôn hỏi lại.
  res.setHeader("cache-control", path.startsWith(join(dist, "assets") + sep) ? "public, max-age=31536000, immutable" : "no-cache");
  if (req.method === "HEAD") return res.end();
  createReadStream(path).on("error", () => res.destroy()).pipe(res);
});
server.listen(port, "localhost", () => console.log(`Cube Timer: http://localhost:${port}\nDữ liệu: ${DB_PATH}\nAI nhận xét video: ${reviewer.ready() ? reviewer.name : "chưa có khoá, thầy cô tự nhận xét (thêm bằng: npm run ai:key)"}`));
