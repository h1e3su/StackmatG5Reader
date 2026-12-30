/**
 * Chạy bản phát hành của giao diện, chỉ nghe ở máy này.
 * Muốn đưa lên mạng: đặt một proxy https (ví dụ Caddy) trên cùng máy, trỏ vào cổng này, và đặt CUBETIMER_PROXY=1 cho cả giao diện lẫn máy chủ.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { frontServer, isFile } from "./frontServer.mjs";
import { apiUrl, ports } from "./ports.mjs";

const dist = fileURLToPath(new URL("../dist", import.meta.url)), port = Number(process.env.PORT || ports(false).web), api = apiUrl(false);
if (!isFile(join(dist, "index.html"))) {
  console.error("Chưa có bản build. Hãy chạy: npm run build");
  process.exit(1);
}
frontServer({ dist, api, behindProxy: process.env.CUBETIMER_PROXY === "1" })
  .on("error", (e) => { console.error(e.code === "EADDRINUSE" ? `Cổng ${port} đang có chương trình khác dùng.` : e.message); process.exit(1); })
  .listen(port, "localhost", () => console.log(`Cube Timer: http://localhost:${port}\nMáy chủ dữ liệu: ${api}`));
