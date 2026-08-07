import { DurableObject } from "cloudflare:workers";
import { z } from "zod";
import { addPlayer, applyCommand, createLobby, GameRuleError, projectForPlayer } from "../game/engine";
import { clientMessageSchema, type ServerMessage } from "../game/protocol";
import type { BoardPreset, GameMode, GameState, RoomSummary } from "../game/types";

interface Env {
  GAME_ROOMS: DurableObjectNamespace<GameRoom>;
  APP_ORIGIN?: string;
}

interface SessionAttachment {
  playerId: string;
}

interface ChatEntry {
  id: string;
  playerId?: string;
  nickname?: string;
  text: string;
  at: number;
  system?: boolean;
}

interface StoredRoom {
  state: GameState;
  tokenHashes: Record<string, string>;
  processedCommands: string[];
  chat: ChatEntry[];
  lastChatAt: Record<string, number>;
}

const roomRequestSchema = z.object({
  nickname: z.string().trim().min(2).max(24),
  mode: z.enum(["cooperation", "suspicion"]).default("cooperation"),
  preset: z.enum(["beginner", "expert-suspicion"]).default("beginner"),
});

const joinRequestSchema = z.object({
  nickname: z.string().trim().min(2).max(24),
});

const internalCreateSchema = roomRequestSchema.extend({ tokenHash: z.string().length(64) });
const internalJoinSchema = joinRequestSchema.extend({ tokenHash: z.string().length(64) });

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOBBY_TTL = 6 * 60 * 60 * 1000;
const GAME_TTL = 24 * 60 * 60 * 1000;

