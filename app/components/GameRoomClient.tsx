"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { joinRoom, readSession, sessionKey, type RoomSession, websocketUrl } from "@/app/lib/room-client";
import { ROOM_LABELS } from "@/game/presets";
import type { GameCommand, ServerMessage } from "@/game/protocol";
import type { ActionType, BoardPreset, Direction, GameMode, PlayerView } from "@/game/types";
import { BoardScene } from "./BoardScene";
import { RulesGuide } from "./RulesGuide";

interface ChatEntry {
  id: string;
  playerId?: string;
  nickname?: string;
  text: string;
  at: number;
  system?: boolean;
}

const ACTION_LABELS: Record<ActionType, string> = { look: "Regarder", move: "Se déplacer", push: "Pousser", control: "Contrôler" };
const DIRECTION_LABELS: Record<Direction, string> = { north: "Nord ↑", south: "Sud ↓", east: "Est →", west: "Ouest ←" };
const PHASE_COPY = {
  lobby: ["Salle d'attente", "Préparez le groupe et verrouillez les réglages."],
  "initial-peek": ["Indice de départ", "Observez secrètement une salle adjacente au centre."],
  programming: ["Programmation", "Choisissez deux actions secrètes pour chaque personnage."],
  resolving: ["Résolution", "Les actions sont révélées dans l'ordre du tour."],
  finished: ["Fin de transmission", "Le complexe a rendu son verdict."],
} as const;

function adjacentTileIds(state: PlayerView, characterId: string): string[] {
  const character = state.characters.find((candidate) => candidate.id === characterId);
  const current = state.board.find((tile) => tile.id === character?.tileId);
  if (!current) return [];
  return state.board.filter((tile) => Math.abs(tile.position.row - current.position.row) + Math.abs(tile.position.col - current.position.col) === 1).map((tile) => tile.id);
}

function currentActionType(state: PlayerView, chosenFreeAction?: ActionType): ActionType | undefined {
  const step = state.currentStep;
  if (!step) return undefined;
  if (step.freeGuardianAction) return chosenFreeAction;
  return state.characters.find((character) => character.id === step.characterId)?.programmed?.[step.actionIndex]?.type;
}

