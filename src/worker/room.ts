import type {
  ClientMessage,
  QuestionInput,
  RevealResult,
  RoomStatus,
  ServerMessage,
} from "../shared/schemas";
import { clientMessageSchema, MAX_PLAYERS, ROOM_TTL_MS } from "../shared/schemas";
import {
  computePoints,
  isAnswerOnTime,
  questionEndsAt,
  sortLeaderboard,
} from "./scoring";

/* ------------------------------------------------------------------ */
/* Kiểu dữ liệu lưu trong storage của Object                           */
/* ------------------------------------------------------------------ */

interface RoomMeta {
  code: string;
  quizId: string;
  status: RoomStatus;
  currentQuestion: number;
  questionStartedAt: number | null;
  hostToken: string;
  createdAt: number;
  expiresAt: number;
}

interface StoredPlayer {
  id: string;
  nickname: string;
  token: string;
  score: number;
  connected: boolean;
}

interface StoredAnswer {
  choice: number;
  answeredAt: number;
}

interface LastReveal {
  questionIndex: number;
  results: RevealResult[];
}

type ActionResult =
  | { ok: true; data?: Record<string, unknown> }
  | { ok: false; code: string; message: string };

const HOST_TAG = "host";
const PLAYER_TAG_PREFIX = "p:";

function playerTag(playerId: string): string {
  return PLAYER_TAG_PREFIX + playerId;
}

function fail(code: string, message: string): { ok: false; code: string; message: string } {
  return { ok: false, code, message };
}

type JoinResult =
  | { ok: true; data: { token: string; playerId: string; nickname: string } }
  | { ok: false; code: string; message: string };

/* ------------------------------------------------------------------ */
/* Room Durable Object                                                 */
/* ------------------------------------------------------------------ */

export class Room {
  private readonly state: DurableObjectState;
  private meta: RoomMeta | null = null;
  private players: StoredPlayer[] = [];
  private questions: QuestionInput[] = [];
  private lastReveal: LastReveal | null = null;
  private readonly ready: Promise<void>;

  constructor(state: DurableObjectState, _env: unknown) {
    this.state = state;
    // Khôi phục toàn bộ trạng thái từ storage trước khi nhận request nào.
    // Nhờ vậy Object có thể hibernate: trạng thái luôn đọc lại được từ storage.
    this.ready = state.blockConcurrencyWhile(() => this.restore());
  }

  /* ---------------- lifecycle ---------------- */

  private async restore(): Promise<void> {
    const meta = await this.state.storage.get<RoomMeta>("meta");
    const players = await this.state.storage.get<StoredPlayer[]>("players");
    const questions = await this.state.storage.get<QuestionInput[]>("questions");
    const lastReveal = await this.state.storage.get<LastReveal>("lastReveal");
    this.meta = meta ?? null;
    this.players = players ?? [];
    this.questions = questions ?? [];
    this.lastReveal = lastReveal ?? null;
    if (this.meta && Date.now() >= this.meta.expiresAt) {
      await this.destroy();
    }
  }

  private async saveMeta(): Promise<void> {
    if (this.meta) await this.state.storage.put("meta", this.meta);
  }

  private async savePlayers(): Promise<void> {
    await this.state.storage.put("players", this.players);
  }

  private async saveQuestions(): Promise<void> {
    await this.state.storage.put("questions", this.questions);
  }

  private isExpired(now: number = Date.now()): boolean {
    return !this.meta || now >= this.meta.expiresAt;
  }

