const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./helpers/load-typescript.cjs");
const load = createLoader();
const selectors = createLoader({
  "@/entities/track": load("src/entities/track/lib/filterTracks.ts"),
})("src/pages/music/model/librarySelectors.ts");
const {
  selectVisibleTracks,
  selectGroups,
  filterGroups,
  getViewTitle,
  isGroupedView,
  countCategory,
} = selectors;
const plain = (value) => JSON.parse(JSON.stringify(value));
const track = (id, fields = {}) => ({
  id,
  title: id,
  artist: null,
  album: null,
  genre: null,
  duration: 0,
  hash: null,
  coverFileName: null,
  fileName: `${id}.mp3`,
  ...fields,
});
const tracks = [
  track("a", { title: "Ветер", artist: "Я", album: "Ясно" }),
  track("b", { title: "Night", artist: "Артист", album: "Альбом" }),
  track("c"),
  track("d", { artist: "", album: "" }),
];
const collections = {
  favorites: ["b", "missing", "a", "a"],
  playlists: [
    { id: "p", name: "Вечер", trackIds: ["b", "missing", "a", "b"] },
    { id: "empty", name: "", trackIds: [] },
  ],
};
const ids = (value) => Array.from(value, (t) => t.id);

test("favorites use library order; playlists retain explicit order and repetitions", () => {
  assert.deepEqual(
    ids(
      selectVisibleTracks(tracks, collections, { category: "favorites" }, ""),
    ),
    ["a", "b"],
  );
  assert.deepEqual(
    ids(
      selectVisibleTracks(
        tracks,
        collections,
        { category: "playlists", group: "p" },
        "",
      ),
    ),
    ["b", "a", "b"],
  );
  assert.deepEqual(
    ids(
      selectVisibleTracks(
        tracks,
        collections,
        { category: "playlists", group: "missing" },
        "",
      ),
    ),
    [],
  );
  assert.deepEqual(
    ids(
      selectVisibleTracks(
        tracks,
        collections,
        { category: "playlists", group: "empty" },
        "",
      ),
    ),
    [],
  );
});

test("search trims and folds case across title, artist and album without reordering", () => {
  assert.deepEqual(
    ids(
      selectVisibleTracks(tracks, collections, { category: "all" }, " АЛЬБОМ "),
    ),
    ["b"],
  );
  assert.deepEqual(
    ids(
      selectVisibleTracks(
        tracks,
        collections,
        { category: "playlists", group: "p" },
        " night ",
      ),
    ),
    ["b", "b"],
  );
  assert.deepEqual(
    ids(
      selectVisibleTracks(tracks, collections, { category: "all" }, "absent"),
    ),
    [],
  );
});

test("empty metadata groups together; group names sort in Russian and keep track order", () => {
  const groups = selectGroups(tracks, [], "albums", true);
  assert.deepEqual(
    Array.from(groups, (g) => g.name),
    ["Альбом", "Без альбома", "Ясно"],
  );
  assert.deepEqual(ids(groups[1].tracks), ["c", "d"]);
  assert.deepEqual(
    ids(
      selectVisibleTracks(
        tracks,
        collections,
        { category: "artists", group: "Неизвестный исполнитель" },
        "",
      ),
    ),
    ["c", "d"],
  );
  assert.deepEqual(
    ids(
      selectVisibleTracks(
        tracks,
        collections,
        { category: "albums", group: "Без альбома" },
        "",
      ),
    ),
    ["c", "d"],
  );
  assert.deepEqual(
    Array.from(filterGroups(groups, " ЯСНО "), (g) => g.id),
    ["Ясно"],
  );
  assert.deepEqual(plain(selectGroups(tracks, [], "albums", false)), []);
});

test("playlist previews and detail retain their existing duplicate-ID semantics", () => {
  const duplicate = [...tracks, track("a", { title: "other" })];
  const detail = selectVisibleTracks(
    duplicate,
    collections,
    { category: "playlists", group: "p" },
    "",
  );
  assert.deepEqual(
    Array.from(detail, (t) => t.title),
    ["Night", "Ветер", "other", "Night"],
  );
  const groups = selectGroups(
    duplicate,
    collections.playlists,
    "playlists",
    true,
  );
  assert.deepEqual(
    Array.from(groups[0].tracks, (t) => t.title),
    ["Night", "other", "Night"],
  );
  assert.deepEqual(
    Array.from(groups, (g) => g.id),
    ["p", "empty"],
  );
});

test("titles, grouping and shortcut counts preserve empty/missing collection behavior", () => {
  assert.equal(getViewTitle({ category: "all" }, []), "Медиатека");
  assert.equal(
    getViewTitle(
      { category: "playlists", group: "empty" },
      collections.playlists,
    ),
    "Плейлист",
  );
  assert.equal(
    getViewTitle({ category: "playlists", group: "missing" }, []),
    "Плейлист",
  );
  assert.equal(getViewTitle({ category: "artists", group: "Я" }, []), "Я");
  assert.equal(isGroupedView("library", { category: "albums" }), true);
  assert.equal(
    isGroupedView("library", { category: "albums", group: "Ясно" }),
    false,
  );
  assert.equal(isGroupedView("library", { category: "favorites" }), false);
  assert.deepEqual(plain(countCategory(tracks, collections)), {
    favorites: 2,
    playlists: 2,
    albums: 3,
    artists: 3,
  });
});
