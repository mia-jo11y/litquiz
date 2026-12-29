import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/**
 * Một cấu hình duy nhất cho cả test thuần (tính điểm, schema) và test tích hợp
 * (API + Durable Object). Plugin chạy test trong runtime Workers thật bằng
 * Miniflare, đọc cấu hình từ wrangler.toml để có đúng binding với production.
 */
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.toml" },
      miniflare: {
        // Secret cho test, độc lập với .dev.vars của môi trường dev.
        bindings: { ADMIN_PASSWORD: "test-admin" },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    // Các test dùng chung storage của Miniflare: chạy tuần tự để không
    // canh nhau (reset() giữa các test).
    fileParallelism: false,
  },
});
