const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
function setup({ fixedVolume = false, navigator, native } = {}) {
  const contexts = [];
  const audioElements = [];
  class Audio extends EventTarget {
    paused = true;
    currentTime = 0;
    duration = 180;
    constructor() {
      super();
      audioElements.push(this);
      if (!fixedVolume) this.volume = 1;
    }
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
  if (fixedVolume)
    Object.defineProperty(Audio.prototype, "volume", {
      get() {
        return 1;
      },
      set() {},
    });
  class AudioContext {
    constructor() {
      contexts.push(this);
    }
    state = "suspended";
    destination = {};
    createGain() {
      this.gainNode = {
        gain: { value: 1 },
        connect: (target) => {
          this.output = target;
        },
      };
      return this.gainNode;
    }
    createMediaElementSource(audio) {
      this.audio = audio;
      return {
        connect: (target) => {
          this.input = target;
        },
        disconnect() {},
      };
    }
    async resume() {
      this.state = "running";
    }
    async close() {}
  }
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        "src/entities/track/model/playback/AudioEngine.ts",
        "utf8",
      ),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS },
      },
    ).outputText,
    { exports, Audio, Event, EventTarget, AudioContext, navigator },
  );
  const engine = new exports.AudioEngine(native);
  const tracks = ["a", "b", "c"].map((id) => ({
    id,
    title: id,
    src: `${id}.mp3`,
    artist: "Artist",
    album: "Album",
    coverFileName: null,
  }));
  engine.setQueue(tracks, "b");
  return { engine, tracks, contexts, audioElements };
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

test("volume changes notify controls even without native volumechange events", () => {
  const { engine } = setup();
  let volume;
  engine.subscribe((state) => {
    volume = state.volume;
  });
  engine.setVolume(0.35);
  assert.equal(volume, 0.35);
  engine.setVolume(NaN);
  assert.equal(engine.getState().volume, 0.35);
});

test("volume uses an audio gain when the webview ignores media.volume", async () => {
  const { engine } = setup({ fixedVolume: true });
  engine.setVolume(0.25);
  assert.equal(engine.getState().volume, 0.25);
  await engine.playTrack("b");
  engine.setVolume(0.7);
  assert.equal(engine.getState().volume, 0.7);
  engine.setVolume(0);
  assert.equal(engine.getState().volume, 0);
});

for (const navigator of [
  {
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
    platform: "iPhone",
    maxTouchPoints: 5,
  },
  {
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)",
    platform: "MacIntel",
    maxTouchPoints: 5,
  },
]) {
  test(`iOS routes sound through gain even when media.volume accepts writes (${navigator.platform})`, async () => {
    const { engine, contexts, audioElements } = setup({ navigator });
    engine.setVolume(0.25);
    assert.equal(contexts.length, 1);
    const context = contexts[0];
    assert.equal(context.audio, audioElements[0]);
    assert.equal(context.audio.crossOrigin, "anonymous");
    assert.equal(context.audio.volume, 1);
    assert.equal(context.input, context.gainNode);
    assert.equal(context.output, context.destination);
    assert.equal(context.gainNode.gain.value, 0.25);
    assert.equal(context.state, "running");
    await engine.playTrack("b");
    engine.setVolume(0);
    assert.equal(context.gainNode.gain.value, 0);
    engine.setVolume(0.7);
    assert.equal(context.gainNode.gain.value, 0.7);
    assert.equal(engine.getState().volume, 0.7);
    assert.equal(contexts.length, 1);
  });
}

test("next uses the warmed audio, preserves volume/mute and keeps subscribers attached", async () => {
  const { engine, audioElements } = setup();
  await engine.playTrack("b");
  engine.setVolume(0.35);
  engine.toggleMute();
  const warm = audioElements.find((audio) => audio.src === "c.mp3");
  assert.ok(warm, "next track is prepared before the skip");
  let snapshot;
  engine.subscribe((state) => {
    snapshot = state;
  });
  await engine.next();
  assert.equal(warm.paused, false);
  assert.equal(warm.volume, 0.35);
  assert.equal(warm.muted, true);
  assert.equal(snapshot.trackName, "c");
  assert.equal(snapshot.isPlaying, true);
  warm.currentTime = 27;
  warm.dispatchEvent(new Event("timeupdate"));
  assert.equal(snapshot.currentTime, 27);
  audioElements[0].dispatchEvent(new Event("ended"));
  assert.equal(
    engine.getCurrentTrack().id,
    "c",
    "old media events must be ignored",
  );
  await engine.previous();
  assert.equal(
    audioElements[0].paused,
    false,
    "previous track reuses its prepared audio",
  );
});

test("iOS gain follows warmed players across skips and discarded players disconnect", async () => {
  const { engine, contexts } = setup({ fixedVolume: true });
  engine.setVolume(0.25);
  await engine.playTrack("b");
  await engine.next();
  assert.equal(engine.getState().volume, 0.25);
  assert.equal(contexts.length, 1);
  assert.equal(contexts[0].audio.src, "c.mp3");
  await engine.previous();
  engine.destroy();
  assert.equal(engine.getCurrentTrack(), null);
});

test("native iOS state is authoritative and switching never starts WebView audio", async () => {
  const commands = [];
  let notify;
  const state = {
    id: null,
    isPlaying: false,
    currentTime: 0,
    duration: 200,
    volume: 0.6,
    isMuted: false,
    repeatMode: "off",
  };
  const native = {
    subscribe(callback) {
      notify = callback;
    },
    async command(action, payload) {
      commands.push({ action, payload });
      if (action === "playTrack") {
        state.id = payload.id;
        state.isPlaying = true;
      }
      if (action === "pause") state.isPlaying = false;
      if (action === "next") {
        state.id = "c";
        state.isPlaying = true;
      }
      notify({ ...state });
    },
  };
  const { engine, audioElements } = setup({ native });
  await engine.playTrack("b");
  assert.equal(engine.usesNativeAudio, true);
  assert.equal(engine.getState().isPlaying, true);
  assert.equal(engine.getCurrentTrack().id, "b");
  await engine.next();
  assert.equal(commands.at(-1).action, "next");
  assert.equal(engine.getCurrentTrack().id, "c");
  await engine.pause();
  assert.equal(engine.getState().isPlaying, false);
  notify({ ...state, id: "a", isPlaying: true, currentTime: 37 });
  assert.equal(
    engine.getCurrentTrack().id,
    "a",
    "remote/background skip updates the UI",
  );
  assert.equal(engine.getState().currentTime, 37);
  assert.equal(audioElements.length, 1);
  assert.equal(
    audioElements[0].src,
    undefined,
    "WebView never acquires a competing media session",
  );
});
