/**
 * Giả lập 1 host + 50 người chơi vào phòng và trả lời đồng thời qua WebSocket.
 *
 * Cách chạy:
 *   # Chạy wrangler dev trước (có .dev.vars chứa ADMIN_PASSWORD):
 *   pnpm.cmd simulate -- --url http://127.0.0.1:8787 --password <ADMIN_PASSWORD>
 *
 * Biến môi trường thay thế:
 *   LITQUIZ_URL (mặc định: http://127.0.0.1:8787)
 *   ADMIN_PASSWORD (hoặc đọc tự động từ .dev.vars nếu có)
 *   PLAYERS (mặc định: 50)
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

if (typeof WebSocket === "undefined") {
  console.error("Cần Node.js 22+ (hỗ trợ WebSocket gốc). Phiên bản hiện tại:", process.version);
  process.exit(1);
}

function getArg(name) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && index + 1 < process.argv.length) return process.argv[index + 1];
  return undefined;
}

function readAdminPasswordFromDevVars() {
  try {
    const content = readFileSync(resolve(process.cwd(), ".dev.vars"), "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      if (key === "ADMIN_PASSWORD") {
        return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    /* không có .dev.vars */
  }
  return "";
}

const BASE_URL = (getArg("url") ?? process.env.LITQUIZ_URL ?? "http://127.0.0.1:8787").replace(
  /\/+$/,
  "",
);
const ADMIN_PASSWORD =
  getArg("password") ?? process.env.ADMIN_PASSWORD ?? readAdminPasswordFromDevVars();
const PLAYER_COUNT = Number(getArg("players") ?? process.env.PLAYERS ?? 50);

if (!ADMIN_PASSWORD) {
  console.error(
    "Thiếu ADMIN_PASSWORD. Truyền --password <pass>, đặt biến môi trường ADMIN_PASSWORD, hoặc tạo .dev.vars.",
  );
  process.exit(1);
}

function wsUrl(code, token) {
  const http = new URL(BASE_URL);
  const proto = http.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${http.host}/api/rooms/${encodeURIComponent(code)}/ws?token=${encodeURIComponent(token)}`;
}

async function api(path, init = {}) {
  const headers = {
    accept: "application/json",
    "content-type": "application/json",
    "x-admin-password": ADMIN_PASSWORD,
    ...(init.headers ?? {}),
  };
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(`${init.method ?? "GET"} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  }
  return data;
}

function openSocket(url) {
  return new Promise((resolveSocket, reject) => {
    const ws = new WebSocket(url);
    const waiters = [];
    const history = [];

    ws.addEventListener("open", () => resolveSocket({ ws, history, waitFor }));
    ws.addEventListener("error", (err) => reject(err));
    ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      history.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        if (w.predicate(msg)) {
          clearTimeout(w.timer);
          waiters.splice(i, 1);
          w.resolve(msg);
        }
      }
    });

    function waitFor(predicate, timeoutMs = 15_000) {
      const existing = history.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(entry);
          if (idx >= 0) waiters.splice(idx, 1);
          rej(new Error(`Timeout chờ message (${timeoutMs}ms)`));
        }, timeoutMs);
        const entry = { predicate, resolve: res, timer };
        waiters.push(entry);
      });
    }
  });
}

