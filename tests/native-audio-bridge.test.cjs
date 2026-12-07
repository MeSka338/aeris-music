const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const flush = () => new Promise(setImmediate);
function setup({ ios = true, tauri = true } = {}) {
  const requests = [];
  let receive;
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
                  requests.push({ command, args, resolve, reject }),
                ),
            }
          : {
              listen: async (name, callback) => {
                receive = callback;
                return () => {};
              },
            },
    },
  );
  const bridge = exports.createNativeAudioBridge();
  const states = [];
  bridge?.subscribe((state) => states.push(state));
  return {
    bridge,
    requests,
    states,
    document,
    emit: (state) => receive({ payload: state }),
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