export function GameRoomClient({ code }: { code: string }) {
  const [session, setSession] = useState<RoomSession | null | undefined>(undefined);
  const [nickname, setNickname] = useState("");
  const [joinError, setJoinError] = useState("");
  const [joining, setJoining] = useState(false);
  const [state, setState] = useState<PlayerView | null>(null);
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [turnTransition, setTurnTransition] = useState<{ roomCode: string; turn: number }>();
  const [rulesOpen, setRulesOpen] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const lastTurnRef = useRef<{ roomCode: string; turn: number } | undefined>(undefined);
  const rulesButtonRef = useRef<HTMLButtonElement>(null);

  // La session vit dans le stockage du navigateur et doit être lue après hydratation.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setSession(readSession(code)), [code]);

  useEffect(() => {
    if (!session) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const connect = () => {
      if (stopped) return;
      const socket = new WebSocket(websocketUrl(code), ["room25", `token.${session.resumeToken}`]);
      socketRef.current = socket;
      socket.onopen = () => { attempts = 0; setConnected(true); setError(""); };
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data) as ServerMessage;
        if (message.kind === "snapshot") {
          const previousTurn = lastTurnRef.current?.roomCode === code ? lastTurnRef.current.turn : undefined;
          lastTurnRef.current = { roomCode: code, turn: message.state.turn };
          if (previousTurn !== undefined && message.state.turn > previousTurn) setTurnTransition({ roomCode: code, turn: message.state.turn });
          setState(message.state);
        }
        if (message.kind === "chat") setChat((current) => current.some((entry) => entry.id === message.id) ? current : [...current.slice(-99), message]);
        if (message.kind === "error") {
          setError(message.message);
          window.setTimeout(() => setError(""), 4200);
        }
      };
      socket.onerror = () => setError("Connexion au complexe interrompue.");
      socket.onclose = () => {
        setConnected(false);
        if (!stopped) {
          attempts += 1;
          retry = setTimeout(connect, Math.min(8000, 750 * 2 ** attempts));
        }
      };
    };
    connect();
    return () => { stopped = true; if (retry) clearTimeout(retry); socketRef.current?.close(); };
  }, [code, session]);

  const sendCommand = useCallback((command: GameCommand) => {
    const socket = socketRef.current;
    if (!state || !socket || socket.readyState !== WebSocket.OPEN) return setError("La liaison avec la room n'est pas prête.");
    socket.send(JSON.stringify({ kind: "command", commandId: crypto.randomUUID(), expectedVersion: state.version, command }));
  }, [state]);

  function sendChat(text: string) {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ kind: "chat", text }));
  }

  function leaveRoom() {
    sendCommand({ type: "leave-room" });
    localStorage.removeItem(sessionKey(code));
    window.setTimeout(() => window.location.assign("/"), 150);
  }

  const closeRules = useCallback(() => {
    setRulesOpen(false);
    window.requestAnimationFrame(() => rulesButtonRef.current?.focus());
  }, []);

  async function submitJoin(event: FormEvent) {
    event.preventDefault();
    setJoining(true); setJoinError("");
    try { setSession(await joinRoom(code, nickname)); }
    catch (cause) { setJoinError(cause instanceof Error ? cause.message : "Impossible de rejoindre la room."); setJoining(false); }
  }

  if (session === undefined) return <div className="loading-screen"><div className="loading-glyph" aria-label="Chargement" /></div>;
  if (session === null) return <main className="join-screen"><form className="join-panel" onSubmit={submitJoin}>
    <p className="eyebrow"><span /> Invitation {code}</p><h1>Identification</h1><p>Choisissez le nom sous lequel les autres candidats vous verront.</p>
    <label>Pseudo invité<input value={nickname} onChange={(event) => setNickname(event.target.value)} minLength={2} maxLength={24} required /></label>
    <button className="primary-button" disabled={joining || nickname.trim().length < 2}>{joining ? "Connexion…" : "Entrer dans la room"}<span>→</span></button>
    {joinError && <p className="form-error" role="alert">{joinError}</p>}
  </form></main>;

  return <main className="room-shell">
    <header className="room-topbar">
      <div className="room-identity"><Link className="wordmark" href="/"><span className="wordmark-mark">25</span><span>COMPLEXE</span></Link><span className="room-code">ROOM {code}</span></div>
      <div className="room-identity">
        <button className="icon-button" onClick={() => navigator.clipboard.writeText(`${window.location.origin}/room/${code}`)}>Copier l'invitation</button>
        {state && state.phase !== "lobby"
          ? <button ref={rulesButtonRef} type="button" className="icon-button" aria-haspopup="dialog" aria-expanded={rulesOpen} onClick={() => setRulesOpen(true)}>Règles</button>
          : <Link className="icon-button" href="/regles">Règles</Link>}
        <div className="connection-pill"><i className={`connection-dot ${connected ? "online" : ""}`} /><span>{connected ? "liaison active" : "reconnexion"}</span></div>
      </div>
    </header>
    {!state ? <div className="loading-screen"><div className="loading-glyph" aria-label="Synchronisation" /></div> : state.phase === "lobby"
      ? <Lobby state={state} sendCommand={sendCommand} leaveRoom={leaveRoom} />
      : <Game state={state} chat={chat} transitionTurn={turnTransition?.roomCode === code ? turnTransition.turn : undefined} sendCommand={sendCommand} sendChat={sendChat} />}
    {error && <div className="toast-error" role="alert">{error}</div>}
    {rulesOpen && state?.phase !== "lobby" && <RulesModal onClose={closeRules} />}
  </main>;
}