async function main() {
  let quizId = null;
  const sockets = [];
  const startedAt = Date.now();

  try {
    console.log(`Target: ${BASE_URL} | Players: ${PLAYER_COUNT}`);

    const quizPayload = {
      title: `[Simulate] ${PLAYER_COUNT} clients`,
      questions: [
        {
          content: "Câu giả lập 1: 1 + 1 = ?",
          options: ["1", "2", "3", "4"],
          correctIndex: 1,
          timeLimitSec: 30,
        },
        {
          content: "Câu giả lập 2: 2 + 2 = ?",
          options: ["2", "3", "4", "5"],
          correctIndex: 2,
          timeLimitSec: 30,
        },
      ],
    };

    const createdQuiz = await api("/api/quizzes", {
      method: "POST",
      body: JSON.stringify(quizPayload),
    });
    quizId = createdQuiz.id;
    console.log(`✓ Đã tạo quiz tạm: ${quizId}`);

    const room = await api("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ quizId }),
    });
    console.log(`✓ Đã tạo phòng: ${room.code}`);

    const host = await openSocket(wsUrl(room.code, `host:${room.hostToken}`));
    sockets.push(host.ws);
    await host.waitFor((m) => m.type === "room:state");

    const joinStarted = Date.now();
    const joined = await Promise.all(
      Array.from({ length: PLAYER_COUNT }, (_, i) =>
        api(`/api/rooms/${room.code}/join`, {
          method: "POST",
          headers: { "x-admin-password": "" },
          body: JSON.stringify({ nickname: `Bot ${String(i + 1).padStart(2, "0")}` }),
        }),
      ),
    );
    console.log(`✓ ${joined.length}/${PLAYER_COUNT} người chơi đã join (${Date.now() - joinStarted}ms)`);

    const wsStarted = Date.now();
    const players = await Promise.all(
      joined.map((p) => openSocket(wsUrl(room.code, `player:${p.token}`))),
    );
    for (const p of players) sockets.push(p.ws);
    await Promise.all(players.map((p) => p.waitFor((m) => m.type === "room:state")));
    console.log(`✓ ${players.length}/${PLAYER_COUNT} WebSocket đã kết nối (${Date.now() - wsStarted}ms)`);

    for (let q = 0; q < quizPayload.questions.length; q++) {
      const action = q === 0 ? "host:start" : "host:next";
      host.ws.send(JSON.stringify({ type: action }));

      const showMsgs = await Promise.all(
        players.map((p) => p.waitFor((m) => m.type === "question:show" && m.questionIndex === q)),
      );

      // Xác nhận không client nào thấy đáp án đúng trước reveal.
      for (const msg of showMsgs) {
        if ("correctIndex" in (msg.question ?? {})) {
          throw new Error(`LỘ ĐÁP ÁN ở câu ${q + 1}!`);
        }
      }

      // Gửi cả 50 câu trả lời đồng thời.
      const answerStarted = Date.now();
      await Promise.all(
        players.map((p, i) => {
          const choice = i % 4;
          p.ws.send(JSON.stringify({ type: "player:answer", questionIndex: q, choice }));
        }),
      );

      // Chờ ngắn để mọi frame tới server trước khi host công bố đáp án.
      await new Promise((r) => setTimeout(r, 800));
      host.ws.send(JSON.stringify({ type: "host:reveal" }));

      const reveal = await host.waitFor(
        (m) => m.type === "question:reveal" && m.questionIndex === q,
      );
      const answeredCount = reveal.results.filter((r) => r.choice !== null).length;
      const correctCount = reveal.results.filter((r) => r.correct).length;
      const expectedCorrect = Array.from(
        { length: PLAYER_COUNT },
        (_, i) => i % 4 === quizPayload.questions[q].correctIndex,
      ).filter(Boolean).length;

      console.log(
        `✓ Câu ${q + 1}: ghi nhận ${answeredCount}/${PLAYER_COUNT}, đúng ${correctCount}/${expectedCorrect} (${Date.now() - answerStarted}ms)`,
      );

      if (answeredCount !== PLAYER_COUNT) {
        throw new Error(`MẤT CÂU TRẢ LỜI ở câu ${q + 1}: ${answeredCount}/${PLAYER_COUNT}`);
      }
      if (correctCount !== expectedCorrect) {
        throw new Error(
          `Sai số câu đúng ở câu ${q + 1}: nhận ${correctCount}, kỳ vọng ${expectedCorrect}`,
        );
      }
    }

    host.ws.send(JSON.stringify({ type: "host:next" }));
    const finalBoard = await host.waitFor((m) => m.type === "leaderboard");
    if (finalBoard.players.length !== PLAYER_COUNT) {
      throw new Error(`Bảng xếp hạng cuối thiếu người: ${finalBoard.players.length}`);
    }

    console.log(
      `\nTHÀNH CÔNG: ${PLAYER_COUNT} client hoàn thành ${quizPayload.questions.length} câu, 0 câu bị mất (${Date.now() - startedAt}ms).`,
    );
  } finally {
    for (const ws of sockets) {
      try {
        ws.close();
      } catch {
        /* bỏ qua */
      }
    }
    if (quizId) {
      await api(`/api/quizzes/${quizId}`, { method: "DELETE" }).catch((err) => {
        console.warn("Cảnh báo: không xóa được quiz tạm:", err.message);
      });
      console.log(`✓ Đã dọn quiz tạm: ${quizId}`);
    }
  }
}

main().catch((err) => {
  console.error("\nTHẤT BẠI:", err);
  process.exit(1);
});
