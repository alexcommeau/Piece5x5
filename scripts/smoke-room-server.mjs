import assert from "node:assert/strict";

const baseUrl = (process.env.ROOM_SERVER_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");

async function json(response) {
  const payload = await response.json();
  assert.ok(response.ok, `${response.status}: ${payload.message ?? "requête refusée"}`);
  return payload;
}

const host = await json(await fetch(`${baseUrl}/api/rooms`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ nickname: "Test Host", mode: "cooperation", preset: "beginner" }),
}));

await json(await fetch(`${baseUrl}/api/rooms/${host.roomCode}/join`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ nickname: "Test Guest" }),
}));

const summary = await json(await fetch(`${baseUrl}/api/rooms/${host.roomCode}`));
assert.equal(summary.playerCount, 2);
assert.equal(summary.phase, "lobby");

const socketUrl = new URL(baseUrl);
socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
socketUrl.pathname = `/ws/${host.roomCode}`;

const snapshot = await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error("Délai WebSocket dépassé")), 5000);
  const socket = new WebSocket(socketUrl, ["room25", `token.${host.resumeToken}`]);
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.kind !== "snapshot") return;
    clearTimeout(timeout);
    socket.close(1000, "smoke-test-complete");
    resolve(message.state);
  });
  socket.addEventListener("error", () => {
    clearTimeout(timeout);
    reject(new Error("Connexion WebSocket impossible"));
  });
});

assert.equal(snapshot.roomCode, host.roomCode);
assert.equal(snapshot.players.length, 2);
console.log(`Room server OK: HTTP + Durable Object + WebSocket (${host.roomCode})`);
