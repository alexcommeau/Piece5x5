import { z } from "zod";

const actionType = z.enum(["look", "move", "push", "control"]);
const direction = z.enum(["north", "south", "east", "west"]);

export const gameCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("set-ready"), ready: z.boolean() }),
  z.object({ type: z.literal("leave-room") }),
  z.object({
    type: z.literal("set-settings"),
    mode: z.enum(["cooperation", "suspicion"]),
    preset: z.enum(["beginner", "expert-suspicion"]),
  }),
  z.object({ type: z.literal("start-game") }),
  z.object({ type: z.literal("initial-peek"), tileId: z.string().min(1) }),
  z.object({
    type: z.literal("program"),
    characterId: z.string().min(1),
    actions: z.tuple([
      z.object({ type: actionType }).nullable(),
      z.object({ type: actionType }).nullable(),
    ]),
  }),
  z.object({
    type: z.literal("resolve-action"),
    actionType: actionType.optional(),
    targetTileId: z.string().optional(),
    targetCharacterId: z.string().optional(),
    direction: direction.optional(),
  }),
  z.object({
    type: z.literal("resolve-decision"),
    targetTileId: z.string().optional(),
    direction: direction.optional(),
  }),
  z.object({ type: z.literal("place-beacon"), tileId: z.string().min(1) }),
  z.object({ type: z.literal("reveal-guardian") }),
  z.object({ type: z.literal("ack-private-reveal") }),
]);

export type GameCommand = z.infer<typeof gameCommandSchema>;

export const clientMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("command"),
    commandId: z.string().min(8).max(100),
    expectedVersion: z.number().int().nonnegative(),
    command: gameCommandSchema,
  }),
  z.object({ kind: z.literal("chat"), text: z.string().trim().min(1).max(500) }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type ServerMessage =
  | { kind: "snapshot"; state: import("./types").PlayerView }
  | { kind: "chat"; id: string; playerId?: string; nickname?: string; text: string; at: number; system?: boolean }
  | { kind: "error"; code: string; message: string; currentVersion?: number }
  | { kind: "pong" };
