import assert from "node:assert/strict";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${pathname}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`http://localhost${pathname}`, { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the finished Complexe 25 landing page", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<title>Complexe 25<\/title>/i);
  assert.match(html, /Survivre/);
  assert.match(html, /Générer l(?:'|&#x27;)invitation/);
  assert.match(html, /Rejoindre une room/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("server-renders the French rules route", async () => {
  const response = await render("/regles");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Comprendre pour/);
  assert.match(html, /Quatre outils/);
  assert.match(html, /Suspicion/i);
});

test("starter preview source is absent from the build surface", async () => {
  await assert.rejects(import("node:fs/promises").then(({ access }) => access(new URL("app/_sites-preview/SkeletonPreview.tsx", templateRoot))));
});
