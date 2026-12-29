import type { Quiz, QuizInput, QuizListItem } from "../shared/schemas";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const ADMIN_PASSWORD_KEY = "litquiz:admin";

export function getAdminPassword(): string {
  return localStorage.getItem(ADMIN_PASSWORD_KEY) ?? "";
}

export function setAdminPassword(password: string): void {
  if (password) localStorage.setItem(ADMIN_PASSWORD_KEY, password);
  else localStorage.removeItem(ADMIN_PASSWORD_KEY);
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; admin?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.admin !== false && getAdminPassword()) {
    headers["x-admin-password"] = getAdminPassword();
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Không kết nối được máy chủ");
  }

  const data = (await response.json().catch(() => null)) as
    | (T & { message?: string; code?: string; ok?: boolean })
    | null;
  if (!response.ok || !data || data.ok === false) {
    throw new ApiError(
      response.status,
      data?.code ?? "ERROR",
      data?.message ?? `Lỗi ${response.status}`,
    );
  }
  return data;
}

export interface JoinResult {
  ok: true;
  token: string;
  playerId: string;
  nickname: string;
}

export interface RoomCreated {
  ok: true;
  code: string;
  hostToken: string;
  expiresAt: number | null;
}

export const api = {
  health: () => request<{ ok: boolean; name: string }>("/api/health", { admin: false }),

  listQuizzes: () =>
    request<{ ok: true; items: QuizListItem[] }>("/api/quizzes", { admin: true }),

  getQuiz: (id: string) =>
    request<{ ok: true; quiz: Quiz }>(`/api/quizzes/${encodeURIComponent(id)}`, {
      admin: true,
    }),

  createQuiz: (quiz: QuizInput) =>
    request<{ ok: true; id: string }>("/api/quizzes", {
      method: "POST",
      body: quiz,
      admin: true,
    }),

  updateQuiz: (id: string, quiz: QuizInput) =>
    request<{ ok: true; id: string }>(`/api/quizzes/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: quiz,
      admin: true,
    }),

  deleteQuiz: (id: string) =>
    request<{ ok: true; id: string }>(`/api/quizzes/${encodeURIComponent(id)}`, {
      method: "DELETE",
      admin: true,
    }),

  createRoom: (quizId: string) =>
    request<RoomCreated>("/api/rooms", {
      method: "POST",
      body: { quizId },
      admin: true,
    }),

  joinRoom: (code: string, payload: { nickname?: string; token?: string }) =>
    request<JoinResult>(`/api/rooms/${encodeURIComponent(code)}/join`, {
      method: "POST",
      body: payload,
      admin: false,
    }),
};

/** URL WebSocket tới phòng. */
export function roomSocketUrl(code: string, token: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const params = new URLSearchParams({ token });
  return `${protocol}//${window.location.host}/api/rooms/${encodeURIComponent(code)}/ws?${params}`;
}
