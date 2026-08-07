import type { BoardPreset, GameMode } from "@/game/types";

export interface RoomSession {
  roomCode: string;
  playerId: string;
  resumeToken: string;
}

export const ROOM_SERVER_URL = (process.env.NEXT_PUBLIC_ROOM_SERVER_URL ?? "http://localhost:8787").replace(/\/$/, "");

export function sessionKey(code: string): string {
  return `complexe25:session:${code}`;
}

export function saveSession(session: RoomSession) {
  localStorage.setItem(sessionKey(session.roomCode), JSON.stringify(session));
}

export function readSession(code: string): RoomSession | null {
  try {
    const raw = localStorage.getItem(sessionKey(code));
    return raw ? JSON.parse(raw) as RoomSession : null;
  } catch {
    return null;
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as { message?: string } & T;
  if (!response.ok) throw new Error(payload.message || "Le serveur des rooms ne répond pas.");
  return payload;
}

export async function createRoom(nickname: string, mode: GameMode, preset: BoardPreset): Promise<RoomSession> {
  const response = await fetch(`${ROOM_SERVER_URL}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nickname, mode, preset }),
  });
  const session = await parseResponse<RoomSession>(response);
  saveSession(session);
  return session;
}

export async function joinRoom(code: string, nickname: string): Promise<RoomSession> {
  const response = await fetch(`${ROOM_SERVER_URL}/api/rooms/${code}/join`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nickname }),
  });
  const session = await parseResponse<RoomSession>(response);
  saveSession(session);
  return session;
}

export function websocketUrl(code: string): string {
  const base = new URL(ROOM_SERVER_URL);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = `/ws/${code}`;
  return base.toString();
}
