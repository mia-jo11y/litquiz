import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { IconArrowLeft } from "./icons";

/** Đầu trang in trên giấy: thương hiệu, mã phòng, thông tin bên phải. */
export function SheetHead({
  back,
  backLabel,
  code,
  right,
}: {
  back?: string;
  backLabel?: string;
  code?: string;
  right?: ReactNode;
}) {
  return (
    <header className="sheet-head">
      <div className="row">
        {back ? (
          <Link to={back} className="btn btn-sm btn-ghost" aria-label={backLabel ?? "Quay lại"}>
            <IconArrowLeft />
            {backLabel ?? "Quay lại"}
          </Link>
        ) : null}
        <Link to="/" className="brand-mini">
          Lit<span>Quiz</span>
        </Link>
        {code ? <span className="stamp">PHÒNG {code}</span> : null}
      </div>
      <div className="sheet-head-right">{right}</div>
    </header>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <div className="center-box">
      <div className="spinner" />
      <div className="muted">{label ?? "Đang tải..."}</div>
    </div>
  );
}

export function FullMessage({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="center-box">
      <div className="stamp stamp-lg">LỖI</div>
      <h2>{title}</h2>
      {description ? <p className="muted">{description}</p> : null}
      {action}
    </div>
  );
}

/** Thông báo lỗi biến mất sau vài giây. */
export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  if (!message) return null;
  return (
    <div className="toast" role="alert" onClick={onDone}>
      {message}
    </div>
  );
}

/** Dải trạng thái kết nối (chỉ hiện khi mất kết nối). */
export function ConnectionBanner({
  connection,
  error,
  onRetry,
}: {
  connection: "connecting" | "open" | "closed";
  error: string | null;
  onRetry: () => void;
}) {
  if (connection === "open") return null;
  if (connection === "connecting") {
    return (
      <div className="banner warn">
        <span className="pen-mini">…</span> Đang kết nối lại tới phòng chơi
      </div>
    );
  }
  return (
    <div className="banner danger" style={{ flexDirection: "column", alignItems: "stretch" }}>
      <div className="row">
        <span className="pen-mini bad">✕</span>
        <span>{error ?? "Mất kết nối tới phòng chơi"}</span>
      </div>
      <button className="btn btn-sm btn-primary" style={{ marginTop: 10 }} onClick={onRetry}>
        Thử lại
      </button>
    </div>
  );
}
