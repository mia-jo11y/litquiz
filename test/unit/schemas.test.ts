import { describe, expect, it } from "vitest";
import {
  clientMessageSchema,
  questionPublicSchema,
  quizInputSchema,
  serverMessageSchema,
} from "../../src/shared/schemas";

describe("quizInputSchema", () => {
  const valid = {
    title: "  Quiz hợp lệ  ",
    questions: [
      {
        content: "Câu hỏi?",
        options: ["A", "B", "C", "D"],
        correctIndex: 0,
        timeLimitSec: 30,
      },
    ],
  };

  it("chấp nhận quiz đủ 4 lựa chọn và thời gian hợp lệ", () => {
    expect(quizInputSchema.safeParse(valid).success).toBe(true);
  });

  it("bắt buộc đúng 4 lựa chọn", () => {
      const result = quizInputSchema.safeParse({
        ...valid,
        questions: [{ ...valid.questions[0]!, options: ["A", "B", "C"] }],
      });
    expect(result.success).toBe(false);
  });

  it("bắt buộc thời gian trong khoảng 5..120 giây", () => {
    for (const timeLimitSec of [4, 121]) {
      const result = quizInputSchema.safeParse({
        ...valid,
        questions: [{ ...valid.questions[0]!, timeLimitSec }],
      });
      expect(result.success).toBe(false);
    }
  });

  it("bắt buộc có ít nhất 1 câu và tên quiz không được rỗng", () => {
    expect(quizInputSchema.safeParse({ ...valid, questions: [] }).success).toBe(false);
    expect(quizInputSchema.safeParse({ ...valid, title: "   " }).success).toBe(false);
  });

  it("chỉ nhận đáp án trong khoảng 0..3", () => {
    const result = quizInputSchema.safeParse({
      ...valid,
      questions: [{ ...valid.questions[0]!, correctIndex: 4 }],
    });
    expect(result.success).toBe(false);
  });
});

describe("clientMessageSchema", () => {
  it("chấp nhận 4 loại tin nhắn hợp lệ", () => {
    expect(clientMessageSchema.safeParse({ type: "host:start" }).success).toBe(true);
    expect(clientMessageSchema.safeParse({ type: "host:reveal" }).success).toBe(true);
    expect(clientMessageSchema.safeParse({ type: "host:next" }).success).toBe(true);
    expect(
      clientMessageSchema.safeParse({ type: "player:answer", questionIndex: 0, choice: 3 })
        .success,
    ).toBe(true);
  });

  it("từ chối lựa chọn ngoài khoảng 0..3 và câu hỏi âm", () => {
    expect(
      clientMessageSchema.safeParse({ type: "player:answer", questionIndex: 0, choice: 4 })
        .success,
    ).toBe(false);
    expect(
      clientMessageSchema.safeParse({ type: "player:answer", questionIndex: -1, choice: 0 })
        .success,
    ).toBe(false);
  });

  it("từ chối kiểu tin nhắn lạ", () => {
    expect(clientMessageSchema.safeParse({ type: "host:force" }).success).toBe(false);
    expect(clientMessageSchema.safeParse({}).success).toBe(false);
  });
});

describe("questionPublicSchema", () => {
  it("không để lọt đáp án đúng ngay cả khi dữ liệu đầu vào có thừa", () => {
    const parsed = questionPublicSchema.parse({
      content: "Câu hỏi?",
      options: ["A", "B", "C", "D"],
      timeLimitSec: 30,
      correctIndex: 2,
    });
    expect(parsed).not.toHaveProperty("correctIndex");
  });
});

describe("serverMessageSchema", () => {
  it("tin question:show không có chỗ chứa đáp án đúng", () => {
    const parsed = serverMessageSchema.safeParse({
      type: "question:show",
      questionIndex: 0,
      question: {
        content: "Câu hỏi?",
        options: ["A", "B", "C", "D"],
        timeLimitSec: 30,
        correctIndex: 1,
      },
      endsAt: Date.now() + 30_000,
      questionCount: 4,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === "question:show") {
      expect(parsed.data.question).not.toHaveProperty("correctIndex");
    }
  });

  it("tin question:reveal thì có đáp án đúng", () => {
    const parsed = serverMessageSchema.safeParse({
      type: "question:reveal",
      questionIndex: 0,
      question: {
        content: "Câu hỏi?",
        options: ["A", "B", "C", "D"],
        timeLimitSec: 30,
        correctIndex: 1,
      },
      results: [],
      leaderboard: [],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === "question:reveal") {
      expect(parsed.data.question.correctIndex).toBe(1);
    }
  });
});
