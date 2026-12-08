const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
function setup({ fixedVolume = false, navigator, native } = {}) {
  const contexts = [];
  const failures = [];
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
    async close() {
      this.closeCount = (this.closeCount || 0) + 1;
      this.state = "closed";
    }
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
    {
      exports,
      Audio,
      Event,
      EventTarget,
      AudioContext,
      navigator,
      console: { ...console, error: (...args) => failures.push(args) },
    },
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
  return { engine, tracks, contexts, audioElements, failures };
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

test("library reconciliation keeps an immutable active file while replacing future queue sources", async () => {
  const { engine, tracks, audioElements } = setup();
  await engine.playTrack("b");
  const active = audioElements.find((audio) => !audio.paused);
  const updated = tracks.map((track) => ({
    ...track,
    title: `${track.id} new`,
    src: `${track.id}-v2.mp3`,
  }));
  let notifications = 0;
  const unsubscribe = engine.subscribe(() => notifications++);
  const before = notifications;
  engine.reconcileLibrary(updated);
  assert.equal(active.src, "b.mp3");
  assert.equal(active.paused, false);
  assert.equal(engine.getCurrentTrack().src, "b-v2.mp3");
  assert.equal(engine.getState().trackName, "b new");
  assert.equal(notifications - before, 1);
  engine.toggleShuffle();
  engine.toggleShuffle();
  assert.deepEqual(
    Array.from(engine.getQueue(), (t) => t.title),
    ["a new", "b new", "c new"],
  );
  await engine.next();
  assert.equal(engine.getCurrentTrack().id, "c");
  assert.equal(audioElements.find((audio) => !audio.paused).src, "c-v2.mp3");
  unsubscribe();
});

test("reconciliation removes vanished current tracks from shuffled and original queues", async () => {
  const { engine, tracks } = setup();
  await engine.playTrack("b");
  engine.toggleShuffle();
  engine.reconcileLibrary(tracks.filter((track) => track.id !== "b"));
  assert.equal(engine.getCurrentTrack(), null);
  assert.equal(engine.getState().isPlaying, false);
  engine.toggleShuffle();
  assert.deepEqual(ids(engine), ["a", "c"]);
});

test("native library reconciliation sends one complete queue and waits for authoritative state", async () => {
  let notify;
  const commands = [];
  const native = {
    subscribe(callback) {
      notify = callback;
      return () => {};
    },
    async command(action, payload) {
      commands.push({ action, payload });
    },
  };
  const { engine, tracks, audioElements } = setup({ native });
  notify({
    id: "b",
    isPlaying: true,
    currentTime: 42,
    duration: 100,
    volume: 0.6,
    isMuted: false,
    repeatMode: "one",
  });
  await engine.reconcileLibrary(
    tracks.map((t) => ({ ...t, title: `${t.id} edited` })),
  );
  assert.equal(commands.length, 1);
  assert.equal(commands[0].action, "queue");
  assert.equal(commands[0].payload.tracks.length, 3);
  assert.equal(engine.getCurrentTrack().title, "b edited");
  assert.equal(engine.getState().currentTime, 42);
  assert.equal(engine.getState().repeatMode, "one");
  assert.ok(audioElements.every((audio) => audio.paused));
});

test("destroy closes gain once, detaches media/subscribers and cannot resurrect playback", async () => {
  const { engine, contexts, audioElements } = setup({ fixedVolume: true });
  engine.setVolume(0.25);
  await engine.playTrack("b");
  let notifications = 0;
  engine.subscribe(() => notifications++);
  const disposal = engine.destroy();
  assert.equal(engine.destroy(), disposal);
  const before = notifications;
  for (const audio of audioElements)
    audio.dispatchEvent(new Event("timeupdate"));
  engine.setQueue([{ id: "z", src: "z.mp3" }], "z");
  await engine.playTrack("z");
  engine.setVolume(0.7);
  await disposal;
  assert.equal(contexts[0].closeCount, 1);
  assert.equal(notifications, before);
  assert.equal(engine.getCurrentTrack(), null);
  assert.ok(audioElements.every((audio) => audio.paused));
});

test("destroy detaches native state immediately and disposes the owned bridge after stop", async () => {
  let notify, complete;
  const calls = [];
  const native = {
    subscribe(callback) {
      notify = callback;
      return () => calls.push("unsubscribe");
    },
    command(action) {
      calls.push(action);
      return new Promise((resolve) => {
        complete = resolve;
      });
    },
    async dispose() {
      calls.push("dispose");
    },
  };
  const { engine } = setup({ native });
  const disposal = engine.destroy();
  notify({ id: "b", isPlaying: true, currentTime: 12 });
  assert.equal(engine.getState().isPlaying, false);
  assert.deepEqual(calls, ["unsubscribe"]);
  await Promise.resolve();
  assert.deepEqual(calls, ["unsubscribe", "stop"]);
  complete();
  await disposal;
  assert.deepEqual(calls, ["unsubscribe", "stop", "dispose"]);
});

test("native control promises reject and publish errors even when legacy callbacks ignore them", async () => {
  const native = {
    subscribe() {},
    async command(action) {
      throw new Error(`${action} failed`);
    },
  };
  const { engine } = setup({ native });
  const errors = [];
  const unsubscribe = engine.subscribeErrors((error) =>
    errors.push(error.action),
  );
  await assert.rejects(engine.seek(10), /seek failed/);
  await assert.rejects(engine.toggleMute(), /mute failed/);
  await assert.rejects(engine.setVolume(0.5), /volume failed/);
  await assert.rejects(engine.setRepeatMode("one"), /repeat failed/);
  await assert.rejects(engine.stop(), /pause failed/);
  // Queue mutations historically return void; their asynchronous failures still arrive.
  engine.updateTrackMetadata({ id: "a", title: "renamed" });
  await new Promise(setImmediate);
  assert.deepEqual(errors, [
    "seek",
    "mute",
    "volume",
    "repeat",
    "pause",
    "queue",
  ]);
  unsubscribe();
});

test("rapid skip suppresses an obsolete play rejection but current failures reach observers", async () => {
  const { engine, audioElements } = setup();
  let reject;
  audioElements[0].play = () =>
    new Promise((resolve, fail) => {
      reject = fail;
    });
  const errors = [];
  engine.subscribeErrors((error) => errors.push(error.action));
  const old = engine.playTrack("b");
  await engine.playTrack("c");
  reject(new Error("aborted old playback"));
  await old;
  assert.deepEqual(errors, []);
  const active = audioElements.find((audio) => audio.src === "c.mp3");
  active.play = async () => {
    throw new Error("current failure");
  };
  await assert.rejects(engine.play(), /current failure/);
  assert.deepEqual(errors, ["play"]);
});

test("desktop ended handling repeats one track or advances without an unhandled rejection", async () => {
  const { engine, audioElements } = setup();
  const errors = [];
  engine.subscribeErrors((error) => errors.push(error.action));
  await engine.playTrack("b");
  engine.setRepeatMode("one");
  audioElements[0].currentTime = 180;
  audioElements[0].dispatchEvent(new Event("ended"));
  await new Promise(setImmediate);
  assert.equal(engine.getCurrentTrack().id, "b");
  assert.equal(audioElements[0].currentTime, 0);
  engine.setRepeatMode("off");
  const next = audioElements.find((audio) => audio.src === "c.mp3");
  next.play = async () => {
    throw new Error("decode failed");
  };
  audioElements[0].dispatchEvent(new Event("ended"));
  await new Promise(setImmediate);
  assert.deepEqual(errors, ["playTrack"]);
});

test("pause cancels a play request waiting for AudioContext resume", async () => {
  const { engine, contexts, audioElements } = setup({ fixedVolume: true });
  engine.setVolume(0.25);
  let resume;
  contexts[0].state = "suspended";
  contexts[0].resume = () =>
    new Promise((resolve) => {
      resume = resolve;
    });
  const playing = engine.playTrack("b");
  engine.pause();
  resume();
  await playing;
  assert.ok(audioElements.every((audio) => audio.paused));
});

test("a cold skip using the same media element suppresses the obsolete source rejection", async () => {
  const { engine, tracks, audioElements } = setup();
  let reject;
  audioElements[0].play = () =>
    new Promise((resolve, fail) => {
      reject = fail;
    });
  const errors = [];
  engine.subscribeErrors((error) => errors.push(error.action));
  const first = engine.playTrack("b");
  engine.setQueue([{ ...tracks[0], id: "d", src: "d.mp3" }], "d");
  audioElements[0].play = async () => {
    audioElements[0].paused = false;
  };
  await engine.playTrack("d");
  reject(new Error("old source aborted"));
  await first;
  assert.deepEqual(errors, []);
  assert.equal(engine.getCurrentTrack().id, "d");
  assert.equal(audioElements[0].src, "d.mp3");
});
