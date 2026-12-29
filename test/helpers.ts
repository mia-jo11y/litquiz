import { env } from "cloudflare:workers";
import { exports as worker } from "cloudflare:workers";

/** Secret admin dùng trong test (trùng với `miniflare.bindings` ở vitest.config.ts). */
export const ADMIN_PASSWORD = "test-admin";

export const sampleQuiz = {
  title: "Quiz kiểm thử",
  questions: [
    {
      content: "Câu hỏi số 1?",
      options: ["Lựa chọn A", "Lựa chọn B", "Lựa chọn C", "Lựa chọn D"],
      correctIndex: 1,
      timeLimitSec: 30,
    },
    {
      content: "Câu hỏi số 2?",
      options: ["Lựa chọn A", "Lựa chọn B", "Lựa chọn C", "Lựa chọn D"],
      correctIndex: 2,
      timeLimitSec: 30,
    },
  ],
};

export function adminHeaders(): Record<string, string> {
  return { "x-admin-password": ADMIN_PASSWORD, "content-type": "application/json" };
}

export async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

/** Gọi thẳng Worker mặc định (toàn bộ API). */
export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  return worker.default.fetch(new Request(`http://litquiz.test${path}`, init));
}

export async function post<T = Record<string, unknown>>(
  path: string,
  payload: unknown,
  headers: Record<string, string> = adminHeaders(),
): Promise<{ status: number; data: T }> {
  const response = await api(path, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  return { status: response.status, data: await body<T>(response) };
}

export async function get<T = Record<string, unknown>>(
  path: string,
  headers: Record<string, string> = adminHeaders(),
): Promise<{ status: number; data: T }> {
  const response = await api(path, { headers });
  return { status: response.status, data: await body<T>(response) };
}

export async function createQuiz(quiz = sampleQuiz): Promise<string> {
  const { status, data } = await post<{ ok: boolean; id: string }>("/api/quizzes", quiz);
  if (status !== 201 || !data.id) {
    throw new Error(`Không tạo được quiz: ${status} ${JSON.stringify(data)}`);
  }
  return data.id;
}

export interface RoomCreated {
  ok: boolean;
  code: string;
  hostToken: string;
}

export async function createRoom(quizId: string): Promise<RoomCreated> {
  const { status, data } = await post<RoomCreated>("/api/rooms", { quizId });
  if (status !== 201 || !data.ok) {
    throw new Error(`Không tạo được phòng: ${status} ${JSON.stringify(data)}`);
  }
  return data;
}

/**
 * Nạp schema vào D1 của test.
 * `DB.exec()` tách lệnh theo từng dòng nên vỡ với lệnh nhiều dòng và
 * comment SQL — tự tách bằng `;` rồi chạy từng lệnh cho chắc.
 */
export async function runSchema(sql: string): Promise<void> {
  const cleaned = sql.replace(/--[^\n]*/g, "");
  for (const statement of cleaned.split(";")) {
    const trimmed = statement.trim();
    if (trimmed) await env.DB.prepare(trimmed).run();
  }
}

export function roomStub(code: string) {
  return env.ROOM.get(env.ROOM.idFromName(code));
}

export interface JoinResult {
  ok: boolean;
  token: string;
  playerId: string;
  nickname: string;
  code?: string;
}

export async function joinRoom(
  code: string,
  payload: { nickname?: string; token?: string },
): Promise<{ status: number; data: JoinResult }> {
  return post<JoinResult>(`/api/rooms/${code}/join`, payload, { "content-type": "application/json" });
}

/** Gọi hành động host qua route nội bộ của Durable Object. */
export async function hostAction(code: string, action: string, hostToken?: string) {
  const response = await roomStub(code).fetch(
    new Request("http://room/host", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, hostToken }),
    }),
  );
  return { status: response.status, data: await body<Record<string, unknown>>(response) };
}

/** Đọc trạng thái phòng qua route nội bộ của Durable Object. */
export interface RoomStateBody {
  ok: boolean;
  status: string | null;
  questionIndex: number | null;
  players: { id: string; nickname: string; score: number; connected: boolean }[];
  questions: number;
  lastReveal: { questionIndex: number } | null;
}

export async function roomState(code: string): Promise<RoomStateBody> {
  const response = await roomStub(code).fetch(new Request("http://room/state"));
  return body<RoomStateBody>(response);
}

/** Tạo 1 phòng trống kèm 1 người chơi, trả về các handle dùng chung. */
export async function makeRoomWithPlayer(nickname = "Minh Anh") {
  const quizId = await createQuiz();
  const room = await createRoom(quizId);
  const joined = await joinRoom(room.code, { nickname });
  if (!joined.data.ok) {
    throw new Error(`Không vào được phòng: ${JSON.stringify(joined.data)}`);
  }
  return { ...room, player: joined.data };
}
