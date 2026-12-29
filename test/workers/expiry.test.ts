import { reset, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import schemaSql from "../../migrations/0001_init.sql?raw";
import {
  createQuiz,
  createRoom,
  get,
  hostAction,
  joinRoom,
  roomState,
  roomStub,
  runSchema,
  sampleQuiz,
} from "../helpers";

beforeEach(async () => {
  await reset();
  await runSchema(schemaSql);
});

/** Chờ tới khi predicate đúng (alarm của Miniflare chạy theo thời gian thật). */
async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 15_000): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return predicate();
}

/** Tạo phòng với thời hạn ngắn (qua route nội bộ của DO) để kiểm thử hết hạn. */
async function createShortLivedRoom(code: string, ttlMs = 1_000) {
  const stub = roomStub(code);
  const res = await stub.fetch(
    new Request("http://room/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code,
        quizId: "quiz-ttl",
        questions: sampleQuiz.questions,
        hostToken: "host-ttl",
        ttlMs,
      }),
    }),
  );
  expect(res.status).toBe(200);
  const joined = await joinRoom(code, { nickname: "Minh Anh" });
  expect(joined.data.ok).toBe(true);
  return { code, stub, player: joined.data };
}

describe("hết hạn phòng (1 giờ)", () => {
  it("phòng quá hạn không join lại được và alarm tự xóa dữ liệu", async () => {
    const { code, stub } = await createShortLivedRoom("990001", 1_000);
    expect((await roomState(code)).status).toBe("lobby");

    // Chờ vượt qua TTL ngắn (1 giây), sau đó gọi alarm nếu Miniflare chưa kịp bắn.
    await new Promise((resolve) => setTimeout(resolve, 1_150));
    await runDurableObjectAlarm(stub);

    // Trạng thái đã bị xóa: không còn câu hỏi, không còn người chơi.
    const state = await roomState(code);
    expect(state.status).toBeNull();
    expect(state.players).toHaveLength(0);
    expect(state.questions).toBe(0);

    // Không join lại được sau khi hết hạn.
    const join = await joinRoom(code, { nickname: "Bạn mới" });
    expect(join.data.ok).toBe(false);
    expect(join.data.code).toBe("ROOM_NOT_FOUND");
  }, 15_000);

  it("phòng đã hết hạn gửi room:closed cho WebSocket đang mở và quiz trong D1 giữ nguyên", async () => {
    const quizId = await createQuiz();
    const code = "990002";
    const stub = roomStub(code);
    const res = await stub.fetch(
      new Request("http://room/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code,
          quizId,
          questions: sampleQuiz.questions,
          hostToken: "host-ttl-ws",
          ttlMs: 1_000,
        }),
      }),
    );
    expect(res.status).toBe(200);

    const wsRes = await stub.fetch(
      new Request(`http://room/ws?token=host:host-ttl-ws`, {
        headers: { Upgrade: "websocket" },
      }),
    );
    expect(wsRes.status).toBe(101);
    const ws = wsRes.webSocket;
    expect(ws).toBeDefined();
    ws!.accept();

    const received: string[] = [];
    ws!.addEventListener("message", (event) => {
      if (typeof event.data === "string") received.push(event.data);
    });

    await new Promise((resolve) => setTimeout(resolve, 1_150));
    await runDurableObjectAlarm(stub);

    const closed = await waitFor(
      async () =>
        received.some((raw) => {
          try {
            const msg = JSON.parse(raw) as { type?: string };
            return msg.type === "room:closed";
          } catch {
            return false;
          }
        }),
      5_000,
    );
    expect(closed).toBe(true);
    expect((await roomState(code)).status).toBeNull();
    // Quiz gốc trong D1 vẫn còn nguyên.
    const quizAfter = await get<{ ok: boolean; quiz: { id: string } }>(`/api/quizzes/${quizId}`);
    expect(quizAfter.status).toBe(200);
    expect(quizAfter.data.quiz.id).toBe(quizId);
  }, 15_000);
});

describe("tự hiện đáp án khi hết giờ", () => {
  it("hết thời gian câu hỏi mà host chưa bấm thì alarm tự chuyển sang reveal", async () => {
    const quizId = await createQuiz({
      title: "Quiz ngắn",
      questions: [
        {
          content: "Câu hỏi 5 giây?",
          options: ["A", "B", "C", "D"],
          correctIndex: 0,
          timeLimitSec: 5,
        },
      ],
    });
    const room = await createRoom(quizId);
    await joinRoom(room.code, { nickname: "Minh Anh" });
    expect((await hostAction(room.code, "start", room.hostToken)).status).toBe(200);
    expect((await roomState(room.code)).status).toBe("question");

    const revealed = await waitFor(async () => (await roomState(room.code)).status === "reveal");
    expect(revealed).toBe(true);
  }, 20_000);
});
