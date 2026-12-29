import { Link } from "react-router-dom";
import { SheetHead } from "../components/ui";
import { IconArrowRight } from "../components/icons";

export default function Home() {
  const today = new Date().toLocaleDateString("vi-VN");

  return (
    <div className="container">
      <SheetHead right={<span className="mono">{today} · PHIẾU TRẢ LỜI</span>} />

      <div className="center" style={{ paddingTop: "7vh" }}>
        <div className="logo">
          Lit<span className="pen">Quiz</span>
        </div>

        {/* dãy ô tròn: chữ ký của phiếu trả lời */}
        <div className="bubble-row" aria-hidden="true">
          <span className="bubble on" />
          <span className="bubble on" />
          <span className="bubble" />
          <span className="bubble" />
          <span className="bubble" />
          <span className="bubble" />
        </div>

        <p className="muted" style={{ maxWidth: 560, margin: "18px auto 0", lineHeight: 1.6 }}>
          Host tạo phòng, cả lớp vào bằng mã 6 chữ số, trả lời cùng lúc và so điểm theo thời gian
          thực.
        </p>
      </div>

      <div className="choice-list">
        <Link to="/join" className="choice">
          <span className="choice-text">
            <span className="h">Vào trò chơi</span>
            <span className="s">Nhập mã phòng và biệt danh để tham gia</span>
          </span>
          <IconArrowRight className="choice-go" />
        </Link>

        <Link to="/admin" className="choice">
          <span className="choice-text">
            <span className="h">Tạo quiz &amp; bắt đầu</span>
            <span className="s">Soạn câu hỏi, mở phòng và điều khiển trò chơi</span>
          </span>
          <IconArrowRight className="choice-go" />
        </Link>
      </div>

      <div className="footer-note">
        50 người chơi + 1 host · điểm tính theo server · phòng tự xóa sau 1 giờ
      </div>
    </div>
  );
}
