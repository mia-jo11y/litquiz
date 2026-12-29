import type {
  PlayerPublic,
  QuestionPublic,
  QuestionRevealed,
  RevealResult,
  RoomStatus,
  ServerMessage,
} from "../shared/schemas";

/** Trạng thái phòng mà UI vẽ ra, cập nhật hoàn toàn từ server message. */
export interface RoomView {
  connection: "connecting" | "open" | "closed";
  connectionError: string | null;
  role: "host" | "player" | null;
  selfId: string | null;
  selfNickname: string | null;
  status: RoomStatus | null;
  questionIndex: number | null;
  questionStartedAt: number | null;
  endsAt: number | null;
  questionCount: number;
  players: PlayerPublic[];
  currentQuestion: { index: number; question: QuestionPublic } | null;
  lastReveal: {
    index: number;
    question: QuestionRevealed;
    results: RevealResult[];
    leaderboard: PlayerPublic[];
  } | null;
  finalLeaderboard: PlayerPublic[] | null;
  closedReason: string | null;
  lastError: { code: string; message: string; at: number } | null;
}

export const initialRoomView: RoomView = {
  connection: "connecting",
  connectionError: null,
  role: null,
  selfId: null,
  selfNickname: null,
  status: null,
  questionIndex: null,
  questionStartedAt: null,
  endsAt: null,
  questionCount: 0,
  players: [],
  currentQuestion: null,
  lastReveal: null,
  finalLeaderboard: null,
  closedReason: null,
  lastError: null,
};

/** Áp 1 server message vào trạng thái (bất biến: trả về view mới). */
export function applyServerMessage(view: RoomView, message: ServerMessage): RoomView {
  switch (message.type) {
    case "room:state": {
      const next: RoomView = {
        ...view,
        role: message.role,
        selfId: message.selfId,
        selfNickname: message.selfNickname,
        status: message.status,
        questionIndex: message.questionIndex,
        questionStartedAt: message.questionStartedAt,
        endsAt: message.endsAt,
        questionCount: message.questionCount,
        players: message.players,
        closedReason: null,
      };
      if (message.status === "lobby") {
        next.currentQuestion = null;
        next.lastReveal = null;
        next.finalLeaderboard = null;
      }
      if (message.status === "finished") {
        next.finalLeaderboard = [...message.players].sort((a, b) =>
          b.score !== a.score ? b.score - a.score : a.nickname.localeCompare(b.nickname, "vi"),
        );
      }
      return next;
    }
    case "lobby:players":
      return { ...view, players: message.players };
    case "question:show":
      return {
        ...view,
        status: "question",
        questionIndex: message.questionIndex,
        endsAt: message.endsAt,
        questionCount: message.questionCount,
        currentQuestion: { index: message.questionIndex, question: message.question },
        lastReveal: null,
        lastError: null,
      };
    case "question:reveal":
      return {
        ...view,
        status: "reveal",
        questionIndex: message.questionIndex,
        players: message.leaderboard,
        lastReveal: {
          index: message.questionIndex,
          question: message.question,
          results: message.results,
          leaderboard: message.leaderboard,
        },
        lastError: null,
      };
    case "leaderboard":
      return {
        ...view,
        finalLeaderboard: message.players,
        players: message.players,
      };
    case "room:closed":
      return { ...view, closedReason: message.reason, connection: "closed" };
    case "error":
      return {
        ...view,
        lastError: { code: message.code, message: message.message, at: Date.now() },
      };
    default:
      return view;
  }
}
