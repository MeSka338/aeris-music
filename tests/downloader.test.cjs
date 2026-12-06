const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const ts = require("typescript");

// Exercise the real component handlers with controlled hooks and Tauri IPC.
function harness(file, exportName, mocks = {}) {
  const slots = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const slot = cursor++;
      if (!(slot in slots))
        slots[slot] = typeof initial === "function" ? initial() : initial;
      return [
        slots[slot],
        (value) => {
          slots[slot] =
            typeof value === "function" ? value(slots[slot]) : value;
        },
      ];
    },
    useRef(initial) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = { current: initial };
      return slots[slot];
    },
    useEffect() {},
    useCallback: (callback) => callback,
  };
  const cache = new Map();
  function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    vm.runInNewContext(
      ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
        },
      }).outputText,
      {
        exports,
        crypto: { randomUUID: () => "test-session" },
        require(name) {
          if (name === "react") return react;
          if (name === "react/jsx-runtime") return require(name);
          if (name in mocks) return mocks[name];
          if (name.startsWith(".")) {
            const base = path.resolve(path.dirname(file), name);
            const target = [
              base + ".ts",
              base + ".tsx",
              base + "/index.ts",
            ].find(fs.existsSync);
            if (target) return load(target);
          }
          if (name.endsWith(".scss")) return { default: {} };
          return new Proxy({}, { get: (_, property) => String(property) });
        },
      },
    );
    return exports;
  }
  const exports = load(file);
  return (...args) => {
    cursor = 0;
    return exports[exportName](...args);
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
function item(id, status = "ready") {
  return {
    id,
    title: `Song ${id}`,
    status,
    percent: status === "ready" ? 100 : 0,
    error: status === "failed" ? "Private video" : null,
    coverPath: null,
    track:
      status === "ready"
        ? {
            id,
            title: `Song ${id}`,
            artist: "Artist",
            album: null,
            genre: null,
          }
        : null,
  };
}
function setup({
  save,
  listenerError,
  destination = "library",
  onLibraryChange,
} = {}) {
  const result = deferred();
  const calls = { downloads: [], saves: [], discards: [], unlisten: 0 };
  let notify;
  const render = harness(
    "src/widgets/music-downloader/model/useDownloadSession.ts",
    "useDownloadSession",
    {
      "@/entities/track/api/downloader": {
        listenYoutubeDownloadProgress: async (callback) => {
          if (listenerError) throw new Error(listenerError);
          notify = callback;
          return () => {
            calls.unlisten++;
          };
        },
        downloadYoutube: (...args) => {
          calls.downloads.push(args);
          return result.promise;
        },
        saveYoutubeTrack: async (...args) => {
          calls.saves.push(args);
          return save?.(...args);
        },
        discardYoutubeDownload: async (...args) => {
          calls.discards.push(args);
        },
      },
    },
  );
  const settings = {
    url: "https://youtube.com/playlist?list=test",
    destination,
    folderPath: "",
    cookiesBrowser: "",
  };
  const renderSession = () => render(settings, onLibraryChange);
  const start = () => {
    void renderSession().handleDownload();
  };
  return {
    render: renderSession,
    start,
    calls,
    result,
    notify: (event) => notify(event),
  };
}

test("playlist progress keeps every entry and does not import before confirmation", async () => {
  const app = setup();
  app.start();
  app.start();
  await flush();
  assert.equal(app.calls.downloads.length, 1);
  const entries = [
    item("0", "queued"),
    item("1", "queued"),
    item("2", "queued"),
  ];
  app.notify({ sessionId: "other-session", items: entries, item: null });
  assert.equal(app.render().items.length, 0);
  app.notify({ sessionId: "test-session", items: entries, item: null });
  app.notify({
    sessionId: "test-session",
    items: null,
    item: { ...entries[0], status: "downloading", percent: 42 },
  });
  assert.equal(app.render().items[0].percent, 42);
  app.result.resolve({ items: [item("0"), item("1", "failed"), item("2")] });
  await flush();
  const modal = app.render();
  assert.equal(modal.items.length, 3);
  assert.equal(modal.items[1].error, "Private video");
  assert.equal(modal.isDownloading, false);
  assert.equal(app.calls.saves.length, 0);
  assert.equal(app.calls.unlisten, 1);
});

test("deleting a draft removes its files and excludes it from later saves", async () => {
  const app = setup();
  app.start();
  await flush();
  app.result.resolve({ items: [item("0"), item("1"), item("2", "failed")] });
  await flush();
  await app.render().handleRemove("0");
  assert.deepEqual(app.calls.discards[0], ["test-session", "0"]);
  assert.equal(app.render().items[0].status, "removed");
  app.render().updateItem({
    ...item("1"),
    track: { ...item("1").track, title: "Edited title", album: "New album" },
    customCoverPath: "/chosen/cover.png",
  });
  app.render().handleSave();
  await flush();
  assert.equal(app.calls.saves.length, 1);
  assert.equal(app.calls.saves[0][1], "1");
  assert.equal(app.calls.saves[0][2].title, "Edited title");
  assert.equal(app.calls.saves[0][2].album, "New album");
  assert.equal(app.calls.saves[0][3], "/chosen/cover.png");
  assert.equal(app.render().items[1].status, "saved");
});

test("a save error does not stop other tracks and retry excludes successful tracks", async () => {
  let fail = true;
  const app = setup({
    save: (_, id) => {
      if (id === "0" && fail) throw new Error("Disk full");
    },
  });
  app.start();
  await flush();
  app.result.resolve({ items: [item("0"), item("1"), item("2")] });
  await flush();
  app.render().handleSave();
  app.render().handleSave();
  await flush();
  assert.equal(app.calls.saves.length, 3);
  assert.deepEqual(
    app.calls.saves.map((args) => args[1]),
    ["2", "1", "0"],
  );
  assert.match(app.render().items[0].error, /Disk full/);
  assert.equal(app.render().items[1].status, "saved");
  assert.equal(app.render().items[2].status, "saved");
  fail = false;
  app.render().handleSave();
  await flush();
  assert.equal(app.calls.saves.length, 4);
  assert.equal(app.calls.saves[3][1], "0");
});

test("closing during download only minimizes; closing afterward deletes unsaved drafts", async () => {
  const app = setup();
  app.start();
  await flush();
  app.render().handleCloseQueue();
  await flush();
  assert.equal(app.calls.discards.length, 0);
  assert.equal(app.render().isQueueOpen, false);
  app.render().openQueue();
  app.result.resolve({ items: [item("0")] });
  await flush();
  app.render().handleCloseQueue();
  await flush();
  assert.deepEqual(app.calls.discards, [["test-session"]]);
  assert.equal(app.calls.saves.length, 0);
  assert.equal(app.render().sessionId, null);
});

test("listener failure leaves a closable modal and resets downloading state", async () => {
  const app = setup({ listenerError: "Cannot subscribe" });
  app.start();
  await flush();
  assert.equal(app.calls.downloads.length, 0);
  assert.equal(app.render().isDownloading, false);
  app.render().handleCloseQueue();
  await flush();
  assert.equal(app.render().sessionId, null);
});

test("editor draft save bypasses all library mutations", async () => {
  const mutations = [];
  let saved;
  let updated;
  const values = {
    title: "  Edited  ",
    artist: " Artist ",
    album: " Album ",
    genre: "",
  };
  const render = harness(
    "src/features/edit-track/model/useEditTrackForm.ts",
    "useEditTrackForm",
    {
      "react-hook-form": {
        useForm: () => ({
          register: () => ({}),
          reset() {},
          formState: { errors: {} },
          handleSubmit: (callback) => () => callback(values),
        }),
      },
      "@/entities/track/api/library": {
        updateTrackMetadata: () => mutations.push("metadata"),
        updateTrackCover: () => mutations.push("cover"),
      },
    },
  );
  const onSave = async (metadata) => {
    saved = metadata;
    return { ...item("0").track, ...metadata };
  };
  const form = render(item("0").track, null, onSave, (track) => {
    updated = track;
  });
  await form.submitForm();
  assert.equal(saved.title, "Edited");
  assert.equal(saved.genre, null);
  assert.equal(updated.album, "Album");
  assert.deepEqual(mutations, []);
});

test("range selection preserves visible order, previous selections and mode reset", () => {
  const render = harness(
    "src/widgets/music-library/model/useTrackSelection.ts",
    "useTrackSelection",
  );
  const ids = ["1", "3", "5", "7", "9"];
  render(ids).toggle("9", false);
  render(ids).toggle("1", false);
  render(ids).toggle("7", true);
  assert.deepEqual([...render(ids).selectedIds].sort(), [
    "1",
    "3",
    "5",
    "7",
    "9",
  ]);
  render(ids).toggleMode();
  render(ids).toggle("7", true);
  assert.deepEqual([...render(ids).selectedIds], ["7"]);
  render(ids).toggle("3", true);
  assert.deepEqual([...render(ids).selectedIds].sort(), ["3", "5", "7"]);
  render(ids).removeIds(new Set(["3", "7"]));
  assert.deepEqual([...render(ids).selectedIds], ["5"]);
});

test("partial deletion keeps failed tracks and removes only successful IDs from playback", async () => {
  const removedFromQueue = [];
  const render = harness(
    "src/widgets/music-library/model/useMusicLibrary.ts",
    "useMusicLibrary",
    {
      "@/entities/track/api/library": {
        deleteTrack: async (id) => {
          if (id === "2") throw new Error("Cannot delete");
        },
      },
      "@/shared/lib/audio/audioEngineInstance": {
        audioEngine: { removeFromQueue: (id) => removedFromQueue.push(id) },
      },
    },
  );
  render().addTracks([item("1").track, item("2").track, item("3").track]);
  const deleted = await render().removeTracks(["1", "2", "3"]);
  assert.deepEqual([...deleted], ["1", "3"]);
  assert.deepEqual(removedFromQueue, ["1", "3"]);
  assert.deepEqual(
    Array.from(render().tracks, (track) => track.id),
    ["2"],
  );
  assert.match(render().error, /Cannot delete/);
});

test("import statuses keep duplicates and errors independent from successful files", async () => {
  const imported = [];
  const render = harness(
    "src/features/music-import/model/useMusicImport.ts",
    "useMusicImport",
    {
      "@/entities/track/api/library": {
        importTrack: async (path) => {
          if (path === "duplicate") throw new Error("Track already exists");
          if (path === "bad") throw new Error("Unsupported audio format");
          return item(path).track;
        },
      },
    },
  );
  const onImported = (tracks) => imported.push(...tracks);
  await render(onImported).startImport(["1", "duplicate", "bad", "2"]);
  const state = render(onImported);
  assert.deepEqual(
    Array.from(state.files, (file) => file.status),
    ["added", "duplicate", "error", "added"],
  );
  assert.equal(state.completedCount, 4);
  assert.equal(state.addedCount, 2);
  assert.equal(state.issueFiles.length, 2);
  assert.equal(state.phase, "completed");
  assert.deepEqual(
    imported.map((track) => track.id),
    ["1", "2"],
  );
});

test("saving a download batch refreshes the library once, while folder-only saves do not", async () => {
  for (const destination of ["library", "both", "folder"]) {
    let refreshes = 0;
    const app = setup({
      destination,
      onLibraryChange: () => {
        refreshes++;
      },
    });
    app.start();
    await flush();
    app.result.resolve({ items: [item("a"), item("b")] });
    await flush();
    await app.render().handleSave();
    assert.equal(app.calls.saves.length, 2);
    assert.equal(refreshes, destination === "folder" ? 0 : 1);
  }
});
