// Run against Vite: PLAYWRIGHT_MODULE=/path/to/playwright node tests/player-sliders.check.cjs
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fixtures = Array.from({ length: 24 }, (_, i) => ({
  id: `track-${i}`,
  title:
    [
      "Midnight City",
      "Intro",
      "Sunset Lover",
      "Ветер",
      "A very long track title that should never push controls outside the screen",
    ][i % 5] + (i > 4 ? ` ${i}` : ""),
  artist: [
    "M83",
    "The xx",
    "Petit Biscuit",
    "Моя Мишель",
    "The artist with a very long name",
  ][i % 5],
  album: ["Hurry Up, We’re Dreaming", "xx", "Presence"][i % 3],
  duration: 230,
  fileName: `${i}.wav`,
  coverFileName: null,
  genre: null,
  hash: null,
}));
(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    isMobile: false,
    deviceScaleFactor: 1,
    hasTouch: false,
  });
  await context.addInitScript(
    ({ fixtures }) => {
      let tracks = [...fixtures];
      window.__testTracks = tracks;
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        metadata: {
          currentWebview: { label: "main" },
          currentWindow: { label: "main" },
        },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (cmd, args) => {
          if (cmd === "get_tracks") return [...tracks];
          if (cmd === "delete_track") {
            tracks = tracks.filter((t) => t.id !== args.id);
            return;
          }
          if (cmd === "plugin:path|resolve_directory") return "/mock";
          if (cmd === "plugin:path|join") return args.paths.join("/");
          if (cmd === "update_track_metadata") {
            const i = tracks.findIndex((t) => t.id === args.id);
            tracks[i] = { ...tracks[i], ...args.metadata };
            return tracks[i];
          }
          return null;
        },
        convertFileSrc: () =>
          "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=",
      };
      // Use deterministic media events for UI interaction checks, without native file access.
      const paused = new WeakMap();
      const times = new WeakMap();
      window.__seekWrites = [];
      Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
        get() {
          return times.get(this) || 0;
        },
        set(v) {
          times.set(this, v);
          window.__seekWrites.push(v);
          setTimeout(() => this.dispatchEvent(new Event("timeupdate")), 100);
        },
      });
      Object.defineProperty(HTMLMediaElement.prototype, "paused", {
        get() {
          return paused.get(this) ?? true;
        },
      });
      Object.defineProperty(HTMLMediaElement.prototype, "duration", {
        get() {
          return 230;
        },
      });
      HTMLMediaElement.prototype.load = function () {
        window.__audio = this;
        this.dispatchEvent(new Event("loadedmetadata"));
      };
      HTMLMediaElement.prototype.play = async function () {
        paused.set(this, false);
        this.dispatchEvent(new Event("play"));
      };
      HTMLMediaElement.prototype.pause = function () {
        paused.set(this, true);
        this.dispatchEvent(new Event("pause"));
      };
    },
    { fixtures },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error("PAGE ERROR:", e.message);
  });
  await page.goto(process.env.AERO_TEST_URL || "http://127.0.0.1:1422");
  await page
    .getByRole("button", { name: "Слушать: Midnight City", exact: true })
    .waitFor();

  await page
    .getByRole("button", { name: "Слушать: Midnight City", exact: true })
    .click();
  const seek = () =>
    page
      .getByRole("slider", { name: "Позиция воспроизведения", exact: true })
      .filter({ visible: true });
  const reset = () =>
    page.evaluate(() => {
      window.__seekWrites = [];
    });
  const writes = () => page.evaluate(() => window.__seekWrites);
  async function drag(slider) {
    const b = await slider.boundingBox();
    await reset();
    await page.mouse.move(b.x + 6, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.7, b.y + b.height / 2, {
      steps: 10,
    });
    assert.deepEqual(await writes(), [], "must not seek while dragging");
    const value = Number(await slider.inputValue());
    await page.evaluate(async () => {
      window.__audio.currentTime = 12;
      window.__seekWrites = [];
    });
    assert.equal(
      Number(await slider.inputValue()),
      value,
      "timeupdate must not override preview",
    );
    await page.mouse.up();
    assert.equal(
      Number(await slider.inputValue()),
      value,
      "release must preserve preview until media confirms",
    );
    assert.equal((await writes()).length, 1, "must commit once on release");
    assert.ok((await writes())[0] > 150);
  }
  await drag(seek());
  await reset();
  await seek().focus();
  await page.keyboard.down("ArrowLeft");
  assert.deepEqual(await writes(), []);
  await page.keyboard.up("ArrowLeft");
  assert.equal((await writes()).length, 1, "keyboard commit on keyup");
  const volume = page
    .getByRole("slider", { name: "Громкость", exact: true })
    .filter({ visible: true });
  await volume.fill("0.4");
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__audio.volume), 0.4);
  assert.equal(await volume.inputValue(), "0.4");
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Открыть плеер: Midnight City", exact: true })
    .filter({ visible: true })
    .click();
  await drag(
    page
      .getByRole("dialog")
      .getByRole("slider", { name: "Позиция воспроизведения" }),
  );
  const slider = page
    .getByRole("dialog")
    .getByRole("slider", { name: "Позиция воспроизведения" });
  const b = await slider.boundingBox();
  const cdp = await context.newCDPSession(page);
  await reset();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: b.x + 10, y: b.y + 22 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: b.x + b.width * 0.6, y: b.y + 22 }],
  });
  assert.deepEqual(await writes(), [], "touch move preview only");
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  assert.equal((await writes()).length, 1, "touch release commits once");
  await reset();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: b.x + 10, y: b.y + 22 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: b.x + b.width * 0.8, y: b.y + 22 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchCancel",
    touchPoints: [],
  });
  assert.deepEqual(await writes(), [], "cancel must not seek");
  await reset();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: b.x + 10, y: b.y + 22 }],
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Следующий трек", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("heading", { name: "Midnight City", exact: true })
    .waitFor({ state: "hidden" });
  await reset();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  assert.deepEqual(await writes(), [], "old gesture must not seek next track");
  const mobileVolume = page
    .getByRole("dialog")
    .getByRole("slider", { name: "Громкость" });
  const vb = await mobileVolume.boundingBox();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: vb.x + vb.width * 0.3, y: vb.y + 22 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: vb.x + vb.width * 0.65, y: vb.y + 22 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.waitForTimeout(100);
  assert.ok(
    Math.abs((await page.evaluate(() => window.__audio.volume)) - 0.65) < 0.04,
    "touch volume must change sound level",
  );
  if (process.env.AERO_TEST_SCREENSHOT)
    await page.screenshot({ path: process.env.AERO_TEST_SCREENSHOT });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: desktop/mobile preview, time updates during drag, single release commit, keyboard, touch release, cancellation, track switch, no runtime errors",
  );
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
