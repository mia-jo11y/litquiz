import { Hono } from "hono";
import { quizInputSchema, type QuestionInput } from "../../shared/schemas";
import { checkAdmin } from "../auth";
import type { Env } from "../env";

export const roomRoutes = new Hono<{ Bindings: Env }>();

function isRoomCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

function roomStub(env: Env, code: string) {
  return env.ROOM.get(env.ROOM.idFromName(code));
}

async function readQuestionsFromD1(
  db: D1Database,
  quizId: string,
): Promise<QuestionInput[]> {
  const rows = await db.prepare(
    `SELECT content, options, correct_index, time_limit_sec
       FROM question WHERE quiz_id = ? ORDER BY position ASC`,
  )
    .bind(quizId)
    .all<{ content: string; options: string; correct_index: number; time_limit_sec: number }>();

  return rows.results.map((row) => ({
    content: row.content,
    options: JSON.parse(row.options) as string[],
    correctIndex: row.correct_index,
    timeLimitSec: row.time_limit_sec,
  }));
}

/* Tạo phòng: admin. */
roomRoutes.post("/", async (c) => {
  const authError = checkAdmin(c.env, c.req.raw);
  if (authError) {
    return c.json({ ok: false, code: "FORBIDDEN", message: authError }, 401);
  }

  const body = (await c.req.json().catch(() => null)) as { quizId?: unknown } | null;
  const quizId = typeof body?.quizId === "string" ? body.quizId : null;
  if (!quizId) {
    return c.json({ ok: false, code: "VALIDATION", message: "Thiếu quizId" }, 400);
  }

  const quiz = await c.env.DB.prepare("SELECT id, title FROM quiz WHERE id = ?")
    .bind(quizId)
    .first<{ id: string; title: string }>();
  if (!quiz) {
    return c.json({ ok: false, code: "NOT_FOUND", message: "Không tìm thấy quiz" }, 404);
  }

  const rawQuestions = await readQuestionsFromD1(c.env.DB, quizId);
  const parsed = quizInputSchema.safeParse({ title: quiz.title, questions: rawQuestions });
  if (!parsed.success) {
    return c.json(
      {
        ok: false,
        code: "VALIDATION",
        message: parsed.error.issues[0]?.message ?? "Quiz không hợp lệ",
      },
      400,
    );
  }

  // Tìm mã 6 số còn trống (không trùng phòng đang hoạt động).
  const hostToken = crypto.randomUUID();
  for (let attempt = 0; attempt < 25; attempt++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const stub = roomStub(c.env, code);

    const check = await stub.fetch("http://room/check", { method: "POST" });
    const checkBody = (await check.json()) as { free?: boolean };
    if (!checkBody.free) continue;

    const create = await stub.fetch("http://room/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code,
        quizId,
        questions: parsed.data.questions,
        hostToken,
      }),
    });
    if (!create.ok) continue;

    const created = (await create.json()) as { expiresAt?: number };
    return c.json(
      { ok: true, code, hostToken, expiresAt: created.expiresAt ?? null },
      201,
    );
  }

  return c.json(
    { ok: false, code: "NO_CODE", message: "Không tìm được mã phòng trống, thử lại" },
    503,
  );
});

/* Vào phòng: khách, không cần mật khẩu. */
roomRoutes.post("/:code/join", async (c) => {
  const code = c.req.param("code");
  if (!isRoomCode(code)) {
    return c.json({ ok: false, code: "BAD_CODE", message: "Mã phòng phải có 6 chữ số" }, 400);
  }
  const body = (await c.req.json().catch(() => null)) as
    | { nickname?: unknown; token?: unknown }
    | null;
  const nickname = typeof body?.nickname === "string" ? body.nickname : "";
  const token = typeof body?.token === "string" ? body.token : undefined;

  const response = await roomStub(c.env, code).fetch("http://room/join", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nickname, token }),
  });
  // DO trả về { ok, data: {...} } cho đường nội bộ; API công khai trả phẳng
  // { ok, token, playerId, nickname } để client không phải đoán cấu trúc.
  const data = (await response.json()) as {
    ok?: boolean;
    data?: { token?: string; playerId?: string; nickname?: string };
    code?: string;
    message?: string;
  };
  if (data.ok && data.data?.token && data.data.playerId) {
    return c.json(
      {
        ok: true,
        token: data.data.token,
        playerId: data.data.playerId,
        nickname: data.data.nickname ?? "",
      },
      200,
    );
  }
  return c.json(
    { ok: false, code: data.code ?? "ERROR", message: data.message ?? "Không vào được phòng" },
    (response.status as number) >= 400 ? (response.status as 400) : 400,
  );
});

/* Nâng cấp WebSocket: host hoặc player token. */
roomRoutes.get("/:code/ws", async (c) => {
  const code = c.req.param("code");
  if (!isRoomCode(code)) {
    return c.json({ ok: false, code: "BAD_CODE", message: "Mã phòng phải có 6 chữ số" }, 400);
  }
  if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
    return c.json(
      { ok: false, code: "UPGRADE_REQUIRED", message: "Cần kết nối WebSocket" },
      426,
    );
  }
  return roomStub(c.env, code).fetch(c.req.raw);
});
