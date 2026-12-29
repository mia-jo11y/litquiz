/** Biến môi trường của Worker (xem wrangler.toml + .dev.vars). */
export interface Env {
  /** D1: quiz và câu hỏi. */
  DB: D1Database;
  /** Durable Object Room: trạng thái phòng chơi realtime. */
  ROOM: DurableObjectNamespace;
  /** Mật khẩu admin, đặt bằng `wrangler secret put ADMIN_PASSWORD`. */
  ADMIN_PASSWORD?: string;
  /** Static assets do wrangler [assets] cung cấp (không dùng trực tiếp trong code). */
  ASSETS?: Fetcher;
}
