import type { BoardPreset, RoomType } from "./types";

function repeat(type: RoomType, count: number): RoomType[] {
  return Array.from({ length: count }, () => type);
}

export const PRESET_ROOMS: Record<BoardPreset, RoomType[]> = {
  beginner: [
    ...repeat("empty", 8),
    ...repeat("dark", 2),
    ...repeat("cold", 2),
    ...repeat("trap", 2),
    ...repeat("flooded", 2),
    ...repeat("acid", 2),
    ...repeat("vortex", 2),
    "mortal",
    "vision",
    "control",
  ],
  "expert-suspicion": [
    ...repeat("empty", 6),
    ...repeat("dark", 2),
    ...repeat("cold", 2),
    ...repeat("trap", 2),
    ...repeat("flooded", 2),
    ...repeat("acid", 2),
    ...repeat("mortal", 2),
    "vortex",
    "vision",
    "control",
    "illusion",
    "mobile",
  ],
};

export const ROOM_LABELS: Record<RoomType, string> = {
  start: "Salle de départ",
  "room-25": "Room 25",
  empty: "Salle vide",
  vortex: "Salle vortex",
  vision: "Salle de vision",
  trap: "Salle piégée",
  mobile: "Salle mobile",
  control: "Salle de contrôle",
  twin: "Salle jumelle",
  prison: "Salle prison",
  illusion: "Salle des illusions",
  flooded: "Salle inondable",
  acid: "Bain d'acide",
  cold: "Chambre froide",
  dark: "Chambre noire",
  mortal: "Salle mortelle",
};

export const ROOM_DANGER: Record<RoomType, "safe" | "obstacle" | "danger" | "special"> = {
  start: "special",
  "room-25": "special",
  empty: "safe",
  vortex: "obstacle",
  vision: "safe",
  trap: "danger",
  mobile: "safe",
  control: "safe",
  twin: "safe",
  prison: "obstacle",
  illusion: "danger",
  flooded: "danger",
  acid: "danger",
  cold: "obstacle",
  dark: "obstacle",
  mortal: "danger",
};
