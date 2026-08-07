import { PRESET_ROOMS } from "./presets";
import type {
  ActionType,
  BoardPreset,
  Character,
  Direction,
  GameMode,
  GameState,
  Player,
  PlayerView,
  Position,
  ResolutionStep,
  Role,
  RoomTile,
  RoomType,
} from "./types";
import type { GameCommand } from "./protocol";

const CHARACTER_NAMES = ["Astra", "Knox", "Mira", "Silex", "Vesper", "Orion"];
const CHARACTER_COLORS = ["#74f7d3", "#ffbf69", "#ec6f8d", "#8ea7ff", "#c6f36b", "#c996ff"];
const DIRECTIONS: Direction[] = ["north", "south", "east", "west"];

export class GameRuleError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
  }
}

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function shuffle<T>(values: T[], random: () => number): T[] {
  const next = [...values];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [next[index], next[target]] = [next[target], next[index]];
  }
  return next;
}

function addLog(state: GameState, text: string, tone: "neutral" | "good" | "danger" = "neutral") {
  state.log = [...state.log.slice(-79), { id: id("log"), at: Date.now(), text, tone }];
}

function tileAt(state: GameState, position: Position): RoomTile | undefined {
  return state.board.find((tile) => tile.position.row === position.row && tile.position.col === position.col);
}

function tileById(state: GameState, tileId: string): RoomTile {
  const tile = state.board.find((candidate) => candidate.id === tileId);
  if (!tile) throw new GameRuleError("tile-not-found", "Cette salle n'existe plus dans le complexe.");
  return tile;
}

function playerById(state: GameState, playerId: string): Player {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (!player) throw new GameRuleError("player-not-found", "Joueur introuvable.");
  return player;
}

function characterById(state: GameState, characterId: string): Character {
  const character = state.characters.find((candidate) => candidate.id === characterId);
  if (!character) throw new GameRuleError("character-not-found", "Personnage introuvable.");
  return character;
}

function adjacentPositions(position: Position): Position[] {
  return [
    { row: position.row - 1, col: position.col },
    { row: position.row + 1, col: position.col },
    { row: position.row, col: position.col - 1 },
    { row: position.row, col: position.col + 1 },
  ].filter(({ row, col }) => row >= 0 && row < 5 && col >= 0 && col < 5);
}

function isAdjacent(first: Position, second: Position): boolean {
  return Math.abs(first.row - second.row) + Math.abs(first.col - second.col) === 1;
}

function isFreeGuardian(state: GameState, character: Character): boolean {
  const player = playerById(state, character.ownerId);
  return player.role === "guardian" && player.roleRevealed && (player.guardianRevealedOnTurn ?? Infinity) < state.turn;
}

function createBoard(preset: BoardPreset, random: () => number): RoomTile[] {
  const pool = shuffle(PRESET_ROOMS[preset], random);
  const corners = [0, 4, 20, 24];
  const room25Index = corners[Math.floor(random() * corners.length)];
  let poolIndex = 0;

  return Array.from({ length: 25 }, (_, index): RoomTile => {
    const position = { row: Math.floor(index / 5), col: index % 5 };
    let type: RoomType;
    if (index === 12) type = "start";
    else if (index === room25Index) type = "room-25";
    else type = pool[poolIndex++];
    return {
      id: `tile-${index}`,
      type,
      revealed: type === "start",
      position,
      occupantOrder: [],
      beacons: [],
    };
  });
}

export function createLobby(
  roomCode: string,
  nickname: string,
  mode: GameMode,
  preset: BoardPreset,
  random: () => number = Math.random,
): GameState {
  const timestamp = Date.now();
  const hostId = id("player");
  void random;
  return {
    roomCode,
    mode,
    preset: mode === "cooperation" ? "beginner" : preset,
    phase: "lobby",
    version: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    players: [{
      id: hostId,
      nickname,
      host: true,
      ready: false,
      connected: true,
      joinedAt: timestamp,
      roleRevealed: false,
      characterIds: [],
    }],
    characters: [],
    board: [],
    turnOrder: [],
    firstCharacterIndex: 0,
    turn: 1,
    maxTurns: mode === "cooperation" ? 8 : 10,
    alarmTriggered: false,
    resolutionQueue: [],
    resolutionIndex: 0,
    pendingDecision: null,
    rowDirections: {},
    privateReveals: {},
    initialPeekDone: [],
    guardianFreeActions: {},
    deathOrder: [],
    log: [],
    winner: null,
  };
}

