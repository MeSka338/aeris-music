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
  coverFileName: `cover-${i}.svg`,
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
        convertFileSrc: (path) =>
          path.includes("/covers/")
            ? `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#174d46"/><circle cx="512" cy="512" r="300" fill="#6ee7cf"/></svg>')}`
            : "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=",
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
        window.__audio = this;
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
  const openingDialog = page.getByRole("dialog");
  assert.ok(
    await openingDialog.evaluate((element) =>
      element
        .getAnimations()
        .some((animation) =>
          animation.animationName?.includes("expand-player"),
        ),
    ),
    "expanded player slides up on opening",
  );
  await openingDialog.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  await openingDialog
    .getByRole("button", { name: "Закрыть", exact: true })
    .click();
  assert.equal(
    await openingDialog.count(),
    1,
    "chevron close keeps player mounted during exit",
  );
  assert.equal(await openingDialog.getAttribute("data-closing"), "true");
  await openingDialog.waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "Открыть плеер: Midnight City", exact: true })
    .filter({ visible: true })
    .click();
  await openingDialog.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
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

  await page.waitForFunction(
    () => navigator.mediaSession.metadata?.artwork?.[0]?.sizes === "1024x1024",
  );
  assert.equal(
    await dialogArtworkCount(),
    1,
    "resolved artwork remains visible",
  );
  async function dialogArtworkCount() {
    return page
      .getByRole("dialog")
      .locator('[class*="playerArtwork"] [aria-hidden="false"] img')
      .count();
  }
  async function swipeOn(locator, dx, dy, duringDrag) {
    const rect = await locator.boundingBox();
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    for (let step = 1; step <= 8; step++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + (dx * step) / 8, y: y + (dy * step) / 8 }],
      });
    }
    if (duringDrag) await duringDrag();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }
  assert.equal(
    await page
      .getByRole("navigation", { name: "Главная навигация", exact: true })
      .filter({ visible: true })
      .count(),
    0,
    "single mobile tab is removed",
  );
  const dialog = page.getByRole("dialog");
  const art = () => dialog.locator('[class*="playerArtwork"]');
  await reset();
  await swipeOn(
    dialog.getByRole("slider", { name: "Позиция воспроизведения" }),
    2,
    -65,
  );
  assert.deepEqual(
    await writes(),
    [],
    "vertical motion on seek must never commit",
  );
  await swipeOn(art(), -110, 0, async () => {
    const viewport = await art().boundingBox();
    const incoming = await art()
      .locator('[class*="slideRail"] > [aria-hidden="true"]')
      .last()
      .boundingBox();
    assert.ok(
      incoming.x < viewport.x + viewport.width,
      "next artwork enters during drag",
    );
    assert.ok(
      incoming.x > viewport.x,
      "current and next artwork share the viewport",
    );
    await dialog.getByRole("heading", { name: "Intro", exact: true }).waitFor();
  });
  await dialog
    .getByRole("heading", { name: "Sunset Lover", exact: true })
    .waitFor();
  await swipeOn(art(), 110, 0, async () => {
    const viewport = await art().boundingBox();
    const incoming = await art()
      .locator('[class*="slideRail"] > [aria-hidden="true"]')
      .first()
      .boundingBox();
    assert.ok(incoming.x < viewport.x, "previous artwork enters from the left");
    assert.ok(
      incoming.x + incoming.width > viewport.x,
      "previous artwork is visible during drag",
    );
  });
  await dialog.getByRole("heading", { name: "Intro", exact: true }).waitFor();
  await swipeOn(art(), 0, 48);
  assert.equal(await dialog.count(), 1, "short vertical drag springs back");
  await page.waitForTimeout(450);
  await swipeOn(art(), 0, -120);
  assert.equal(await dialog.count(), 1, "upward swipe must not dismiss");
  await dialog.evaluate((element) => {
    const filler = document.createElement("div");
    filler.dataset.scrollFixture = "true";
    filler.style.cssText = "height:600px;min-height:600px;flex-shrink:0";
    element.firstElementChild.append(filler);
  });
  await swipeOn(art(), 0, -120);
  await page.waitForFunction(
    () => document.querySelector("dialog").scrollTop > 0,
  );
  await swipeOn(dialog.locator('[class*="titleViewport"]'), 0, 130);
  assert.equal(
    await dialog.count(),
    1,
    "downward gesture within scrolled content must scroll first",
  );
  await dialog.evaluate((element) => {
    element.querySelector("[data-scroll-fixture]").remove();
    element.scrollTop = 0;
  });
  await swipeOn(art(), 0, 125);
  assert.equal(
    await dialog.count(),
    1,
    "dismissal stays mounted during its exit animation",
  );
  await dialog.waitFor({ state: "hidden" });
  const mini = page.locator('[class*="miniPlayer"]').filter({ visible: true });
  await swipeOn(mini, -100, 0, async () => {
    const viewport = await mini
      .locator('[class*="miniViewport"]')
      .boundingBox();
    const incoming = await mini
      .locator('[class*="slideRail"] > [aria-hidden="true"]')
      .last()
      .boundingBox();
    assert.ok(
      incoming.x < viewport.x + viewport.width,
      "next mini track enters during drag",
    );
    assert.ok(
      incoming.x > viewport.x,
      "mini track slides alongside the current track",
    );
  });
  await page
    .getByRole("button", { name: "Открыть плеер: Sunset Lover", exact: true })
    .filter({ visible: true })
    .waitFor();
  assert.equal(
    await dialog.count(),
    0,
    "swipe must not also open the mini player",
  );
  await swipeOn(mini, 100, 0);
  await page
    .getByRole("button", { name: "Открыть плеер: Intro", exact: true })
    .filter({ visible: true })
    .click();
  await dialog
    .getByRole("button", { name: "Следующий трек", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Следующий трек", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Следующий трек", exact: true })
    .click();
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
    { width: 667, height: 375 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(100);
    const bounds = await dialog.evaluate((element) => ({
      height: element.clientHeight,
      scroll: element.scrollHeight,
    }));
    assert.ok(
      bounds.scroll <= bounds.height + 1,
      `player must fit ${JSON.stringify(viewport)}: ${JSON.stringify(bounds)}`,
    );
    const volumeBounds = await dialog
      .getByRole("slider", { name: "Громкость" })
      .boundingBox();
    assert.ok(
      volumeBounds.y >= 0 &&
        volumeBounds.y + volumeBounds.height <= viewport.height,
      "volume is visible without scrolling",
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  if (process.env.AERO_TEST_SCREENSHOT)
    await page.screenshot({ path: process.env.AERO_TEST_SCREENSHOT });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: desktop/mobile preview, time updates during drag, single release commit, keyboard, touch release, cancellation, track switch, vertical seek protection, track swipes, spring threshold, small-screen layout, no runtime errors",
  );
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