function RulesModal({ onClose }: { onClose(): void }) {
  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) { if (event.key === "Escape") onClose(); }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return <div className="rules-modal-layer">
    <button type="button" className="rules-modal-backdrop" aria-label="Fermer les règles" onClick={onClose} />
    <section className="rules-modal" role="dialog" aria-modal="true" aria-labelledby="rules-modal-title">
      <header className="rules-modal-header">
        <div><p className="eyebrow"><span /> Manuel candidat</p><h2 id="rules-modal-title">Règles du complexe</h2><p>La partie reste active pendant votre consultation.</p></div>
        <button type="button" className="icon-button rules-modal-close" autoFocus onClick={onClose}>Fermer <span aria-hidden="true">×</span></button>
      </header>
      <div className="rules-modal-scroll"><RulesGuide modal /></div>
    </section>
  </div>;
}

function Lobby({ state, sendCommand, leaveRoom }: { state: PlayerView; sendCommand(command: GameCommand): void; leaveRoom(): void }) {
  const self = state.players.find((player) => player.id === state.selfPlayerId)!;
  const minPlayers = state.mode === "cooperation" ? 2 : 4;
  const canStart = self.host && state.players.length >= minPlayers && state.players.every((player) => player.ready && player.connected);
  function settings(mode: GameMode, preset: BoardPreset) { sendCommand({ type: "set-settings", mode, preset }); }
  return <section className="lobby-layout">
    <article className="lobby-panel">
      <p className="eyebrow"><span /> Groupe en formation</p><h1>En attente des candidats</h1><p>Chaque joueur doit confirmer sa présence. Le complexe sera généré au lancement, uniquement sur le serveur.</p>
      <div className="player-list">{state.players.map((player, index) => <div className="player-row" key={player.id}>
        <div className="player-name"><span className="player-avatar">{String(index + 1).padStart(2, "0")}</span><span>{player.nickname}{player.host ? " · HÔTE" : ""}</span></div>
        <span className={`player-status ${player.ready ? "ready" : ""}`}>{player.connected ? player.ready ? "prêt" : "en attente" : "hors ligne"}</span>
      </div>)}</div>
    </article>
    <aside className="lobby-panel lobby-controls">
      <div><p className="eyebrow"><span /> Paramètres</p><h2 className="action-heading">Configuration de la partie</h2></div>
      <label>Mode<select value={state.mode} disabled={!self.host} onChange={(event) => settings(event.target.value as GameMode, "beginner")}><option value="cooperation">Coopération · 2 à 6</option><option value="suspicion">Suspicion · 4 à 6</option></select></label>
      <label>Composition<select value={state.preset} disabled={!self.host || state.mode === "cooperation"} onChange={(event) => settings(state.mode, event.target.value as BoardPreset)}><option value="beginner">Débutant</option>{state.mode === "suspicion" && <option value="expert-suspicion">Expert — Suspicion</option>}</select></label>
      <div className="room-hint">Sans chronomètre. La partie attendra chaque décision et chaque reconnexion.</div>
      <div className="lobby-actions">
        <button className={self.ready ? "secondary-button" : "primary-button"} onClick={() => sendCommand({ type: "set-ready", ready: !self.ready })}>{self.ready ? "Annuler ma présence" : "Je suis prêt·e"}<span>✓</span></button>
        {self.host && <button className="primary-button" disabled={!canStart} onClick={() => sendCommand({ type: "start-game" })}>Verrouiller le complexe<span>→</span></button>}
        <button className="mini-button danger" onClick={leaveRoom}>Libérer mon siège</button>
      </div>
    </aside>
  </section>;
}