  /** Đóng phòng: báo cho client rồi xóa sạch storage. */
  private async destroy(reason = "expired"): Promise<void> {
    this.broadcast({ type: "room:closed", reason });
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.close(1000, reason);
      } catch {
        /* socket đã đóng */
      }
    }
    this.meta = null;
    this.players = [];
    this.questions = [];
    this.lastReveal = null;
    await this.state.storage.deleteAll();
    await this.state.storage.deleteAlarm();
  }

  /* ---------------- tiện ích ---------------- */

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      /* socket hỏng, bỏ qua */
    }
  }

  private broadcast(message: ServerMessage): void {
    const data = JSON.stringify(message);
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        /* bỏ qua */
      }
    }
  }

  private identityOf(ws: WebSocket): { role: "host" | "player"; playerId: string | null } {
    const tags = this.state.getTags(ws);
    if (tags.includes(HOST_TAG)) return { role: "host", playerId: null };
    for (const tag of tags) {
      if (tag.startsWith(PLAYER_TAG_PREFIX)) {
        return { role: "player", playerId: tag.slice(PLAYER_TAG_PREFIX.length) };
      }
    }
    return { role: "player", playerId: null };
  }

  private buildState(ws: WebSocket): ServerMessage {
    const { role, playerId } = this.identityOf(ws);
    const meta = this.meta;
    const self = playerId ? this.players.find((p) => p.id === playerId) : undefined;
    return {
      type: "room:state",
      role,
      selfId: playerId,
      selfNickname: self?.nickname ?? null,
      status: meta?.status ?? "finished",
      questionIndex: meta && meta.status !== "lobby" ? meta.currentQuestion : null,
      questionStartedAt: meta?.questionStartedAt ?? null,
      endsAt: this.currentEndsAt(),
      questionCount: this.questions.length,
      players: this.publicPlayers(),
    };
  }

  /** Gửi trạng thái tới từng socket (mỗi người có selfId khác nhau). */
  private broadcastState(): void {
    for (const ws of this.state.getWebSockets()) {
      this.send(ws, this.buildState(ws));
    }
  }

  private publicPlayers() {
    return this.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      score: p.score,
      connected: p.connected,
    }));
  }

  private currentQuestion(): QuestionInput | null {
    if (!this.meta) return null;
    if (this.meta.status !== "question" && this.meta.status !== "reveal") return null;
    return this.questions[this.meta.currentQuestion] ?? null;
  }

  private currentEndsAt(): number | null {
    const q = this.currentQuestion();
    if (!q || !this.meta || this.meta.questionStartedAt === null) return null;
    if (this.meta.status !== "question" && this.meta.status !== "reveal") return null;
    return questionEndsAt(this.meta.questionStartedAt, q.timeLimitSec);
  }

  /** Alarm duy nhất: vừa hết giờ câu hỏi (auto reveal) vừa hết hạn phòng. */
  private async syncAlarm(): Promise<void> {
    if (!this.meta) return;
    let next = this.meta.expiresAt;
    if (this.meta.status === "question" && this.meta.questionStartedAt !== null) {
      const q = this.questions[this.meta.currentQuestion];
      if (q) {
        next = Math.min(next, questionEndsAt(this.meta.questionStartedAt, q.timeLimitSec));
      }
    }
    await this.state.storage.setAlarm(next);
  }

  /* ---------------- các hành động chính ---------------- */

  async create(
    code: string,
    quizId: string,
    questions: QuestionInput[],
    hostToken: string,
    /** Số mili-giây phòng sống; mặc định 1 giờ. Route nội bộ nhận giá trị
     *  ngắn hơn để test cơ chế hết hạn mà không phải chờ thật. */
    ttlMs: number = ROOM_TTL_MS,
  ): Promise<void> {
    const now = Date.now();
    // Nhận giá trị từ route nội bộ nhưng luôn kẹp trong khoảng hợp lệ:
    // tối thiểu 1 giây, tối đa 1 giờ (phòng tự xóa theo plan).
    const ttl = Number.isFinite(ttlMs)
      ? Math.min(Math.max(Math.round(ttlMs), 1_000), ROOM_TTL_MS)
      : ROOM_TTL_MS;
    this.meta = {
      code,
      quizId,
      status: "lobby",
      currentQuestion: 0,
      questionStartedAt: null,
      hostToken,
      createdAt: now,
      expiresAt: now + ttl,
    };
    this.players = [];
    this.questions = questions;
    this.lastReveal = null;
    await this.state.storage.put("meta", this.meta);
    await this.saveQuestions();
    await this.state.storage.put("players", this.players);
    await this.syncAlarm();
  }

  /** Kiểm tra mã phòng còn trống không (dùng khi tạo phòng). */
  async isFree(): Promise<boolean> {
    if (!this.meta) return true;
    if (Date.now() >= this.meta.expiresAt) {
      await this.destroy();
      return true;
    }
    return false;
  }

  async join(nicknameRaw: string, token?: string): Promise<JoinResult> {
    if (this.isExpired()) return fail("ROOM_NOT_FOUND", "Phòng không tồn tại hoặc đã hết hạn");

    // Reconnect: token hợp lệ thì lấy lại người chơi cũ, không tạo mới.
    if (token) {
      const existing = this.players.find((p) => p.token === token);
      if (existing) {
        if (!existing.connected) {
          existing.connected = true;
          await this.savePlayers();
          this.broadcastPlayers();
        }
        return {
          ok: true,
          data: { token: existing.token, playerId: existing.id, nickname: existing.nickname },
        };
      }
      return fail("INVALID_TOKEN", "Phiên chơi không hợp lệ, hãy vào lại phòng mới");
    }

    if (this.meta?.status !== "lobby") {
      return fail("ROOM_STARTED", "Trò chơi đã bắt đầu, không thể vào thêm");
    }

    const nickname = nicknameRaw.trim().replace(/\s+/g, " ");
    if (nickname.length < 1 || nickname.length > 20) {
      return fail("BAD_NICKNAME", "Nickname phải từ 1 đến 20 ký tự");
    }
    if (this.players.some((p) => p.nickname.toLowerCase() === nickname.toLowerCase())) {
      return fail("NICKNAME_TAKEN", "Nickname đã có người dùng, thử tên khác");
    }
    if (this.players.length >= MAX_PLAYERS) {
      return fail("ROOM_FULL", `Phòng đã đủ ${MAX_PLAYERS} người`);
    }

    const player: StoredPlayer = {
      id: crypto.randomUUID(),
      nickname,
      token: crypto.randomUUID(),
      score: 0,
      connected: true,
    };
    this.players.push(player);
    await this.savePlayers();
    this.broadcastPlayers();
    this.broadcastState();
    return { ok: true, data: { token: player.token, playerId: player.id, nickname: player.nickname } };
  }

  private broadcastPlayers(): void {
    this.broadcast({ type: "lobby:players", players: this.publicPlayers() });
  }

  async hostAction(action: "start" | "reveal" | "next", hostToken?: string): Promise<ActionResult> {
    if (this.isExpired()) return fail("ROOM_NOT_FOUND", "Phòng không tồn tại hoặc đã hết hạn");
    if (!this.meta) return fail("ROOM_NOT_FOUND", "Phòng không tồn tại");
    if (hostToken !== undefined && hostToken !== this.meta.hostToken) {
      return fail("FORBIDDEN", "Token host không hợp lệ");
    }

    switch (action) {
      case "start": {
        if (this.meta.status !== "lobby") return fail("BAD_STATE", "Trò chơi đã bắt đầu");
        if (this.questions.length === 0) return fail("NO_QUESTION", "Quiz chưa có câu hỏi");
        this.meta.status = "question";
        this.meta.currentQuestion = 0;
        this.meta.questionStartedAt = Date.now();
        await this.saveMeta();
        await this.syncAlarm();
        this.broadcastQuestion();
        this.broadcastState();
        return { ok: true };
      }
      case "reveal": {
        if (this.meta.status !== "question") return fail("BAD_STATE", "Chưa ở vòng trả lời");
        await this.doReveal();
        return { ok: true };
      }
      case "next": {
        if (this.meta.status !== "reveal") return fail("BAD_STATE", "Chưa hiện đáp án");
        const nextIndex = this.meta.currentQuestion + 1;
        if (nextIndex >= this.questions.length) {
          this.meta.status = "finished";
          await this.saveMeta();
          await this.syncAlarm();
          this.broadcastState();
          this.broadcast({ type: "leaderboard", players: this.publicLeaderboard() });
          return { ok: true };
        }
        this.meta.status = "question";
        this.meta.currentQuestion = nextIndex;
        this.meta.questionStartedAt = Date.now();
        await this.saveMeta();
        await this.syncAlarm();
        this.broadcastQuestion();
        this.broadcastState();
        return { ok: true };
      }
      default:
        return fail("BAD_MESSAGE", "Hành động không hợp lệ");
    }
  }

  async answer(
    playerId: string,
    questionIndex: number,
    choice: number,
  ): Promise<ActionResult> {
    if (this.isExpired()) return fail("ROOM_NOT_FOUND", "Phòng không tồn tại hoặc đã hết hạn");
    const meta = this.meta;
    if (!meta) return fail("ROOM_NOT_FOUND", "Phòng không tồn tại");
    if (meta.status !== "question") return fail("NOT_IN_QUESTION", "Chưa đến lúc trả lời");
    if (questionIndex !== meta.currentQuestion) {
      return fail("WRONG_QUESTION", "Câu trả lời không khớp câu hỏi hiện tại");
    }
    const question = this.questions[meta.currentQuestion];
    if (!question) return fail("NO_QUESTION", "Không tìm thấy câu hỏi");
    if (choice < 0 || choice >= question.options.length) {
      return fail("BAD_MESSAGE", "Lựa chọn không hợp lệ");
    }
    if (meta.questionStartedAt === null) return fail("NOT_IN_QUESTION", "Chưa đến lúc trả lời");
    if (!this.players.some((p) => p.id === playerId)) {
      return fail("FORBIDDEN", "Người chơi không thuộc phòng này");
    }
    const now = Date.now();
    if (!isAnswerOnTime(now, meta.questionStartedAt, question.timeLimitSec)) {
      return fail("TIME_UP", "Đã hết giờ trả lời");
    }

    const key = `answer:${playerId}:${questionIndex}`;
    const existing = await this.state.storage.get<StoredAnswer>(key);
    if (existing) return fail("ALREADY_ANSWERED", "Bạn đã trả lời câu này");

    await this.state.storage.put(key, {
      choice,
      answeredAt: now,
    } satisfies StoredAnswer);
    return { ok: true };
  }

  /** Chấm điểm + hiện đáp án. Chỉ gọi khi status === "question". */
  private async doReveal(): Promise<void> {
    const meta = this.meta;
    if (!meta || meta.status !== "question") return;
    const question = this.questions[meta.currentQuestion];
    if (!question || meta.questionStartedAt === null) return;

    const startedAt = meta.questionStartedAt;
    const limitMs = question.timeLimitSec * 1000;
    const results: RevealResult[] = [];

    for (const player of this.players) {
      const answer = await this.state.storage.get<StoredAnswer>(
        `answer:${player.id}:${meta.currentQuestion}`,
      );
      const correct = answer !== undefined && answer.choice === question.correctIndex;
      const gained = answer
        ? computePoints(correct, answer.answeredAt - startedAt, limitMs)
        : 0;
      player.score += gained;
      results.push({
        playerId: player.id,
        nickname: player.nickname,
        choice: answer ? answer.choice : null,
        correct,
        gained,
        score: player.score,
      });
    }

    meta.status = "reveal";
    this.lastReveal = { questionIndex: meta.currentQuestion, results };
    await this.saveMeta();
    await this.savePlayers();
    await this.state.storage.put("lastReveal", this.lastReveal);
    await this.syncAlarm();

    this.broadcast({
      type: "question:reveal",
      questionIndex: meta.currentQuestion,
      question: {
        content: question.content,
        options: question.options,
        timeLimitSec: question.timeLimitSec,
        correctIndex: question.correctIndex,
      },
      results: sortLeaderboard(results),
      leaderboard: this.publicLeaderboard(),
    });
    this.broadcastState();
  }

  private publicLeaderboard() {
    return sortLeaderboard(this.publicPlayers());
  }

  private broadcastQuestion(): void {
    const meta = this.meta;
    const question = this.currentQuestion();
    if (!meta || !question || meta.questionStartedAt === null) return;
    this.broadcast({
      type: "question:show",
      questionIndex: meta.currentQuestion,
      question: {
        content: question.content,
        options: question.options,
        timeLimitSec: question.timeLimitSec,
      },
      endsAt: questionEndsAt(meta.questionStartedAt, question.timeLimitSec),
      questionCount: this.questions.length,
    });
  }

  /* ---------------- alarm ---------------- */

  async alarm(): Promise<void> {
    await this.ready;
    if (!this.meta) return;
    const now = Date.now();
    if (now >= this.meta.expiresAt) {
      await this.destroy("expired");
      return;
    }
    // Hết giờ 1 câu mà host chưa bấm hiện đáp án -> tự hiện.
    if (this.meta.status === "question") {
      const question = this.questions[this.meta.currentQuestion];
      if (
        question &&
        this.meta.questionStartedAt !== null &&
        now >= questionEndsAt(this.meta.questionStartedAt, question.timeLimitSec)
      ) {
        await this.doReveal();
        return;
      }
    }
    await this.syncAlarm();
  }

  /* ---------------- HTTP nội bộ (worker gọi vào) ---------------- */

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    const url = new URL(request.url);

    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      return await this.upgrade(url);
    }

    try {
      if (url.pathname.endsWith("/check")) {
        return json({ free: await this.isFree() });
      }
      if (url.pathname.endsWith("/create")) {
        const body = (await request.json()) as {
          code: string;
          quizId: string;
          questions: QuestionInput[];
          hostToken: string;
          ttlMs?: number;
        };
        if (!(await this.isFree())) return json({ ok: false, code: "CODE_TAKEN" }, 409);
        await this.create(body.code, body.quizId, body.questions, body.hostToken, body.ttlMs);
        return json({ ok: true, expiresAt: this.meta?.expiresAt ?? null });
      }
      if (url.pathname.endsWith("/join")) {
        const body = (await request.json()) as { nickname?: string; token?: string };
        const result = await this.join(String(body.nickname ?? ""), body.token);
        return json(result, result.ok ? 200 : 400);
      }
      if (url.pathname.endsWith("/state")) {
        return json({
          ok: true,
          status: this.meta?.status ?? null,
          questionIndex: this.meta?.currentQuestion ?? null,
          players: this.publicPlayers(),
          questions: this.questions.length,
          lastReveal: this.lastReveal,
        });
      }
      if (url.pathname.endsWith("/host")) {
        const body = (await request.json()) as { action?: string; hostToken?: string };
        const action = body.action;
        if (action !== "start" && action !== "reveal" && action !== "next") {
          return json({ ok: false, code: "BAD_MESSAGE", message: "Hành động không hợp lệ" }, 400);
        }
        // Route nội bộ nhưng vẫn bắt buộc hostToken: không có thì chặn từ đầu,
        // không dựa vào việc "token không gửi nghĩa là bỏ qua kiểm tra".
        if (typeof body.hostToken !== "string" || body.hostToken.length === 0) {
          return json({ ok: false, code: "FORBIDDEN", message: "Thiếu hostToken" }, 403);
        }
        const result = await this.hostAction(action, body.hostToken);
        return json(result, result.ok ? 200 : 400);
      }
      if (url.pathname.endsWith("/answer")) {
        const body = (await request.json()) as {
          playerId?: string;
          questionIndex?: number;
          choice?: number;
        };
        if (
          typeof body.playerId !== "string" ||
          typeof body.questionIndex !== "number" ||
          typeof body.choice !== "number"
        ) {
          return json({ ok: false, code: "BAD_MESSAGE", message: "Thiếu dữ liệu" }, 400);
        }
        const result = await this.answer(body.playerId, body.questionIndex, body.choice);
        return json(result, result.ok ? 200 : 400);
      }
      return json({ ok: false, code: "NOT_FOUND" }, 404);
    } catch (err) {
      return json(
        { ok: false, code: "BAD_MESSAGE", message: err instanceof Error ? err.message : "Lỗi" },
        400,
      );
    }
  }

  /* ---------------- WebSocket ---------------- */

  private async upgrade(url: URL): Promise<Response> {
    if (this.isExpired()) {
      return new Response("Phòng không tồn tại hoặc đã hết hạn", { status: 404 });
    }
    const meta = this.meta;
    if (!meta) return new Response("Phòng không tồn tại", { status: 404 });

    const token = url.searchParams.get("token") ?? "";
    let tags: string[];
    let reconnectedPlayer: StoredPlayer | null = null;
    if (token.startsWith("host:")) {
      if (token.slice(5) !== meta.hostToken) {
        return new Response("Token host không hợp lệ", { status: 401 });
      }
      tags = [HOST_TAG];
    } else if (token.startsWith("player:")) {
      const player = this.players.find((p) => p.token === token.slice(7));
      if (!player) return new Response("Token người chơi không hợp lệ", { status: 401 });
      tags = [playerTag(player.id)];
      if (!player.connected) reconnectedPlayer = player;
    } else {
      return new Response("Thiếu token", { status: 401 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    if (!client || !server) return new Response("Không tạo được WebSocket", { status: 500 });
    this.state.acceptWebSocket(server, tags);

    if (reconnectedPlayer) {
      reconnectedPlayer.connected = true;
      await this.savePlayers();
      this.broadcastPlayers();
    }

    // Gửi trạng thái hiện tại cho người vừa kết nối.
    this.send(server, this.buildState(server));
    if (meta.status === "lobby") {
      this.send(server, { type: "lobby:players", players: this.publicPlayers() });
    } else if (meta.status === "question") {
      const question = this.questions[meta.currentQuestion];
      if (question && meta.questionStartedAt !== null) {
        this.send(server, {
          type: "question:show",
          questionIndex: meta.currentQuestion,
          question: {
            content: question.content,
            options: question.options,
            timeLimitSec: question.timeLimitSec,
          },
          endsAt: questionEndsAt(meta.questionStartedAt, question.timeLimitSec),
          questionCount: this.questions.length,
        });
      }
    } else if (meta.status === "reveal") {
      const question = this.questions[meta.currentQuestion];
      const reveal = this.lastReveal;
      if (question && reveal && reveal.questionIndex === meta.currentQuestion) {
        this.send(server, {
          type: "question:reveal",
          questionIndex: reveal.questionIndex,
          question: {
            content: question.content,
            options: question.options,
            timeLimitSec: question.timeLimitSec,
            correctIndex: question.correctIndex,
          },
          results: reveal.results,
          leaderboard: this.publicLeaderboard(),
        });
      }
    } else if (meta.status === "finished") {
      this.send(server, { type: "leaderboard", players: this.publicLeaderboard() });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    await this.ready;
    if (typeof raw !== "string" || raw.length > 2_048) {
      this.sendError(ws, "BAD_MESSAGE", "Tin nhắn không hợp lệ");
      return;
    }
    let parsed;
    try {
      parsed = clientMessageSchema.safeParse(JSON.parse(raw));
    } catch {
      this.sendError(ws, "BAD_MESSAGE", "Tin nhắn không hợp lệ");
      return;
    }
    if (!parsed.success) {
      this.sendError(ws, "BAD_MESSAGE", "Tin nhắn không hợp lệ");
      return;
    }
    const message: ClientMessage = parsed.data;
    const { role, playerId } = this.identityOf(ws);

    if (message.type === "player:answer") {
      if (!playerId) {
        this.sendError(ws, "FORBIDDEN", "Kết nối không hợp lệ");
        return;
      }
      const result = await this.answer(playerId, message.questionIndex, message.choice);
      if (!result.ok) this.sendError(ws, result.code, result.message);
      return;
    }

    // Các tin nhắn host:*
    if (role !== "host") {
      this.sendError(ws, "FORBIDDEN", "Chỉ host mới thực hiện được thao tác này");
      return;
    }
    const action = message.type.slice(5) as "start" | "reveal" | "next";
    const result = await this.hostAction(action);
    if (!result.ok) this.sendError(ws, result.code, result.message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.ready;
    const { playerId } = this.identityOf(ws);
    if (!playerId) return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player || !player.connected) return;
    // Chỉ đánh dấu offline nếu không còn socket nào của người này.
    const stillOpen = this.state
      .getWebSockets(playerTag(playerId))
      .some((other) => other !== ws);
    if (stillOpen) return;
    player.connected = false;
    await this.savePlayers();
    this.broadcastPlayers();
    this.broadcastState();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  private sendError(ws: WebSocket, code: string, message: string): void {
    this.send(ws, { type: "error", code, message });
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
