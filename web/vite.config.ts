/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { api } from "./server/vitePlugin.ts";
import { saveClips } from "./tools/saveClips.mjs";

// Giữ cố định cổng 5178: trình duyệt lưu dữ liệu theo địa chỉ, đổi cổng là mất dữ liệu cũ.
// `npm run demo` dùng cổng và file dữ liệu riêng, nên thử thoải mái mà không đụng tới kết quả thật.
export default defineConfig(({ mode }) => {
  const demo = mode === "demo", port = demo ? 5188 : 5178;
  return {
    plugins: mode === "test" ? [] : [api(demo), saveClips(fileURLToPath(new URL("../clips", import.meta.url)))],
    server: { port, strictPort: true },
    preview: { port, strictPort: true },
    build: { target: "es2022" },
    // Vitest mặc định đọc CSS thành rỗng; bài đo tương phản cần màu thật.
    test: { css: { include: /themes\.css/ } },
  };
});
