const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

// Run the actual collection hook against persistent storage, including failed writes.
function setup(storage = new Map()) {
  const slots = [];
  let cursor = 0;
  let counter = 0;
  let writesBlocked = false;
  const exports = {};
  const source = ts.transpileModule(
    fs.readFileSync("src/widgets/music-app/useCollections.ts", "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    },
  ).outputText;
  vm.runInNewContext(source, {
    exports,
    crypto: { randomUUID: () => `playlist-${++counter}` },
    localStorage: {
      getItem: (key) => storage.get(key) || null,
      setItem: (key, value) => {
        if (writesBlocked) throw new Error("Storage full");
        storage.set(key, value);
      },
    },
    require: (name) => {
      if (name === "@tauri-apps/api/core") return { isTauri: () => false };
      if (name === "@tauri-apps/api/event")
        return { listen: async () => () => {} };
      assert.equal(name, "react");
      return {
        useEffect: () => {},
        useState: (initial) => {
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
        useRef: (initial) => {
          const slot = cursor++;
          if (!(slot in slots)) slots[slot] = { current: initial };
          return slots[slot];
        },
      };
    },
  });
  return {
    render: () => {
      cursor = 0;
      return exports.useCollections();
    },
    storage,
    blockWrites: (value) => {
      writesBlocked = value;
    },
  };
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test("existing mobile collections remain available after reopening the shared desktop app", async () => {
  const app = setup(
    new Map([
      [
        "aero.mobile.collections.v1",
        JSON.stringify({
          favorites: ["track-a"],
          playlists: [{ id: "old", name: "Вечер", trackIds: ["track-a"] }],
        }),
      ],
    ]),
  );
  assert.deepEqual(plain(app.render().favorites), ["track-a"]);
  await app.render().renamePlaylist("old", "Прогулка");
  const reopened = setup(app.storage).render();
  assert.deepEqual(plain(reopened.favorites), ["track-a"]);
  assert.equal(reopened.playlists[0].name, "Прогулка");
  assert.deepEqual(plain(reopened.playlists[0].trackIds), ["track-a"]);
});

test("bulk additions preserve existing tracks, remove duplicates and do not overwrite intervening favorites", async () => {
  const app = setup();
  const firstRender = app.render();
  await firstRender.createPlaylist("Вечер", ["a", "b", "a"]);
  await firstRender.toggleFavorite("c");
  const playlist = app.render().playlists[0];
  await app.render().addToPlaylist(playlist.id, ["b", "c", "c"]);
  assert.deepEqual(plain(app.render().playlists[0].trackIds), ["a", "b", "c"]);
  assert.deepEqual(plain(app.render().favorites), ["c"]);
  await app.render().removeTracks(new Set(["b", "c"]));
  assert.deepEqual(plain(app.render().playlists[0].trackIds), ["a"]);
  assert.deepEqual(plain(app.render().favorites), []);
});

test("failed storage writes retain the last saved state and a later retry succeeds", async () => {
  const app = setup();
  await app.render().createPlaylist("Saved", "a");
  app.blockWrites(true);
  assert.equal(
    await app.render().renamePlaylist("playlist-1", "Unsaved"),
    false,
  );
  assert.equal(app.render().playlists[0].name, "Saved");
  assert.ok(app.render().error);
  assert.equal(setup(app.storage).render().playlists[0].name, "Saved");
  app.blockWrites(false);
  assert.equal(
    await app.render().renamePlaylist("playlist-1", "Retried"),
    true,
  );
  assert.equal(app.render().playlists[0].name, "Retried");
  assert.equal(app.render().error, null);
});

test("malformed collection data cannot prevent the app from opening", async () => {
  for (const value of [
    "{broken",
    "null",
    JSON.stringify({ favorites: "bad", playlists: [] }),
  ]) {
    const app = setup(new Map([["aero.mobile.collections.v1", value]]));
    assert.deepEqual(plain(app.render().favorites), []);
    assert.deepEqual(plain(app.render().playlists), []);
  }
});