function Game({ state, chat, transitionTurn, sendCommand, sendChat }: { state: PlayerView; chat: ChatEntry[]; transitionTurn?: number; sendCommand(command: GameCommand): void; sendChat(text: string): void }) {
  const [tab, setTab] = useState<"actions" | "players" | "log">("actions");
  const [selectedTile, setSelectedTile] = useState<string>();
  const [selectedCharacter, setSelectedCharacter] = useState<string>();
  const [direction, setDirection] = useState<Direction>();
  const [freeAction, setFreeAction] = useState<ActionType>();
  const [beaconMode, setBeaconMode] = useState(false);
  const self = state.players.find((player) => player.id === state.selfPlayerId)!;
  const currentCharacter = state.currentStep ? state.characters.find((character) => character.id === state.currentStep?.characterId) : undefined;
  const isMyResolution = currentCharacter?.ownerId === state.selfPlayerId;
  const action = currentActionType(state, freeAction);

  // Ces sélections sont éphémères et doivent suivre l'étape autoritaire du serveur.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setSelectedTile(undefined); setSelectedCharacter(undefined); setDirection(undefined); setFreeAction(undefined); setBeaconMode(false); }, [state.resolutionIndex, state.turn, state.pendingDecision?.type]);

  const selectableTileIds = useMemo(() => {
    if (beaconMode) return state.board.filter((tile) => tile.type === "hidden").map((tile) => tile.id);
    if (state.phase === "initial-peek" || state.pendingDecision) return state.legalOptions.tileIds;
    if (!isMyResolution || !action) return [];
    if (!state.currentStep?.freeGuardianAction) return state.legalOptions.tileIds;
    if (action === "look" || action === "move" || action === "push") return adjacentTileIds(state, currentCharacter!.id);
    return [];
  }, [action, beaconMode, currentCharacter, isMyResolution, state]);

  function tileSelect(tileId: string) {
    if (beaconMode) { sendCommand({ type: "place-beacon", tileId }); setBeaconMode(false); return; }
    setSelectedTile(tileId);
  }

  function resolveAction() {
    sendCommand({ type: "resolve-action", actionType: state.currentStep?.freeGuardianAction ? freeAction : undefined, targetTileId: selectedTile, targetCharacterId: selectedCharacter, direction });
  }

  function resolveDecision() { sendCommand({ type: "resolve-decision", targetTileId: selectedTile, direction }); }

  return <div className="game-layout">
    <section className="board-area">
      <BoardScene state={state} selectableTileIds={selectableTileIds} selectedTileId={selectedTile} onTileSelect={tileSelect} />
      {transitionTurn === state.turn && <TurnTransition key={transitionTurn} turn={transitionTurn} maxTurns={state.maxTurns} />}
    </section>
    <aside className="game-sidebar">
      <div className="sidebar-tabs"><button className={tab === "actions" ? "active" : ""} onClick={() => setTab("actions")}>Actions</button><button className={tab === "players" ? "active" : ""} onClick={() => setTab("players")}>Candidats</button><button className={tab === "log" ? "active" : ""} onClick={() => setTab("log")}>Journal</button></div>
      <div className="sidebar-scroll">
        <div className="phase-card"><p className="eyebrow"><span /> Tour {state.turn} / {state.maxTurns}</p><h2>{PHASE_COPY[state.phase][0]}</h2><p>{PHASE_COPY[state.phase][1]}</p><div className="turn-track"><span style={{ width: `${(state.turn / state.maxTurns) * 100}%` }} /></div></div>
        {tab === "actions" && <ActionPanel state={state} self={self} selectedTile={selectedTile} selectedCharacter={selectedCharacter} direction={direction} freeAction={freeAction} isMyResolution={Boolean(isMyResolution)} action={action} setSelectedCharacter={setSelectedCharacter} setDirection={setDirection} setFreeAction={setFreeAction} setBeaconMode={setBeaconMode} beaconMode={beaconMode} sendCommand={sendCommand} resolveAction={resolveAction} resolveDecision={resolveDecision} />}
        {tab === "players" && <PlayersPanel state={state} self={self} sendCommand={sendCommand} />}
        {tab === "log" && <div className="log-list">{[...state.log].reverse().map((entry) => <div key={entry.id} className={`log-entry ${entry.tone}`}>{entry.text}</div>)}</div>}
      </div>
      <ChatPanel entries={chat} sendChat={sendChat} />
      {state.privateReveal && <SecretReveal state={state} sendCommand={sendCommand} />}
    </aside>
  </div>;
}

