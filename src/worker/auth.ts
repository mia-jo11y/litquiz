import type { Env } from "./env";

/** So sánh chuỗi theo kiểu constant-time (không lộ mật khẩu qua timing). */
export function safeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const ba = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Kiểm tra quyền admin qua header `x-admin-password`.
 * Trả về lỗi nếu không hợp lệ, null nếu OK.
 */
export function checkAdmin(env: Env, request: Request): string | null {
  if (!env.ADMIN_PASSWORD) {
    return "Server chưa được cấu hình ADMIN_PASSWORD (wrangler secret put ADMIN_PASSWORD)";
  }
  const given = request.headers.get("x-admin-password") ?? "";
  if (!safeEqual(given, env.ADMIN_PASSWORD)) {
    return "Mật khẩu admin không đúng";
  }
  return null;
}
