const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./helpers/load-typescript.cjs");
const { createHookHarness } = require("./helpers/hook-harness.cjs");
const flush = () => new Promise(setImmediate);
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}
const emptySession = {
  sessionId: "",
  sequence: 0,
  stage: "idle",
  role: "client",
  peerName: null,
  qr: null,
  qrSvg: null,
  expiresAt: null,
  plan: null,
  completed: 0,
  total: 0,
  message: null,
  locked: false,
};
const state = (sequence, stage = "review") => ({
  ...emptySession,
  sequence,
  stage,
});
function setup({ listenerReady } = {}) {
  const hooks = createHookHarness();
  const requests = [];
  let receive,
    removed = 0,
    pauses = 0;
  const document = new EventTarget();
  document.hidden = false;
  const { SyncProvider } = createLoader(
    {
      react: hooks.react,
      "react/jsx-runtime": { jsx: (type, props) => ({ type, props }) },
      "../context": { SyncContext: { Provider: "provider" } },
      "../types": { emptySession },
      "@tauri-apps/api/core": { isTauri: () => true },
      "@tauri-apps/api/event": {
        listen: async (name, callback) => {
          assert.equal(name, "sync-state");
          receive = callback;
          if (listenerReady) await listenerReady;
          return () => removed++;
        },
      },
      "../../api/sync": {
        syncApi: {
          state: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
          },
          pause: async () => {
            pauses++;
          },
        },
      },
    },
    { document },
  )("src/entities/sync-session/model/SyncProvider/SyncProvider.tsx");
  const render = () =>
    hooks.render(() => SyncProvider({ children: null })).props.value;
  render();
  hooks.flushEffects();
  return {
    render,
    hooks,
    requests,
    document,
    emit: (payload) => receive({ payload }),
    removed: () => removed,
    pauses: () => pauses,
  };
}

test("a delayed state response cannot replace a newer native session event", async () => {
  const app = setup();
  app.emit(state(12, "transferring"));
  app.requests[0].resolve(state(10));
  await flush();
  assert.equal(app.render().session.stage, "transferring");
  assert.equal(app.render().session.sequence, 12);
});

test("foreground refresh recovers missed native completion; hiding only requests pause", async () => {
  const app = setup();
  app.requests[0].resolve(state(1));
  await flush();
  app.document.hidden = true;
  app.document.dispatchEvent(new Event("visibilitychange"));
  await flush();
  assert.equal(app.pauses(), 1);
  assert.equal(app.requests.length, 1);
  app.document.hidden = false;
  app.document.dispatchEvent(new Event("visibilitychange"));
  app.requests[1].resolve(state(5, "completed"));
  await flush();
  assert.equal(app.render().session.stage, "completed");
  app.emit(state(4, "transferring"));
  assert.equal(app.render().session.stage, "completed");
});

test("single-flight actions retain their committed result when only the follow-up read fails", async () => {
  const app = setup();
  app.requests[0].resolve(state(1));
  await flush();
  const pending = deferred();
  let actions = 0;
  const first = app.render().run(() => {
    actions++;
    return pending.promise;
  });
  assert.equal(
    await app.render().run(async () => {
      actions++;
    }),
    undefined,
  );
  assert.equal(actions, 1);
  assert.equal(app.render().pending, true);
  pending.resolve("committed");
  await flush();
  app.requests[1].reject(new Error("state unavailable"));
  assert.equal(await first, "committed");
  assert.equal(app.render().pending, false);
  assert.match(app.render().error, /state unavailable/);
  assert.equal(actions, 1);
});

test("late registration, events and action completions cannot update an unmounted provider", async () => {
  const ready = deferred();
  const app = setup({ listenerReady: ready.promise });
  const pending = deferred();
  const action = app.render().run(() => pending.promise);
  app.hooks.unmount();
  ready.resolve();
  pending.resolve("done");
  app.requests[0].resolve(state(9, "completed"));
  assert.equal(await action, "done");
  await flush();
  app.emit(state(10));
  assert.equal(app.render().session.sequence, 0);
  assert.equal(app.removed(), 1);
  assert.equal(app.requests.length, 1);
  app.document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(app.requests.length, 1);
});

test("a failed action releases single-flight ownership so the next explicit action can retry", async () => {
  const app = setup();
  app.requests[0].resolve(state(1));
  await flush();
  assert.equal(
    await app.render().run(async () => {
      throw new Error("transport failed");
    }),
    undefined,
  );
  assert.match(app.render().error, /transport failed/);
  assert.equal(app.render().pending, false);
  const retry = app.render().run(async () => "retried");
  await flush();
  app.requests[1].resolve(state(2));
  assert.equal(await retry, "retried");
  assert.equal(app.render().error, null);
  assert.equal(app.render().pending, false);
});
