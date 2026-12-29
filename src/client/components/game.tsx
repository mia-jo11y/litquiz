import { useEffect, useState } from "react";
import type { PlayerPublic } from "../../shared/schemas";

/* ---------------- Đồng hồ đếm ngược ---------------- */

/** 125000ms -> "2:05" */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function useCountdown(endsAt: number | null): number {
  const [remaining, setRemaining] = useState(() =>
    endsAt === null ? 0 : Math.max(0, endsAt - Date.now()),
  );

  useEffect(() => {
    if (endsAt === null) {
      setRemaining(0);
      return;
    }
    const tick = () => setRemaining(Math.max(0, endsAt - Date.now()));
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [endsAt]);

  return remaining;
}

export function TimerBar({ remainingMs, totalMs }: { remainingMs: number; totalMs: number }) {
  const ratio = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  const seconds = Math.ceil(remainingMs / 1000);
  const tone = ratio <= 0.2 ? "danger" : ratio <= 0.5 ? "warn" : "";
  return (
    <div className="row" style={{ gap: 12 }}>
      <div className="timer" style={{ flex: 1 }} role="timer" aria-label={`${seconds} giây còn lại`}>
        <div
          className={`timer-fill ${tone}`}
          style={{ width: `${(ratio * 100).toFixed(1)}%` }}
        />
      </div>
      <div className="timer-num">{seconds}s</div>
    </div>
  );
}

/* ---------------- Các lựa chọn ---------------- */

const OPTION_KEYS = ["A", "B", "C", "D"];

export function OptionList({
  options,
  selectedIndex,
  correctIndex,
  onSelect,
  disabled,
}: {
  options: string[];
  selectedIndex?: number | null;
  correctIndex?: number | null;
  onSelect?: (index: number) => void;
  disabled?: boolean;
}) {
  const revealed = typeof correctIndex === "number";
  const answered = typeof selectedIndex === "number";
  return (
    <div className="options">
      {options.map((option, index) => {
        const classes = ["option"];
        if (revealed) {
          if (index === correctIndex) classes.push("is-correct");
          else if (index === selectedIndex) classes.push("is-wrong");
          else classes.push("is-dim");
        } else if (index === selectedIndex) {
          classes.push("is-selected");
        }
        const locked = Boolean(disabled) || answered;
        return (
          <button
            key={index}
            type="button"
            className={classes.join(" ")}
            onClick={() => onSelect?.(index)}
            disabled={locked}
          >
            <span className="key">
              {OPTION_KEYS[index]}
              {revealed && index === correctIndex ? (
                <svg className="pen-ring" viewBox="0 0 100 100" aria-hidden="true">
                  <circle cx="50" cy="50" r="44" />
                </svg>
              ) : null}
            </span>
            <span className="text">{option}</span>
            {revealed && index === correctIndex ? <span className="mark good">✓</span> : null}
            {revealed && index === selectedIndex && index !== correctIndex ? (
              <span className="mark bad">✕</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- Người chơi ---------------- */

function initialOf(nickname: string): string {
  return nickname.trim().charAt(0).toUpperCase() || "?";
}

export function PlayerGrid({
  players,
  selfId,
}: {
  players: PlayerPublic[];
  selfId?: string | null;
}) {
  return (
    <div className="player-grid">
      {players.map((player) => (
        <div
          key={player.id}
          className={`chip${player.connected ? "" : " offline"}${player.id === selfId ? " me" : ""}`}
          title={player.connected ? "Đang online" : "Đã ngắt kết nối"}
        >
          <span className="avatar">{initialOf(player.nickname)}</span>
          <span className="nick">{player.nickname}</span>
          <span className={`dot${player.connected ? "" : " off"}`} />
        </div>
      ))}
    </div>
  );
}

/* ---------------- Bảng xếp hạng ---------------- */

export function Leaderboard({
  players,
  selfId,
  limit,
}: {
  players: PlayerPublic[];
  selfId?: string | null;
  limit?: number;
}) {
  const sorted = [...players].sort((a, b) =>
    b.score !== a.score ? b.score - a.score : a.nickname.localeCompare(b.nickname, "vi"),
  );
  const shown = limit ? sorted.slice(0, limit) : sorted;

  return (
    <div className="lb">
      {shown.map((player, index) => (
        <div
          key={player.id}
          className={`lb-row${player.id === selfId ? " me" : ""}${index === 0 ? " top1" : ""}`}
        >
          <span className="lb-rank">{index + 1}</span>
          <span className="lb-name">{player.nickname}</span>
          <span className="lb-score">{player.score.toLocaleString("vi-VN")}</span>
        </div>
      ))}
    </div>
  );
}

export function Podium({ players, selfId }: { players: PlayerPublic[]; selfId?: string | null }) {
  const sorted = [...players].sort((a, b) =>
    b.score !== a.score ? b.score - a.score : a.nickname.localeCompare(b.nickname, "vi"),
  );
  const top = sorted.slice(0, 3);
  const places = ["1", "2", "3"];
  const classes = ["first", "second", "third"];
  const order = [1, 0, 2]; // xếp medal 2 - 1 - 3 trên UI

  return (
    <div className="podium">
      {order
        .map((i) => ({ player: top[i], place: i }))
        .filter((entry): entry is { player: PlayerPublic; place: number } => Boolean(entry.player))
        .map(({ player, place }) => (
          <div key={player.id} className={`step ${classes[place] ?? ""}`}>
            <div className="medal">{places[place]}</div>
            <div className="name" title={player.nickname}>
              {player.nickname}
              {player.id === selfId ? " (bạn)" : ""}
            </div>
            <div className="score">{player.score.toLocaleString("vi-VN")} điểm</div>
          </div>
        ))}
    </div>
  );
}
