import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { quizInputSchema, MAX_TIME_LIMIT_SEC, MIN_TIME_LIMIT_SEC } from "../../shared/schemas";
import { Loading, SheetHead, Toast } from "../components/ui";
import { IconChevronDown, IconChevronUp, IconPlus } from "../components/icons";

const OPTION_KEYS = ["A", "B", "C", "D"];

interface DraftQuestion {
  content: string;
  options: string[];
  correctIndex: number;
  timeLimitSec: number;
}

function blankQuestion(): DraftQuestion {
  return { content: "", options: ["", "", "", ""], correctIndex: 0, timeLimitSec: 30 };
}

export default function QuizEditor() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState<DraftQuestion[]>([blankQuestion()]);
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    api
      .getQuiz(id)
      .then((result) => {
        if (cancelled) return;
        setTitle(result.quiz.title);
        setQuestions(
          result.quiz.questions.map((question) => ({
            content: question.content,
            options: [...question.options],
            correctIndex: question.correctIndex,
            timeLimitSec: question.timeLimitSec,
          })),
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : "Không tải được quiz");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  function updateQuestion(index: number, patch: Partial<DraftQuestion>) {
    setQuestions((current) =>
      current.map((question, i) => (i === index ? { ...question, ...patch } : question)),
    );
  }

  function updateOption(questionIndex: number, optionIndex: number, value: string) {
    setQuestions((current) =>
      current.map((question, i) => {
        if (i !== questionIndex) return question;
        const options = question.options.map((option, j) => (j === optionIndex ? value : option));
        return { ...question, options };
      }),
    );
  }

  function moveQuestion(index: number, delta: number) {
    setQuestions((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const a = next[index];
      const b = next[target];
      if (!a || !b) return current;
      next[index] = b;
      next[target] = a;
      return next;
    });
  }

  function duplicateQuestion(index: number) {
    setQuestions((current) => {
      if (current.length >= 50) return current;
      const source = current[index];
      if (!source) return current;
      const copy: DraftQuestion = { ...source, options: [...source.options] };
      const next = [...current];
      next.splice(index + 1, 0, copy);
      return next;
    });
  }

  function removeQuestion(index: number) {
    setQuestions((current) => (current.length <= 1 ? current : current.filter((_, i) => i !== index)));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const payload = {
      title: title.trim(),
      questions: questions.map((question) => ({
        content: question.content.trim(),
        options: question.options.map((option) => option.trim()),
        correctIndex: question.correctIndex,
        timeLimitSec: question.timeLimitSec,
      })),
    };
    const parsed = quizInputSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ");
      return;
    }
    setBusy(true);
    try {
      if (id) await api.updateQuiz(id, parsed.data);
      else await api.createQuiz(parsed.data);
      navigate("/admin", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Không lưu được quiz");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="container wide">
        <SheetHead back="/admin" backLabel="Trang quản lý" />
        <Loading label="Đang tải quiz..." />
      </div>
    );
  }

  return (
    <div className="container wide">
      <SheetHead back="/admin" backLabel="Trang quản lý" />

      <form className="stack" onSubmit={save}>
        <section className="card">
          <h1>{id ? "Sửa quiz" : "Quiz mới"}</h1>
          <div className="field">
            <label className="label" htmlFor="quiz-title">
              Tên quiz
            </label>
            <input
              id="quiz-title"
              className="input"
              maxLength={120}
              placeholder="Ví dụ: Trắc nghiệm Ngữ văn 9"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="spread" style={{ marginTop: 14 }}>
            <span className="hint">{questions.length} câu hỏi</span>
            <span className="hint">
              Mỗi câu 4 lựa chọn · 1 đáp án đúng · {MIN_TIME_LIMIT_SEC}–
              {MAX_TIME_LIMIT_SEC} giây
            </span>
          </div>
        </section>

        {questions.map((question, index) => (
          <section className="q-editor" key={index}>
            <div className="q-editor-head">
              <span className="q-number">CÂU {index + 1}</span>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => moveQuestion(index, -1)}
                  disabled={index === 0}
                  aria-label="Chuyển câu này lên"
                >
                  <IconChevronUp />
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => moveQuestion(index, 1)}
                  disabled={index === questions.length - 1}
                  aria-label="Chuyển câu này xuống"
                >
                  <IconChevronDown />
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => duplicateQuestion(index)}
                >
                  Nhân bản
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => removeQuestion(index)}
                  disabled={questions.length <= 1}
                >
                  Xóa
                </button>
              </div>
            </div>

            <div className="field">
              <label className="label" htmlFor={`q-${index}`}>
                Nội dung câu hỏi
              </label>
              <textarea
                id={`q-${index}`}
                className="input"
                rows={2}
                maxLength={500}
                placeholder="Nhập câu hỏi..."
                value={question.content}
                onChange={(event) => updateQuestion(index, { content: event.target.value })}
              />
            </div>

            <div className="stack" style={{ gap: 10, marginTop: 12 }}>
              {question.options.map((option, optionIndex) => (
                <div className="opt-edit" key={optionIndex}>
                  <span className="key">{OPTION_KEYS[optionIndex]}</span>
                  <input
                    className="input"
                    type="text"
                    maxLength={120}
                    placeholder={`Lựa chọn ${OPTION_KEYS[optionIndex]}`}
                    value={option}
                    onChange={(event) => updateOption(index, optionIndex, event.target.value)}
                  />
                  <button
                    type="button"
                    className={`pick${question.correctIndex === optionIndex ? " on" : ""}`}
                    aria-pressed={question.correctIndex === optionIndex}
                    onClick={() => updateQuestion(index, { correctIndex: optionIndex })}
                  >
                    {question.correctIndex === optionIndex ? "✓ Đúng" : "Chọn"}
                  </button>
                </div>
              ))}
            </div>

            <div className="row" style={{ marginTop: 12 }}>
              <label className="label" htmlFor={`time-${index}`}>
                Thời gian (giây)
              </label>
              <input
                id={`time-${index}`}
                className="input time-input"
                type="number"
                inputMode="numeric"
                min={MIN_TIME_LIMIT_SEC}
                max={MAX_TIME_LIMIT_SEC}
                value={question.timeLimitSec}
                onChange={(event) =>
                  updateQuestion(index, {
                    timeLimitSec: Number(event.target.value) || MIN_TIME_LIMIT_SEC,
                  })
                }
              />
            </div>
          </section>
        ))}

        <button
          type="button"
          className="btn btn-ghost btn-block"
          onClick={() => setQuestions((current) => [...current, blankQuestion()])}
          disabled={questions.length >= 50}
        >
          <IconPlus />
          Thêm câu hỏi
        </button>

        {error ? <div className="error-text">{error}</div> : null}

        <div className="row">
          <Link to="/admin" className="btn btn-ghost">
            Hủy
          </Link>
          <button className="btn btn-primary btn-lg" style={{ flex: 1 }} type="submit" disabled={busy}>
            {busy ? "Đang lưu..." : id ? "Lưu thay đổi" : "Tạo quiz"}
          </button>
        </div>
      </form>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
