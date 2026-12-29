# plan.md: Web quiz realtime cho lớp học

## 0. System prompt cho AI agent

Bạn là senior full-stack engineer (TypeScript, React, Cloudflare). Xây project theo tài liệu này.

- Làm đúng thứ tự giai đoạn. Xong một giai đoạn thì dừng, báo cáo (đã làm gì, cách test, vấn đề còn lại) và chờ duyệt.
- Đánh dấu `[x]` vào file này khi hoàn thành từng việc.
- Đọc tài liệu Cloudflare hiện hành trước khi dùng API, không đoán.
- Yêu cầu mơ hồ hoặc cần đổi stack thì hỏi trước.
- Không thêm tính năng ngoài phạm vi. Không commit secret. Không deploy production khi chưa được đồng ý.
- Chỉ đánh dấu xong khi typecheck, test và build đều pass.

## 1. Mục tiêu

Web quiz kiểu Quizizz: host tạo phòng, người chơi vào bằng mã phòng và nickname, trả lời realtime, có bảng xếp hạng. Quy mô 50 người chơi + 1 host, ưu tiên gói free của Cloudflare.

## 2. Stack

| Phần | Công nghệ |
|---|---|
| Ngôn ngữ | TypeScript strict, pnpm |
| FE | React + Vite |
| BE | Cloudflare Workers + Hono |
| Realtime | Durable Objects (SQLite-backed) + WebSocket Hibernation |
| DB | D1 (quiz, câu hỏi) |
| Validation | Zod, type dùng chung FE/BE |
| Test | Vitest + @cloudflare/vitest-pool-workers |
| Deploy | 1 Worker phục vụ API và static assets (Wrangler) |

## 3. Thiết kế

### Cấu trúc thư mục
```text
src/
  client/   # React: pages, components, hooks
  worker/   # Hono routes, room Durable Object, scoring
  shared/   # Zod schemas, types
migrations/ # D1
test/
```

### Dữ liệu
- **D1:** `quiz(id, title, created_at)`, `question(id, quiz_id, position, content, options, correct_index, time_limit_sec)`
- **Room Durable Object:** `room(code, status, current_question, question_started_at, expires_at, host_token)`, `question` (bản copy), `player(id, nickname, token, score)`, `answer(player_id, question_index, choice, points)` với khóa chính `(player_id, question_index)`

### Trạng thái phòng
`lobby -> question -> reveal -> (question | finished)`

### API
| Method | Path | Quyền |
|---|---|---|
| GET/POST/PUT/DELETE | `/api/quizzes[/:id]` | admin |
| POST | `/api/rooms` | admin |
| POST | `/api/rooms/:code/join` | guest |
| GET | `/api/rooms/:code/ws` | host hoặc player token |

### WebSocket message
- Client gửi: `host:start`, `host:reveal`, `host:next`, `player:answer`
- Server gửi: `room:state`, `lobby:players`, `question:show`, `question:reveal`, `leaderboard`, `room:closed`, `error`

### Luật bắt buộc
- Không gửi đáp án đúng xuống client trước `reveal`.
- Thời gian và điểm tính theo server. Trả lời trễ bị từ chối.
- Điểm: đúng được 500 + tối đa 500 thưởng tốc độ; sai được 0.
- Mỗi người trả lời 1 lần mỗi câu.
- Validate mọi message và kiểm tra quyền host ở server.
- Object có thể hibernate: trạng thái phải khôi phục được từ storage và WebSocket attachment.
- Phòng hết hạn sau 1 giờ kể từ lúc tạo: alarm đóng kết nối và `storage.deleteAll()`. Quiz trong D1 giữ lại.
- Cả lớp có thể chung 1 IP, không rate limit chặt theo IP.

## 4. Các giai đoạn

### GĐ 1: Khởi tạo
- [x] Scaffold React + Vite + Worker + Hono
- [x] Cấu hình Wrangler, D1, Durable Object
- [x] Script `dev`, `typecheck`, `test`, `build`
- **Xong khi:** chạy local, FE gọi được `/api/health`.

### GĐ 2: Quản lý quiz
- [x] Migration D1
- [x] API CRUD + bảo vệ bằng secret `ADMIN_PASSWORD`
- [x] Trang danh sách và soạn quiz (4 lựa chọn, 1 đáp án đúng)
- **Xong khi:** tạo, sửa, xóa quiz được; không có mật khẩu thì bị chặn.

### GĐ 3: Phòng và lobby
- [x] Tạo phòng, mã 6 số không trùng phòng đang hoạt động
- [x] Join bằng nickname (không trùng), tối đa 50 người
- [x] WebSocket, danh sách người chơi realtime
- [x] Reconnect bằng token
- **Xong khi:** nhiều tab cùng vào, F5 không tạo người chơi mới.

### GĐ 4: Vòng chơi
- [x] Host: bắt đầu, hiện đáp án, câu tiếp
- [x] Đồng hồ đếm ngược, trả lời, chấm điểm
- [x] Bảng xếp hạng sau mỗi câu và cuối game
- [x] Unit test tính điểm và chuyển trạng thái
- **Xong khi:** chơi trọn 1 quiz; client không đọc được đáp án sớm.

### GĐ 5: Tự xóa
- [x] Alarm 1 giờ, thông báo `room:closed`
- [x] Test với thời hạn ngắn
- **Xong khi:** phòng hết hạn không join lại được, dữ liệu đã xóa.

### GĐ 6: Hoàn thiện
- [x] UI ưu tiên điện thoại, trạng thái mất kết nối và lỗi
- [x] Script giả lập 50 client trả lời đồng thời
- [x] Kiểm tra bảo mật theo mục "Luật bắt buộc"
- **Xong khi:** 50 client không mất câu trả lời nào.

### GĐ 7: Deploy
- [x] README: tạo D1, chạy migration, đặt secret, `wrangler deploy`
- [ ] Deploy sau khi được duyệt
- [ ] Chơi thử trên điện thoại thật
- **Xong khi:** người ngoài vào link chơi được.

### GĐ 8 (sau MVP, chỉ làm khi được yêu cầu)
- [ ] Đăng nhập Google, mỗi host có quiz riêng
- [ ] Chế độ tự nhịp
- [ ] Ảnh trong câu hỏi, xuất kết quả CSV, team mode
