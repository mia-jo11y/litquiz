import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ConnectionBanner, Loading, SheetHead, Toast } from "../components/ui";
import {
  Leaderboard,
  OptionList,
  PlayerGrid,
  Podium,
  TimerBar,
  formatClock,
  useCountdown,
} from "../components/game";
import { useRoomSocket } from "../hooks/useRoomSocket";
import { loadSession } from "../session";

const CLOSED_TEXT: Record<string, string> = {
  expired: "Phòng đã tự xóa sau 1 giờ. Nhờ host mở phòng mới để chơi tiếp.",
  timeout: "Mất kết nối quá lâu, phiên chơi đã đóng. Vào lại phòng nếu còn hoạt động.",
};

export default function Player() {
  const { code = "" } = useParams();
  const session = loadSession(code);
  const { view, send, retry } = useRoomSocket(code, session ? `player:${session.token}` : null);

  const [choice, setChoice] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const questionIndex = view.currentQuestion?.index ?? -1;
  const remainingMs = useCountdown(view.status === "question" ? view.endsAt : null);

  useEffect(() => {
    setChoice(null);
  }, [questionIndex, view.status]);

  useEffect(() => {
    if (!view.lastError) return;
    setToast(view.lastError.message);
    // Nếu server từ chối câu trả lời vì hết giờ / sai trạng thái / sai câu,
    // gỡ trạng thái "đã ghi nhận" lạc quan để tránh báo sai cho người chơi.
    if (
      view.lastError.code === "TIME_UP" ||
      view.lastError.code === "NOT_IN_QUESTION" ||
      view.lastError.code === "WRONG_QUESTION"
    ) {
      setChoice(null);
    }
  }, [view.lastError]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  if (!code || !session) {
    return <Navigate to={`/join?code=${code}`} replace />;
  }

  const banner = (
    <ConnectionBanner connection={view.connection} error={view.connectionError} onRetry={retry} />
  );
  const qNumber = view.questionIndex === null ? 0 : view.questionIndex + 1;
  const clock =
    view.status === "question" ? formatClock(remainingMs) : view.status === "reveal" ? "—" : "—";

  const head = (
    <SheetHead
      code={code}
      right={
        <>
          <span className="mono">
            {view.questionCount > 0 ? `CÂU ${qNumber}/${view.questionCount}` : "CHỜ BẮT ĐẦU"}
          </span>
          <span className={`clock${view.status === "question" ? " live" : ""}`}>{clock}</span>
        </>
      }
    />
  );

  /* ---------------- phòng đã đóng ---------------- */
  if (view.closedReason) {
    return (
      <div className="container">
        {head}
        <div className="center-box">
          <div className="stamp stamp-lg">PHÒNG ĐÃ ĐÓNG</div>
          <h1>Hết lượt chơi</h1>
          <p className="muted" style={{ maxWidth: 380 }}>
            {CLOSED_TEXT[view.closedReason] ?? "Phòng không còn hoạt động."}
          </p>
          <Link to="/" className="btn btn-primary btn-lg">
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  /* ---------------- chưa nhận được trạng thái ---------------- */
  if (!view.status) {
    return (
      <div className="container">
        {head}
        {banner}
        <Loading label="Đang vào phòng..." />
      </div>
    );
  }

  /* ----------------lobby ---------------- */
  if (view.status === "lobby") {
    return (
      <div className="container">
        {head}
        {banner}
        <section className="card">
          <div className="eyebrow">Đang chờ host bắt đầu</div>
          <div className="room-code">{code}</div>
          <p className="muted" style={{ marginTop: 10 }}>
            Giao mã này cho bạn bè nếu chưa ai vào. Trò chơi bắt đầu khi host bấm.
          </p>
          <div className="spread" style={{ marginTop: 16 }}>
            <span className="stamp">BẠN: {view.selfNickname}</span>
            <span className="stamp stamp-red">
              {view.players.length} NGƯỜI ĐÃ VÀO
            </span>
          </div>
          <div className="divider" />
          <h3 className="section-label">Danh sách người chơi</h3>
          <PlayerGrid players={view.players} selfId={view.selfId} />
          <div className="waiting">Chờ host bắt đầu trò chơi…</div>
        </section>
      </div>
    );
  }

  /* ---------------- câu hỏi ---------------- */
  if (view.status === "question" && view.currentQuestion) {
    const { question } = view.currentQuestion;
    const answered = choice !== null;
    return (
      <div className="container">
        {head}
        {banner}
        <section className="card">
          <div className="q-head">
            <div className="q-index">CÂU {qNumber} / {view.questionCount}</div>
            <div className={`clock live${remainingMs < 5000 ? " urgent" : ""}`}>
              {formatClock(remainingMs)}
            </div>
          </div>
          <TimerBar
            remainingMs={remainingMs}
            totalMs={question.timeLimitSec * 1000}
          />
          <h1 className="q-text">{question.content}</h1>
          <OptionList
            options={question.options}
            selectedIndex={choice}
            onSelect={(index) => {
              if (choice !== null) return;
              const ok = send({
                type: "player:answer",
                questionIndex: view.currentQuestion?.index ?? 0,
                choice: index,
              });
              if (ok) setChoice(index);
              else setToast("Chưa gửi được câu trả lời, thử lại nhé");
            }}
            disabled={answered}
          />
          <div className={`answer-note${answered ? " ok" : ""}`}>
            {answered
              ? "✓ Đã ghi nhận — chờ host công bố đáp án"
              : "Chọn một đáp án. Bạn chỉ được trả lời một lần mỗi câu."}
          </div>
        </section>
        <Toast message={toast} onDone={() => setToast(null)} />
      </div>
    );
  }

  /* ---------------- công bố đáp án ---------------- */
  if (view.status === "reveal" && view.lastReveal) {
    const { question, results, leaderboard, index } = view.lastReveal;
    const mine = results.find((result) => result.playerId === view.selfId);
    const correct = mine?.correct ?? false;
    const answeredAtAll = mine?.choice !== null && mine?.choice !== undefined;

    return (
      <div className="container">
        {head}
        {banner}
        <section className="card">
          <div className="result-head">
            <div className={`pen-mark${correct ? " good" : " bad"}`}>
              {correct ? "✓" : "✕"}
            </div>
            <div>
              <div className="q-index">CÂU {index + 1} · ĐÃ CÔNG BỐ</div>
              <div className={`points-pop${correct ? "" : " zero"}`}>
                {correct ? `+${mine?.gained ?? 0} điểm` : answeredAtAll ? "0 điểm" : "Hết giờ"}
              </div>
            </div>
            <div className="stamp stamp-red" style={{ marginLeft: "auto" }}>
              {view.players.length} NGƯỜI
            </div>
          </div>

          <OptionList
            options={question.options}
            selectedIndex={mine?.choice ?? null}
            correctIndex={question.correctIndex}
            disabled
          />

          <div className="divider" />
          <h3 className="section-label">Bảng hạng câu này</h3>
          <Leaderboard players={leaderboard} selfId={view.selfId} limit={8} />
          <div className="answer-note">Điểm: đúng 500 + thưởng tốc độ tối đa 500 · sai 0</div>
        </section>
        <Toast message={toast} onDone={() => setToast(null)} />
      </div>
    );
  }

  /* ---------------- kết thúc ---------------- */
  const finalBoard = view.finalLeaderboard ?? view.players;
  const myRank = finalBoard.findIndex((player) => player.id === view.selfId);
  return (
    <div className="container">
      {head}
      {banner}
      <section className="card">
        <h1 className="q-text" style={{ marginTop: 0 }}>
          Bảng xếp hạng cuối cùng
        </h1>
        <Podium players={finalBoard} selfId={view.selfId} />
        <div className="divider" />
        <Leaderboard players={finalBoard} selfId={view.selfId} />
        {myRank >= 0 ? (
          <div className="answer-note ok">
            Bạn đứng hạng {myRank + 1} với{" "}
            {(finalBoard[myRank]?.score ?? 0).toLocaleString("vi-VN")} điểm.
          </div>
        ) : null}
        <div className="row" style={{ marginTop: 16 }}>
          <Link to="/" className="btn btn-ghost btn-block">
            Về trang chủ
          </Link>
        </div>
      </section>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
