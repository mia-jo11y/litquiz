import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ConnectionBanner, FullMessage, Loading, SheetHead, Toast } from "../components/ui";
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
import { loadHostToken } from "../session";

export default function HostRoom() {
  const { code = "" } = useParams();
  const hostToken = loadHostToken(code);
  const { view, send, retry } = useRoomSocket(code, hostToken ? `host:${hostToken}` : null);

  const [toast, setToast] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const remainingMs = useCountdown(view.status === "question" ? view.endsAt : null);

  useEffect(() => {
    if (view.lastError) setToast(view.lastError.message);
  }, [view.lastError]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  if (!code || !hostToken) {
    return (
      <div className="container wide">
        <SheetHead />
        <FullMessage
          title="Không có phiên host"
          description="Hãy tạo phòng từ trang quản lý, phiên host chỉ sống trong tab này."
          action={
            <Link to="/admin" className="btn btn-primary btn-lg">
              Về trang quản lý
            </Link>
          }
        />
      </div>
    );
  }

  const joinUrl = `${window.location.origin}/join?code=${code}`;
  const qNumber = view.questionIndex === null ? 0 : view.questionIndex + 1;
  const lastQuestion = qNumber >= view.questionCount;

  const head = (
    <SheetHead
      code={code}
      right={
        <>
          <span className="mono">
            {view.questionCount > 0 && view.status !== "lobby"
              ? `CÂU ${qNumber}/${view.questionCount}`
              : `${view.players.length} NGƯỜI`}
          </span>
          <span className={`clock${view.status === "question" ? " live" : ""}`}>
            {view.status === "question" ? formatClock(remainingMs) : "—"}
          </span>
        </>
      }
    />
  );

  const banner = (
    <ConnectionBanner connection={view.connection} error={view.connectionError} onRetry={retry} />
  );

  if (view.closedReason) {
    return (
      <div className="container wide">
        {head}
        <div className="center-box">
          <div className="stamp stamp-lg">PHÒNG ĐÃ ĐÓNG</div>
          <h1>Phòng đã hết hạn</h1>
          <p className="muted">Phòng tự xóa sau 1 giờ. Tạo phòng mới để chơi tiếp.</p>
          <Link to="/admin" className="btn btn-primary btn-lg">
            Tạo phòng mới
          </Link>
        </div>
      </div>
    );
  }

  if (!view.status) {
    return (
      <div className="container wide">
        {head}
        {banner}
        <Loading label="Đang mở phòng..." />
      </div>
    );
  }

  /* ---------------- lobby ---------------- */
  if (view.status === "lobby") {
    return (
      <div className="container wide">
        {head}
        {banner}
        <section className="card">
          <div className="eyebrow">Mở mã này cho cả lớp</div>
          <div className="room-code">{code}</div>
          <p className="muted" style={{ marginTop: 10 }}>
            Học sinh vào <b>{joinUrl.replace(/^https?:\/\//, "")}</b> rồi nhập mã 6 số và biệt danh.
          </p>
          <div className="row" style={{ marginTop: 14 }}>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(joinUrl)
                  .then(() => setCopied(true))
                  .catch(() => setToast("Không sao chép được, hãy copy thủ công"));
              }}
            >
              {copied ? "✓ Đã sao chép" : "Sao chép link vào phòng"}
            </button>
            <span className="stamp stamp-red">{view.players.length}/50 NGƯỜI</span>
          </div>

          <div className="divider" />
          <h3 className="section-label">Người chơi đã vào</h3>
          {view.players.length === 0 ? (
            <div className="waiting">Chưa có ai vào phòng…</div>
          ) : (
            <PlayerGrid players={view.players} selfId={view.selfId} />
          )}

          <button
            className="btn btn-primary btn-lg btn-block start-btn"
            type="button"
            disabled={view.players.length === 0}
            onClick={() => {
              if (!send({ type: "host:start" })) setToast("Chưa kết nối được tới phòng");
            }}
          >
            Bắt đầu trò chơi
          </button>
          {view.players.length === 0 ? (
            <div className="answer-note">Cần ít nhất 1 người chơi để bắt đầu.</div>
          ) : null}
        </section>
        <Toast message={toast} onDone={() => setToast(null)} />
      </div>
    );
  }

  /* ---------------- câu hỏi ---------------- */
  if (view.status === "question" && view.currentQuestion) {
    const { question } = view.currentQuestion;
    const answeredCount = view.players.length;
    return (
      <div className="container wide">
        {head}
        {banner}
        <section className="card">
          <div className="q-head">
            <div className="q-index">CÂU {qNumber} / {view.questionCount}</div>
            <div className={`clock live${remainingMs < 5000 ? " urgent" : ""}`}>
              {formatClock(remainingMs)}
            </div>
          </div>
          <TimerBar remainingMs={remainingMs} totalMs={question.timeLimitSec * 1000} />
          <h1 className="q-text">{question.content}</h1>
          <OptionList options={question.options} disabled />

          <div className="spread" style={{ marginTop: 16 }}>
            <span className="answer-note">{answeredCount} người trong phòng</span>
            <button
              className="btn btn-primary btn-lg"
              type="button"
              onClick={() => {
                if (!send({ type: "host:reveal" })) setToast("Chưa kết nối được tới phòng");
              }}
            >
              Công bố đáp án
            </button>
          </div>
        </section>
        <Toast message={toast} onDone={() => setToast(null)} />
      </div>
    );
  }

  /* ---------------- công bố đáp án ---------------- */
  if (view.status === "reveal" && view.lastReveal) {
    const { question, results, leaderboard, index } = view.lastReveal;
    return (
      <div className="container wide">
        {head}
        {banner}
        <section className="card">
          <div className="result-head">
            <div className="pen-mark good">✓</div>
            <div>
              <div className="q-index">CÂU {index + 1} · ĐÁP ÁN ĐÚNG LÀ {["A", "B", "C", "D"][question.correctIndex] ?? "?"}</div>
              <div className="points-pop">{question.options[question.correctIndex]}</div>
            </div>
          </div>
          <OptionList options={question.options} correctIndex={question.correctIndex} disabled />

          <div className="divider" />
          <h3 className="section-label">Kết quả cả lớp</h3>
          <div className="answer-list">
            {results.slice(0, 8).map((result) => (
              <div className="answer-row" key={result.playerId}>
                <span className={`pen-mini${result.correct ? " good" : " bad"}`}>
                  {result.correct ? "✓" : "✕"}
                </span>
                <span className="who">{result.nickname}</span>
                <span className={`pts${result.gained > 0 ? "" : " zero"}`}>
                  +{result.gained}
                </span>
              </div>
            ))}
          </div>

          <div className="divider" />
          <h3 className="section-label">Bảng xếp hạng</h3>
          <Leaderboard players={leaderboard} limit={8} />

          <button
            className="btn btn-primary btn-lg btn-block"
            style={{ marginTop: 18 }}
            type="button"
            onClick={() => {
              if (!send({ type: "host:next" })) setToast("Chưa kết nối được tới phòng");
            }}
          >
            {lastQuestion ? "Xem bảng xếp hạng cuối" : "Câu tiếp theo"}
          </button>
        </section>
        <Toast message={toast} onDone={() => setToast(null)} />
      </div>
    );
  }

  /* ---------------- kết thúc ---------------- */
  const finalBoard = view.finalLeaderboard ?? view.players;
  return (
    <div className="container wide">
      {head}
      {banner}
      <section className="card">
        <h1 className="q-text" style={{ marginTop: 0 }}>
          Bảng xếp hạng cuối cùng
        </h1>
        <Podium players={finalBoard} />
        <div className="divider" />
        <Leaderboard players={finalBoard} />
        <div className="row" style={{ marginTop: 18 }}>
          <Link to="/admin" className="btn btn-ghost btn-block">
            Về trang quản lý
          </Link>
        </div>
      </section>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
