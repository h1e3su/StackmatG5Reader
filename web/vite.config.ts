/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import { saveClips } from "./tools/saveClips.mjs";

// Giữ cố định cổng 5178: trình duyệt lưu dữ liệu theo địa chỉ, đổi cổng là mất dữ liệu cũ.
export default defineConfig(({ mode }) => ({
  plugins: mode === "test" ? [] : [saveClips(decodeURIComponent(new URL("../clips", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1"))],
  server: { port: 5178, strictPort: true },
  preview: { port: 5178, strictPort: true },
  build: { target: "es2022" },
  // Vitest mặc định đọc CSS thành rỗng; bài đo tương phản cần màu thật.
  test: { css: { include: /themes\.css/ } },
}));
