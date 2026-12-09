import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup.ts"],
    // เรียก route handler ตรงๆ กับ Postgres จริง: ให้เวลา transaction/concurrency พอ
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