export function addPlayer(state: GameState, nickname: string): { state: GameState; playerId: string } {
  if (state.phase !== "lobby") throw new GameRuleError("game-started", "La partie a déjà commencé.");
  if (state.players.length >= 6) throw new GameRuleError("room-full", "La room est complète.");
  const next = structuredClone(state);
  const playerId = id("player");
  next.players.push({
    id: playerId,
    nickname,
    host: false,
    ready: false,
    connected: true,
    joinedAt: Date.now(),
    roleRevealed: false,
    characterIds: [],
  });
  next.version += 1;
  next.updatedAt = Date.now();
  addLog(next, `${nickname} a rejoint la room.`);
  return { state: next, playerId };
}

function setupGame(state: GameState, random: () => number) {
  const count = state.players.length;
  const valid = state.mode === "cooperation" ? count >= 2 && count <= 6 : count >= 4 && count <= 6;
  if (!valid) throw new GameRuleError("invalid-player-count", "Le nombre de joueurs ne correspond pas au mode choisi.");
  if (!state.players.every((player) => player.ready && player.connected)) throw new GameRuleError("players-not-ready", "Tous les joueurs doivent être connectés et prêts.");

  state.board = createBoard(state.preset, random);
  const start = state.board.find((tile) => tile.type === "start")!;
  const characterCountPerPlayer = state.mode === "cooperation" && count <= 3 ? 2 : 1;
  const characters: Character[] = [];

  state.players.forEach((player, playerIndex) => {
    player.characterIds = [];
    for (let slot = 0; slot < characterCountPerPlayer; slot += 1) {
      const characterIndex = characters.length;
      const character: Character = {
        id: id("character"),
        ownerId: player.id,
        name: CHARACTER_NAMES[characterIndex],
        color: CHARACTER_COLORS[playerIndex],
        alive: true,
        tileId: start.id,
        programmed: null,
        mustLeaveTrap: false,
      };
      player.characterIds.push(character.id);
      characters.push(character);
      start.occupantOrder.push(character.id);
    }
  });

  if (state.mode === "suspicion") {
    const deck: Role[] = count === 4
      ? ["prisoner", "prisoner", "prisoner", "prisoner", "guardian"]
      : ["prisoner", "prisoner", "prisoner", "prisoner", "guardian", "guardian"];
    shuffle(deck, random).slice(0, count).forEach((role, index) => {
      state.players[index].role = role;
    });
  } else {
    state.players.forEach((player) => { player.role = "prisoner"; });
  }

  state.characters = characters;
  if (characterCountPerPlayer === 2) {
    state.turnOrder = [
      ...state.players.map((player) => player.characterIds[0]),
      ...state.players.map((player) => player.characterIds[1]),
    ];
  } else {
    state.turnOrder = state.players.map((player) => player.characterIds[0]);
  }
  state.phase = "initial-peek";
  state.maxTurns = state.mode === "cooperation" ? 8 : 10;
  addLog(state, "Le complexe est verrouillé. Chaque joueur peut observer une salle adjacente.");
}

function orderedCharacters(state: GameState): string[] {
  return state.turnOrder.map((_, index) => state.turnOrder[(state.firstCharacterIndex + index) % state.turnOrder.length]);
}

function needsProgramming(state: GameState, character: Character): boolean {
  return character.alive && !isFreeGuardian(state, character);
}

function beginResolutionIfReady(state: GameState) {
  const waiting = state.characters.some((character) => needsProgramming(state, character) && !character.programmed);
  if (waiting) return;
  const order = orderedCharacters(state).filter((characterId) => characterById(state, characterId).alive);
  const queue: ResolutionStep[] = [];
  ([0, 1] as const).forEach((actionIndex) => {
    order.forEach((characterId) => {
      const character = characterById(state, characterId);
      const freeGuardianAction = isFreeGuardian(state, character);
      if (freeGuardianAction || character.programmed?.[actionIndex]) {
        queue.push({ characterId, actionIndex, freeGuardianAction });
      }
    });
  });
  state.resolutionQueue = queue;
  state.resolutionIndex = 0;
  state.phase = "resolving";
  addLog(state, "Les programmations sont verrouillées. Résolution des actions.");
}

function accessibleTile(state: GameState, tile: RoomTile): boolean {
  return tile.type !== "flooded" || tile.occupantOrder.length === 0;
}

