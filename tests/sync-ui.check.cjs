// Run against a Vite server: PLAYWRIGHT_MODULE=/path/to/playwright node tests/sync-ui.check.cjs
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const url = process.env.AERO_TEST_URL || "http://127.0.0.1:1422";
async function mock(context, role) {
  await context.addInitScript(
    ({ role }) => {
      window.isTauri = true;
      const callbacks = new Map(),
        listeners = new Map();
      let number = 0;
      const song = {
        id: "a",
        title: "Location",
        artist: "Playboi Carti",
        album: "Playboi Carti",
        genre: null,
        duration: 180,
        audio: {
          hash: "a".repeat(64),
          size: 1024,
          extension: "mp3",
          kind: "music",
        },
        cover: null,
      };
      const comparison = {
        peerId: "known",
        decisions: { fields: {}, matches: [] },
        local: {
          deviceId: "phone",
          name: "iPhone",
          revision: 1,
          tracks: [song],
          playlists: [],
          favorites: [],
        },
        remote: {
          deviceId: "mac",
          name: "Mac",
          revision: 1,
          tracks: [{ ...song, title: "Playboi Carti - Location" }],
          playlists: [],
          favorites: [],
        },
      };
      let collections = { favorites: [], playlists: [] };
      let collectionsRevision = 0;
      let state = {
        sessionId: "",
        sequence: 0,
        stage: "idle",
        role,
        peerName: null,
        qr: null,
        qrSvg: null,
        expiresAt: null,
        plan: null,
        completed: 0,
        total: 0,
        message: null,
        locked: false,
      };
      const set = (patch) => {
        state = { ...state, ...patch, sequence: state.sequence + 1 };
        for (const [id, l] of listeners) {
          if (l.event === "sync-state")
            callbacks.get(l.handler)?.({
              event: l.event,
              id,
              payload: structuredClone(state),
            });
        }
        return structuredClone(state);
      };
      window.__syncMock = { set, get: () => state, comparison, requests: [] };
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener: (_, id) => listeners.delete(id),
      };
      window.__TAURI_INTERNALS__ = {
        transformCallback: (fn) => {
          const id = ++number;
          callbacks.set(id, fn);
          return id;
        },
        unregisterCallback: (id) => callbacks.delete(id),
        metadata: {
          currentWebview: { label: "main" },
          currentWindow: { label: "main" },
        },
        invoke: async (cmd, args) => {
          window.__syncMock.requests.push(cmd);
          if (cmd === "plugin:event|listen") {
            const id = ++number;
            listeners.set(id, args);
            return id;
          }
          if (cmd === "plugin:event|unlisten") {
            listeners.delete(args.eventId);
            return;
          }
          if (cmd === "get_tracks") return [];
          if (cmd === "initialize_collections" || cmd === "get_collections")
            return {
              ...structuredClone(collections),
              revision: collectionsRevision,
            };
          if (cmd === "save_collections") {
            if (args.expectedRevision !== collectionsRevision)
              throw new Error("Библиотека изменилась. Обновите коллекции.");
            collections = args.collections;
            collectionsRevision++;
            return {
              ...structuredClone(collections),
              revision: collectionsRevision,
            };
          }
          if (cmd === "sync_get_state") return structuredClone(state);
          if (cmd === "sync_get_peers")
            return [
              { id: "other", name: "Другой компьютер" },
              { id: "known", name: role === "host" ? "iPhone" : "Mac" },
            ];
          if (cmd === "sync_get_comparison") return structuredClone(comparison);
          if (cmd === "sync_prepare")
            return set({
              sessionId: "host-session",
              stage: "waiting",
              qr: "aero-sync:test",
              qrSvg:
                '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="white"/><path d="M10 10h60v60H10zM130 10h60v60h-60zM10 130h60v60H10zM90 90h70v30H90zM100 140h70v40h-70z" fill="black"/></svg>',
              expiresAt: Math.floor(Date.now() / 1000) + 120,
            });
          if (cmd === "sync_connect") {
            window.__syncMock.lastConnectPeerId = args.peerId;
            return set({
              sessionId: "client-session",
              stage: "review",
              peerName: "Mac",
              plan: {
                result: comparison.local,
                conflicts: [
                  {
                    id: "title",
                    title: "Location",
                    field: "Название",
                    local: "Location",
                    remote: "Playboi Carti - Location",
                    deletion: false,
                  },
                ],
                candidates: [],
                toLocal: [],
                toRemote: [],
                addedLocal: 0,
                addedRemote: 0,
                changed: 1,
                removed: 0,
              },
            });
          }
          if (cmd === "sync_decide") {
            comparison.decisions = args.decisions;
            const plan = { ...state.plan, conflicts: [] };
            set({ plan });
            return plan;
          }
          if (cmd === "sync_start") {
            set({
              stage: "transferring",
              locked: true,
              total: 1000,
              completed: 400,
            });
            return;
          }
          if (cmd === "sync_cancel") {
            set({ stage: "cancelled", locked: false });
            return;
          }
          if (cmd === "sync_resume") {
            set({
              stage: "transferring",
              locked: true,
              total: 1000,
              completed: 500,
            });
            return;
          }
          if (cmd === "sync_pause") return;
          if (cmd === "sync_forget") return;
          throw new Error("Unmocked command: " + cmd);
        },
      };
    },
    { role },
  );
}
(async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
    headless: true,
  });
  const errors = [];
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await mock(desktop, "host");
  const page = await desktop.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page
    .getByRole("button", { name: "Синхронизация по Wi-Fi", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Синхронизация по Wi-Fi",
    exact: true,
  });
  assert.equal(
    await dialog.getByRole("button", { name: "Восстановление" }).count(),
    0,
  );
  await dialog
    .getByRole("button", { name: "Подготовить соединение", exact: true })
    .click();
  await dialog
    .getByRole("img", { name: "QR-код для сопряжения с iPhone" })
    .waitFor();
  await page.screenshot({ path: "/private/tmp/aero-sync-desktop.png" });
  await page.evaluate(() =>
    window.__syncMock.set({
      stage: "connected",
      peerName: "iPhone",
      qr: null,
      qrSvg: null,
      message: "Проверьте изменения на iPhone",
    }),
  );
  await dialog
    .getByText("Проверьте изменения на iPhone", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Закрыть синхронизацию", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Синхронизация по Wi-Fi", exact: true })
    .click();
  await dialog
    .getByText("Проверьте изменения на iPhone", { exact: true })
    .waitFor();
  await desktop.close();
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await mock(mobile, "client");
  const phone = await mobile.newPage();
  phone.on("pageerror", (e) => errors.push(e.message));
  await phone.goto(url);
  await phone
    .getByRole("button", { name: "Синхронизация по Wi-Fi", exact: true })
    .click();
  await phone
    .getByRole("button", { name: "Подключиться: Mac", exact: true })
    .click();
  const panel = phone.getByRole("dialog", {
    name: "Синхронизация по Wi-Fi",
    exact: true,
  });
  await panel
    .getByRole("heading", { name: "Проверьте изменения", exact: true })
    .waitFor();
  assert.equal(
    await panel
      .getByRole("button", { name: "Сначала разрешите конфликты" })
      .isDisabled(),
    true,
  );
  await phone.screenshot({
    path: "/private/tmp/aero-sync-mobile-conflict.png",
  });
  await panel.getByRole("button", { name: /IPHONE Location/ }).click();
  await panel
    .getByRole("button", { name: "Начать синхронизацию", exact: true })
    .waitFor();
  for (const width of [320, 390, 760, 761, 1440]) {
    await phone.setViewportSize({ width, height: 900 });
    assert.equal(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
      `dialog overflow at ${width}`,
    );
  }
  await phone.setViewportSize({ width: 390, height: 844 });
  await panel
    .getByRole("button", { name: "Начать синхронизацию", exact: true })
    .click();
  await panel
    .getByRole("heading", { name: "Передаём музыку", exact: true })
    .waitFor();
  await phone.evaluate(() =>
    window.__syncMock.set({
      stage: "interrupted",
      message: "Соединение прервано",
      locked: true,
    }),
  );
  await panel
    .getByRole("button", { name: "Начать сравнение заново", exact: true })
    .click();
  await panel
    .getByRole("heading", { name: "Проверьте изменения", exact: true })
    .waitFor();
  assert.equal(
    await phone.evaluate(() => window.__syncMock.lastConnectPeerId),
    "known",
    "recomparison must reconnect to the current peer, not the first saved device",
  );
  await phone.evaluate(() =>
    window.__syncMock.set({ stage: "interrupted", locked: true }),
  );
  await panel.getByRole("button", { name: "Продолжить", exact: true }).click();
  await panel
    .getByRole("heading", { name: "Передаём музыку", exact: true })
    .waitFor();
  await phone.evaluate(() => window.__syncMock.set({ stage: "confirming" }));
  assert.equal(
    await panel
      .getByRole("button", { name: "Закрыть синхронизацию", exact: true })
      .isDisabled(),
    true,
  );
  await phone.keyboard.press("Escape");
  assert.equal(await panel.count(), 1);
  await phone.evaluate(() =>
    window.__syncMock.set({
      stage: "completed",
      message: "Коллекции синхронизированы",
      locked: false,
    }),
  );
  await panel.getByRole("heading", { name: "Всё синхронизировано" }).waitFor();
  await panel.getByRole("button", { name: "Устройства", exact: true }).click();
  await panel
    .getByRole("button", { name: "Забыть устройство", exact: true })
    .first()
    .waitFor();
  assert.deepEqual(errors, []);
  await mobile.close();
  await browser.close();
  console.log(
    "PASS: host QR, persisted session UI, client preview/conflict decision, transfer/interruption/resume/commit states, current-peer reconnection, device states, responsive 320–1440, no runtime errors",
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
