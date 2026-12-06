const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function setup({ supported = true, unsupported = [] } = {}) {
  const handlers = new Map();
  const window = new EventTarget();
  const session = {
    setActionHandler(action, handler) {
      if (unsupported.includes(action)) throw new Error("Unsupported action");
      handlers.set(action, handler);
    },
  };
  class Audio extends EventTarget {
    paused = true;
    currentTime = 0;
    duration = 100;
    volume = 1;
    muted = false;
    load() {}
    removeAttribute() {}
    async play() { this.paused = false; this.dispatchEvent(new Event("play")); }
    pause() { this.paused = true; this.dispatchEvent(new Event("pause")); }
  }
  function load(file) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText, {
      exports, Audio, Event, console, window,
      navigator: supported ? { mediaSession: session } : {},
      MediaMetadata: class { constructor(data) { Object.assign(this, data); } },
    });
    return exports;
  }
  const { AudioEngine } = load("src/shared/lib/audio/AudioEngine.ts");
  const { registerMediaControls } = load("src/shared/lib/audio/mediaControls.ts");
  const engine = new AudioEngine();
  const tracks = ["a", "b", "c"].map((id) => ({ id, title: id, src: id }));
  engine.setQueue(tracks, "b");
  const cleanup = registerMediaControls(engine);
  function key(key, repeat = false) {
    const event = new Event("keydown", { cancelable: true });
    Object.assign(event, { key, repeat });
    window.dispatchEvent(event);
    return event;
  }
  return { engine, session, handlers, cleanup, key };
}
const flush = () => new Promise(setImmediate);

test("system next and previous commands switch the real playback queue", async () => {
  const app = setup();
  await app.engine.playTrack("b");
  app.handlers.get("nexttrack")();
  await flush();
  assert.equal(app.engine.getCurrentTrack().id, "c");
  assert.equal(app.session.metadata.title, "c");
  app.handlers.get("previoustrack")();
  await flush();
  assert.equal(app.engine.getCurrentTrack().id, "b");
  app.handlers.get("pause")();
  await flush();
  assert.equal(app.session.playbackState, "paused");
  app.handlers.get("play")();
  await flush();
  assert.equal(app.session.playbackState, "playing");
  app.cleanup();
});

test("media keys work without Media Session, ignore repeats and respect queue ends", async () => {
  const app = setup({ supported: false });
  await app.engine.playTrack("b");
  assert.equal(app.key("MediaTrackNext").defaultPrevented, true);
  await flush();
  assert.equal(app.engine.getCurrentTrack().id, "c");
  app.key("MediaTrackNext");
  app.key("MediaTrackPrevious", true);
  await flush();
  assert.equal(app.engine.getCurrentTrack().id, "c");
  app.key("MediaTrackPrevious");
  await flush();
  assert.equal(app.engine.getCurrentTrack().id, "b");
  assert.equal(app.key("ArrowLeft").defaultPrevented, false);
  app.cleanup();
  app.key("MediaTrackNext");
  await flush();
  assert.equal(app.engine.getCurrentTrack().id, "b");
});

test("partial API support and repeated registration clean up safely", async () => {
  const app = setup({ unsupported: ["play"] });
  assert.equal(typeof app.handlers.get("nexttrack"), "function");
  await app.engine.playTrack("b");
  app.cleanup();
  assert.equal(app.handlers.get("nexttrack"), null);
  assert.equal(app.handlers.get("previoustrack"), null);
  assert.equal(app.session.metadata, null);
  assert.equal(app.session.playbackState, "none");
  await app.engine.playTrack("c");
  assert.equal(app.session.metadata, null);
});
