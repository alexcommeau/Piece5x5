import { GameRoomClient } from "@/app/components/GameRoomClient";

export default async function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <GameRoomClient code={code.toUpperCase()} />;
}