function legalMoveTiles(state: GameState, character: Character): RoomTile[] {
  const current = tileById(state, character.tileId);
  return adjacentPositions(current.position)
    .map((position) => tileAt(state, position))
    .filter((tile): tile is RoomTile => Boolean(tile && accessibleTile(state, tile)))
    .filter((tile) => current.type !== "prison" || tile.type === "start" || tile.occupantOrder.length > 0);
}

function lineKey(tile: RoomTile, direction: Direction): string {
  return direction === "east" || direction === "west" ? `row:${tile.position.row}` : `col:${tile.position.col}`;
}

function legalControlDirections(state: GameState, tile: RoomTile): Direction[] {
  if (tile.type === "start") return [];
  return DIRECTIONS.filter((direction) => {
    const horizontal = direction === "east" || direction === "west";
    if (horizontal && tile.position.row === 2) return false;
    if (!horizontal && tile.position.col === 2) return false;
    const previous = state.rowDirections[lineKey(tile, direction)];
    return !previous || previous === direction;
  });
}

function legalControlTargets(state: GameState): RoomTile[] {
  return state.board.filter((tile) => legalControlDirections(state, tile).length > 0);
}

function removeOccupant(tile: RoomTile, characterId: string) {
  tile.occupantOrder = tile.occupantOrder.filter((idValue) => idValue !== characterId);
}

function moveCharacterRaw(state: GameState, character: Character, destination: RoomTile) {
  const previous = tileById(state, character.tileId);
  removeOccupant(previous, character.id);
  if (previous.type === "flooded") character.floodedOnTurn = undefined;
  character.tileId = destination.id;
  destination.occupantOrder.push(character.id);
  if (character.mustLeaveTrap) character.mustLeaveTrap = false;
}

function killCharacter(state: GameState, character: Character, reason: string) {
  if (!character.alive) return;
  character.alive = false;
  removeOccupant(tileById(state, character.tileId), character.id);
  state.deathOrder.push(character.id);
  addLog(state, `${character.name} est éliminé·e — ${reason}.`, "danger");

  const deadPrisoners = state.characters.filter((candidate) => {
    if (candidate.alive) return false;
    return playerById(state, candidate.ownerId).role !== "guardian";
  });

  if (state.mode === "cooperation" && deadPrisoners.length > 1) {
    finish(state, "none", [], "Plus d'un prisonnier a été éliminé.");
  }
  if (state.mode === "suspicion" && state.deathOrder.length === 2) {
    const first = characterById(state, state.deathOrder[0]);
    const firstPlayer = playerById(state, first.ownerId);
    firstPlayer.roleRevealed = true;
    if (firstPlayer.role === "prisoner") playerById(state, character.ownerId).roleRevealed = true;
  }
  if (state.mode === "suspicion" && deadPrisoners.length >= 2) {
    finish(state, "guardians", state.players.filter((player) => player.role === "guardian").map((player) => player.id), "Deux prisonniers ont été éliminés.");
  }
}

function finish(state: GameState, side: "prisoners" | "guardians" | "players" | "none", playerIds: string[], reason: string) {
  state.phase = "finished";
  state.winner = { side, playerIds, reason };
  state.players.forEach((player) => { player.roleRevealed = true; });
  addLog(state, reason, side === "none" || side === "guardians" ? "danger" : "good");
}

function applyEntryEffect(state: GameState, character: Character, tile: RoomTile) {
  if (!character.alive || state.phase === "finished") return;
  switch (tile.type) {
    case "room-25":
      if (state.mode === "suspicion" && !state.alarmTriggered && state.turn <= 5) {
        state.alarmTriggered = true;
        state.turn = 6;
        addLog(state, "ALARME — la Room 25 est découverte. Il ne reste que cinq tours.", "danger");
      }
      break;
    case "mortal":
      killCharacter(state, character, "la salle mortelle ne laisse aucune seconde chance");
      break;
    case "vortex": {
      const start = state.board.find((candidate) => candidate.type === "start")!;
      moveCharacterRaw(state, character, start);
      addLog(state, `${character.name} est renvoyé·e à la salle de départ.`);
      break;
    }
    case "trap":
      character.mustLeaveTrap = true;
      addLog(state, `${character.name} doit quitter la salle piégée avec sa prochaine action.`, "danger");
      break;
    case "flooded":
      character.floodedOnTurn = state.turn;
      addLog(state, `La salle de ${character.name} commence à se remplir d'eau.`, "danger");
      break;
    case "acid":
      if (tile.occupantOrder.length >= 2) {
        const first = characterById(state, tile.occupantOrder[0]);
        killCharacter(state, first, "le bain d'acide s'est activé à l'arrivée d'un second personnage");
      }
      break;
    case "vision":
      state.pendingDecision = { type: "vision-target", characterId: character.id };
      break;
    case "mobile":
      if (state.board.some((candidate) => !candidate.revealed && candidate.id !== tile.id)) {
        state.pendingDecision = { type: "mobile-target", characterId: character.id, sourceTileId: tile.id };
      }
      break;
    case "control":
      if (legalControlTargets(state).length > 0) {
        state.pendingDecision = { type: "control-shift", characterId: character.id };
      }
      break;
    case "illusion":
      if (state.board.some((candidate) => !candidate.revealed && candidate.id !== tile.id)) {
        state.pendingDecision = { type: "illusion-target", characterId: character.id, sourceTileId: tile.id };
      }
      break;
    case "twin": {
      const twin = state.board.find((candidate) => candidate.type === "twin" && candidate.id !== tile.id && candidate.revealed);
      if (twin) moveCharacterRaw(state, character, twin);
      break;
    }
    default:
      break;
  }
}