function TurnTransition({ turn, maxTurns }: { turn: number; maxTurns: number }) {
  return <div className="turn-transition" role="status" aria-live="polite" aria-atomic="true">
    <span className="turn-transition-scan" />
    <div className="turn-transition-frame">
      <span>Nouveau cycle</span>
      <strong><small>Tour</small>{String(turn).padStart(2, "0")}</strong>
      <em>Transmission {turn} / {maxTurns}</em>
    </div>
  </div>;
}

function ActionPanel({ state, self, selectedTile, selectedCharacter, direction, freeAction, isMyResolution, action, setSelectedCharacter, setDirection, setFreeAction, setBeaconMode, beaconMode, sendCommand, resolveAction, resolveDecision }: {
  state: PlayerView; self: PlayerView["players"][number]; selectedTile?: string; selectedCharacter?: string; direction?: Direction; freeAction?: ActionType; isMyResolution: boolean; action?: ActionType;
  setSelectedCharacter(value?: string): void; setDirection(value?: Direction): void; setFreeAction(value?: ActionType): void; setBeaconMode(value: boolean): void; beaconMode: boolean; sendCommand(command: GameCommand): void; resolveAction(): void; resolveDecision(): void;
}) {
  const ownCharacters = state.characters.filter((character) => character.ownerId === self.id && character.alive);
  if (state.phase === "finished") return <div className="role-card"><span>Verdict</span><strong>{state.winner?.side === "none" ? "Échec" : state.winner?.side === "guardians" ? "Victoire des gardiens" : "Évasion réussie"}</strong><p>{state.winner?.reason}</p></div>;
  if (state.phase === "initial-peek") {
    const done = state.initialPeekDone.includes(self.id);
    return <><p className="action-heading">Indice personnel</p><div className="character-program"><p>{done ? "Indice consulté. Attente des autres candidats." : "Sélectionnez une salle éclairée sur le plateau."}</p>{selectedTile && !done && <button className="primary-button" onClick={() => sendCommand({ type: "initial-peek", tileId: selectedTile })}>Observer secrètement<span>⌁</span></button>}</div></>;
  }
  if (state.phase === "programming") return <Programming state={state} characters={ownCharacters} sendCommand={sendCommand} />;
  if (state.pendingDecision) {
    const mine = state.characters.find((character) => character.id === state.pendingDecision?.characterId)?.ownerId === self.id;
    if (!mine) return <p className="room-hint">Une salle attend la décision d'un autre candidat.</p>;
    const needsDirection = state.pendingDecision.type === "control-shift";
    return <><p className="action-heading">Effet obligatoire</p><div className="character-program"><strong>{state.pendingDecision.type === "vision-target" ? "Salle de vision" : state.pendingDecision.type === "mobile-target" ? "Salle mobile" : state.pendingDecision.type === "illusion-target" ? "Salle des illusions" : "Salle de contrôle"}</strong><p>{needsDirection ? "Choisissez une salle de la ligne, puis sa direction de déplacement." : "Choisissez une salle cachée sur le plateau."}</p>{needsDirection && <DirectionButtons options={state.legalOptions.directions} selected={direction} select={setDirection} />}<button className="primary-button" disabled={needsDirection ? !direction || !selectedTile : !selectedTile} onClick={resolveDecision}>Appliquer l'effet<span>→</span></button></div></>;
  }
  if (!isMyResolution) return <><p className="action-heading">Résolution en cours</p><div className="room-hint">{state.currentStep ? `${state.characters.find((character) => character.id === state.currentStep?.characterId)?.name ?? "Un candidat"} choisit son action.` : "Synchronisation du prochain tour."}</div><button className={`mini-button ${beaconMode ? "selected" : ""}`} onClick={() => setBeaconMode(!beaconMode)}>Poser ma balise</button></>;

  const step = state.currentStep!;
  const current = state.characters.find((character) => character.id === step.characterId)!;
  const freeOptions = step.freeGuardianAction ? state.legalOptions.actionTypes : [];
  const pushCharacters = step.freeGuardianAction && action === "push"
    ? state.characters.filter((candidate) => candidate.alive && candidate.id !== current.id && candidate.tileId === current.tileId).map((candidate) => candidate.id)
    : state.legalOptions.characterIds;
  const directionOptions = state.legalOptions.directions;
  const needsTile = action === "look" || action === "move" || action === "push";
  const canResolve = Boolean(action) && (!needsTile || selectedTile || selectableFallback(state, action, current.id).length === 0) && (action !== "push" || selectedCharacter || pushCharacters.length === 0) && (action !== "control" || direction || directionOptions.length === 0);
  return <><p className="action-heading">Action de {current.name}</p><div className="character-program">
    {step.freeGuardianAction ? <><p>Gardien révélé : choisissez librement une action.</p><div className="action-options">{freeOptions.map((option) => <button key={option} className={`mini-button ${freeAction === option ? "selected" : ""}`} onClick={() => setFreeAction(option)}>{ACTION_LABELS[option]}</button>)}</div></> : <strong>{action ? ACTION_LABELS[action] : "Action perdue"}</strong>}
    {action === "push" && pushCharacters.length > 0 && <label className="action-heading">Personnage à pousser<select value={selectedCharacter ?? ""} onChange={(event) => setSelectedCharacter(event.target.value || undefined)}><option value="">Choisir…</option>{pushCharacters.map((characterId) => <option key={characterId} value={characterId}>{state.characters.find((candidate) => candidate.id === characterId)?.name}</option>)}</select></label>}
    {action === "control" && directionOptions.length > 0 && <DirectionButtons options={directionOptions} selected={direction} select={setDirection} />}
    {selectedTile && <p className="selection-note">Cible : {state.board.find((tile) => tile.id === selectedTile)?.type === "hidden" ? "salle cachée" : ROOM_LABELS[state.board.find((tile) => tile.id === selectedTile)?.type as keyof typeof ROOM_LABELS] ?? "salle sélectionnée"}</p>}
    <button className="primary-button" disabled={!canResolve} onClick={resolveAction}>{canResolve && ((needsTile && !selectedTile) || (action === "control" && !direction)) ? "Laisser l'action se perdre" : "Confirmer l'action"}<span>→</span></button>
  </div><button className={`mini-button ${beaconMode ? "selected" : ""}`} onClick={() => setBeaconMode(!beaconMode)}>Poser ma balise</button></>;
}

