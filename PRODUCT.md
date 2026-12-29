# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Host (giáo viên hoặc trưởng nhóm):** điều khiển trò chơi từ máy tính cá nhân, chiếu lên
  máy chiếu/màn hình lớp. Cần thấy mã phòng, số người vào, nút bấm lớn, dễ bấm từ xa.
- **Người chơi (học sinh THCS/THPT, 12-18 tuổi):** vào bằng mã 6 số + biệt danh, chủ yếu
  trên điện thoại cá nhân, cũng có thể trên máy trong phòng máy. Trả lời trong 5-60 giây dưới
  áp lực thời gian, cần nút bấm lớn, tương phản cao, đọc được từ khoảng cách ngồi.

## Product Purpose

Trò chơi quiz kiểu Quizizz cho lớp học: host tạo phòng, cả lớp vào bằng mã, trả lời realtime,
có bảng xếp hạng sau mỗi câu và cuối game. Thành công = một buổi chơi trọn vẹn không vấp:
50 người chơi trả lời đồng thời mà không mất câu nào, host không cần hướng dẫn kỹ thuật.

## Positioning

Một Worker duy nhất (Cloudflare free tier) phục vụ cả API, realtime và giao diện — không cần
dịch vụ bên thứ ba, không cần cài đặt, phòng tự xóa sau 1 giờ nên không cần quản lý phiên.
Điểm và thời gian tính hoàn toàn phía server, client không bao giờ thấy đáp án trước khi
host công bố.

## Operating Context

- Diễn ra trong giờ học: 5-15 phút 1 lượt, vài lượt mỗi buổi, tần suất không cao nhưng
  mỗi lượt phải chạy trơn tru lần đầu.
- Thiết bị và đường truyền kém, cả lớp có thể chung 1 Wi-Fi / chung 1 IP.
- Hai bối cảnh dùng song song: chiếu projector (đọc từ xa) và phòng máy (mỗi em 1 máy).
- Ngôn ngữ giao diện: tiếng Việt.

## Capabilities and Constraints

- Tối đa 50 người chơi + 1 host mỗi phòng; mã phòng 6 số, nickname không trùng.
- Trạng thái phòng: `lobby → question → reveal → (question | finished)`.
- Điểm: đúng 500 + tối đa 500 thưởng tốc độ; sai 0; mỗi câu trả lời 1 lần; trễ bị từ chối.
- D1 lưu quiz/câu hỏi (giữ lại); Durable Object lưu trạng thái phòng (tự xóa sau 1 giờ).
- Chuỗi thao tác: host tạo quiz → mở phòng → chia sẻ mã → bắt đầu → hiện đáp án → câu tiếp.
- Ràng buộc kỹ thuật đã chốt trong `plan.md` (stack, API, luật bắt buộc) là nguồn sự thật.
- Giao diện phải chạy tốt ở 360px và ở 1920px chiếu projector.

## Brand Commitments

- Tên: **LitQuiz**.
- Giọng nói: tiếng Việt, direct, vui vừa phải, không sến, không kiểu "marketing".
- Không có logo/hình ảnh thương hiệu sẵn — nhận diện thị giác do dự án xây dựng trong đợt này.

## Evidence on Hand

- `plan.md`: tài liệu plan đầy đủ (mục tiêu, stack, thiết kế, 8 giai đoạn) — nguồn sự thật.
- Code hiện tại: React + Vite + Hono + Durable Objects, đã typecheck pass.
- Không có ảnh chụp, mẫu thiết kế, hay design system nào từ trước.

## Product Principles

1. Server là nguồn sự thật: thời gian, điểm, đáp án đều do server quyết định.
2. Vào chơi phải mất dưới 15 giây: mở link, nhập mã, nhập tên, chơi.
3. Đọc được ở mọi cỡ màn hình và mọi khoảng cách nhìn (kể cả hàng cuối lớp).
4. Lỗi và mất kết nối phải nói rõ chuyện gì xảy ra và cách khắc phục.
5. Không thêm tính năng ngoài phạm vi plan.md.

## Accessibility & Inclusion

- Không dựa riêng vào màu sắc để phân biệt đúng/sai (kèm dấu ✓/✕ và nhãn chữ).
- Nút bấm tối thiểu 44px, tương phản chữ trên nền đạt mức đọc được.
- Tôn trọng `prefers-reduced-motion`.
- Các lựa chọn A/B/C/D luôn có mặt chữ, không chỉ màu.