function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function cleanNickname(value: string): string {
  return Array.from(value)
    .filter((character) => character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

function randomToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function corsHeaders(request: Request, env: Env): HeadersInit {
  const origin = request.headers.get("origin") ?? "";
  const allowed = env.APP_ORIGIN || "http://localhost:3000";
  return {
    "access-control-allow-origin": origin === allowed || allowed === "*" ? origin || allowed : allowed,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
    vary: "origin",
  };
}

async function withCors(response: Response, headers: HeadersInit): Promise<Response> {
  const next = new Response(response.body, response);
  Object.entries(headers).forEach(([key, value]) => next.headers.set(key, String(value)));
  return next;
}

export class GameRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private async load(): Promise<StoredRoom | null> {
    return (await this.ctx.storage.get<StoredRoom>("room")) ?? null;
  }

  private async save(record: StoredRoom): Promise<void> {
    record.state.updatedAt = Date.now();
    await this.ctx.storage.put("room", record);
    await this.ctx.storage.setAlarm(Date.now() + (record.state.phase === "lobby" ? LOBBY_TTL : GAME_TTL));
  }

  private send(ws: WebSocket, message: ServerMessage) {
    ws.send(JSON.stringify(message));
  }

  private sendSnapshot(ws: WebSocket, record: StoredRoom, playerId: string) {
    this.send(ws, { kind: "snapshot", state: projectForPlayer(record.state, playerId) });
  }

  private broadcastSnapshots(record: StoredRoom) {
    this.ctx.getWebSockets().forEach((ws) => {
      const attachment = ws.deserializeAttachment() as SessionAttachment | null;
      if (!attachment) return;
      try {
        this.sendSnapshot(ws, record, attachment.playerId);
      } catch {
        ws.close(1011, "Synchronisation impossible");
      }
    });
  }

  private broadcast(message: ServerMessage) {
    const serialized = JSON.stringify(message);
    this.ctx.getWebSockets().forEach((ws) => ws.send(serialized));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const record = await this.load();

    if (url.pathname.endsWith("/internal/create") && request.method === "POST") {
      if (record) return json({ error: "room-exists" }, 409);
      const parsed = internalCreateSchema.safeParse(await request.json());
      if (!parsed.success) return json({ error: "invalid-request" }, 400);
      const state = createLobby(url.searchParams.get("code") ?? "UNKNOWN", cleanNickname(parsed.data.nickname), parsed.data.mode, parsed.data.preset);
      const hostId = state.players[0].id;
      const created: StoredRoom = {
        state,
        tokenHashes: { [hostId]: parsed.data.tokenHash },
        processedCommands: [],
        chat: [],
        lastChatAt: {},
      };
      await this.save(created);
      return json({ playerId: hostId });
    }

    if (!record) return json({ error: "room-not-found" }, 404);

    if (url.pathname.endsWith("/internal/join") && request.method === "POST") {
      const parsed = internalJoinSchema.safeParse(await request.json());
      if (!parsed.success) return json({ error: "invalid-request" }, 400);
      try {
        const result = addPlayer(record.state, cleanNickname(parsed.data.nickname));
        record.state = result.state;
        record.tokenHashes[result.playerId] = parsed.data.tokenHash;
        await this.save(record);
        this.broadcastSnapshots(record);
        return json({ playerId: result.playerId });
      } catch (error) {
        if (error instanceof GameRuleError) return json({ error: error.code, message: error.message }, 409);
        throw error;
      }
    }

    if (url.pathname.endsWith("/internal/summary") && request.method === "GET") {
      const summary: RoomSummary = {
        roomCode: record.state.roomCode,
        mode: record.state.mode,
        preset: record.state.preset,
        phase: record.state.phase,
        playerCount: record.state.players.length,
        capacity: 6,
      };
      return json(summary);
    }

    if (url.pathname.includes("/ws/") && request.headers.get("upgrade")?.toLowerCase() === "websocket") {
      const protocols = (request.headers.get("sec-websocket-protocol") ?? "").split(",").map((value) => value.trim());
      const token = protocols.find((value) => value.startsWith("token."))?.slice(6);
      if (!token) return json({ error: "missing-token" }, 401);
      const tokenHash = await hashToken(token);
      const playerId = Object.entries(record.tokenHashes).find(([, value]) => value === tokenHash)?.[0];
      if (!playerId) return json({ error: "invalid-token" }, 401);

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [playerId]);
      server.serializeAttachment({ playerId } satisfies SessionAttachment);
      const player = record.state.players.find((candidate) => candidate.id === playerId)!;
      player.connected = true;
      await this.save(record);
      this.sendSnapshot(server, record, playerId);
      record.chat.forEach((entry) => this.send(server, { kind: "chat", ...entry }));
      return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": "room25" } });
    }

    return json({ error: "not-found" }, 404);
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const attachment = ws.deserializeAttachment() as SessionAttachment | null;
    const record = await this.load();
    if (!attachment || !record) return ws.close(1008, "Session invalide");
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    let decoded: unknown;
    try {
      decoded = JSON.parse(text);
    } catch {
      return this.send(ws, { kind: "error", code: "invalid-json", message: "Message illisible." });
    }
    const parsed = clientMessageSchema.safeParse(decoded);
    if (!parsed.success) return this.send(ws, { kind: "error", code: "invalid-message", message: "Message non conforme." });

    if (parsed.data.kind === "chat") {
      const now = Date.now();
      if (now - (record.lastChatAt[attachment.playerId] ?? 0) < 650) {
        return this.send(ws, { kind: "error", code: "chat-rate-limit", message: "Attendez un instant avant de renvoyer un message." });
      }
      const player = record.state.players.find((candidate) => candidate.id === attachment.playerId);
      const entry: ChatEntry = {
        id: crypto.randomUUID(),
        playerId: attachment.playerId,
        nickname: player?.nickname,
        text: parsed.data.text,
        at: now,
      };
      record.chat = [...record.chat.slice(-99), entry];
      record.lastChatAt[attachment.playerId] = now;
      await this.save(record);
      this.broadcast({ kind: "chat", ...entry });
      return;
    }

    const { commandId, expectedVersion, command } = parsed.data;
    if (record.processedCommands.includes(commandId)) return this.sendSnapshot(ws, record, attachment.playerId);
    if (expectedVersion !== record.state.version) {
      this.send(ws, { kind: "error", code: "stale-state", message: "La partie a avancé. État resynchronisé.", currentVersion: record.state.version });
      return this.sendSnapshot(ws, record, attachment.playerId);
    }

    try {
      record.state = applyCommand(record.state, attachment.playerId, command);
      if (command.type === "leave-room") delete record.tokenHashes[attachment.playerId];
      record.processedCommands = [...record.processedCommands.slice(-199), commandId];
      await this.save(record);
      this.broadcastSnapshots(record);
      if (command.type === "leave-room") ws.close(1000, "Siège libéré");
    } catch (error) {
      if (error instanceof GameRuleError) {
        return this.send(ws, { kind: "error", code: error.code, message: error.message, currentVersion: record.state.version });
      }
      console.error("room-command-failed", error);
      this.send(ws, { kind: "error", code: "server-error", message: "Le complexe a refusé cette action." });
    }
  }

  async webSocketClose(ws: WebSocket) {
    const attachment = ws.deserializeAttachment() as SessionAttachment | null;
    const record = await this.load();
    if (attachment && record) {
      const player = record.state.players.find((candidate) => candidate.id === attachment.playerId);
      if (player) player.connected = false;
      await this.save(record);
      this.broadcastSnapshots(record);
    }
  }

  async alarm() {
    const record = await this.load();
    if (!record) return;
    const ttl = record.state.phase === "lobby" ? LOBBY_TTL : GAME_TTL;
    if (Date.now() - record.state.updatedAt >= ttl) await this.ctx.storage.deleteAll();
    else await this.ctx.storage.setAlarm(record.state.updatedAt + ttl);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const parsed = roomRequestSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return json({ error: "invalid-request", message: "Pseudo ou réglages invalides." }, 400, cors);
      const nickname = cleanNickname(parsed.data.nickname);
      const resumeToken = randomToken();
      const tokenHash = await hashToken(resumeToken);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const roomCode = randomCode();
        const stub = env.GAME_ROOMS.getByName(roomCode);
        const response = await stub.fetch(`https://room/internal/create?code=${roomCode}`, {
          method: "POST",
          body: JSON.stringify({ ...parsed.data, nickname, tokenHash }),
        });
        if (response.status === 409) continue;
        if (!response.ok) return withCors(response, cors);
        const payload = await response.json<{ playerId: string }>();
        return json({ roomCode, playerId: payload.playerId, resumeToken }, 201, cors);
      }
      return json({ error: "code-exhausted", message: "Impossible de générer un code de room." }, 503, cors);
    }

    const joinMatch = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{8})\/join$/);
    if (joinMatch && request.method === "POST") {
      const parsed = joinRequestSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return json({ error: "invalid-request", message: "Choisissez un pseudo de 2 à 24 caractères." }, 400, cors);
      const roomCode = joinMatch[1];
      const resumeToken = randomToken();
      const tokenHash = await hashToken(resumeToken);
      const response = await env.GAME_ROOMS.getByName(roomCode).fetch("https://room/internal/join", {
        method: "POST",
        body: JSON.stringify({ nickname: cleanNickname(parsed.data.nickname), tokenHash }),
      });
      if (!response.ok) return withCors(response, cors);
      const payload = await response.json<{ playerId: string }>();
      return json({ roomCode, playerId: payload.playerId, resumeToken }, 201, cors);
    }

    const summaryMatch = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{8})$/);
    if (summaryMatch && request.method === "GET") {
      const response = await env.GAME_ROOMS.getByName(summaryMatch[1]).fetch("https://room/internal/summary");
      return withCors(response, cors);
    }

    const wsMatch = url.pathname.match(/^\/ws\/([A-Z2-9]{8})$/);
    if (wsMatch && request.headers.get("upgrade")?.toLowerCase() === "websocket") {
      return env.GAME_ROOMS.getByName(wsMatch[1]).fetch(request);
    }

    return json({ error: "not-found" }, 404, cors);
  },
};

export type { BoardPreset, GameMode };
