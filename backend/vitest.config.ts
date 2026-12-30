import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"], globalSetup: "./tests/postgres.ts",
    // Mỗi lần tạo cơ sở dữ liệu mất nửa giây, máy bận thì vài giây.
    testTimeout: 20_000, hookTimeout: 20_000,
  },
});
