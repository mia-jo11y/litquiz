import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, getAdminPassword, setAdminPassword } from "../api";
import { saveHostToken } from "../session";
import type { QuizListItem } from "../../shared/schemas";
import { Loading, SheetHead, Toast } from "../components/ui";
import { IconPlus } from "../components/icons";

export default function Admin() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [quizzes, setQuizzes] = useState<QuizListItem[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    if (!getAdminPassword()) {
      setReady(true);
      return;
    }
    let cancelled = false;
    api
      .listQuizzes()
      .then((result) => {
        if (cancelled) return;
        setQuizzes(result.items);
        setUnlocked(true);
      })
      .catch(() => {
        if (cancelled) return;
        setAdminPassword("");
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setAdminPassword(input.trim());
    try {
      const result = await api.listQuizzes();
      setQuizzes(result.items);
      setUnlocked(true);
      setInput("");
    } catch (err) {
      setAdminPassword("");
      setError(err instanceof ApiError ? err.message : "Không mở được trang quản lý");
    } finally {
      setBusy(false);
    }
  }

  async function openRoom(quiz: QuizListItem) {
    setOpening(quiz.id);
    setError(null);
    try {
      const created = await api.createRoom(quiz.id);
      saveHostToken(created.code, created.hostToken);
      navigate(`/host/${created.code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Không tạo được phòng");
    } finally {
      setOpening(null);
    }
  }

  async function removeQuiz(quiz: QuizListItem) {
    if (!window.confirm(`Xóa quiz "${quiz.title}"? Hành động này không hoàn tác được.`)) return;
    try {
      await api.deleteQuiz(quiz.id);
      setQuizzes((current) => current.filter((item) => item.id !== quiz.id));
      setToast("Đã xóa quiz");
    } catch (err) {
      setToast(err instanceof ApiError ? err.message : "Không xóa được quiz");
    }
  }

  if (!ready) {
    return (
      <div className="container">
        <SheetHead back="/" backLabel="Trang chủ" />
        <Loading label="Đang kiểm tra..." />
      </div>
    );
  }

  /* ---------------- cổng mật khẩu ---------------- */
  if (!unlocked) {
    return (
      <div className="container">
        <SheetHead back="/" backLabel="Trang chủ" />
        <section className="card">
          <h1>Trang quản lý</h1>
          <p className="muted" style={{ marginTop: 0 }}>
            Nhập mật khẩu admin để soạn quiz và mở phòng.
          </p>
          <form className="stack" onSubmit={unlock} style={{ marginTop: 18 }}>
            <div className="field">
              <label className="label" htmlFor="admin-password">
                Mật khẩu admin
              </label>
              <input
                id="admin-password"
                className="input"
                type="password"
                autoComplete="current-password"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Nhập mật khẩu"
              />
            </div>
            {error ? <div className="error-text">{error}</div> : null}
            <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>
              {busy ? "Đang kiểm tra..." : "Vào trang quản lý"}
            </button>
          </form>
          <div className="hint" style={{ marginTop: 14 }}>
            Mật khẩu đặt bằng <code>wrangler secret put ADMIN_PASSWORD</code> (hoặc trong file{" "}
            <code>.dev.vars</code> khi chạy local).
          </div>
        </section>
        <Toast message={toast} onDone={() => setToast(null)} />
      </div>
    );
  }

  /* ---------------- danh sách quiz ---------------- */
  return (
    <div className="container">
      <SheetHead
        back="/"
        backLabel="Trang chủ"
        right={
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() => {
              setAdminPassword("");
              setUnlocked(false);
              setQuizzes([]);
            }}
          >
            Đăng xuất
          </button>
        }
      />

      <section className="card">
        <div className="spread">
          <div>
            <h1 style={{ marginBottom: 0 }}>Quiz của bạn</h1>
          </div>
          <Link to="/admin/quiz/new" className="btn btn-primary">
            <IconPlus />
            Tạo quiz
          </Link>
        </div>

        {error ? <div className="error-text" style={{ marginTop: 12 }}>{error}</div> : null}

        <div className="divider" />

        {quizzes.length === 0 ? (
          <div className="empty">
            <div className="stamp">CHƯA CÓ QUIZ</div>
            <p className="muted">Tạo quiz đầu tiên để mở phòng chơi cho lớp.</p>
            <Link to="/admin/quiz/new" className="btn btn-primary">
              Tạo quiz đầu tiên
            </Link>
          </div>
        ) : (
          <div className="stack">
            {quizzes.map((quiz) => (
              <div className="list-item" key={quiz.id}>
                <div className="info">
                  <div className="title">{quiz.title}</div>
                  <div className="meta">
                    {quiz.questionCount} câu · tạo{" "}
                    {new Date(quiz.createdAt).toLocaleDateString("vi-VN")}
                  </div>
                </div>
                <div className="row">
                  <Link to={`/admin/quiz/${quiz.id}`} className="btn btn-sm btn-ghost">
                    Sửa
                  </Link>
                  <button
                    className="btn btn-sm btn-primary"
                    type="button"
                    disabled={opening === quiz.id || quiz.questionCount === 0}
                    onClick={() => openRoom(quiz)}
                  >
                    {opening === quiz.id ? "Đang mở..." : "Mở phòng"}
                  </button>
                  <button
                    className="btn btn-sm btn-danger"
                    type="button"
                    onClick={() => removeQuiz(quiz)}
                  >
                    Xóa
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