function selectableFallback(state: PlayerView, action: ActionType, characterId: string): string[] {
  if (!state.currentStep?.freeGuardianAction) return state.legalOptions.tileIds;
  if (action === "look" || action === "move" || action === "push") return adjacentTileIds(state, characterId);
  return [];
}

function Programming({ state, characters, sendCommand }: { state: PlayerView; characters: PlayerView["characters"]; sendCommand(command: GameCommand): void }) {
  const [drafts, setDrafts] = useState<Record<string, [ActionType | null, ActionType | null]>>({});
  function update(characterId: string, slot: 0 | 1, value: string) {
    const current = drafts[characterId] ?? ["look", "move"];
    const next: [ActionType | null, ActionType | null] = [...current];
    next[slot] = value ? value as ActionType : null;
    setDrafts((all) => ({ ...all, [characterId]: next }));
  }
  return <><p className="action-heading">Programmation secrète</p>{characters.map((character) => {
    const player = state.players.find((candidate) => candidate.id === character.ownerId)!;
    const freeGuardian = player.role === "guardian" && player.roleRevealed && (player.guardianRevealedOnTurn ?? Infinity) < state.turn;
    const draft = drafts[character.id] ?? ["look", "move"];
    return <div className="character-program" key={character.id}><header><strong>{character.name}</strong><small>{character.programmed ? "verrouillé" : freeGuardian ? "action libre" : "à programmer"}</small></header>
      {!character.programmed && !freeGuardian && <><div className="program-grid">{([0, 1] as const).map((slot) => <select aria-label={`Action ${slot + 1}`} key={slot} value={draft[slot] ?? ""} onChange={(event) => update(character.id, slot, event.target.value)}><option value="">Aucune</option>{Object.entries(ACTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>)}</div><button className="mini-button" onClick={() => sendCommand({ type: "program", characterId: character.id, actions: draft.map((type) => type ? { type } : null) as [{ type: ActionType } | null, { type: ActionType } | null] })}>Verrouiller ces actions</button></>}
      {character.programmed && <p>{character.programmed.map((value) => value ? ACTION_LABELS[value.type] : "—").join(" · ")}</p>}
    </div>;
  })}</>;
}

function DirectionButtons({ options, selected, select }: { options: Direction[]; selected?: Direction; select(value?: Direction): void }) {
  return <div className="direction-grid">{options.map((option) => <button key={option} className={`mini-button ${selected === option ? "selected" : ""}`} onClick={() => select(option)}>{DIRECTION_LABELS[option]}</button>)}</div>;
}

function PlayersPanel({ state, self, sendCommand }: { state: PlayerView; self: PlayerView["players"][number]; sendCommand(command: GameCommand): void }) {
  return <><div className={`role-card ${self.role === "guardian" ? "guardian" : ""}`}><span>Votre identité</span><strong>{self.role === "guardian" ? "Gardien" : "Prisonnier"}</strong>{self.role === "guardian" && !self.roleRevealed && <button className="mini-button danger" onClick={() => sendCommand({ type: "reveal-guardian" })}>Révéler mon rôle</button>}</div><p className="action-heading">Présence</p><div className="game-player-list">{state.players.map((player) => <div className="game-player" key={player.id}><i className={`presence ${player.connected ? "online" : ""}`} /><strong>{player.nickname}</strong><small>{player.role ? player.role === "guardian" ? "gardien" : "prisonnier" : "identité secrète"}</small></div>)}</div></>;
}

function ChatPanel({ entries, sendChat }: { entries: ChatEntry[]; sendChat(text: string): void }) {
  const [text, setText] = useState("");
  function submit(event: FormEvent) { event.preventDefault(); const clean = text.trim(); if (!clean) return; sendChat(clean); setText(""); }
  return <div className="chat-panel"><p className="chat-reminder">Ne nommez jamais une salle observée secrètement.</p><div className="chat-messages">{entries.length === 0 && <span className="chat-message">Canal silencieux.</span>}{entries.map((entry) => <div className="chat-message" key={entry.id}><strong>{entry.nickname ?? "SYSTÈME"}</strong>{entry.text}</div>)}</div><form className="chat-form" onSubmit={submit}><input value={text} onChange={(event) => setText(event.target.value)} maxLength={500} placeholder="Message au groupe…" aria-label="Message au groupe" /><button className="mini-button">Envoyer</button></form></div>;
}

function SecretReveal({ state, sendCommand }: { state: PlayerView; sendCommand(command: GameCommand): void }) {
  const reveal = state.privateReveal!;
  return <div className="secret-overlay" role="dialog" aria-modal="true" aria-labelledby="secret-room-title"><div className="secret-card"><div className="secret-symbol"><span>25</span></div><p className="eyebrow"><span /> Information privée</p><h2 id="secret-room-title">{ROOM_LABELS[reveal.roomType]}</h2><p>Cette information n'est visible que par vous. Mémorisez-la avant de fermer.</p><button autoFocus className="primary-button" onClick={() => sendCommand({ type: "ack-private-reveal" })}>J'ai mémorisé cette salle<span>✓</span></button></div></div>;
}
