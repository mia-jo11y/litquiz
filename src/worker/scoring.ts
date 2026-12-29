import { BASE_POINTS, SPEED_BONUS } from "../shared/schemas";

/**
 * Tính điểm 1 câu trả lời.
 * - Sai: 0 điểm.
 * - Đúng: 500 điểm cơ bản + tối đa 500 điểm thưởng tốc độ,
 *   thưởng giảm tuyến tính về 0 khi hết giờ.
 * Thời gian do server quyết định (`elapsedMs` lấy từ clock của server).
 */
export function computePoints(
  correct: boolean,
  elapsedMs: number,
  timeLimitMs: number,
): number {
  if (!correct) return 0;
  if (timeLimitMs <= 0) return BASE_POINTS;
  const remainingRatio = 1 - elapsedMs / timeLimitMs;
  const ratio = Math.min(1, Math.max(0, remainingRatio));
  return BASE_POINTS + Math.round(SPEED_BONUS * ratio);
}

export function timeLimitToMs(timeLimitSec: number): number {
  return timeLimitSec * 1000;
}

/** Thời điểm hết hạn trả lời của 1 câu. */
export function questionEndsAt(
  questionStartedAt: number,
  timeLimitSec: number,
): number {
  return questionStartedAt + timeLimitToMs(timeLimitSec);
}

/** Trả lời có được chấp nhận không (trễ bị từ chối). */
export function isAnswerOnTime(
  now: number,
  questionStartedAt: number,
  timeLimitSec: number,
): boolean {
  return now <= questionEndsAt(questionStartedAt, timeLimitSec);
}

/** Sắp xếp bảng xếp hạng: điểm giảm dần, hòa thì tên tăng dần. */
export function sortLeaderboard<
  T extends { score: number; nickname: string },
>(players: T[]): T[] {
  return [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.nickname.localeCompare(b.nickname, "vi");
  });
}
