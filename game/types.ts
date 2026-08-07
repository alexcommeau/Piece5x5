export type GameMode = "cooperation" | "suspicion";
export type BoardPreset = "beginner" | "expert-suspicion";
export type GamePhase =
  | "lobby"
  | "initial-peek"
  | "programming"
  | "resolving"
  | "finished";

export type ActionType = "look" | "move" | "push" | "control";
export type Direction = "north" | "south" | "east" | "west";
export type Role = "prisoner" | "guardian";
export type RoomType =
  | "start"
  | "room-25"
  | "empty"
  | "vortex"
  | "vision"
  | "trap"
  | "mobile"
  | "control"
  | "twin"
  | "prison"
  | "illusion"
  | "flooded"
  | "acid"
  | "cold"
  | "dark"
  | "mortal";

export interface Position {
  row: number;
  col: number;
}

export interface RoomTile {
  id: string;
  type: RoomType;
  revealed: boolean;
  position: Position;
  occupantOrder: string[];
  beacons: string[];
}

export interface Player {
  id: string;
  nickname: string;
  host: boolean;
  ready: boolean;
  connected: boolean;
  joinedAt: number;
  role?: Role;
  roleRevealed: boolean;
  guardianRevealedOnTurn?: number;
  characterIds: string[];
}

export interface ProgrammedAction {
  type: ActionType;
}

export interface Character {
  id: string;
  ownerId: string;
  name: string;
  color: string;
  alive: boolean;
  tileId: string;
  programmed: [ProgrammedAction | null, ProgrammedAction | null] | null;
  mustLeaveTrap: boolean;
  floodedOnTurn?: number;
}

export interface ResolutionStep {
  characterId: string;
  actionIndex: 0 | 1;
  freeGuardianAction: boolean;
}

export type PendingDecision =
  | { type: "vision-target"; characterId: string }
  | { type: "mobile-target"; characterId: string; sourceTileId: string }
  | { type: "illusion-target"; characterId: string; sourceTileId: string }
  | { type: "control-shift"; characterId: string };

export interface PrivateReveal {
  tileId: string;
  roomType: RoomType;
  source: "initial-peek" | "look" | "vision";
}

export interface PublicLogEntry {
  id: string;
  at: number;
  text: string;
  tone: "neutral" | "good" | "danger";
}

export interface Winner {
  side: "prisoners" | "guardians" | "players" | "none";
  playerIds: string[];
  reason: string;
}

export interface GameState {
  roomCode: string;
  mode: GameMode;
  preset: BoardPreset;
  phase: GamePhase;
  version: number;
  createdAt: number;
  updatedAt: number;
  players: Player[];
  characters: Character[];
  board: RoomTile[];
  turnOrder: string[];
  firstCharacterIndex: number;
  turn: number;
  maxTurns: 8 | 10;
  alarmTriggered: boolean;
  resolutionQueue: ResolutionStep[];
  resolutionIndex: number;
  pendingDecision: PendingDecision | null;
  rowDirections: Record<string, Direction>;
  privateReveals: Record<string, PrivateReveal | undefined>;
  initialPeekDone: string[];
  guardianFreeActions: Record<string, ActionType[]>;
  deathOrder: string[];
  log: PublicLogEntry[];
  winner: Winner | null;
}

export interface RoomSummary {
  roomCode: string;
  mode: GameMode;
  preset: BoardPreset;
  phase: GamePhase;
  playerCount: number;
  capacity: number;
}

export interface LegalOptions {
  tileIds: string[];
  characterIds: string[];
  directions: Direction[];
  actionTypes: ActionType[];
}

export interface PlayerView extends Omit<GameState, "players" | "board" | "characters" | "privateReveals"> {
  selfPlayerId: string;
  players: Array<Omit<Player, "role"> & { role?: Role }>;
  board: Array<Omit<RoomTile, "type"> & { type: RoomType | "hidden" }>;
  characters: Character[];
  privateReveal?: PrivateReveal;
  currentStep?: ResolutionStep;
  legalOptions: LegalOptions;
}
