import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import schemaSql from "../../migrations/0001_init.sql?raw";
import {
  body,
  createQuiz,
  createRoom,
  hostAction,
  joinRoom,
  makeRoomWithPlayer,
  roomState,
  roomStub,
  runSchema,
  type RoomCreated,
} from "../helpers";

beforeEach(async () => {
  await reset();
  await runSchema(schemaSql);
});

describe("chuyển trạng thái phòng", () => {
  it("đi lobby -> question -> reveal -> question -> finished", async () => {
    const room = await makeRoomWithPlayer();
    expect((await roomState(room.code)).status).toBe("lobby");

    expect((await hostAction(room.code, "start", room.hostToken)).status).toBe(200);
    let state = await roomState(room.code);
    expect(state.status).toBe("question");
    expect(state.questionIndex).toBe(0);

    expect((await hostAction(room.code, "reveal", room.hostToken)).status).toBe(200);
    state = await roomState(room.code);
    expect(state.status).toBe("reveal");
    expect(state.lastReveal?.questionIndex).toBe(0);

    expect((await hostAction(room.code, "next", room.hostToken)).status).toBe(200);
    state = await roomState(room.code);
    expect(state.status).toBe("question");
    expect(state.questionIndex).toBe(1);

    expect((await hostAction(room.code, "reveal", room.hostToken)).status).toBe(200);
    expect((await hostAction(room.code, "next", room.hostToken)).status).toBe(200);
    state = await roomState(room.code);
    expect(state.status).toBe("finished");
  });

  it("từ chối hành động không đúng thứ tự", async () => {
    const room = await makeRoomWithPlayer();

    const tooEarly = await hostAction(room.code, "reveal", room.hostToken);
    expect(tooEarly.status).toBe(400);
    expect(tooEarly.data.code).toBe("BAD_STATE");

    await hostAction(room.code, "start", room.hostToken);
    const doubleStart = await hostAction(room.code, "start", room.hostToken);
    expect(doubleStart.data.code).toBe("BAD_STATE");

    await hostAction(room.code, "reveal", room.hostToken);
    const revealTwice = await hostAction(room.code, "reveal", room.hostToken);
    expect(revealTwice.data.code).toBe("BAD_STATE");
  });

  it("từ chối host token sai và host token bị thiếu", async () => {
    const room = await makeRoomWithPlayer();

    const wrong = await hostAction(room.code, "start", "token-sai");
    expect(wrong.status).toBe(400);
    expect(wrong.data.code).toBe("FORBIDDEN");

    const missing = await hostAction(room.code, "start");
    expect(missing.status).toBe(403);
    expect(missing.data.code).toBe("FORBIDDEN");
  });

  it("không cho vào thêm sau khi trò chơi đã bắt đầu", async () => {
    const room = await makeRoomWithPlayer();
    await hostAction(room.code, "start", room.hostToken);

    const late = await joinRoom(room.code, { nickname: "Bạn mới" });
    expect(late.data.ok).toBe(false);
    expect(late.data.code).toBe("ROOM_STARTED");
  });
});

describe("trả lời và chấm điểm", () => {
  it("chỉ nhận trả lời trong vòng câu hỏi, mỗi người 1 lần", async () => {
    const room = await makeRoomWithPlayer();

    const tooEarly = await hostAction(
      room.code,
      "start",
      room.hostToken,
    );
    expect(tooEarly.status).toBe(200);

    const stub = roomStub(room.code);
    const answer = (playerId: string, questionIndex: number, choice: number) =>
      stub.fetch(
        new Request("http://room/answer", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId, questionIndex, choice }),
        }),
      );

    const first = await answer(room.player.playerId, 0, 1);
    expect(first.status).toBe(200);

    const second = await answer(room.player.playerId, 0, 2);
    expect(second.status).toBe(400);
    expect((await body<Record<string, unknown>>(second)).code).toBe("ALREADY_ANSWERED");

    const wrongQuestion = await answer(room.player.playerId, 1, 1);
    expect((await body<Record<string, unknown>>(wrongQuestion)).code).toBe("WRONG_QUESTION");

    const badChoice = await answer(room.player.playerId, 0, 9);
    expect((await body<Record<string, unknown>>(badChoice)).code).toBe("BAD_MESSAGE");
  });

  it("chấm điểm theo server: đúng nhanh được nhiều điểm, sai được 0", async () => {
    const quizId = await createQuiz();
    const created = await createRoom(quizId);
    const fast = await joinRoom(created.code, { nickname: "Minh Anh" });
    const slow = await joinRoom(created.code, { nickname: "Bảo Long" });
    const idle = await joinRoom(created.code, { nickname: "Cảm Lam" });
    expect(idle.data.ok).toBe(true);

    await hostAction(created.code, "start", created.hostToken);
    const stub = roomStub(created.code);
    const answer = (playerId: string, choice: number) =>
      stub.fetch(
        new Request("http://room/answer", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId, questionIndex: 0, choice }),
        }),
      );

    // Câu 1 có đáp án đúng ở lựa chọn số 1.
    await answer(fast.data.playerId, 1);
    await answer(slow.data.playerId, 0);
    await hostAction(created.code, "reveal", created.hostToken);

    const state = await roomState(created.code);
    const results = (state as unknown as { lastReveal: { results: Record<string, unknown>[] } })
      .lastReveal.results;
    const byName = new Map(results.map((r) => [r.nickname as string, r]));

    expect(byName.get("Minh Anh")?.correct).toBe(true);
    expect(byName.get("Minh Anh")?.gained as number).toBeGreaterThanOrEqual(900);
    expect(byName.get("Minh Anh")?.gained as number).toBeLessThanOrEqual(1000);

    expect(byName.get("Bảo Long")?.correct).toBe(false);
    expect(byName.get("Bảo Long")?.gained).toBe(0);

    // Không trả lời: lựa chọn null, 0 điểm.
    expect(byName.get("Cảm Lam")?.choice).toBeNull();
    expect(byName.get("Cảm Lam")?.gained).toBe(0);

    const scores = state.players.map((p) => p.score);
    expect(scores[0]).toBeGreaterThan(0);
    expect(scores.filter((s) => s === 0)).toHaveLength(2);
  });
});

describe("giới hạn người chơi", () => {
  it("cho tối đa 50 người và chặn người thứ 51", async () => {
    const quizId = await createQuiz();
    const room: RoomCreated = await createRoom(quizId);

    for (let i = 1; i <= 50; i++) {
      const joined = await joinRoom(room.code, { nickname: `Hoc sinh ${i}` });
      expect(joined.data.ok).toBe(true);
    }

    const overflow = await joinRoom(room.code, { nickname: "Người thứ 51" });
    expect(overflow.data.ok).toBe(false);
    expect(overflow.data.code).toBe("ROOM_FULL");

    const state = await roomState(room.code);
    expect(state.players).toHaveLength(50);
  }, 30_000);
});
