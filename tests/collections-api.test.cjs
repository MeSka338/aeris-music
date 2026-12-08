const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./helpers/load-typescript.cjs");
const { createHookHarness } = require("./helpers/hook-harness.cjs");
const plain = (value) => JSON.parse(JSON.stringify(value));

function nativeLibrary(initial = { favorites: [], playlists: [] }) {
  let stored = plain(initial);
  let blocked = false;
  let revision = 0;
  const calls = [];
  const mocks = {
    "@tauri-apps/api/core": {
      isTauri: () => true,
      async invoke(command, args) {
        calls.push([command, plain(args ?? null)]);
        if (command === "save_collections") {
          if (blocked) throw new Error("library locked");
          if (args.expectedRevision !== revision)
            throw new Error("Библиотека изменилась. Обновите коллекции.");
          stored = plain(args.collections);
          revision++;
        }
        return { ...plain(stored), revision };
      },
    },
    "@tauri-apps/api/event": { listen: async () => () => {} },
  };
  const globals = {
    localStorage: { getItem: () => null },
    window: { addEventListener() {}, removeEventListener() {} },
  };
  return {
    calls,
    read: () => stored,
    block: (value) => {
      blocked = value;
    },
    api: createLoader(mocks, globals)("src/pages/music/api/collections.ts")
      .collectionsApi,
    hook() {
      const hooks = createHookHarness();
      const { useCollections } = createLoader(
        { ...mocks, react: hooks.react },
        globals,
      )("src/pages/music/model/useCollections.ts");
      return { render: () => hooks.render(useCollections), hooks };
    },
  };
}

test("native collection adapter sends the current revision and keeps legacy storage fields", async () => {
  const library = nativeLibrary();
  const next = {
    favorites: ["a"],
    playlists: [{ id: "p", name: "Вечер", trackIds: ["a"] }],
  };
  await library.api.initialize();
  assert.deepEqual(plain(await library.api.save(next, 0)), {
    collections: next,
    revision: 1,
  });
  assert.deepEqual(plain(await library.api.get()), {
    collections: next,
    revision: 1,
  });
  assert.deepEqual(library.calls, [
    ["initialize_collections", { legacy: { favorites: [], playlists: [] } }],
    ["save_collections", { collections: next, expectedRevision: 0 }],
    ["get_collections", null],
  ]);
  library.block(true);
  await assert.rejects(library.api.save(next, 1), /library locked/);
});

test("native hook waits for initialization, serializes writes and can retry a rejection", async () => {
  const library = nativeLibrary();
  const app = library.hook();
  const first = app.render();
  assert.equal(first.isLoading, true);
  app.hooks.flushEffects();
  const a = first.toggleFavorite("a");
  const b = first.toggleFavorite("b");
  assert.equal(await a, true);
  assert.equal(await b, true);
  assert.deepEqual(plain(app.render().favorites), ["a", "b"]);
  assert.equal(app.render().isLoading, false);
  library.block(true);
  assert.equal(await app.render().toggleFavorite("c"), false);
  assert.deepEqual(plain(app.render().favorites), ["a", "b"]);
  assert.match(app.render().error, /library locked/);
  library.block(false);
  assert.equal(await app.render().toggleFavorite("c"), true);
  assert.equal(app.render().error, null);
});

test("CUR-01: stale writers refresh on conflict and retry without overwriting newer favorites", async () => {
  const library = nativeLibrary({
    favorites: [],
    playlists: [{ id: "p", name: "Old", trackIds: ["a"] }],
  });
  const first = library.hook();
  const stale = library.hook();
  first.render();
  first.hooks.flushEffects();
  stale.render();
  stale.hooks.flushEffects();
  await first.render().toggleFavorite("a");
  assert.equal(await stale.render().renamePlaylist("p", "Renamed"), false);
  assert.match(stale.render().error, /Библиотека изменилась/);
  assert.deepEqual(plain(stale.render().favorites), ["a"]);
  assert.equal(library.read().playlists[0].name, "Old");
  assert.equal(await stale.render().renamePlaylist("p", "Renamed"), true);
  assert.deepEqual(library.read(), {
    favorites: ["a"],
    playlists: [{ id: "p", name: "Renamed", trackIds: ["a"] }],
  });
  const writes = library.calls.filter(([name]) => name === "save_collections");
  assert.equal(writes.length, 3);
  assert.deepEqual(
    writes.map(([, args]) => args.expectedRevision),
    [0, 0, 1],
  );
});

test("missing and unsafe revisions cannot trigger a native write", async () => {
  const library = nativeLibrary();
  for (const revision of [null, undefined, -1, NaN, 2 ** 53])
    await assert.rejects(
      library.api.save({ favorites: [], playlists: [] }, revision),
      /Библиотека изменилась/,
    );
  assert.equal(library.calls.length, 0);
});

test("a stale toggle is never automatically replayed against a newer favorite", async () => {
  const library = nativeLibrary();
  const first = library.hook(),
    stale = library.hook();
  first.render();
  first.hooks.flushEffects();
  stale.render();
  stale.hooks.flushEffects();
  assert.equal(await first.render().toggleFavorite("a"), true);
  assert.equal(await stale.render().toggleFavorite("a"), false);
  assert.deepEqual(library.read().favorites, ["a"]);
  assert.deepEqual(plain(stale.render().favorites), ["a"]);
  assert.equal(
    library.calls.filter(([name]) => name === "save_collections").length,
    2,
  );
});

test("responses from an older backend without revision fail closed", async () => {
  const { collectionsApi } = createLoader({
    "@tauri-apps/api/core": {
      isTauri: () => true,
      invoke: async () => ({ favorites: [], playlists: [] }),
    },
    "@tauri-apps/api/event": { listen: async () => () => {} },
  })("src/pages/music/api/collections.ts");
  await assert.rejects(collectionsApi.get(), /Некорректная версия/);
});
