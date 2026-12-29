/** Phiên chơi của người chơi, lưu theo từng phòng để F5 không mất chỗ. */
export interface PlayerSession {
  token: string;
  playerId: string;
  nickname: string;
}

export function loadSession(code: string): PlayerSession | null {
  try {
    const raw = localStorage.getItem(`litquiz:room:${code}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlayerSession;
    if (!parsed.token || !parsed.playerId || !parsed.nickname) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(code: string, session: PlayerSession): void {
  localStorage.setItem(`litquiz:room:${code}`, JSON.stringify(session));
}

export function clearSession(code: string): void {
  localStorage.removeItem(`litquiz:room:${code}`);
}

/** Token host chỉ sống trong 1 tab (sessionStorage). */
export function loadHostToken(code: string): string | null {
  return sessionStorage.getItem(`litquiz:host:${code}`);
}

export function saveHostToken(code: string, token: string): void {
  sessionStorage.setItem(`litquiz:host:${code}`, token);
}