function checkMasksFall(state: GameState) {
  if (state.mode !== "suspicion") return;
  const livingCharacters = state.characters.filter((character) => character.alive);
  const room25 = state.board.find((tile) => tile.type === "room-25");
  if (!room25) return;
  const inside = livingCharacters.filter((character) => character.tileId === room25.id).length;
  if (inside <= livingCharacters.length / 2) return;
  const newlyRevealed = new Set(
    livingCharacters
      .filter((character) => character.tileId !== room25.id)
      .map((character) => character.ownerId)
      .filter((playerId) => !playerById(state, playerId).roleRevealed),
  );
  newlyRevealed.forEach((playerId) => { playerById(state, playerId).roleRevealed = true; });
  if (newlyRevealed.size > 0) addLog(state, "La majorité a atteint la Room 25 : les masques restés dans le complexe tombent.", "danger");
}

function enterTile(state: GameState, character: Character, destination: RoomTile) {
  moveCharacterRaw(state, character, destination);
  if (!destination.revealed) {
    destination.revealed = true;
    destination.beacons = [];
    addLog(state, `${character.name} révèle une nouvelle salle.`);
  }
  applyEntryEffect(state, character, destination);
  checkMasksFall(state);
}

function canExitRoom25(state: GameState, room25: RoomTile): boolean {
  const prisonerCharacters = state.characters.filter((character) => playerById(state, character.ownerId).role !== "guardian");
  const absent = prisonerCharacters.filter((character) => character.alive && character.tileId !== room25.id);
  const dead = prisonerCharacters.filter((character) => !character.alive);
  if (state.mode === "cooperation") return absent.length === 0 && dead.length <= 1;
  if (absent.length === 0 && dead.length === 0) return true;
  return state.turn === state.maxTurns && absent.length + dead.length <= 1;
}

function shiftLine(state: GameState, actor: Character, direction: Direction, targetLineTile = tileById(state, actor.tileId)) {
  if (!legalControlDirections(state, targetLineTile).includes(direction)) {
    throw new GameRuleError("invalid-shift", "Cette rangée ne peut pas être déplacée dans cette direction.");
  }
  const horizontal = direction === "east" || direction === "west";
  const line = state.board
    .filter((tile) => horizontal ? tile.position.row === targetLineTile.position.row : tile.position.col === targetLineTile.position.col)
    .sort((a, b) => horizontal ? a.position.col - b.position.col : a.position.row - b.position.row);
  const positive = direction === "east" || direction === "south";
  const ejected = positive ? line[line.length - 1] : line[0];
  if (ejected.type === "room-25" && canExitRoom25(state, ejected)) {
    const winners = state.players.filter((player) => player.role !== "guardian").map((player) => player.id);
    finish(state, state.mode === "cooperation" ? "players" : "prisoners", winners, "La Room 25 quitte le complexe. Les prisonniers s'échappent.");
    return;
  }

  const previousPositions = line.map((tile) => ({ ...tile.position }));
  line.forEach((tile, index) => {
    const sourceIndex = positive ? (index + 1) % line.length : (index - 1 + line.length) % line.length;
    tile.position = previousPositions[sourceIndex];
  });
  state.rowDirections[lineKey(targetLineTile, direction)] = direction;
  addLog(state, `${actor.name} déplace une rangée vers ${direction === "north" ? "le nord" : direction === "south" ? "le sud" : direction === "east" ? "l'est" : "l'ouest"}.`);
}

