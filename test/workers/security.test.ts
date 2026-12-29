import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import schemaSql from "../../migrations/0001_init.sql?raw";
import {
  createQuiz,
  createRoom,
  hostAction,
  joinRoom,
  makeRoomWithPlayer,
  roomState,
  roomStub,
  runSchema,
  sampleQuiz,
} from "../helpers";

beforeEach(async () => {
  await reset();
  await runSchema(schemaSql);
});

async function connectWs(code: string, tokenParam: string) {
  const res = await roomStub(code).fetch(
    new Request(`http://room/ws?token=${encodeURIComponent(tokenParam)}`, {
      headers: { Upgrade: "websocket" },
    }),
  );
  if (res.status !== 101 || !res.webSocket) {
    return { status: res.status, ws: null as WebSocket | null, messages: [] as unknown[] };
  }
  const ws = res.webSocket;
  const messages: unknown[] = [];
  ws.addEventListener("message", (event) => {
    if (typeof event.data === "string") {
      try {
        messages.push(JSON.parse(event.data));
      } catch {
        messages.push(event.data);
      }
    }
  });
  ws.accept();
  return { status: res.status, ws, messages };
}

async function waitForMessage<T = Record<string, unknown>>(
  messages: unknown[],
  predicate: (msg: Record<string, unknown>) => boolean,
  timeoutMs = 3_000,
): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = messages.find(
      (m) => m && typeof m === "object" && predicate(m as Record<string, unknown>),
    );
    if (found) return found as T;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Không nhận được message mong đợi. Đã nhận: ${JSON.stringify(messages)}`);
}

describe("kiểm tra bảo mật theo luật bắt buộc", () => {
  it("không gửi đáp án đúng hoặc token qua WebSocket trước khi reveal", async () => {
    const room = await makeRoomWithPlayer("Minh Anh");
    const playerConn = await connectWs(room.code, `player:${room.player.token}`);
    expect(playerConn.status).toBe(101);

    const stateMsg = await waitForMessage<Record<string, unknown>>(
      playerConn.messages,
      (m) => m.type === "room:state",
    );
    expect(JSON.stringify(stateMsg)).not.toContain(room.hostToken);
    expect(JSON.stringify(stateMsg)).not.toContain(room.player.token);

    const lobbyMsg = await waitForMessage<Record<string, unknown>>(
      playerConn.messages,
      (m) => m.type === "lobby:players",
    );
    expect(JSON.stringify(lobbyMsg)).not.toContain(room.player.token);

    await hostAction(room.code, "start", room.hostToken);
    const showMsg = await waitForMessage<{ type: string; question: Record<string, unknown> }>(
      playerConn.messages,
      (m) => m.type === "question:show",
    );
    expect(showMsg.question).not.toHaveProperty("correctIndex");

    // Reconnect giữa câu hỏi cũng không được lộ đáp án.
    const reconnectConn = await connectWs(room.code, `player:${room.player.token}`);
    const showOnReconnect = await waitForMessage<{
      type: string;
      question: Record<string, unknown>;
    }>(reconnectConn.messages, (m) => m.type === "question:show");
    expect(showOnReconnect.question).not.toHaveProperty("correctIndex");

    playerConn.ws?.close();
    reconnectConn.ws?.close();
  });

  it("chặn người chơi gửi lệnh host:* và từ chối token giả khi upgrade WS", async () => {
    const room = await makeRoomWithPlayer("Minh Anh");

    const badHost = await connectWs(room.code, "host:sai-token");
    expect(badHost.status).toBe(401);

    const badPlayer = await connectWs(room.code, "player:sai-token");
    expect(badPlayer.status).toBe(401);

    const missing = await connectWs(room.code, "");
    expect(missing.status).toBe(401);

    const playerConn = await connectWs(room.code, `player:${room.player.token}`);
    expect(playerConn.status).toBe(101);

    for (const type of ["host:start", "host:reveal", "host:next"] as const) {
      playerConn.ws!.send(JSON.stringify({ type }));
      const err = await waitForMessage<{ type: string; code: string }>(
        playerConn.messages,
        (m) => m.type === "error",
      );
      expect(err.code).toBe("FORBIDDEN");
      playerConn.messages.length = 0;
    }

    // Phòng vẫn phải ở lobby.
    expect((await roomState(room.code)).status).toBe("lobby");
    playerConn.ws?.close();
  });

  it("từ chối tin nhắn WS sai định dạng, quá lớn, hoặc lựa chọn ngoài phạm vi", async () => {
    const room = await makeRoomWithPlayer("Minh Anh");
    const playerConn = await connectWs(room.code, `player:${room.player.token}`);

    const badPayloads = [
      "khong-phai-json",
      JSON.stringify({ type: "unknown:event" }),
      JSON.stringify({ type: "player:answer", questionIndex: 0, choice: 99 }),
      JSON.stringify({ type: "player:answer", questionIndex: -1, choice: 0 }),
      "x".repeat(3_000),
    ];

    for (const payload of badPayloads) {
      playerConn.messages.length = 0;
      playerConn.ws!.send(payload);
      const err = await waitForMessage<{ type: string; code: string }>(
        playerConn.messages,
        (m) => m.type === "error",
      );
      expect(err.code).toBe("BAD_MESSAGE");
    }

    playerConn.ws?.close();
  });

  it("từ chối câu trả lời trễ sau khi hết giờ", async () => {
    const quizId = await createQuiz({
      title: "Quiz 5s",
      questions: [
        { ...sampleQuiz.questions[0]!, timeLimitSec: 5 },
      ],
    });
    const room = await createRoom(quizId);
    const joined = await joinRoom(room.code, { nickname: "Trễ" });
    await hostAction(room.code, "start", room.hostToken);

    // Chờ vượt quá 5 giây để quá thời gian trả lời.
    await new Promise((resolve) => setTimeout(resolve, 5_150));

    const res = await roomStub(room.code).fetch(
      new Request("http://room/answer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: joined.data.playerId, questionIndex: 0, choice: 1 }),
      }),
    );
    const data = (await res.json()) as { ok: boolean; code: string };
    expect(data.ok).toBe(false);
    // Tùy alarm đã bắn reveal trước hay chưa: TIME_UP hoặc NOT_IN_QUESTION đều bị từ chối.
    expect(["TIME_UP", "NOT_IN_QUESTION"]).toContain(data.code);
  }, 15_000);

  it("50 người chơi trả lời đồng thời qua WebSocket không mất câu nào", async () => {
    const quizId = await createQuiz();
    const room = await createRoom(quizId);

    const players = await Promise.all(
      Array.from({ length: 50 }, (_, i) => joinRoom(room.code, { nickname: `HS ${i + 1}` })),
    );
    for (const p of players) expect(p.data.ok).toBe(true);

    const conns = await Promise.all(
      players.map((p) => connectWs(room.code, `player:${p.data.token}`)),
    );
    for (const c of conns) expect(c.status).toBe(101);

    await hostAction(room.code, "start", room.hostToken);

    // Cả 50 client gửi đáp án cùng lúc.
    await Promise.all(
      conns.map((c, i) => {
        const choice = i % 4;
        c.ws!.send(JSON.stringify({ type: "player:answer", questionIndex: 0, choice }));
      }),
    );

    // Đợi một chút để DO xử lý toàn bộ tin nhắn WS trước khi reveal.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await hostAction(room.code, "reveal", room.hostToken);

    const state = await roomState(room.code);
    const results = (
      state as unknown as { lastReveal: { results: { choice: number | null; correct: boolean; gained: number }[] } }
    ).lastReveal.results;
    expect(results).toHaveLength(50);
    const answered = results.filter((r) => r.choice !== null);
    expect(answered).toHaveLength(50);

    // Đáp án đúng của câu 1 là index 1 -> có 12 hoặc 13 học sinh trả lời đúng (i % 4 === 1).
    const expectedCorrect = Array.from({ length: 50 }, (_, i) => i % 4 === 1).filter(Boolean).length;
    expect(results.filter((r) => r.correct)).toHaveLength(expectedCorrect);

    for (const c of conns) c.ws?.close();
  }, 30_000);
});
