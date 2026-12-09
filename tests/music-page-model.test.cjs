const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./helpers/load-typescript.cjs");
const { createHookHarness } = require("./helpers/hook-harness.cjs");
const plain = (value) => JSON.parse(JSON.stringify(value));

function setup({
  native = false,
  device = { userAgent: "Chrome", platform: "MacIntel", maxTouchPoints: 0 },
} = {}) {
  const hooks = createHookHarness();
  const listeners = new Set();
  const calls = [];
  let dialog = false;
  let current = null;
  let playing = false;
  let start = async () => {};
  let url = async (track) => `/music/${track.id}`;
  let deleted = async () => new Set(["a"]);
  let collectionSave = async () => true;
  const tracks = ["a", "b"].map((id) => ({
    id,
    title: id,
    artist: null,
    album: null,
    duration: 0,
    fileName: `${id}.mp3`,
    coverFileName: null,
    hash: null,
    genre: null,
  }));
  const library = {
    tracks,
    updateTrack: (track) => calls.push(["update", track.id]),
    removeTracks: (ids) => {
      calls.push(["delete", ids]);
      return deleted();
    },
  };
  const collections = {
    favorites: [],
    playlists: [{ id: "p", name: "Вечер", trackIds: ["b", "a"] }],
    removeTracks: (ids) => {
      calls.push(["collections", [...ids]]);
      return collectionSave();
    },
  };
  const audioEngine = {
    usesNativeAudio: native,
    getCurrentTrack: () => current,
    getState: () => ({ isPlaying: playing }),
    pause: () => {
      calls.push(["pause"]);
      playing = false;
    },
    play: () => {
      calls.push(["resume"]);
      return start();
    },
    setQueue: (queue, id) => calls.push(["queue", plain(queue), id]),
    playTrack: async (id) => {
      calls.push(["play", id]);
      await start();
    },
  };
  const actual = createLoader();
  const load = createLoader(
    {
      react: hooks.react,
      "@/entities/track": {
        ...actual("src/entities/track/lib/filterTracks.ts"),
        audioEngine,
        getTrackUrl: (track) => url(track),
        useMusicLibrary: () => library,
        useAudioState: () => ({ isPlaying: playing }),
      },
      "@/entities/sync-session": {
        useSyncSession: () => ({ session: { locked: false } }),
      },
      "@/features/select-tracks": {
        useTrackSelection: (...args) => selection.useTrackSelection(...args),
      },
      "./useCollections": { useCollections: () => collections },
    },
    {
      window: {
        addEventListener: (name, listener) => {
          assert.equal(name, "keydown");
          listeners.add(listener);
        },
        removeEventListener: (name, listener) => listeners.delete(listener),
      },
      document: { querySelector: () => dialog },
      navigator: device,
    },
  );
  const selection = load(
    "src/features/select-tracks/model/useTrackSelection.ts",
  );
  const { useMusicPageModel } = load(
    "src/pages/music/model/useMusicPageModel.ts",
  );
  return {
    render: () => hooks.render(useMusicPageModel),
    hooks,
    calls,
    tracks,
    setCurrent: (track, isPlaying) => {
      current = track;
      playing = isPlaying;
    },
    setStart: (fn) => {
      start = fn;
    },
    setUrl: (fn) => {
      url = fn;
    },
    setDelete: (fn) => {
      deleted = fn;
    },
    setCollectionSave: (fn) => {
      collectionSave = fn;
    },
    setDialog: (value) => {
      dialog = value;
    },
    key(options = {}) {
      let prevented = false;
      const event = {
        code: "Space",
        key: " ",
        target: { closest: () => false },
        preventDefault: () => {
          prevented = true;
        },
        ...options,
      };
      for (const listener of listeners) listener(event);
      return prevented;
    },
    listeners,
  };
}

test("navigation clears search and selection, category keeps search open, scroll restores per view", () => {
  const app = setup();
  let model = app.render();
  const content = { scrollTop: 0 };
  model.content.current = content;
  app.hooks.flushEffects();
  model.rememberScroll(125);
  model.setQuery("a");
  model.setSearchOpen(true);
  model.selection.toggleMode();
  model = app.render();
  app.hooks.flushEffects();
  model.selection.toggle("a", false);
  model.openCategory("playlists", "p");
  model = app.render();
  app.hooks.flushEffects();
  assert.equal(model.query, "");
  assert.equal(model.searchOpen, true);
  assert.equal(model.selectionMode, false);
  assert.equal(model.selected.size, 0);
  assert.deepEqual(
    Array.from(model.tracks, (t) => t.id),
    ["b", "a"],
  );
  assert.equal(content.scrollTop, 0);
  model.rememberScroll(70);
  model.navigate("library");
  model = app.render();
  app.hooks.flushEffects();
  assert.equal(model.searchOpen, false);
  assert.equal(content.scrollTop, 125);
  model.openCategory("playlists", "p");
  app.render();
  app.hooks.flushEffects();
  assert.equal(content.scrollTop, 70);
  assert.equal(app.listeners.size, 1);
  app.hooks.unmount();
  assert.equal(app.listeners.size, 0);
});

test("keyboard shortcuts respect dialogs, editing controls, modifiers and repeats", async () => {
  const app = setup();
  const model = app.render();
  let focuses = 0;
  model.searchInput.current = { focus: () => focuses++ };
  app.hooks.flushEffects();
  app.setCurrent(app.tracks[0], true);
  assert.equal(app.key({ ctrlKey: true, key: "k", code: "KeyK" }), true);
  assert.equal(app.render().searchOpen, true);
  assert.equal(focuses, 1);
  app.setDialog(true);
  assert.equal(app.key(), false);
  app.setDialog(false);
  for (const options of [
    { repeat: true },
    { ctrlKey: true },
    { altKey: true },
    { defaultPrevented: true },
    { target: { closest: () => true } },
  ])
    assert.equal(app.key(options), false);
  assert.equal(app.key(), true);
  assert.deepEqual(app.calls, [["pause"]]);
  app.setStart(async () => {
    throw new Error("missing");
  });
  app.key();
  await Promise.resolve();
  await Promise.resolve();
  assert.match(app.render().error, /Не удалось воспроизвести/);
});

