/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { apiUrl, ports } from "./tools/ports.mjs";
import { saveClips } from "./tools/saveClips.mjs";

// Giữ cố định cổng 5178: trình duyệt lưu dữ liệu theo địa chỉ, đổi cổng là mất dữ liệu cũ.
// `npm run demo` dùng cổng riêng và máy chủ riêng, nên thử thoải mái mà không đụng tới kết quả thật.
export default defineConfig(({ mode }) => {
  const demo = mode === "demo", port = ports(demo).web;
  // Trình duyệt chỉ thấy một địa chỉ: /api được chuyển tiếp sang máy chủ, giữ nguyên Host để máy chủ nhận ra lệnh từ trang khác.
  const proxy = { "/api": { target: apiUrl(demo), changeOrigin: false, xfwd: true } };
  return {
    plugins: mode === "test" ? [] : [saveClips(fileURLToPath(new URL("../clips", import.meta.url)))],
    // Chỉ cho đọc giao diện và phần dùng chung; mã máy chủ và dữ liệu thì không.
    server: { port, strictPort: true, proxy, fs: { allow: [".", "../shared"] } },
    preview: { port, strictPort: true, proxy },
    build: { target: "es2022" },
    // Vitest mặc định đọc CSS thành rỗng; bài đo tương phản cần màu thật.
    test: { css: { include: /themes\.css/ } },
  };
});
