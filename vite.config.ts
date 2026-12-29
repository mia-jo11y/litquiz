import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/client",
    // Không dọn thư mục khi watch: wrangler đang phục vụ chính thư mục này,
    // xóa nó giữa chừng sẽ làm mất asset (404) và giết dev server.
    // Build production dùng cờ --emptyOutDir để vẫn dọn sạch.
    emptyOutDir: false,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
