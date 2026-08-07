"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type { Group } from "three";

function ComplexModel() {
  const group = useRef<Group>(null);
  useFrame((_, delta) => {
    if (group.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) group.current.rotation.y += delta * 0.075;
  });
  return (
    <group ref={group} rotation={[0, -0.35, 0]}>
      {Array.from({ length: 25 }, (_, index) => {
        const row = Math.floor(index / 5);
        const col = index % 5;
        const center = index === 12;
        const exit = index === 4;
        const height = center ? 0.28 : exit ? 1.45 : 0.42 + ((row * 7 + col * 3) % 4) * 0.18;
        const color = center ? "#b9ffe7" : exit ? "#f0c86a" : "#17251f";
        return (
          <group key={index} position={[(col - 2) * 1.12, 0, (row - 2) * 1.12]}>
            <mesh position={[0, height / 2, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.98, height, 0.98]} />
              <meshStandardMaterial color={color} roughness={0.72} metalness={0.34} emissive={center || exit ? color : "#07100c"} emissiveIntensity={center || exit ? 0.35 : 0.08} />
            </mesh>
            {!center && <mesh position={[0, height + 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.18, 0.25, 4]} />
              <meshBasicMaterial color={exit ? "#f7dc8a" : "#4b7566"} />
            </mesh>}
          </group>
        );
      })}
    </group>
  );
}

export function HeroScene() {
  return (
    <Canvas shadows orthographic camera={{ position: [7, 8, 7], zoom: 62 }} dpr={[1, 1.5]} fallback={<p className="webgl-fallback">WebGL 2 est requis pour afficher le complexe.</p>}>
      <color attach="background" args={["#07100d"]} />
      <fog attach="fog" args={["#07100d", 10, 23]} />
      <ambientLight intensity={0.75} color="#a9d8c8" />
      <directionalLight position={[5, 10, 3]} intensity={2.4} color="#e3fff4" castShadow />
      <pointLight position={[3, 5, -2]} intensity={24} distance={11} color="#dcb752" />
      <ComplexModel />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[18, 18]} />
        <meshStandardMaterial color="#050a08" roughness={1} />
      </mesh>
    </Canvas>
  );
}
