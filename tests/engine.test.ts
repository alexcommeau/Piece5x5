import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { addPlayer, applyCommand, createLobby, GameRuleError, projectForPlayer } from "../game/engine";
import { PRESET_ROOMS } from "../game/presets";
import { clientMessageSchema } from "../game/protocol";
import type { GameState, RoomType } from "../game/types";

function randomFromSeed(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function lobbyWithPlayers(count: number, mode: "cooperation" | "suspicion" = "cooperation", seed = 1): GameState {
  let state = createLobby("TESTROOM", "Nova", mode, "beginner", randomFromSeed(seed));
  for (let index = 1; index < count; index += 1) state = addPlayer(state, `Joueur ${index + 1}`).state;
  return state;
}

function startGame(count = 2, mode: "cooperation" | "suspicion" = "cooperation", seed = 1): GameState {
  let state = lobbyWithPlayers(count, mode, seed);
  for (const player of state.players) state = applyCommand(state, player.id, { type: "set-ready", ready: true });
  return applyCommand(state, state.players[0].id, { type: "start-game" }, randomFromSeed(seed));
}

function prepareMoveTo(type: RoomType, count = 4): { state: GameState; actorId: string; targetId: string; ownerId: string } {
  const state = startGame(count);
  const actor = state.characters[0];
  const start = state.board.find((tile) => tile.id === actor.tileId)!;
  const target = state.board.find((tile) => Math.abs(tile.position.row - start.position.row) + Math.abs(tile.position.col - start.position.col) === 1)!;
  target.type = type;
  target.revealed = false;
  actor.programmed = [{ type: "move" }, null];
  state.phase = "resolving";
  state.resolutionQueue = [{ characterId: actor.id, actionIndex: 0, freeGuardianAction: false }];
  state.resolutionIndex = 0;
  return { state, actorId: actor.id, targetId: target.id, ownerId: actor.ownerId };
}

describe("presets officiels", () => {
  it("contient exactement 23 salles hors centre et Room 25", () => {
    expect(PRESET_ROOMS.beginner).toHaveLength(23);
    expect(PRESET_ROOMS["expert-suspicion"]).toHaveLength(23);
    expect(PRESET_ROOMS.beginner.filter((room) => room === "empty")).toHaveLength(8);
    expect(PRESET_ROOMS["expert-suspicion"].filter((room) => room === "empty")).toHaveLength(6);
  });

  it("construit toujours un plateau 5x5 unique avec Room 25 dans un angle", () => {
    fc.assert(fc.property(fc.integer(), (seed) => {
      const state = startGame(2, "cooperation", seed);
      expect(state.board).toHaveLength(25);
      expect(new Set(state.board.map((tile) => `${tile.position.row}:${tile.position.col}`)).size).toBe(25);
      const start = state.board.find((tile) => tile.type === "start")!;
      const room25 = state.board.find((tile) => tile.type === "room-25")!;
      expect(start.position).toEqual({ row: 2, col: 2 });
      expect([[0, 0], [0, 4], [4, 0], [4, 4]]).toContainEqual([room25.position.row, room25.position.col]);
    }), { numRuns: 30 });
  });
});

describe("lobby et démarrage", () => {
  it("refuse de démarrer sans assez de joueurs ou sans joueurs prêts", () => {
    const state = createLobby("TESTROOM", "Nova", "cooperation", "beginner");
    expect(() => applyCommand(state, state.players[0].id, { type: "start-game" })).toThrow(GameRuleError);
  });

  it("crée deux personnages par joueur en coopération à deux", () => {
    const state = startGame(2);
    expect(state.phase).toBe("initial-peek");
    expect(state.characters).toHaveLength(4);
    expect(state.players.every((player) => player.characterIds.length === 2)).toBe(true);
    expect(state.maxTurns).toBe(8);
  });

  it("distribue au plus un gardien lors d'une partie Suspicion à quatre", () => {
    const state = startGame(4, "suspicion", 42);
    const guardians = state.players.filter((player) => player.role === "guardian");
    expect(guardians.length).toBeLessThanOrEqual(1);
    expect(state.maxTurns).toBe(10);
  });
});

describe("informations cachées", () => {
  it("ne révèle ni le plateau, ni les rôles, ni les programmations adverses", () => {
    const state = startGame(4, "suspicion", 7);
    const first = state.players[0];
    const second = state.players[1];
    state.phase = "programming";
    state.characters.find((character) => character.ownerId === second.id)!.programmed = [{ type: "look" }, { type: "move" }];
    const view = projectForPlayer(state, first.id);
    expect(view.board.filter((tile) => tile.type === "hidden").length).toBeGreaterThan(0);
    expect(view.players.find((player) => player.id === second.id)?.role).toBeUndefined();
    expect(view.characters.find((character) => character.ownerId === second.id)?.programmed).toBeNull();
  });

  it("rend un indice de départ privé sans retourner la tuile", () => {
    let state = startGame(2);
    const player = state.players[0];
    const view = projectForPlayer(state, player.id);
    const target = view.legalOptions.tileIds[0];
    state = applyCommand(state, player.id, { type: "initial-peek", tileId: target });
    const privateView = projectForPlayer(state, player.id);
    const otherView = projectForPlayer(state, state.players[1].id);
    expect(privateView.privateReveal?.tileId).toBe(target);
    expect(otherView.privateReveal).toBeUndefined();
    expect(state.board.find((tile) => tile.id === target)?.revealed).toBe(false);
  });
});

describe("programmation et protocole", () => {
  it("interdit de programmer deux fois le même jeton", () => {
    const state = startGame(2);
    const player = state.players[0];
    state.phase = "programming";
    expect(() => applyCommand(state, player.id, {
      type: "program",
      characterId: player.characterIds[0],
      actions: [{ type: "move" }, { type: "move" }],
    })).toThrowError(/Chaque jeton Action/);
  });

  it("accepte une enveloppe versionnée et refuse un message de chat trop long", () => {
    expect(clientMessageSchema.safeParse({
      kind: "command",
      commandId: "12345678",
      expectedVersion: 2,
      command: { type: "set-ready", ready: true },
    }).success).toBe(true);
    expect(clientMessageSchema.safeParse({ kind: "chat", text: "x".repeat(501) }).success).toBe(false);
  });
});

describe("déplacement des rangées", () => {
  it("conserve les 25 positions et déplace les occupants avec leur salle", () => {
    let state = startGame(2);
    const actor = state.characters[0];
    const start = state.board.find((tile) => tile.id === actor.tileId)!;
    const destination = state.board.find((tile) => tile.position.row === 0 && tile.position.col === 0)!;
    start.occupantOrder = start.occupantOrder.filter((id) => id !== actor.id);
    destination.occupantOrder.push(actor.id);
    actor.tileId = destination.id;
    actor.programmed = [{ type: "control" }, null];
    state.phase = "resolving";
    state.resolutionQueue = [{ characterId: actor.id, actionIndex: 0, freeGuardianAction: false }];
    state.resolutionIndex = 0;
    const originalTile = actor.tileId;
    state = applyCommand(state, actor.ownerId, { type: "resolve-action", direction: "east" });
    expect(new Set(state.board.map((tile) => `${tile.position.row}:${tile.position.col}`)).size).toBe(25);
    expect(state.characters.find((character) => character.id === actor.id)?.tileId).toBe(originalTile);
    expect(state.board.find((tile) => tile.id === originalTile)?.position.col).toBe(1);
  });

  it("la salle de contrôle peut déplacer une autre ligne non centrale", () => {
    const setup = prepareMoveTo("control");
    let state = applyCommand(setup.state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    const actor = state.characters.find((character) => character.id === setup.actorId)!;
    const actorTile = state.board.find((tile) => tile.id === actor.tileId)!;
    const target = state.board.find((tile) => tile.position.row === 0 && tile.position.col === 0)!;
    expect(target.position.row).not.toBe(actorTile.position.row);
    const originalId = target.id;
    state = applyCommand(state, setup.ownerId, { type: "resolve-decision", targetTileId: target.id, direction: "east" });
    expect(state.board.find((tile) => tile.id === originalId)?.position).toEqual({ row: 0, col: 1 });
  });
});

describe("effets des salles", () => {
  it("rend sa balise au joueur quand la salle est révélée", () => {
    const setup = prepareMoveTo("empty");
    let state = applyCommand(setup.state, setup.ownerId, { type: "place-beacon", tileId: setup.targetId });
    expect(state.board.find((tile) => tile.id === setup.targetId)?.beacons).toContain(setup.ownerId);
    state = applyCommand(state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    expect(state.board.find((tile) => tile.id === setup.targetId)?.beacons).toEqual([]);
  });

  it("élimine immédiatement dans une salle mortelle", () => {
    const setup = prepareMoveTo("mortal");
    const state = applyCommand(setup.state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    expect(state.characters.find((character) => character.id === setup.actorId)?.alive).toBe(false);
  });

  it("renvoie au centre depuis un vortex", () => {
    const setup = prepareMoveTo("vortex");
    const state = applyCommand(setup.state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    const actor = state.characters.find((character) => character.id === setup.actorId)!;
    expect(state.board.find((tile) => tile.id === actor.tileId)?.type).toBe("start");
  });

  it("arme le piège et élimine si l'action suivante ne permet pas de partir", () => {
    const setup = prepareMoveTo("trap");
    let state = applyCommand(setup.state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    const actor = state.characters.find((character) => character.id === setup.actorId)!;
    expect(actor.mustLeaveTrap).toBe(true);
    actor.programmed = [{ type: "look" }, null];
    state.phase = "resolving";
    state.resolutionQueue = [{ characterId: actor.id, actionIndex: 0, freeGuardianAction: false }];
    state.resolutionIndex = 0;
    const adjacent = state.board.find((tile) => {
      const current = state.board.find((candidate) => candidate.id === actor.tileId)!;
      return Math.abs(tile.position.row - current.position.row) + Math.abs(tile.position.col - current.position.col) === 1;
    })!;
    state = applyCommand(state, setup.ownerId, { type: "resolve-action", targetTileId: adjacent.id });
    expect(state.characters.find((character) => character.id === actor.id)?.alive).toBe(false);
  });

  it.each([
    ["vision", "vision-target"],
    ["mobile", "mobile-target"],
    ["illusion", "illusion-target"],
    ["control", "control-shift"],
  ] as const)("demande une décision secondaire pour %s", (roomType, decision) => {
    const setup = prepareMoveTo(roomType);
    const state = applyCommand(setup.state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    expect(state.pendingDecision?.type).toBe(decision);
  });

  it("élimine le premier occupant du bain d'acide à la seconde arrivée", () => {
    const setup = prepareMoveTo("acid");
    const firstVictim = setup.state.characters[1];
    const start = setup.state.board.find((tile) => tile.id === firstVictim.tileId)!;
    const acid = setup.state.board.find((tile) => tile.id === setup.targetId)!;
    start.occupantOrder = start.occupantOrder.filter((id) => id !== firstVictim.id);
    firstVictim.tileId = acid.id;
    acid.occupantOrder.push(firstVictim.id);
    const state = applyCommand(setup.state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    expect(state.characters.find((character) => character.id === firstVictim.id)?.alive).toBe(false);
  });

  it("limite la chambre froide à une action", () => {
    const setup = prepareMoveTo("cold");
    const actor = setup.state.characters.find((character) => character.id === setup.actorId)!;
    const start = setup.state.board.find((tile) => tile.id === actor.tileId)!;
    const cold = setup.state.board.find((tile) => tile.id === setup.targetId)!;
    start.occupantOrder = start.occupantOrder.filter((id) => id !== actor.id);
    cold.occupantOrder.push(actor.id);
    actor.tileId = cold.id;
    setup.state.phase = "programming";
    expect(() => applyCommand(setup.state, setup.ownerId, { type: "program", characterId: actor.id, actions: [{ type: "move" }, { type: "look" }] })).toThrowError(/chambre froide/);
  });

  it("annule Regarder dans la chambre noire", () => {
    const setup = prepareMoveTo("dark");
    let state = applyCommand(setup.state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    const actor = state.characters.find((character) => character.id === setup.actorId)!;
    actor.programmed = [{ type: "look" }, null];
    state.phase = "resolving";
    state.resolutionQueue = [{ characterId: actor.id, actionIndex: 0, freeGuardianAction: false }];
    state.resolutionIndex = 0;
    state = applyCommand(state, setup.ownerId, { type: "resolve-action" });
    expect(state.log.some((entry) => entry.text.includes("Regarder") && entry.text.includes("perdue"))).toBe(true);
  });

  it("noie un personnage encore présent au tour suivant", () => {
    const setup = prepareMoveTo("flooded");
    let state = applyCommand(setup.state, setup.ownerId, { type: "resolve-action", targetTileId: setup.targetId });
    const actor = state.characters.find((character) => character.id === setup.actorId)!;
    expect(actor.floodedOnTurn).toBeDefined();
    actor.programmed = [null, { type: "look" }];
    state.phase = "resolving";
    state.resolutionQueue = [{ characterId: actor.id, actionIndex: 1, freeGuardianAction: false }];
    state.resolutionIndex = 0;
    const current = state.board.find((tile) => tile.id === actor.tileId)!;
    const adjacent = state.board.find((tile) => Math.abs(tile.position.row - current.position.row) + Math.abs(tile.position.col - current.position.col) === 1)!;
    state = applyCommand(state, setup.ownerId, { type: "resolve-action", targetTileId: adjacent.id });
    expect(state.characters.find((character) => character.id === actor.id)?.alive).toBe(false);
  });

  it("déclenche l'alarme si Room 25 est découverte tôt en mode Suspicion", () => {
    const state = startGame(4, "suspicion", 99);
    const actor = state.characters[0];
    const start = state.board.find((tile) => tile.id === actor.tileId)!;
    const target = state.board.find((tile) => Math.abs(tile.position.row - start.position.row) + Math.abs(tile.position.col - start.position.col) === 1)!;
    const room25 = state.board.find((tile) => tile.type === "room-25")!;
    [target.type, room25.type] = [room25.type, target.type];
    actor.programmed = [{ type: "move" }, null];
    state.phase = "resolving";
    state.resolutionQueue = [{ characterId: actor.id, actionIndex: 0, freeGuardianAction: false }];
    const next = applyCommand(state, actor.ownerId, { type: "resolve-action", targetTileId: target.id });
    expect(next.alarmTriggered).toBe(true);
    expect(next.turn).toBeGreaterThanOrEqual(6);
  });

  it("fait tomber les masques restés dehors quand la majorité atteint Room 25", () => {
    const state = startGame(4, "suspicion", 99);
    const actor = state.characters[0];
    const start = state.board.find((tile) => tile.id === actor.tileId)!;
    const target = state.board.find((tile) => Math.abs(tile.position.row - start.position.row) + Math.abs(tile.position.col - start.position.col) === 1)!;
    const room25 = state.board.find((tile) => tile.type === "room-25")!;
    [target.type, room25.type] = [room25.type, target.type];
    for (const occupant of state.characters.slice(1, 3)) {
      state.board.find((tile) => tile.id === occupant.tileId)!.occupantOrder = state.board.find((tile) => tile.id === occupant.tileId)!.occupantOrder.filter((id) => id !== occupant.id);
      occupant.tileId = target.id;
      target.occupantOrder.push(occupant.id);
    }
    actor.programmed = [{ type: "move" }, null];
    state.phase = "resolving";
    state.resolutionQueue = [{ characterId: actor.id, actionIndex: 0, freeGuardianAction: false }];
    const next = applyCommand(state, actor.ownerId, { type: "resolve-action", targetTileId: target.id });
    const outside = next.characters.find((character) => character.tileId !== target.id)!;
    expect(next.players.find((player) => player.id === outside.ownerId)?.roleRevealed).toBe(true);
  });
});
