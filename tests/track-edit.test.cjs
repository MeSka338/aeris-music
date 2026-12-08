const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./helpers/load-typescript.cjs");

const metadata = { title: "Updated", artist: null, album: null, genre: null };

test("metadata edit skips absent cover and returns the final cover result when present", async () => {
  const calls = [];
  const saved = { id: "a", ...metadata };
  const covered = { ...saved, coverFileName: "new.png" };
  const { saveTrackChanges } = createLoader({
    "@/entities/track": {
      updateTrackMetadata: async (...args) => {
        calls.push(["metadata", ...args]);
        return saved;
      },
      updateTrackCover: async (...args) => {
        calls.push(["cover", ...args]);
        return covered;
      },
    },
  })("src/features/edit-track/model/saveTrackChanges.ts");
  assert.equal(await saveTrackChanges("a", metadata, null), saved);
  assert.equal(await saveTrackChanges("a", metadata, "/new.png"), covered);
  assert.deepEqual(calls, [
    ["metadata", "a", metadata],
    ["metadata", "a", metadata],
    ["cover", "a", "/new.png"],
  ]);
});

test("edit failures propagate; a failed cover does not undo an already saved metadata update", async () => {
  let blocked = true;
  const calls = [];
  const { saveTrackChanges } = createLoader({
    "@/entities/track": {
      updateTrackMetadata: async () => {
        calls.push("metadata");
        if (blocked) throw new Error("metadata failed");
        return { id: "a", ...metadata };
      },
      updateTrackCover: async () => {
        calls.push("cover");
        throw new Error("cover failed");
      },
    },
  })("src/features/edit-track/model/saveTrackChanges.ts");
  await assert.rejects(
    saveTrackChanges("a", metadata, "/new.png"),
    /metadata failed/,
  );
  assert.deepEqual(calls, ["metadata"]);
  blocked = false;
  await assert.rejects(
    saveTrackChanges("a", metadata, "/new.png"),
    /cover failed/,
  );
  assert.deepEqual(calls, ["metadata", "metadata", "cover"]);
});