function resolvePrimaryAction(state: GameState, playerId: string, command: Extract<GameCommand, { type: "resolve-action" }>) {
  const step = state.resolutionQueue[state.resolutionIndex];
  if (!step) throw new GameRuleError("no-action", "Aucune action n'attend d'être résolue.");
  const character = characterById(state, step.characterId);
  if (character.ownerId !== playerId) throw new GameRuleError("not-your-turn", "Ce n'est pas à vous de jouer.");
  if (!character.alive) return finalizeResolutionStep(state);

  let actionType: ActionType;
  if (step.freeGuardianAction) {
    if (!command.actionType) throw new GameRuleError("action-required", "Choisissez l'action du gardien révélé.");
    const previous = state.guardianFreeActions[character.id] ?? [];
    if (step.actionIndex === 1 && previous[0] === command.actionType) {
      throw new GameRuleError("duplicate-guardian-action", "Le gardien révélé doit choisir une seconde action différente.");
    }
    actionType = command.actionType;
    state.guardianFreeActions[character.id] = [...previous, actionType];
  } else {
    actionType = character.programmed?.[step.actionIndex]?.type as ActionType;
  }

  const currentTile = tileById(state, character.tileId);
  const wasTrapped = character.mustLeaveTrap;
  if (actionType === "look") {
    const options = currentTile.type === "dark" ? [] : adjacentPositions(currentTile.position).map((position) => tileAt(state, position)!).filter(Boolean);
    if (options.length === 0) addLog(state, `L'action Regarder de ${character.name} est perdue.`);
    else {
      const target = command.targetTileId ? tileById(state, command.targetTileId) : undefined;
      if (!target || !options.some((tile) => tile.id === target.id)) throw new GameRuleError("invalid-look-target", "Choisissez une salle adjacente à observer.");
      state.privateReveals[playerId] = { tileId: target.id, roomType: target.type, source: "look" };
      addLog(state, `${character.name} observe secrètement une salle.`);
    }
  } else if (actionType === "move") {
    const options = legalMoveTiles(state, character);
    if (options.length === 0) addLog(state, `L'action Se déplacer de ${character.name} est perdue.`);
    else {
      const target = command.targetTileId ? tileById(state, command.targetTileId) : undefined;
      if (!target || !options.some((tile) => tile.id === target.id)) throw new GameRuleError("invalid-move-target", "Choisissez une salle adjacente accessible.");
      enterTile(state, character, target);
      addLog(state, `${character.name} se déplace.`);
    }
  } else if (actionType === "push") {
    const pushable = currentTile.type === "start" ? [] : currentTile.occupantOrder.filter((characterId) => characterId !== character.id && characterById(state, characterId).alive);
    if (pushable.length === 0) addLog(state, `L'action Pousser de ${character.name} est perdue.`);
    else {
      const targetCharacter = command.targetCharacterId ? characterById(state, command.targetCharacterId) : undefined;
      const destination = command.targetTileId ? tileById(state, command.targetTileId) : undefined;
      if (!targetCharacter || !pushable.includes(targetCharacter.id) || !destination || !isAdjacent(currentTile.position, destination.position) || !accessibleTile(state, destination)) {
        throw new GameRuleError("invalid-push", "Choisissez un personnage présent et une salle adjacente accessible.");
      }
      enterTile(state, targetCharacter, destination);
      addLog(state, `${character.name} pousse ${targetCharacter.name}.`);
    }
  } else {
    const options = legalControlDirections(state, currentTile);
    if (options.length === 0) addLog(state, `L'action Contrôler de ${character.name} est perdue.`);
    else {
      if (!command.direction || !options.includes(command.direction)) throw new GameRuleError("invalid-direction", "Choisissez une direction autorisée.");
      shiftLine(state, character, command.direction);
    }
  }

  if (wasTrapped && actionType !== "move" && character.alive) {
    killCharacter(state, character, "le piège s'est déclenché avant sa fuite");
  }
  if (!state.pendingDecision && state.phase !== "finished") finalizeResolutionStep(state);
}

