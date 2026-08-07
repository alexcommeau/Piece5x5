"use client";

import { Html, OrthographicCamera } from "@react-three/drei";
import { Canvas, ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { MathUtils, type Group } from "three";
import { ROOM_DANGER, ROOM_LABELS } from "@/game/presets";
import type { Character, PlayerView, RoomType } from "@/game/types";

type ViewTile = PlayerView["board"][number];

const ROTATION_STEP = Math.PI / 2;
const DRAG_SENSITIVITY = .009;
const DRAG_THRESHOLD = 5;

function snapRotation(rotation: number) {
  return Math.round(rotation / ROTATION_STEP) * ROTATION_STEP;
}

const DANGER_COLORS = {
  safe: "#72e4ac",
  obstacle: "#e5bd63",
  danger: "#ff6570",
  special: "#a6f5da",
};

function ResponsiveCamera() {
  const { size } = useThree();
  const zoom = Math.max(18, Math.min(68, size.width / 15.2, size.height / 12.4));

  return (
    <OrthographicCamera
      makeDefault
      position={[9, 11, 9]}
      zoom={zoom}
      onUpdate={(camera) => camera.lookAt(0, 0, 0)}
    />
  );
}

function RoomCore({ type, accent }: { type: RoomType; accent: string }) {
  if (type === "room-25") return <>
    <mesh position={[0, .72, 0]}><cylinderGeometry args={[.28, .46, 1.25, 8]} /><meshStandardMaterial color="#d8fff1" emissive="#86f0ca" emissiveIntensity={1.7} transparent opacity={.72} /></mesh>
    <pointLight position={[0, 1.25, 0]} intensity={7} distance={3.5} color="#a0f7d7" />
  </>;
  if (type === "mortal") return <mesh position={[0, .48, 0]}><icosahedronGeometry args={[.38, 1]} /><meshStandardMaterial color="#ff4f5d" emissive="#ff182d" emissiveIntensity={2.2} roughness={.25} /></mesh>;
  if (type === "vortex") return <mesh position={[0, .37, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.37, .1, 10, 32]} /><meshStandardMaterial color="#83bfff" emissive="#386abf" emissiveIntensity={1.2} /></mesh>;
  if (type === "acid") return <mesh position={[0, .28, 0]} rotation={[-Math.PI / 2, 0, 0]}><cylinderGeometry args={[.53, .53, .06, 24]} /><meshStandardMaterial color="#8af05a" emissive="#4aca29" emissiveIntensity={1.4} transparent opacity={.76} /></mesh>;
  if (type === "cold") return <mesh position={[0, .45, 0]}><octahedronGeometry args={[.36]} /><meshStandardMaterial color="#d8f5ff" emissive="#8bd5ef" emissiveIntensity={.75} roughness={.15} /></mesh>;
  if (type === "dark") return <mesh position={[0, .43, 0]}><sphereGeometry args={[.36, 16, 12]} /><meshStandardMaterial color="#170f28" emissive="#5d3582" emissiveIntensity={.45} /></mesh>;
  if (type === "flooded") return <mesh position={[0, .27, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[.58, 28]} /><meshStandardMaterial color="#397f9c" emissive="#1c5a78" emissiveIntensity={.65} transparent opacity={.72} /></mesh>;
  if (type === "trap") return <group position={[0, .31, 0]}>{[0, 1, 2, 3].map((index) => <mesh key={index} rotation={[0, index * Math.PI / 2, -.48]} position={[Math.sin(index * Math.PI / 2) * .32, .15, Math.cos(index * Math.PI / 2) * .32]}><coneGeometry args={[.1, .55, 6]} /><meshStandardMaterial color="#ff7f69" emissive="#c8382e" emissiveIntensity={.8} /></mesh>)}</group>;
  if (type === "vision") return <mesh position={[0, .43, 0]} rotation={[Math.PI / 2, 0, 0]}><torusKnotGeometry args={[.22, .065, 40, 8]} /><meshStandardMaterial color="#cf8cff" emissive="#8f45c5" emissiveIntensity={.9} /></mesh>;
  if (type === "control") return <group position={[0, .34, 0]}>{[-.25, 0, .25].map((x) => <mesh key={x} position={[x, .1, 0]}><boxGeometry args={[.11, .45, .11]} /><meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={.5} /></mesh>)}</group>;
  if (type === "mobile") return <mesh position={[0, .42, 0]} rotation={[0, Math.PI / 4, 0]}><boxGeometry args={[.48, .48, .48]} /><meshStandardMaterial color={accent} wireframe emissive={accent} emissiveIntensity={.5} /></mesh>;
  if (type === "illusion") return <group position={[0, .34, 0]}>{[-.2, .2].map((x) => <mesh key={x} position={[x, .18, x]} rotation={[0, Math.PI / 4, 0]}><tetrahedronGeometry args={[.28]} /><meshStandardMaterial color="#9e79d9" transparent opacity={.54} /></mesh>)}</group>;
  return <mesh position={[0, .34, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[.2, .34, 8]} /><meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={.38} /></mesh>;
}

function Tile({ tile, selectable, selected, onSelect }: { tile: ViewTile; selectable: boolean; selected: boolean; onSelect(tileId: string): void }) {
  const hidden = tile.type === "hidden";
  const roomType = hidden ? null : tile.type as RoomType;
  const accent = roomType ? DANGER_COLORS[ROOM_DANGER[roomType]] : "#476158";
  const [hovered, setHovered] = useState(false);
  const active = selectable || selected;
  function click(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation();
    if (selectable) onSelect(tile.id);
  }
  return (
    <group position={[(tile.position.col - 2) * 2.03, 0, (tile.position.row - 2) * 2.03]}>
      <mesh position={[0, .08, 0]} receiveShadow castShadow onClick={click} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
        <boxGeometry args={[1.83, .18, 1.83]} />
        <meshStandardMaterial color={selected ? "#7be8be" : active && hovered ? "#315f4d" : "#13231d"} emissive={active ? accent : "#07100d"} emissiveIntensity={selected ? .75 : active ? .25 : .05} roughness={.8} metalness={.25} />
      </mesh>
      {hidden ? (
        <group>
          <mesh position={[0, .61, 0]} castShadow onClick={click} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
            <boxGeometry args={[1.48, .94, 1.48]} />
            <meshStandardMaterial color={active ? "#1d382e" : "#101c17"} roughness={.66} metalness={.38} emissive={active ? "#315f4d" : "#050a08"} emissiveIntensity={.22} />
          </mesh>
          <mesh position={[0, 1.09, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 4]}>
            <ringGeometry args={[.18, .28, 4]} /><meshBasicMaterial color={active ? "#9cf5d4" : "#3d5c51"} />
          </mesh>
        </group>
      ) : (
        <group>
          {[[-.7, -.7], [.7, -.7], [-.7, .7], [.7, .7]].map(([x, z], index) => <mesh key={index} position={[x, .38, z]} castShadow><boxGeometry args={[.13, .58, .13]} /><meshStandardMaterial color="#20332b" metalness={.4} roughness={.65} /></mesh>)}
          <RoomCore type={roomType!} accent={accent} />
          <Html position={[0, 1.08, 0]} center zIndexRange={[4, 4]}><div className="tile-label">{ROOM_LABELS[roomType!]}</div></Html>
        </group>
      )}
      {tile.beacons.map((playerId, index) => <mesh key={playerId} position={[-.63 + index * .18, .24, -.63]} rotation={[-Math.PI / 2, 0, 0]}><torusGeometry args={[.08, .025, 7, 16]} /><meshBasicMaterial color="#f2d071" /></mesh>)}
    </group>
  );
}

function Figure({ character, tile, index }: { character: Character; tile: ViewTile; index: number }) {
  const offsetX = (index % 3 - 1) * .27;
  const offsetZ = (Math.floor(index / 3) - .35) * .3;
  return (
    <group position={[(tile.position.col - 2) * 2.03 + offsetX, .35, (tile.position.row - 2) * 2.03 + offsetZ]}>
      <mesh position={[0, .38, 0]} castShadow><capsuleGeometry args={[.13, .36, 5, 9]} /><meshStandardMaterial color={character.color} emissive={character.color} emissiveIntensity={.35} roughness={.45} /></mesh>
      <mesh position={[0, .7, 0]} castShadow><sphereGeometry args={[.13, 12, 9]} /><meshStandardMaterial color="#dce9e4" roughness={.65} /></mesh>
      <pointLight position={[0, .45, 0]} intensity={.65} distance={1.4} color={character.color} />
    </group>
  );
}

function Board({ state, selectableTileIds, selectedTileId, targetRotation, dragging, renderedRotationRef, onTileSelect }: { state: PlayerView; selectableTileIds: string[]; selectedTileId?: string; targetRotation: number; dragging: boolean; renderedRotationRef: { current: number }; onTileSelect(tileId: string): void }) {
  const groupRef = useRef<Group>(null);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const rotation = MathUtils.damp(groupRef.current.rotation.y, targetRotation, dragging ? 28 : 10, delta);
    groupRef.current.rotation.y = rotation;
    renderedRotationRef.current = rotation;
  });

  return (
    <group ref={groupRef}>
      {state.board.map((tile) => <Tile key={tile.id} tile={tile} selectable={selectableTileIds.includes(tile.id)} selected={selectedTileId === tile.id} onSelect={onTileSelect} />)}
      {state.characters.filter((character) => character.alive).map((character) => {
        const tile = state.board.find((candidate) => candidate.id === character.tileId);
        if (!tile) return null;
        const occupants = state.characters.filter((candidate) => candidate.alive && candidate.tileId === tile.id);
        return <Figure key={character.id} character={character} tile={tile} index={occupants.findIndex((candidate) => candidate.id === character.id)} />;
      })}
    </group>
  );
}

export function BoardScene({ state, selectableTileIds, selectedTileId, onTileSelect }: { state: PlayerView; selectableTileIds: string[]; selectedTileId?: string; onTileSelect(tileId: string): void }) {
  const [targetRotation, setTargetRotation] = useState(0);
  const [dragging, setDragging] = useState(false);
  const renderedRotationRef = useRef(0);
  const drag = useRef<{ pointerId: number; startX: number; startY: number; startRotation: number; tangentSin: number; tangentCos: number; moved: boolean } | undefined>(undefined);
  const suppressTileClick = useRef(false);

  function startDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const bounds = event.currentTarget.getBoundingClientRect();
    const offsetX = event.clientX - (bounds.left + bounds.width / 2);
    const offsetY = event.clientY - (bounds.top + bounds.height / 2);
    const startAngle = Math.hypot(offsetX, offsetY) < 60 ? Math.PI / 2 : Math.atan2(offsetY, offsetX);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startRotation: renderedRotationRef.current,
      tangentSin: Math.sin(startAngle),
      tangentCos: Math.cos(startAngle),
      moved: false,
    };
    setTargetRotation(renderedRotationRef.current);
    setDragging(true);
  }

  function moveDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    const distanceX = event.clientX - drag.current.startX;
    const distanceY = event.clientY - drag.current.startY;
    const tangentDistance = distanceX * drag.current.tangentSin - distanceY * drag.current.tangentCos;
    if (Math.hypot(distanceX, distanceY) >= DRAG_THRESHOLD) drag.current.moved = true;
    setTargetRotation(drag.current.startRotation + tangentDistance * DRAG_SENSITIVITY);
  }

  function finishDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    const released = drag.current;
    drag.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    suppressTileClick.current = released.moved;
    setDragging(false);
    setTargetRotation(snapRotation);
    if (released.moved) window.setTimeout(() => { suppressTileClick.current = false; }, 0);
  }

  function rotateBy(direction: -1 | 1) {
    setTargetRotation((rotation) => snapRotation(rotation) + direction * ROTATION_STEP);
  }

  return <>
    <div className="board-legend"><strong>Complexe actif</strong><span>Tour {state.turn}/{state.maxTurns} · {state.mode === "cooperation" ? "Coopération" : "Suspicion"}</span></div>
    <Canvas
      className={`board-canvas ${dragging ? "dragging" : ""}`}
      shadows
      dpr={[1, 1.5]}
      fallback={<p className="webgl-fallback">Votre navigateur doit prendre en charge WebGL 2.</p>}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
    >
      <ResponsiveCamera />
      <color attach="background" args={["#060d0b"]} /><fog attach="fog" args={["#060d0b", 14, 28]} />
      <ambientLight intensity={.72} color="#b7dfd0" /><hemisphereLight intensity={.65} color="#b9f6df" groundColor="#07100d" />
      <directionalLight castShadow position={[7, 12, 5]} intensity={2.6} color="#e8fff7" shadow-mapSize={[1024, 1024]} />
      <pointLight position={[-6, 5, -4]} color="#dab55f" intensity={17} distance={14} />
      <Board state={state} selectableTileIds={selectableTileIds} selectedTileId={selectedTileId} targetRotation={targetRotation} dragging={dragging} renderedRotationRef={renderedRotationRef} onTileSelect={(tileId) => { if (!suppressTileClick.current) onTileSelect(tileId); }} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.03, 0]} receiveShadow><planeGeometry args={[32, 32]} /><meshStandardMaterial color="#050a08" roughness={1} /></mesh>
    </Canvas>
    <div className="board-controls" aria-label="Orientation du plateau">
      <button className="icon-button" onClick={() => rotateBy(-1)} aria-label="Tourner le plateau à gauche">↶ gauche</button>
      <button className="icon-button" onClick={() => rotateBy(1)} aria-label="Tourner le plateau à droite">droite ↷</button>
      <span className="board-rotation-hint">Glisser · ancrage magnétique</span>
    </div>
  </>;
}
