# LitQuiz

Web quiz realtime kiểu Quizizz dành cho lớp học (tối đa 50 người chơi + 1 host), chạy trên **1 Cloudflare Worker duy nhất** (ưu tiên gói Free).

## Stack

- **Ngôn ngữ:** TypeScript (strict), `pnpm`
- **Frontend:** React 19 + Vite + React Router
- **Backend:** Cloudflare Workers + Hono
- **Realtime:** Durable Objects (SQLite-backed, `new_sqlite_classes`) + WebSocket Hibernation
- **Database:** D1 (lưu quiz và câu hỏi)
- **Validation:** Zod (schema dùng chung FE/BE)
- **Test:** Vitest + `@cloudflare/vitest-plugin`

## Cơ chế chính

- Trạng thái phòng: `lobby -> question -> reveal -> (question | finished)`.
- Điểm và thời gian tính hoàn toàn phía server: đúng `500` + tối đa `500` thưởng tốc độ, sai `0`.
- Không gửi đáp án đúng (`correctIndex`) hoặc token xuống client trước khi `reveal`.
- Mỗi người trả lời tối đa 1 lần mỗi câu; câu trả lời trễ bị từ chối.
- Phòng tự xóa sạch storage sau **1 giờ** (alarm gửi `room:closed`). Quiz trong D1 được giữ lại.
- Không rate limit chặt theo IP vì cả lớp có thể dùng chung 1 Wi-Fi.

## Chạy local

### 1. Cài đặt và tạo biến môi trường local

```powershell
pnpm install
Copy-Item .dev.vars.example .dev.vars
```

Sửa `ADMIN_PASSWORD` trong `.dev.vars` (file này đã nằm trong `.gitignore`, **không commit**).

### 2. Chạy migration D1 local

```powershell
pnpm db:migrate:local
```

### 3. Chạy dev server

```powershell
pnpm dev
```

*(Trên Windows PowerShell nếu bị chặn script `.ps1`, dùng `pnpm.cmd` thay cho `pnpm`.)*

- Kiểm tra API: `GET /api/health`
- Trang chủ: `/`
- Vào phòng: `/join`
- Quản lý quiz & mở phòng: `/admin`

### 4. Kiểm tra, test và giả lập 50 client

```powershell
pnpm typecheck
pnpm test
pnpm build

# Giả lập 50 người chơi + 1 host trả lời đồng thời (khi wrangler dev đang chạy ở cổng 8787)
pnpm simulate -- --url http://127.0.0.1:8787
```

Script `scripts/simulate.mjs` tự đọc `ADMIN_PASSWORD` từ `.dev.vars` (hoặc truyền `--password <pass>` / biến môi trường `ADMIN_PASSWORD`).

---

## Deploy lên Cloudflare Workers (GĐ 7)

### 1. Đăng nhập Cloudflare

```powershell
pnpm exec wrangler login
```

### 2. Tạo D1 database

```powershell
pnpm exec wrangler d1 create litquiz
```

Lệnh sẽ in ra một `database_id`. Thay giá trị placeholder trong `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "litquiz"
database_id = "<DÁN_DATABASE_ID_THẬT_VÀO_ĐÂY>"
```

### 3. Chạy migration trên D1 remote

```powershell
pnpm db:migrate:remote
```

### 4. Đặt secret `ADMIN_PASSWORD`

```powershell
pnpm exec wrangler secret put ADMIN_PASSWORD
```

Nhập mật khẩu quản trị mạnh khi được hỏi. **Không** ghi mật khẩu vào `wrangler.toml` hay commit lên Git.

### 5. Build và deploy

```powershell
pnpm run deploy
```

*(Lệnh tương đương `pnpm build && wrangler deploy`. Cần ghi rõ `run` vì `pnpm deploy` là lệnh built-in của pnpm.)*

> **Lưu ý gói Cloudflare Free:** `wrangler.toml` đã cấu hình `new_sqlite_classes = ["Room"]` cho Durable Object (bắt buộc trên gói Free).

### 6. Checklist chơi thử trên điện thoại thật

- [ ] Mở link Worker trên máy tính (`/admin`), đăng nhập mật khẩu admin, tạo quiz thử (2–3 câu) và mở phòng.
- [ ] Mở `/join` trên ít nhất 2 điện thoại (ưu tiên 1 máy dùng 4G, 1 máy cùng Wi-Fi).
- [ ] Vào phòng bằng mã 6 số + nickname; thử F5 trên điện thoại xác nhận không tạo người chơi mới.
- [ ] Host bấm **Bắt đầu**, các máy trả lời, kiểm tra đồng hồ và bảng xếp hạng sau mỗi câu + cuối game.
- [ ] Thử tắt/bật mạng giữa chừng xem banner mất kết nối và tự nối lại hoạt động rõ ràng.
