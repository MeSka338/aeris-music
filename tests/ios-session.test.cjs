const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { pathToFileURL } = require("node:url");

async function check(t, info, event) {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "aeris-ios-session-"),
  );
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, "session.json");
  const content = JSON.stringify(info);
  await fs.writeFile(file, content);
  let connection;
  let destroyed = false;
  const { hasLiveSession } = await import(
    pathToFileURL(path.resolve("scripts/ios-session.mjs"))
  );
  const live = await hasLiveSession(file, (options) => {
    connection = options;
    const socket = new EventEmitter();
    socket.setTimeout = () => {};
    socket.destroy = () => {
      destroyed = true;
    };
    queueMicrotask(() => socket.emit(event, new Error("offline")));
    return socket;
  });
  assert.equal(
    await fs.readFile(file, "utf8"),
    content,
    "checking must never change the session connection",
  );
  return { live, connection, destroyed };
}

test("a running local Tauri session blocks another launcher and retains its token", async (t) => {
  const result = await check(
    t,
    { addr: "127.0.0.1:12345", token: "test-token" },
    "connect",
  );
  assert.equal(result.live, true);
  assert.equal(result.connection.port, 12345);
  assert.equal(result.destroyed, true);
});
test("stale sessions do not prevent starting a fresh session", async (t) => {
  const result = await check(
    t,
    { addr: "127.0.0.1:12345", token: "test-token" },
    "error",
  );
  assert.equal(result.live, false);
  assert.equal(result.destroyed, true);
});
test("unresponsive sessions time out and close the probe socket", async (t) => {
  const result = await check(
    t,
    { addr: "[::1]:12345", token: "test-token" },
    "timeout",
  );
  assert.equal(result.live, false);
  assert.equal(result.connection.host, "::1");
  assert.equal(result.destroyed, true);
});
test("a connection file cannot trigger probes to remote hosts", async (t) => {
  const result = await check(t, { addr: "example.com:12345" }, "connect");
  assert.equal(result.live, false);
  assert.equal(result.connection, undefined);
});
