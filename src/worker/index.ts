import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./env";
import { Room } from "./room";
import { quizRoutes } from "./routes/quizzes";
import { roomRoutes } from "./routes/rooms";

export { Room };

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", cors());

app.get("/api/health", (c) => c.json({ ok: true, name: "litquiz", time: Date.now() }));

app.route("/api/quizzes", quizRoutes);
app.route("/api/rooms", roomRoutes);

app.notFound((c) =>
  c.json({ ok: false, code: "NOT_FOUND", message: "Không tìm thấy endpoint" }, 404),
);

app.onError((err, c) => {
  console.error("unhandled error:", err);
  return c.json({ ok: false, code: "SERVER_ERROR", message: "Lỗi server" }, 500);
});

export default app;
