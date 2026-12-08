const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const snapshot = (value) => ({
  revision: 0,
  id: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  isMuted: false,
  repeatMode: "off",
  ...value,
});
const flush = () => new Promise(setImmediate);
function setup({ ios = true, tauri = true, listenerReady } = {}) {
  const requests = [];
  let receive;
  let unlistens = 0;
  const document = new EventTarget();
  document.hidden = false;
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        "src/entities/track/model/playback/nativeAudio.ts",
        "utf8",
      ),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS },
      },
    ).outputText,
    {
      exports,
      document,
      console,
      navigator: {
        userAgent: ios ? "iPhone" : "Chrome",
        platform: "",
        maxTouchPoints: 0,
      },
      require: (name) =>
        name.endsWith("/core")
          ? {
              isTauri: () => tauri,
              invoke: (command, args) =>
                new Promise((resolve, reject) =>
                  requests.push({
                    command,
                    args,
                    resolve: (value) => resolve(snapshot(value)),
                    reject,
                  }),
                ),
            }
          : {
              listen: async (name, callback) => {
                receive = callback;
                if (listenerReady) await listenerReady;
                return () => unlistens++;
              },
            },
    },
  );
  const bridge = exports.createNativeAudioBridge();
  const states = [];
  bridge?.subscribe((state) => states.push(state));
  return {
    bridge,
    unlistens: () => unlistens,
    requests,
    states,
    document,
    emit: (state) => receive({ payload: snapshot(state) }),
    emitRaw: (state) => receive({ payload: state }),
  };
}

test("late command responses cannot replace a newer native playing state", async () => {
  const { bridge, requests, emit, states } = setup();
  const command = bridge.command("next");
  await flush();
  emit({ revision: 12, id: "c", isPlaying: true });
  requests[0].resolve({ revision: 11, id: "b", isPlaying: false });
  await command;
  assert.equal(states.length, 1);
  assert.equal(states[0].id, "c");
  assert.equal(states[0].isPlaying, true);
});

test("native commands stay ordered and a failed skip does not block later controls", async () => {
  const { bridge, requests } = setup();
  const next = bridge.command("next");
  const pause = bridge.command("pause");
  await flush();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].args.action, "next");
  requests[0].reject(new Error("Missing file"));
  await assert.rejects(next, /Missing file/);
  await flush();
  assert.equal(requests[1].args.action, "pause");
  requests[1].resolve({ revision: 3, isPlaying: false });
  await pause;
});

test("foreground refresh recovers playback changes made while the WebView was suspended", async () => {
  const { requests, document, states } = setup();
  document.dispatchEvent(new Event("visibilitychange"));
  await flush();
  assert.equal(requests[0].args.action, "state");
  requests[0].resolve({ revision: 100, id: "remote-track", isPlaying: true });
  await flush();
  assert.equal(states[0].id, "remote-track");
});

test("desktop and an iPhone browser keep the HTML audio backend", () => {
  assert.equal(setup({ ios: false }).bridge, undefined);
  assert.equal(setup({ tauri: false }).bridge, undefined);
});

test("native subscribers detach independently and disposal ignores late snapshots", async () => {
  const app = setup();
  const extra = [];
  const unsubscribe = app.bridge.subscribe((state) => extra.push(state.id));
  app.emit({ revision: 1, id: "a" });
  unsubscribe();
  app.emit({ revision: 2, id: "b" });
  assert.deepEqual(extra, ["a"]);
  assert.equal(app.states.length, 2);
  const disposal = app.bridge.dispose();
  assert.equal(app.bridge.dispose(), disposal);
  await disposal;
  assert.equal(app.unlistens(), 1);
  app.emit({ revision: 3, id: "late" });
  app.document.dispatchEvent(new Event("visibilitychange"));
  await flush();
  assert.equal(app.states.length, 2);
  assert.equal(app.requests.length, 0);
  await assert.rejects(app.bridge.command("play"), /disposed/);
});

test("disposing a bridge during registration removes the late listener and cancels queued commands", async () => {
  let register;
  const ready = new Promise((resolve) => {
    register = resolve;
  });
  const app = setup({ listenerReady: ready });
  const request = app.bridge.command("play");
  const rejected = assert.rejects(request, /disposed/);
  const disposal = app.bridge.dispose();
  register();
  await disposal;
  await rejected;
  assert.equal(app.unlistens(), 1);
  assert.equal(app.requests.length, 0);
});

test("disposing an active request cannot publish its response or start a queued command", async () => {
  const app = setup();
  const first = app.bridge.command("next");
  const queued = app.bridge.command("play");
  const rejected = assert.rejects(queued, /disposed/);
  await flush();
  await app.bridge.dispose();
  app.requests[0].resolve({ revision: 20, id: "late" });
  await first;
  await rejected;
  assert.equal(app.states.length, 0);
  assert.equal(app.requests.length, 1);
});

test("failed foreground recovery reaches error observers without changing native state", async () => {
  const app = setup();
  const errors = [];
  const unsubscribe = app.bridge.subscribeErrors((cause) =>
    errors.push(cause.message),
  );
  app.document.dispatchEvent(new Event("visibilitychange"));
  await flush();
  app.requests[0].reject(new Error("state unavailable"));
  await flush();
  assert.deepEqual(errors, ["state unavailable"]);
  assert.equal(app.states.length, 0);
  unsubscribe();
  await app.bridge.dispose();
});

test("malformed native events cannot poison revision ordering or authoritative state", async () => {
  const app = setup();
  const errors = [];
  app.bridge.subscribeErrors((cause) => errors.push(cause.message));
  for (const bad of [
    null,
    {},
    snapshot({ revision: NaN }),
    snapshot({ revision: Infinity }),
    snapshot({ revision: 2 ** 53 }),
    snapshot({ volume: 2 }),
    snapshot({ duration: -1 }),
    snapshot({ isPlaying: "yes" }),
  ])
    app.emitRaw(bad);
  assert.equal(app.states.length, 0);
  assert.equal(errors.length, 8);
  app.emit({ revision: 1, id: "valid" });
  assert.equal(app.states[0].id, "valid");
  await app.bridge.dispose();
});
