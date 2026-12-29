import { z } from "zod";

/** Giới hạn của trò chơi (mục 1 & 6 của plan). */
export const MAX_PLAYERS = 50;
export const MAX_QUESTIONS = 50;
export const MIN_TIME_LIMIT_SEC = 5;
export const MAX_TIME_LIMIT_SEC = 120;
export const ROOM_TTL_MS = 60 * 60 * 1000; // phòng tự xóa sau 1 giờ

/** Điểm: đúng được 500 + tối đa 500 thưởng tốc độ, sai được 0. */
export const BASE_POINTS = 500;
export const SPEED_BONUS = 500;

export const roomStatusSchema = z.enum([
  "lobby",
  "question",
  "reveal",
  "finished",
]);
export type RoomStatus = z.infer<typeof roomStatusSchema>;

/** Câu hỏi do admin nhập vào. */
export const questionInputSchema = z.object({
  content: z.string().trim().min(1, "Nội dung câu hỏi không được để trống").max(500),
  options: z
    .array(z.string().trim().min(1, "Lựa chọn không được để trống").max(120))
    .length(4, "Mỗi câu phải có đúng 4 lựa chọn"),
  correctIndex: z.number().int().min(0).max(3),
  timeLimitSec: z
    .number()
    .int()
    .min(MIN_TIME_LIMIT_SEC, `Tối thiểu ${MIN_TIME_LIMIT_SEC} giây`)
    .max(MAX_TIME_LIMIT_SEC, `Tối đa ${MAX_TIME_LIMIT_SEC} giây`),
});
export type QuestionInput = z.infer<typeof questionInputSchema>;

export const quizInputSchema = z.object({
  title: z.string().trim().min(1, "Tên quiz không được để trống").max(120),
  questions: z
    .array(questionInputSchema)
    .min(1, "Quiz cần ít nhất 1 câu hỏi")
    .max(MAX_QUESTIONS, `Tối đa ${MAX_QUESTIONS} câu hỏi`),
});
export type QuizInput = z.infer<typeof quizInputSchema>;

export const quizSchema = quizInputSchema.extend({
  id: z.string(),
  createdAt: z.string(),
});
export type Quiz = z.infer<typeof quizSchema>;

export const quizListItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  questionCount: z.number().int(),
  createdAt: z.string(),
});
export type QuizListItem = z.infer<typeof quizListItemSchema>;

/* ------------------------------------------------------------------ */
/* Client -> Server                                                    */
/* ------------------------------------------------------------------ */

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("host:start") }),
  z.object({ type: z.literal("host:reveal") }),
  z.object({ type: z.literal("host:next") }),
  z.object({
    type: z.literal("player:answer"),
    questionIndex: z.number().int().min(0).max(MAX_QUESTIONS - 1),
    choice: z.number().int().min(0).max(3),
  }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

/* ------------------------------------------------------------------ */
/* Server -> Client                                                    */
/* ------------------------------------------------------------------ */

/** Người chơi công khai: KHÔNG bao giờ chứa token. */
export const playerPublicSchema = z.object({
  id: z.string(),
  nickname: z.string(),
  score: z.number().int(),
  connected: z.boolean(),
});
export type PlayerPublic = z.infer<typeof playerPublicSchema>;

/** Câu hỏi công khai: KHÔNG chứa đáp án đúng (chỉ gửi sau reveal). */
export const questionPublicSchema = z.object({
  content: z.string(),
  options: z.array(z.string()),
  timeLimitSec: z.number().int(),
});
export type QuestionPublic = z.infer<typeof questionPublicSchema>;

export const questionRevealedSchema = questionPublicSchema.extend({
  correctIndex: z.number().int().min(0).max(3),
});
export type QuestionRevealed = z.infer<typeof questionRevealedSchema>;

export const revealResultSchema = z.object({
  playerId: z.string(),
  nickname: z.string(),
  choice: z.number().int().min(0).max(3).nullable(),
  correct: z.boolean(),
  gained: z.number().int(),
  score: z.number().int(),
});
export type RevealResult = z.infer<typeof revealResultSchema>;

export const serverMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("room:state"),
    role: z.enum(["host", "player"]),
    selfId: z.string().nullable(),
    selfNickname: z.string().nullable(),
    status: roomStatusSchema,
    questionIndex: z.number().int().nullable(),
    questionStartedAt: z.number().int().nullable(),
    endsAt: z.number().int().nullable(),
    questionCount: z.number().int(),
    players: z.array(playerPublicSchema),
  }),
  z.object({
    type: z.literal("lobby:players"),
    players: z.array(playerPublicSchema),
  }),
  z.object({
    type: z.literal("question:show"),
    questionIndex: z.number().int(),
    question: questionPublicSchema,
    endsAt: z.number().int(),
    questionCount: z.number().int(),
  }),
  z.object({
    type: z.literal("question:reveal"),
    questionIndex: z.number().int(),
    question: questionRevealedSchema,
    results: z.array(revealResultSchema),
    leaderboard: z.array(playerPublicSchema),
  }),
  z.object({
    type: z.literal("leaderboard"),
    players: z.array(playerPublicSchema),
  }),
  z.object({
    type: z.literal("room:closed"),
    reason: z.string(),
  }),
  z.object({
    type: z.literal("error"),
    code: z.string(),
    message: z.string(),
  }),
]);
export type ServerMessage = z.infer<typeof serverMessageSchema>;

/** Lỗi client có thể gặp khi trả lời (dùng cho UI). */
export const answerErrorCodes = [
  "NOT_IN_QUESTION",
  "WRONG_QUESTION",
  "TIME_UP",
  "ALREADY_ANSWERED",
] as const;
export type AnswerErrorCode = (typeof answerErrorCodes)[number];