function resolvePendingDecision(state: GameState, playerId: string, command: Extract<GameCommand, { type: "resolve-decision" }>) {
  const decision = state.pendingDecision;
  if (!decision) throw new GameRuleError("no-decision", "Aucune décision secondaire n'est attendue.");
  const character = characterById(state, decision.characterId);
  if (character.ownerId !== playerId) throw new GameRuleError("not-your-decision", "Cette décision appartient à un autre joueur.");
  state.pendingDecision = null;

  if (decision.type === "vision-target") {
    const target = command.targetTileId ? tileById(state, command.targetTileId) : undefined;
    if (!target || target.revealed) throw new GameRuleError("invalid-vision-target", "Choisissez une salle encore cachée.");
    state.privateReveals[playerId] = { tileId: target.id, roomType: target.type, source: "vision" };
  } else if (decision.type === "mobile-target") {
    const source = tileById(state, decision.sourceTileId);
    const target = command.targetTileId ? tileById(state, command.targetTileId) : undefined;
    if (!target || target.revealed || target.id === source.id) throw new GameRuleError("invalid-mobile-target", "Choisissez une autre salle cachée.");
    [source.position, target.position] = [target.position, source.position];
    addLog(state, "La salle mobile change de position.");
  } else if (decision.type === "illusion-target") {
    const source = tileById(state, decision.sourceTileId);
    const target = command.targetTileId ? tileById(state, command.targetTileId) : undefined;
    if (!target || target.revealed || target.id === source.id) throw new GameRuleError("invalid-illusion-target", "Choisissez une autre salle cachée.");
    [source.position, target.position] = [target.position, source.position];
    moveCharacterRaw(state, character, target);
    target.revealed = true;
    target.beacons = [];
    applyEntryEffect(state, character, target);
    checkMasksFall(state);
    addLog(state, "La salle des illusions révèle sa véritable destination.");
  } else {
    const tile = command.targetTileId ? tileById(state, command.targetTileId) : undefined;
    if (!tile) throw new GameRuleError("invalid-control-target", "Choisissez la rangée ou la colonne à déplacer.");
    const options = legalControlDirections(state, tile);
    if (!command.direction || !options.includes(command.direction)) throw new GameRuleError("invalid-direction", "Choisissez une direction autorisée.");
    shiftLine(state, character, command.direction, tile);
  }

  if (!state.pendingDecision && state.phase !== "finished") finalizeResolutionStep(state);
}

function finalizeResolutionStep(state: GameState) {
  const step = state.resolutionQueue[state.resolutionIndex];
  if (step) {
    const character = characterById(state, step.characterId);
    if (step.actionIndex === 1 && character.alive && character.floodedOnTurn !== undefined && state.turn > character.floodedOnTurn) {
      const tile = tileById(state, character.tileId);
      if (tile.type === "flooded") killCharacter(state, character, "la salle inondable est maintenant submergée");
    }
  }
  state.resolutionIndex += 1;
  while (state.resolutionIndex < state.resolutionQueue.length) {
    const candidate = characterById(state, state.resolutionQueue[state.resolutionIndex].characterId);
    if (candidate.alive) break;
    state.resolutionIndex += 1;
  }
  if (state.resolutionIndex >= state.resolutionQueue.length && state.phase !== "finished") endTurn(state);
}

function endTurn(state: GameState) {
  state.characters.forEach((character) => {
    if (character.alive && character.floodedOnTurn !== undefined && state.turn > character.floodedOnTurn) {
      const tile = tileById(state, character.tileId);
      if (tile.type === "flooded") killCharacter(state, character, "la salle inondable est maintenant submergée");
    }
  });
  if (state.phase === "finished") return;
  if (state.turn >= state.maxTurns) {
    if (state.mode === "suspicion") {
      finish(state, "guardians", state.players.filter((player) => player.role === "guardian").map((player) => player.id), "Le décompte est terminé avant l'évasion.");
    } else {
      finish(state, "none", [], "Le décompte est terminé avant l'évasion.");
    }
    return;
  }
  state.turn += 1;
  state.firstCharacterIndex = (state.firstCharacterIndex + 1) % state.turnOrder.length;
  state.rowDirections = {};
  state.guardianFreeActions = {};
  state.resolutionQueue = [];
  state.resolutionIndex = 0;
  state.characters.forEach((character) => { character.programmed = null; });
  state.phase = "programming";
  addLog(state, `Tour ${state.turn} sur ${state.maxTurns}.`);
}

