import { describe, expect, it } from "vitest";
import { BASE_POINTS, SPEED_BONUS } from "../../src/shared/schemas";
import {
  computePoints,
  isAnswerOnTime,
  questionEndsAt,
  sortLeaderboard,
} from "../../src/worker/scoring";

describe("computePoints", () => {
  it("trả lời sai luôn được 0 điểm, kể cả trả lời ngay", () => {
    expect(computePoints(false, 0, 30_000)).toBe(0);
    expect(computePoints(false, 30_000, 30_000)).toBe(0);
  });

  it("đúng ngay lập tức được điểm cơ bản + thưởng tốc độ tối đa", () => {
    expect(computePoints(true, 0, 30_000)).toBe(BASE_POINTS + SPEED_BONUS);
  });

  it("thưởng tốc độ giảm tuyến tính theo thời gian còn lại", () => {
    expect(computePoints(true, 15_000, 30_000)).toBe(750);
    expect(computePoints(true, 24_000, 30_000)).toBe(600);
  });

  it("đúng lúc hết giờ chỉ còn điểm cơ bản", () => {
    expect(computePoints(true, 30_000, 30_000)).toBe(BASE_POINTS);
  });

  it("trả lời trễ không bị trừ điểm (trễ đã bị từ chối từ đầu)", () => {
    expect(computePoints(true, 90_000, 30_000)).toBe(BASE_POINTS);
  });

  it("không chia cho 0 khi thời lượng câu hỏi bằng 0", () => {
    expect(computePoints(true, 1_000, 0)).toBe(BASE_POINTS);
  });

  it("luôn nằm trong khoảng 500..1000 với câu trả lời đúng", () => {
    for (let elapsed = 0; elapsed <= 40_000; elapsed += 1_000) {
      const points = computePoints(true, elapsed, 30_000);
      expect(points).toBeGreaterThanOrEqual(BASE_POINTS);
      expect(points).toBeLessThanOrEqual(BASE_POINTS + SPEED_BONUS);
    }
  });
});

describe("isAnswerOnTime", () => {
  it("chấp nhận đúng tại thời điểm hết hạn", () => {
    expect(isAnswerOnTime(1_000 + 30_000, 1_000, 30)).toBe(true);
  });

  it("từ chối sau thời điểm hết hạn", () => {
    expect(isAnswerOnTime(1_000 + 30_001, 1_000, 30)).toBe(false);
  });
});

describe("questionEndsAt", () => {
  it("cộng đúng số giây vào thời điểm bắt đầu", () => {
    expect(questionEndsAt(1_000, 25)).toBe(26_000);
  });
});

describe("sortLeaderboard", () => {
  it("xếp điểm giảm dần, hòa thì biệt danh tăng dần", () => {
    const board = [
      { score: 500, nickname: "Bình" },
      { score: 1000, nickname: "Anh" },
      { score: 500, nickname: "Anh" },
    ];
    expect(sortLeaderboard(board).map((p) => `${p.nickname}:${p.score}`)).toEqual([
      "Anh:1000",
      "Anh:500",
      "Bình:500",
    ]);
  });

  it("không làm thay đổi mảng gốc", () => {
    const board = [
      { score: 100, nickname: "B" },
      { score: 900, nickname: "A" },
    ];
    sortLeaderboard(board);
    expect(board[0]?.nickname).toBe("B");
  });
});
