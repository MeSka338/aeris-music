const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
function setup() {
  class Audio extends EventTarget {
    paused = true;
    currentTime = 0;
    duration = 180;
    volume = 1;
    muted = false;
    load() {}
    removeAttribute() {}
    async play() {
      this.paused = false;
      this.dispatchEvent(new Event("play"));
    }
    pause() {
      this.paused = true;
      this.dispatchEvent(new Event("pause"));
    }
  }
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync("src/shared/lib/audio/AudioEngine.ts", "utf8"),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS },
      },
    ).outputText,
    { exports, Audio, Event },
  );
  const engine = new exports.AudioEngine();
  const tracks = ["a", "b", "c"].map((id) => ({
    id,
    title: id,
    src: `${id}.mp3`,
    artist: "Artist",
    album: "Album",
    coverFileName: null,
  }));
  engine.setQueue(tracks, "b");
  return { engine, tracks };
}
const ids = (engine) => Array.from(engine.getQueue(), (track) => track.id);

test("playback snapshot preserves the actual order and cannot mutate the engine", async () => {
  const { engine } = setup();
  await engine.playTrack("b");
  engine.getQueue().splice(0, 3);
  assert.deepEqual(ids(engine), ["a", "b", "c"]);
  engine.toggleShuffle();
  assert.equal(ids(engine)[0], "b");
  assert.deepEqual([...ids(engine)].sort(), ["a", "b", "c"]);
  await engine.next();
  assert.equal(engine.getCurrentTrack().id, ids(engine)[1]);
  engine.toggleShuffle();
  assert.deepEqual(ids(engine), ["a", "b", "c"]);
});

test("removing another track updates player controls while paused", async () => {
  const { engine } = setup();
  await engine.playTrack("b");
  engine.pause();
  let updates = 0;
  const unsubscribe = engine.subscribe(() => updates++);
  const previous = updates;
  engine.removeFromQueue("a");
  assert.ok(updates > previous);
  assert.deepEqual(ids(engine), ["b", "c"]);
  assert.equal(engine.getCurrentTrack().id, "b");
  assert.equal(engine.getState().isPlaying, false);
  unsubscribe();
});

test("edited artist, album and artwork survive shuffle without losing the source", async () => {
  const { engine, tracks } = setup();
  await engine.playTrack("b");
  engine.updateTrackMetadata({
    ...tracks[1],
    title: "New title",
    artist: "New artist",
    album: "New album",
    coverFileName: "new.jpg",
  });
  for (let i = 0; i < 2; i++) {
    engine.toggleShuffle();
    assert.equal(engine.getCurrentTrack().artist, "New artist");
    assert.equal(engine.getCurrentTrack().album, "New album");
    assert.equal(engine.getCurrentTrack().coverFileName, "new.jpg");
    assert.equal(engine.getCurrentTrack().src, "b.mp3");
    assert.equal(engine.getState().trackName, "New title");
  }
});

test("deleting the current track clears playback and removes it from both queue orders", async () => {
  const { engine } = setup();
  await engine.playTrack("b");
  engine.removeFromQueue("b");
  assert.equal(engine.getCurrentTrack(), null);
  assert.equal(engine.getState().isPlaying, false);
  assert.equal(engine.getState().trackName, null);
  engine.toggleShuffle();
  assert.deepEqual([...ids(engine)].sort(), ["a", "c"]);
});
