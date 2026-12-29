import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import schemaSql from "../../migrations/0001_init.sql?raw";
import {
  adminHeaders,
  api,
  body,
  createQuiz,
  get,
  joinRoom,
  post,
  runSchema,
  sampleQuiz,
} from "../helpers";

beforeEach(async () => {
  await reset();
  await runSchema(schemaSql);
});

describe("GET /api/health", () => {
  it("trả lời ok", async () => {
    const data = await body<{ ok: boolean; name: string }>(
      await api("/api/health", { headers: {} }),
    );
    expect(data.ok).toBe(true);
    expect(data.name).toBe("litquiz");
  });
});

describe("bảo vệ bằng ADMIN_PASSWORD", () => {
  it("chặn đọc danh sách quiz khi thiếu mật khẩu", async () => {
    const { status, data } = await get<{ code: string }>("/api/quizzes", {
      "content-type": "application/json",
    });
    expect(status).toBe(401);
    expect(data.code).toBe("FORBIDDEN");
  });

  it("chặn tạo quiz khi mật khẩu sai", async () => {
    const { status, data } = await post<{ code: string }>("/api/quizzes", sampleQuiz, {
      "x-admin-password": "sai-mat-khau",
      "content-type": "application/json",
    });
    expect(status).toBe(401);
    expect(data.code).toBe("FORBIDDEN");
  });

  it("chặn tạo phòng khi thiếu mật khẩu", async () => {
    const { status } = await post("/api/rooms", { quizId: "x" }, { "content-type": "application/json" });
    expect(status).toBe(401);
  });
});

describe("CRUD quiz", () => {
  it("tạo, đọc, cập nhật và xóa quiz", async () => {
    const id = await createQuiz();

    const list = await get<{ ok: boolean; items: { id: string; questionCount: number }[] }>(
      "/api/quizzes",
    );
    expect(list.data.ok).toBe(true);
    expect(list.data.items).toHaveLength(1);
    expect(list.data.items[0]?.questionCount).toBe(2);

    const one = await get<{ quiz: { title: string; questions: unknown[] } }>(`/api/quizzes/${id}`);
    expect(one.data.quiz.title).toBe(sampleQuiz.title);
    expect(one.data.quiz.questions).toHaveLength(2);

    const updated = await api(`/api/quizzes/${id}`, {
      method: "PUT",
      headers: adminHeaders(),
      body: JSON.stringify({
        title: "Quiz đã sửa",
        questions: sampleQuiz.questions.slice(0, 1),
      }),
    });
    expect(updated.status).toBe(200);
    const afterUpdate = await get<{ quiz: { title: string; questions: unknown[] } }>(
      `/api/quizzes/${id}`,
    );
    expect(afterUpdate.data.quiz.title).toBe("Quiz đã sửa");
    expect(afterUpdate.data.quiz.questions).toHaveLength(1);

    const removed = await api(`/api/quizzes/${id}`, { method: "DELETE", headers: adminHeaders() });
    expect(removed.status).toBe(200);
    const gone = await get<{ code: string }>(`/api/quizzes/${id}`);
    expect(gone.status).toBe(404);
    expect(gone.data.code).toBe("NOT_FOUND");
  });

  it("từ chối quiz thiếu đáp án đúng hoặc thiếu lựa chọn", async () => {
    const bad = await post<{ code: string }>("/api/quizzes", {
      title: "Quiz lỗi",
      questions: [
        { content: "Câu?", options: ["A", "B", "C"], correctIndex: 1, timeLimitSec: 20 },
      ],
    });
    expect(bad.status).toBe(400);
    expect(bad.data.code).toBe("VALIDATION");
  });
});

describe("tạo và vào phòng", () => {
  it("trả về mã 6 chữ số và host token", async () => {
    const quizId = await createQuiz();
    const { status, data } = await post<{ code: string; hostToken: string }>("/api/rooms", {
      quizId,
    });
    expect(status).toBe(201);
    expect(data.code).toMatch(/^\d{6}$/);
    expect(data.hostToken).toBeTruthy();
  });

  it("từ chối quiz không tồn tại", async () => {
    const { status, data } = await post<{ code: string }>("/api/rooms", {
      quizId: "khong-ton-tai",
    });
    expect(status).toBe(404);
    expect(data.code).toBe("NOT_FOUND");
  });

  it("bắt buộc biệt danh và không cho trùng", async () => {
    const quizId = await createQuiz();
    const room = await post<{ code: string }>("/api/rooms", { quizId });
    const code = room.data.code!;

    const empty = await joinRoom(code, { nickname: "   " });
    expect(empty.data.ok).toBe(false);
    expect(empty.data.code).toBe("BAD_NICKNAME");

    const first = await joinRoom(code, { nickname: "Minh Anh" });
    expect(first.data.ok).toBe(true);
    expect(first.data.playerId).toBeTruthy();
    expect(first.data.token).toBeTruthy();

    const duplicate = await joinRoom(code, { nickname: " minh anh " });
    expect(duplicate.data.ok).toBe(false);
    expect(duplicate.data.code).toBe("NICKNAME_TAKEN");
  });

  it("vào lại bằng token thì giữ nguyên người chơi cũ", async () => {
    const quizId = await createQuiz();
    const room = await post<{ code: string }>("/api/rooms", { quizId });
    const code = room.data.code!;

    const first = await joinRoom(code, { nickname: "Minh Anh" });
    const again = await joinRoom(code, { token: first.data.token });
    expect(again.data.ok).toBe(true);
    expect(again.data.playerId).toBe(first.data.playerId);
    expect(again.data.nickname).toBe("Minh Anh");

    const state = await get<never>("/api/health");
    expect(state.status).toBe(200);
  });

  it("báo lỗi rõ ràng với phòng không tồn tại", async () => {
    const { data } = await joinRoom("000000", { nickname: "Minh Anh" });
    expect(data.ok).toBe(false);
    expect(data.code).toBe("ROOM_NOT_FOUND");
  });
});
