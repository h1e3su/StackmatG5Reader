/**
 * Máy chủ dữ liệu: chỉ có /api, chỉ nghe ở máy này. Trình duyệt không gọi thẳng vào đây mà đi qua giao diện (frontend/).
 * `--demo`: cơ sở dữ liệu và thư mục video riêng, có sẵn tài khoản thử, luôn dùng AI giả.
 */
import { createServer } from "node:http";
import { realReviewer } from "./aiKey.ts";
import { createApi } from "./app.ts";
import { connect, SetupError } from "./connect.ts";
import { addDemoAccounts } from "./demo.ts";
import { fakeReviewer } from "./fakeReviewer.ts";
import { DEMO_VIDEO_DIR, VIDEO_DIR } from "./paths.ts";

const demo = process.argv.includes("--demo"), port = Number(process.env.API_PORT || (demo ? 5189 : 5179));
const stop = (message: string): never => {
  console.error(message);
  process.exit(1);
};
const db = await connect(demo).catch((e: unknown) => { if (e instanceof SetupError) return stop(e.message); throw e; });
if (demo) await addDemoAccounts(db);
else if (!await db.get("SELECT 1 FROM users WHERE role = 'teacher' LIMIT 1")) console.log("Chưa có tài khoản thầy cô. Tạo bằng lệnh: npm run teacher:add");

// Bản chạy thử luôn dùng AI giả, kể cả khi máy này có khoá thật.
const reviewer = demo ? fakeReviewer() : realReviewer();
const api = await createApi({ db, behindFrontend: true, https: process.env.CUBETIMER_PROXY === "1", reviews: { folder: demo ? DEMO_VIDEO_DIR : VIDEO_DIR, reviewer } });
const server = createServer((req, res) => {
  if (!api(req, res)) res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Đây là máy chủ dữ liệu, chỉ có /api. Hãy mở trang giao diện.");
});
server.on("error", (e: NodeJS.ErrnoException) => stop(e.code === "EADDRINUSE" ? `Cổng ${port} đang có chương trình khác dùng.` : e.message));
server.listen(port, "127.0.0.1", () => console.log(`Máy chủ dữ liệu: http://127.0.0.1:${port}${demo ? " (bản chạy thử)" : ""}\nAI nhận xét video: ${
  reviewer.ready() ? reviewer.name : "chưa có khoá, thầy cô tự nhận xét (thêm bằng: npm run ai:key)"}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => {
  server.close(() => void db.close().finally(() => process.exit(0)));
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 3000).unref(); // còn ai đang tải dở thì không chờ mãi
});