export function applyCommand(
  source: GameState,
  playerId: string,
  command: GameCommand,
  random: () => number = Math.random,
): GameState {
  const state = structuredClone(source);
  const player = playerById(state, playerId);

  if (command.type === "set-ready") {
    if (state.phase !== "lobby") throw new GameRuleError("not-in-lobby", "La partie a déjà commencé.");
    player.ready = command.ready;
  } else if (command.type === "leave-room") {
    if (state.phase !== "lobby") throw new GameRuleError("game-started", "Un siège ne peut plus être libéré après le démarrage.");
    state.players = state.players.filter((candidate) => candidate.id !== playerId);
    if (player.host && state.players.length > 0) {
      state.players.sort((first, second) => first.joinedAt - second.joinedAt)[0].host = true;
    }
  } else if (command.type === "set-settings") {
    if (state.phase !== "lobby" || !player.host) throw new GameRuleError("host-only", "Seul l'hôte peut modifier les réglages.");
    state.mode = command.mode;
    state.preset = command.mode === "cooperation" ? "beginner" : command.preset;
    state.maxTurns = command.mode === "cooperation" ? 8 : 10;
    state.players.forEach((candidate) => { candidate.ready = false; });
  } else if (command.type === "start-game") {
    if (state.phase !== "lobby" || !player.host) throw new GameRuleError("host-only", "Seul l'hôte peut démarrer la partie.");
    setupGame(state, random);
  } else if (command.type === "initial-peek") {
    if (state.phase !== "initial-peek") throw new GameRuleError("wrong-phase", "L'indice de départ n'est plus disponible.");
    if (state.initialPeekDone.includes(playerId)) throw new GameRuleError("peek-done", "Vous avez déjà utilisé votre indice de départ.");
    const start = state.board.find((tile) => tile.type === "start")!;
    const tile = tileById(state, command.tileId);
    if (!isAdjacent(start.position, tile.position)) throw new GameRuleError("invalid-peek", "Choisissez une salle adjacente à la salle de départ.");
    state.privateReveals[playerId] = { tileId: tile.id, roomType: tile.type, source: "initial-peek" };
    state.initialPeekDone.push(playerId);
    if (state.initialPeekDone.length === state.players.length) {
      state.phase = "programming";
      addLog(state, "Tous les indices de départ ont été consultés. Programmez vos actions.");
    }
  } else if (command.type === "program") {
    if (state.phase !== "programming") throw new GameRuleError("wrong-phase", "La programmation n'est pas ouverte.");
    const character = characterById(state, command.characterId);
    if (character.ownerId !== playerId || !character.alive) throw new GameRuleError("not-your-character", "Ce personnage ne vous appartient pas.");
    if (isFreeGuardian(state, character)) throw new GameRuleError("guardian-free", "Un gardien révélé choisit ses actions au moment de les jouer.");
    const selected = command.actions.filter((action): action is { type: ActionType } => Boolean(action));
    if (selected.length === 0) throw new GameRuleError("action-required", "Programmez au moins une action.");
    if (new Set(selected.map((action) => action.type)).size !== selected.length) throw new GameRuleError("duplicate-action", "Chaque jeton Action ne peut être utilisé qu'une fois par tour.");
    const tile = tileById(state, character.tileId);
    if (tile.type === "cold" && selected.length > 1) throw new GameRuleError("cold-room", "La chambre froide limite ce personnage à une action.");
    character.programmed = command.actions;
    beginResolutionIfReady(state);
  } else if (command.type === "resolve-action") {
    if (state.phase !== "resolving" || state.pendingDecision) throw new GameRuleError("wrong-phase", "Une autre décision doit être résolue d'abord.");
    resolvePrimaryAction(state, playerId, command);
  } else if (command.type === "resolve-decision") {
    if (state.phase !== "resolving") throw new GameRuleError("wrong-phase", "Aucune résolution n'est en cours.");
    resolvePendingDecision(state, playerId, command);
  } else if (command.type === "place-beacon") {
    if (state.phase === "lobby" || state.phase === "finished") throw new GameRuleError("wrong-phase", "La balise ne peut pas être posée maintenant.");
    const tile = tileById(state, command.tileId);
    if (tile.revealed) throw new GameRuleError("revealed-tile", "La balise doit être posée sur une salle cachée.");
    state.board.forEach((candidate) => { candidate.beacons = candidate.beacons.filter((idValue) => idValue !== playerId); });
    tile.beacons.push(playerId);
  } else if (command.type === "reveal-guardian") {
    if (state.phase === "lobby" || state.phase === "finished") throw new GameRuleError("wrong-phase", "Ce rôle ne peut pas être révélé maintenant.");
    if (state.mode !== "suspicion" || player.role !== "guardian" || player.roleRevealed) throw new GameRuleError("not-guardian", "Votre rôle ne peut pas être révélé ainsi.");
    player.roleRevealed = true;
    player.guardianRevealedOnTurn = state.turn;
    addLog(state, `${player.nickname} révèle être un gardien !`, "danger");
  } else if (command.type === "ack-private-reveal") {
    delete state.privateReveals[playerId];
  }

  state.version += 1;
  state.updatedAt = Date.now();
  return state;
}

