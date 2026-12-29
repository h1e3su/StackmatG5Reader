/** Máy chủ của Vite nhận clip webcam từ trang web và lưu vào thư mục clips của dự án. */
import { createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const LARGEST = 200 * 1024 * 1024;
const stamp = () => {
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
};

/** @param {string} folder thư mục để lưu, tạo ra nếu chưa có */
export function saveClips(folder) {
  const attach = ({ middlewares }) => {
    middlewares.use("/clips", async (req, res) => {
      const answer = (status, body) => { res.statusCode = status; res.setHeader("content-type", "text/plain; charset=utf-8"); res.end(body); };
      // Chỉ nhận từ chính trang này: trang khác mở trong trình duyệt không được ghi file vào máy.
      const { origin, host } = req.headers;
      if (req.method !== "POST") return answer(405, "POST only");
      if (!origin || new URL(origin).host !== host || req.headers["content-type"] !== "video/x-msvideo") return answer(403, "refused");
      const name = `clip_${stamp()}.avi`, path = join(folder, name);
      let size = 0;
      const limit = new Transform({ transform(chunk, _, done) { size += chunk.length; done(size > LARGEST ? new Error("too large") : null, chunk); } });
      try {
        await mkdir(folder, { recursive: true });
        await pipeline(req, limit, createWriteStream(path, { flags: "wx" }));
        answer(201, name);
      } catch (e) {
        if (e.code !== "EEXIST") await unlink(path).catch(() => {}); // bỏ file ghi dở, không đụng clip đã có
        answer(500, String(e.message));
      }
    });
  };
  return { name: "save-clips", configureServer: attach, configurePreviewServer: attach };
}
