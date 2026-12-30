/** Chạy máy chủ và giao diện cùng lúc trong một cửa sổ: node tools/both.mjs dev | demo | start */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const mode = process.argv[2], VITE = "node_modules/vite/bin/vite.js";
const commands = {
  dev: { backend: ["src/main.ts"], frontend: [VITE] },
  demo: { backend: ["src/main.ts", "--demo"], frontend: [VITE, "--mode", "demo"] },
  start: { backend: ["src/main.ts"], frontend: ["tools/serve.mjs"] },
}[mode];
const folder = (name) => fileURLToPath(new URL(`../${name}/`, import.meta.url));
if (!commands) {
  console.error("Dùng: npm run dev, npm run demo hoặc npm start");
  process.exit(1);
}
if (!["backend", "frontend"].every((name) => existsSync(`${folder(name)}node_modules`))) {
  console.error("Chưa cài thư viện. Hãy chạy: npm run setup");
  process.exit(1);
}
// Gọi thẳng node chứ không qua npm, để tắt là tắt hẳn, không còn tiến trình con chạy ngầm.
const run = (name) => spawn(process.execPath, commands[name], { cwd: folder(name), stdio: "inherit" });
const backend = run("backend"), frontend = run("frontend");
let stopping = false;
const stop = (code) => {
  stopping = true;
  process.exitCode ??= code;
  backend.kill();
  frontend.kill();
};
// Không có máy chủ thì vẫn bấm giờ và xem công thức được, nên giao diện chạy tiếp.
backend.on("exit", (code) => { if (!stopping) console.error(`\nMáy chủ dữ liệu đã dừng (mã ${code}). Trang vẫn dùng được nhưng không đăng nhập được.\n`); });
frontend.on("exit", (code) => stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
