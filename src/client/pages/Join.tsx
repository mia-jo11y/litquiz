import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { loadSession, saveSession } from "../session";
import { SheetHead } from "../components/ui";

export default function Join() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [code, setCode] = useState((searchParams.get("code") ?? "").replace(/\D/g, "").slice(0, 6));
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Nếu đã từng vào phòng này, điền sẵn biệt danh để vào lại chỉ cần một chạm.
  useEffect(() => {
    const existing = loadSession(code);
    if (existing) setNickname((current) => current || existing.nickname);
  }, [code]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const trimmedNickname = nickname.trim();
    if (code.length !== 6) {
      setError("Mã phòng phải có đúng 6 chữ số");
      return;
    }
    if (trimmedNickname.length < 1 || trimmedNickname.length > 20) {
      setError("Nickname phải từ 1 đến 20 ký tự");
      return;
    }
    setBusy(true);
    try {
      // Nếu đã có phiên của chính mình cho phòng này (về lại trang join), dùng lại token.
      const existing = loadSession(code);
      const payload =
        existing && existing.nickname.toLowerCase() === trimmedNickname.toLowerCase()
          ? { token: existing.token }
          : { nickname: trimmedNickname };
      const result = await api.joinRoom(code, payload);
      saveSession(code, {
        token: result.token,
        playerId: result.playerId,
        nickname: result.nickname,
      });
      navigate(`/play/${code}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Không thể vào phòng");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <SheetHead back="/" backLabel="Trang chủ" right={<span className="mono">PHIẾU THAM GIA</span>} />
      <div className="card">
        <h1>Vào trò chơi</h1>
        <p className="muted" style={{ marginTop: 0 }}>
          Nhập mã phòng do host chia sẻ.
        </p>

        <form className="stack" onSubmit={submit} style={{ marginTop: 18 }}>
          <div className="field">
            <label className="label" htmlFor="code">
              Mã phòng
            </label>
            <input
              id="code"
              className="input code-input"
              inputMode="numeric"
              autoComplete="off"
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </div>

          <div className="field">
            <label className="label" htmlFor="nickname">
              Biệt danh
            </label>
            <input
              id="nickname"
              className="input"
              maxLength={20}
              placeholder="Tên hiển thị trong lớp"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </div>

          {error ? <div className="error-text">{error}</div> : null}

          <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>
            {busy ? "Đang vào phòng..." : "Vào phòng"}
          </button>
        </form>
      </div>
    </div>
  );
}