test("playback queues visible playlist order, suppresses overlapping requests and recovers after failure", async () => {
  const app = setup();
  app.render().openCategory("playlists", "p");
  const model = app.render();
  let finish;
  app.setStart(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const first = model.play(app.tracks[1]);
  await model.play(app.tracks[0]);
  // Resolve the URL batch before the fake player starts.
  for (let i = 0; i < 8 && !finish; i++) await Promise.resolve();
  assert.ok(finish);
  assert.deepEqual(
    app.calls.map((c) => c[0]),
    ["queue", "play"],
  );
  assert.deepEqual(
    app.calls[0][1].map((t) => t.id),
    ["b", "a"],
  );
  finish();
  await first;
  app.setUrl(async () => {
    throw new Error("missing file");
  });
  await model.play(app.tracks[0]);
  assert.match(app.render().error, /Не удалось воспроизвести/);
  app.setUrl(async (t) => `/music/${t.id}`);
  app.setStart(async () => {});
  await app.render().play(app.tracks[0]);
  assert.equal(app.render().error, null);
});

test("native playback keeps blank sources and current-track actions pause/resume", async () => {
  const app = setup({ native: true });
  app.setUrl(async () => {
    throw new Error("native must not resolve web URLs");
  });
  await app.render().play(app.tracks[0]);
  assert.deepEqual(
    app.calls[0][1].map((t) => t.src),
    ["", ""],
  );
  app.setCurrent(app.tracks[0], true);
  await app.render().play(app.tracks[0]);
  app.setCurrent(app.tracks[0], false);
  await app.render().play(app.tracks[0]);
  assert.deepEqual(app.calls.slice(-2), [["pause"], ["resume"]]);
});

test("partial removal prunes only removed IDs; collection failure retains the existing close behavior", async () => {
  const app = setup();
  let model = app.render();
  model.selection.toggleMode();
  model = app.render();
  model.selection.toggleAll();
  model.setSheet({ type: "delete", ids: ["a", "b"] });
  model = app.render();
  app.setCollectionSave(async () => false);
  await model.remove(["a", "b"]);
  model = app.render();
  assert.deepEqual(app.calls, [
    ["delete", ["a", "b"]],
    ["collections", ["a"]],
  ]);
  assert.deepEqual(Array.from(model.selected), ["b"]);
  assert.equal(model.sheet, null);
  assert.equal(model.busy, false);
  model.setSheet({ type: "delete", ids: ["b"] });
  app.setDelete(async () => {
    throw new Error("backend failure");
  });
  await assert.rejects(app.render().remove(["b"]), /backend failure/);
  assert.equal(app.render().busy, false);
  assert.equal(app.render().sheet.type, "delete");
});

test("playlist form and player actions preserve names, bulk IDs and queue fallback", () => {
  const app = setup();
  app.render().playlistForm("p", undefined, ["b", "a"]);
  let model = app.render();
  assert.equal(model.playlistName, "Вечер");
  assert.deepEqual(plain(model.sheet), {
    type: "playlistForm",
    id: "p",
    trackIds: ["b", "a"],
  });
  const anchor = {};
  app.setCurrent({ id: "removed", title: "still queued" }, true);
  model.openPlayerActions("removed", anchor);
  model = app.render();
  assert.equal(model.sheet.track.title, "still queued");
  assert.equal(model.actionAnchor, anchor);
  model.setEditing(app.tracks[0]);
  app.render().acceptTrackUpdate(app.tracks[0]);
  assert.equal(app.render().editing, null);
  assert.deepEqual(app.calls, [["update", "a"]]);
});

test("desktop downloads navigation restores its scroll and Ctrl K returns to library search", () => {
  const app = setup();
  let model = app.render();
  const content = { scrollTop: 0 };
  model.content.current = content;
  app.hooks.flushEffects();
  assert.ok(model.pages.some((item) => item.id === "downloads"));
  model.rememberScroll(80);
  model.navigate("downloads");
  model = app.render();
  app.hooks.flushEffects();
  assert.equal(model.page, "downloads");
  assert.equal(content.scrollTop, 0);
  model.rememberScroll(140);
  model.navigate("library");
  model = app.render();
  app.hooks.flushEffects();
  assert.equal(content.scrollTop, 80);
  model.navigate("downloads");
  app.render();
  app.hooks.flushEffects();
  assert.equal(content.scrollTop, 140);
  app.key({ key: "k", ctrlKey: true });
  model = app.render();
  assert.equal(model.page, "library");
  assert.equal(model.searchOpen, true);
  app.hooks.unmount();
});

for (const device of [
  { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5 },
  { userAgent: "iPad", platform: "iPad", maxTouchPoints: 5 },
  {
    userAgent: "Mozilla/5.0 Macintosh",
    platform: "MacIntel",
    maxTouchPoints: 5,
  },
])
  test(`iOS hides downloads and rejects direct navigation (${device.platform}, ${device.userAgent})`, () => {
    const app = setup({ device });
    let model = app.render();
    assert.deepEqual(
      Array.from(model.pages, (item) => item.id),
      ["library"],
    );
    model.navigate("downloads");
    model = app.render();
    assert.equal(model.page, "library");
  });
