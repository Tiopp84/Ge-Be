const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createApp } = require("../dist/app");

test("GET /health returns the Ge-Be service status", async (t) => {
  const server = createApp().listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const response = await fetch(
    `http://127.0.0.1:${server.address().port}/health`,
    { signal: AbortSignal.timeout(5000) },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "language-be");
});
