import { Hono } from "hono";
import { quizInputSchema, type Quiz, type QuizListItem } from "../../shared/schemas";
import { checkAdmin } from "../auth";
import type { Env } from "../env";

type Variables = { quizId?: string };

export const quizRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

/* Mọi route quản lý quiz đều yêu cầu mật khẩu admin. */
quizRoutes.use("*", async (c, next) => {
  const error = checkAdmin(c.env, c.req.raw);
  if (error) return c.json({ ok: false, code: "FORBIDDEN", message: error }, 401);
  await next();
});

interface QuestionRow {
  id: string;
  quiz_id: string;
  position: number;
  content: string;
  options: string;
  correct_index: number;
  time_limit_sec: number;
}

quizRoutes.get("/", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT q.id AS id, q.title AS title, q.created_at AS created_at,
            COUNT(qs.id) AS question_count
       FROM quiz q
       LEFT JOIN question qs ON qs.quiz_id = q.id
      GROUP BY q.id
      ORDER BY q.created_at DESC`,
  ).all<{ id: string; title: string; created_at: string; question_count: number }>();

  const items: QuizListItem[] = rows.results.map((row) => ({
    id: row.id,
    title: row.title,
    questionCount: row.question_count,
    createdAt: row.created_at,
  }));
  return c.json({ ok: true, items });
});

quizRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  const quiz = await c.env.DB.prepare("SELECT * FROM quiz WHERE id = ?")
    .bind(id)
    .first<{ id: string; title: string; created_at: string }>();
  if (!quiz) return c.json({ ok: false, code: "NOT_FOUND", message: "Không tìm thấy quiz" }, 404);

  const questionRows = await c.env.DB.prepare(
    "SELECT * FROM question WHERE quiz_id = ? ORDER BY position ASC",
  )
    .bind(id)
    .all<QuestionRow>();

  const result: Quiz = {
    id: quiz.id,
    title: quiz.title,
    createdAt: quiz.created_at,
    questions: questionRows.results.map((row) => ({
      content: row.content,
      options: JSON.parse(row.options) as string[],
      correctIndex: row.correct_index,
      timeLimitSec: row.time_limit_sec,
    })),
  };
  return c.json({ ok: true, quiz: result });
});

quizRoutes.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = quizInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { ok: false, code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" },
      400,
    );
  }
  const quizId = crypto.randomUUID();
  const now = new Date().toISOString();
  const { title, questions } = parsed.data;

  const statements = [
    c.env.DB.prepare("INSERT INTO quiz (id, title, created_at) VALUES (?, ?, ?)").bind(
      quizId,
      title,
      now,
    ),
    ...questions.map((q, index) =>
      c.env.DB.prepare(
        `INSERT INTO question (id, quiz_id, position, content, options, correct_index, time_limit_sec)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        quizId,
        index,
        q.content,
        JSON.stringify(q.options),
        q.correctIndex,
        q.timeLimitSec,
      ),
    ),
  ];
  await c.env.DB.batch(statements);
  return c.json({ ok: true, id: quizId }, 201);
});

quizRoutes.put("/:id", async (c) => {
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT id FROM quiz WHERE id = ?")
    .bind(id)
    .first();
  if (!existing) return c.json({ ok: false, code: "NOT_FOUND", message: "Không tìm thấy quiz" }, 404);

  const body = await c.req.json().catch(() => null);
  const parsed = quizInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { ok: false, code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" },
      400,
    );
  }
  const { title, questions } = parsed.data;

  // Thay toàn bộ câu hỏi: xóa cũ rồi chèn lại theo position mới.
  const statements = [
    c.env.DB.prepare("UPDATE quiz SET title = ? WHERE id = ?").bind(title, id),
    c.env.DB.prepare("DELETE FROM question WHERE quiz_id = ?").bind(id),
    ...questions.map((q, index) =>
      c.env.DB.prepare(
        `INSERT INTO question (id, quiz_id, position, content, options, correct_index, time_limit_sec)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        id,
        index,
        q.content,
        JSON.stringify(q.options),
        q.correctIndex,
        q.timeLimitSec,
      ),
    ),
  ];
  await c.env.DB.batch(statements);
  return c.json({ ok: true, id });
});

quizRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT id FROM quiz WHERE id = ?")
    .bind(id)
    .first();
  if (!existing) return c.json({ ok: false, code: "NOT_FOUND", message: "Không tìm thấy quiz" }, 404);

  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM question WHERE quiz_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM quiz WHERE id = ?").bind(id),
  ]);
  return c.json({ ok: true, id });
});