function legalOptionsFor(state: GameState, playerId: string) {
  const empty = { tileIds: [] as string[], characterIds: [] as string[], directions: [] as Direction[], actionTypes: [] as ActionType[] };
  if (state.phase === "initial-peek" && !state.initialPeekDone.includes(playerId)) {
    const start = state.board.find((tile) => tile.type === "start")!;
    empty.tileIds = adjacentPositions(start.position).map((position) => tileAt(state, position)!.id);
    return empty;
  }
  if (state.pendingDecision) {
    const character = characterById(state, state.pendingDecision.characterId);
    if (character.ownerId !== playerId) return empty;
    if (state.pendingDecision.type === "control-shift") {
      empty.tileIds = legalControlTargets(state).map((tile) => tile.id);
      empty.directions = DIRECTIONS.filter((direction) => legalControlTargets(state).some((tile) => legalControlDirections(state, tile).includes(direction)));
    }
    else empty.tileIds = state.board.filter((tile) => !tile.revealed && tile.id !== character.tileId).map((tile) => tile.id);
    return empty;
  }
  const step = state.resolutionQueue[state.resolutionIndex];
  if (!step) return empty;
  const character = characterById(state, step.characterId);
  if (character.ownerId !== playerId) return empty;
  const action = step.freeGuardianAction ? undefined : character.programmed?.[step.actionIndex]?.type;
  if (step.freeGuardianAction) {
    const previous = state.guardianFreeActions[character.id]?.[0];
    empty.actionTypes = (["look", "move", "push", "control"] as ActionType[]).filter((candidate) => step.actionIndex === 0 || candidate !== previous);
    empty.directions = legalControlDirections(state, tileById(state, character.tileId));
    return empty;
  }
  const tile = tileById(state, character.tileId);
  if (action === "look") empty.tileIds = tile.type === "dark" ? [] : adjacentPositions(tile.position).map((position) => tileAt(state, position)!.id);
  if (action === "move") empty.tileIds = legalMoveTiles(state, character).map((candidate) => candidate.id);
  if (action === "push") {
    empty.characterIds = tile.type === "start" ? [] : tile.occupantOrder.filter((idValue) => idValue !== character.id && characterById(state, idValue).alive);
    empty.tileIds = adjacentPositions(tile.position).map((position) => tileAt(state, position)!).filter((candidate) => accessibleTile(state, candidate)).map((candidate) => candidate.id);
  }
  if (action === "control") empty.directions = legalControlDirections(state, tile);
  return empty;
}

export function projectForPlayer(state: GameState, playerId: string): PlayerView {
  playerById(state, playerId);
  const viewPlayers = state.players.map((player) => {
    const reveal = player.id === playerId || player.roleRevealed || state.phase === "finished";
    if (reveal) return { ...player };
    const { role: _role, ...publicPlayer } = player;
    void _role;
    return publicPlayer;
  });
  const board = state.board.map((tile) => ({
    ...tile,
    type: tile.revealed || state.phase === "finished" ? tile.type : "hidden" as const,
  }));
  const characters = state.characters.map((character) => ({
    ...character,
    programmed: character.ownerId === playerId ? character.programmed : null,
  }));
  const {
    players: _players,
    board: _board,
    characters: _characters,
    privateReveals: _privateReveals,
    ...publicState
  } = state;
  void _players;
  void _board;
  void _characters;
  void _privateReveals;
  return {
    ...publicState,
    players: viewPlayers,
    board,
    characters,
    privateReveal: state.privateReveals[playerId],
    currentStep: state.resolutionQueue[state.resolutionIndex],
    legalOptions: legalOptionsFor(state, playerId),
    selfPlayerId: playerId,
    guardianFreeActions: Object.fromEntries(Object.entries(state.guardianFreeActions).filter(([characterId]) => characterById(state, characterId).ownerId === playerId)),
  };
}

export function roomCapacity(mode: GameMode): number {
  return mode === "cooperation" ? 6 : 6;
}
