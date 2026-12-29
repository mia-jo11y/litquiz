import { useCallback, useEffect, useRef, useState } from "react";
import {
  clientMessageSchema,
  serverMessageSchema,
  type ClientMessage,
} from "../../shared/schemas";
import { roomSocketUrl } from "../api";
import { applyServerMessage, initialRoomView, type RoomView } from "../roomView";

const MAX_ATTEMPTS = 6;
const CONNECT_TIMEOUT_MS = 8000;

export interface RoomSocket {
  view: RoomView;
  /** Gửi tin nhắn đi. Trả về false nếu đang mất kết nối. */
  send: (message: ClientMessage) => boolean;
  /** Thử kết nối lại ngay (nút "Thử lại" của UI). */
  retry: () => void;
}

/**
 * Kết nối WebSocket tới 1 phòng và duy trì nó (tự nối lại khi mất mạng).
 * Nhận token dạng "host:<token>" hoặc "player:<token>".
 */
export function useRoomSocket(code: string, token: string | null): RoomSocket {
  const [view, setView] = useState<RoomView>(initialRoomView);

  const wsRef = useRef<WebSocket | null>(null);
  const attemptRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentionalRef = useRef(false);
  const roomClosedRef = useRef(false);
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const connectRef = useRef<() => void>(() => {});

  const scheduleRetry = useCallback(() => {
    if (roomClosedRef.current) return;
    const attempt = attemptRef.current;
    if (attempt >= MAX_ATTEMPTS) {
      setView((current) => ({
        ...current,
        connection: "closed",
        connectionError:
          "Không thể kết nối tới phòng. Phòng có thể đã hết hạn, hãy kiểm tra lại mạng.",
      }));
      return;
    }
    attemptRef.current = attempt + 1;
    const delay = Math.min(8000, 500 * 2 ** attempt);
    retryTimerRef.current = setTimeout(() => connectRef.current(), delay);
  }, []);

  const connect = useCallback(() => {
    const currentToken = tokenRef.current;
    if (!currentToken) return;

    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    intentionalRef.current = false;
    roomClosedRef.current = false;

    const previous = wsRef.current;
    wsRef.current = null;
    if (previous) {
      try {
        previous.close();
      } catch {
        /* bỏ qua */
      }
    }

    setView((current) => ({ ...current, connection: "connecting", connectionError: null }));

    let ws: WebSocket;
    try {
      ws = new WebSocket(roomSocketUrl(code, currentToken));
    } catch {
      scheduleRetry();
      return;
    }
    wsRef.current = ws;
    let opened = false;

    connectTimerRef.current = setTimeout(() => {
      if (!opened && wsRef.current === ws) {
        try {
          ws.close();
        } catch {
          /* bỏ qua */
        }
      }
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      opened = true;
      attemptRef.current = 0;
      if (connectTimerRef.current) {
        clearTimeout(connectTimerRef.current);
        connectTimerRef.current = null;
      }
      setView((current) => ({ ...current, connection: "open", connectionError: null }));
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      let parsed;
      try {
        parsed = serverMessageSchema.safeParse(JSON.parse(event.data));
      } catch {
        return;
      }
      if (!parsed.success) return;
      if (parsed.data.type === "room:closed") roomClosedRef.current = true;
      setView((current) => applyServerMessage(current, parsed.data));
    };

    ws.onclose = () => {
      if (wsRef.current !== ws) return; // socket cũ, đã thay thế
      wsRef.current = null;
      if (intentionalRef.current || roomClosedRef.current) {
        setView((current) => ({ ...current, connection: "closed" }));
        return;
      }
      setView((current) => ({ ...current, connection: "closed" }));
      scheduleRetry();
    };

    ws.onerror = () => {
      /* onclose sẽ chạy ngay sau đó */
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, scheduleRetry]);

  connectRef.current = connect;

  useEffect(() => {
    if (!token) {
      setView(initialRoomView);
      return;
    }
    connectRef.current();
    return () => {
      intentionalRef.current = true;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (connectTimerRef.current) clearTimeout(connectTimerRef.current);
      const socket = wsRef.current;
      wsRef.current = null;
      if (socket) {
        try {
          socket.close(1000, "unmount");
        } catch {
          /* bỏ qua */
        }
      }
    };
  }, [token, code]);

  const send = useCallback((message: ClientMessage) => {
    if (!clientMessageSchema.safeParse(message).success) return false;
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }, []);

  const retry = useCallback(() => {
    attemptRef.current = 0;
    roomClosedRef.current = false;
    connectRef.current();
  }, []);

  return { view, send, retry };
}
