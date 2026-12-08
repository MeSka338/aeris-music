const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./helpers/load-typescript.cjs");
const { createHookHarness } = require("./helpers/hook-harness.cjs");
const flush = () => new Promise(setImmediate);
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
};
const song = (id, title = id) => ({
  id,
  title,
  fileName: `${id}.mp3`,
  src: `${id}.mp3`,
  artist: null,
  album: null,
  genre: null,
  duration: 100,
  hash: null,
  coverFileName: null,
});

function setup({ native = false, listenerReady } = {}) {
  const hooks = createHookHarness();
  const requests = [],
    batches = [],
    urls = [];
  let queue = [song("a")];
  let source = async (track) => `/music/${track.fileName}`;
  let unlistens = 0;
  let notify;
  const window = new EventTarget();
  const { useMusicLibrary } = createLoader(
    {
      react: hooks.react,
      "@tauri-apps/api/core": { isTauri: () => true },
      "@tauri-apps/api/event": {
        listen: async (name, callback) => {
          assert.equal(name, "library-changed");
          notify = callback;
          if (listenerReady) await listenerReady;
          return () => unlistens++;
        },
      },
      "../api/library": {
        getTracks: () => {
          const request = deferred();
          requests.push(request);
          return request.promise;
        },
        getTrackUrl: (track) => {
          urls.push(track.fileName);
          return source(track);
        },
        deleteTrack: async () => {},
      },
      "./playback/audioEngineInstance": {
        audioEngine: {
          usesNativeAudio: native,
          getQueue: () => [...queue],
          reconcileLibrary: (tracks) => {
            batches.push(tracks);
            queue = tracks;
          },
          removeFromQueue: (id) => {
            queue = queue.filter((t) => t.id !== id);
          },
          updateTrackMetadata: () => {},
        },
      },
    },
    { window },
  )("src/entities/track/model/useMusicLibrary.ts");
  const render = () => hooks.render(useMusicLibrary);
  render();
  hooks.flushEffects();
  return {
    render,
    requests,
    batches,
    urls,
    hooks,
    refresh: () => window.dispatchEvent(new Event("aero-library-refresh")),
    nativeRefresh: () => notify(),
    setSource: (fn) => {
      source = fn;
    },
    setQueue: (next) => {
      queue = next;
    },
    unlistens: () => unlistens,
  };
}

test("newer refresh wins over initial load and late errors cannot overwrite it", async () => {
  const app = setup();
  app.nativeRefresh();
  app.requests[1].resolve([song("a", "new")]);
  await flush();
  assert.equal(app.render().tracks[0].title, "new");
  app.requests[0].reject(new Error("stale failure"));
  await flush();
  assert.equal(app.render().error, null);
  assert.equal(app.render().isLoading, false);
  assert.equal(app.batches.length, 1);
});

test("a slow URL batch is discarded as a whole after a newer library snapshot", async () => {
  const app = setup();
  const oldUrl = deferred();
  app.setSource((track) =>
    track.title === "old" ? oldUrl.promise : Promise.resolve("new.mp3"),
  );
  app.requests[0].resolve([song("a", "old")]);
  await flush();
  app.refresh();
  app.requests[1].resolve([song("a", "new")]);
  await flush();
  assert.equal(app.batches.length, 1);
  oldUrl.resolve("old.mp3");
  await flush();
  assert.equal(app.batches.length, 1);
  assert.equal(app.render().tracks[0].title, "new");
  assert.equal(app.batches[0][0].src, "new.mp3");
});

test("changing the user queue during URL preparation retries without deleting the new queue", async () => {
  const app = setup();
  const pending = deferred();
  app.setSource(() => pending.promise);
  app.requests[0].resolve([song("a"), song("b")]);
  await flush();
  app.setQueue([song("b")]);
  pending.resolve("prepared.mp3");
  await flush();
  assert.equal(app.batches.length, 0);
  assert.equal(app.requests.length, 2);
  app.requests[1].resolve([song("a"), song("b")]);
  await flush();
  assert.deepEqual(
    Array.from(app.batches[0], (track) => track.id),
    ["b"],
  );
});

test("unmount rejects pending data and detaches a late listener registration", async () => {
  const ready = deferred();
  const app = setup({ listenerReady: ready.promise });
  app.hooks.unmount();
  ready.resolve();
  app.requests[0].resolve([song("a")]);
  await flush();
  assert.equal(app.batches.length, 0);
  assert.equal(app.render().tracks.length, 0);
  assert.equal(app.unlistens(), 1);
  app.refresh();
  assert.equal(app.requests.length, 1);
});

test("import during initial loading refetches instead of losing previously stored tracks", async () => {
  const app = setup();
  app.render().addTracks([song("b")]);
  assert.equal(app.requests.length, 2);
  app.requests[1].resolve([song("b"), song("a")]);
  await flush();
  app.requests[0].resolve([song("a")]);
  await flush();
  assert.deepEqual(
    Array.from(app.render().tracks, (track) => track.id),
    ["b", "a"],
  );
});

test("reload shares reconciliation and native refresh never resolves HTML audio URLs", async () => {
  const app = setup({ native: true });
  app.requests[0].resolve([song("a")]);
  await flush();
  const reloaded = app.render().reload();
  app.requests[1].resolve([song("a", "updated")]);
  await reloaded;
  assert.equal(app.batches.length, 2);
  assert.equal(app.batches[1][0].src, "");
  assert.deepEqual(app.urls, []);
  assert.equal(app.render().tracks[0].title, "updated");
});

test("failed URL preparation cannot partially mutate the queue", async () => {
  const app = setup();
  app.setQueue([song("a"), song("b")]);
  app.setSource(async (track) => {
    if (track.id === "b") throw new Error("unavailable path");
    return "a.mp3";
  });
  app.requests[0].resolve([song("a"), song("b")]);
  await flush();
  assert.equal(app.batches.length, 0);
  assert.match(app.render().error, /unavailable path/);
});
