const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./helpers/load-typescript.cjs");
const element = (type, props) => ({ type, props });
const styles = new Proxy({}, { get: (_, name) => String(name) });
function* nodes(node) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) yield* nodes(child);
    return;
  }
  yield node;
  yield* nodes(node.props?.children);
}
function setup(device) {
  let model;
  const components = {};
  const component = (name) => (components[name] = function Stub() {});
  const mocks = {
    "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: "fragment" },
    "@/entities/track": { TrackCover: component("TrackCover") },
    "../../model/useMusicPageModel": { useMusicPageModel: () => model },
    "@/features/music-import": { AddMusicModal: component("AddMusicModal") },
    "@/features/edit-track": { EditTrackModal: component("EditTrackModal") },
    "@/shared/ui/AppIcon": { AppIcon: component("AppIcon") },
    "@/shared/ui/Alert": { Alert: component("Alert") },
    "@/shared/ui/EmptyState": { EmptyState: component("EmptyState") },
    "../LibraryActions": { LibraryActions: component("LibraryActions") },
    "../AppPlayer": { AppPlayer: component("AppPlayer") },
    "@/widgets/library-sync": { SyncButton: component("SyncButton") },
    "@/widgets/music-downloader": {
      MusicDownloader: component("MusicDownloader"),
    },
    "../DesktopNavigation": {
      DesktopNavigation: component("DesktopNavigation"),
    },
    "@/shared/lib/format": { formatTime: () => "0:00" },
    "./MusicPage.module.scss": { __esModule: true, default: styles },
    "./DesktopNavigation.module.scss": { __esModule: true, default: styles },
  };
  const load = createLoader(mocks, { navigator: device });
  const { getPages } = load("src/pages/music/model/navigation.ts");
  const reload = () => {};
  const navigate = [];
  model = {
    library: { tracks: [], isLoading: true, reload },
    syncSession: { locked: false },
    collections: { playlists: [], favorites: [] },
    audio: {},
    page: "library",
    pages: getPages(),
    view: { category: "all" },
    query: "",
    searchOpen: false,
    categoryCounts: {},
    tracks: [],
    selected: new Set(),
    navigate: (page) => navigate.push(page),
  };
  const { MusicPage } = load("src/pages/music/ui/MusicPage/MusicPage.tsx");
  const { DesktopNavigation } = load(
    "src/pages/music/ui/DesktopNavigation/DesktopNavigation.tsx",
  );
  return {
    model,
    components,
    reload,
    navigate,
    render: () => MusicPage(),
    nav: () =>
      DesktopNavigation({
        ...model,
        playlists: [],
        onNavigate: model.navigate,
      }),
  };
}
const desktop = {
  userAgent: "Mozilla/5.0 Macintosh",
  platform: "MacIntel",
  maxTouchPoints: 0,
};

test("desktop navigation opens downloads and the mounted downloader survives page switches", () => {
  const app = setup(desktop);
  const nav = [...nodes(app.nav())];
  const link = nav.find(
    (node) =>
      node.type === "button" && node.props.children?.[1] === "Скачать музыку",
  );
  assert.ok(link);
  link.props.onClick();
  assert.deepEqual(app.navigate, ["downloads"]);
  let tree = [...nodes(app.render())];
  let downloader = tree.find(
    (node) => node.type === app.components.MusicDownloader,
  );
  assert.ok(downloader);
  assert.equal(downloader.props.isActive, false);
  assert.equal(downloader.props.onLibraryChange, app.reload);
  app.model.page = "downloads";
  app.model.syncSession.locked = true;
  tree = [...nodes(app.render())];
  downloader = tree.find(
    (node) => node.type === app.components.MusicDownloader,
  );
  assert.equal(downloader.props.isActive, true);
  assert.equal(downloader.props.libraryLocked, true);
  assert.equal(
    tree.find((node) => node.props?.className === "downloads").props.hidden,
    false,
  );
  app.model.page = "library";
  tree = [...nodes(app.render())];
  assert.ok(tree.find((node) => node.type === app.components.MusicDownloader));
  assert.equal(
    tree.find((node) => node.props?.className === "downloads").props.hidden,
    true,
  );
  assert.ok(
    tree.find((node) => node.type === "nav"),
    "narrow desktop keeps an alternate navigation",
  );
});

for (const device of [
  { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5 },
  { userAgent: "iPad", platform: "iPad", maxTouchPoints: 5 },
  {
    userAgent: "Mozilla/5.0 Macintosh",
    platform: "MacIntel",
    maxTouchPoints: 5,
  },
])
  test(`iOS never mounts downloader or renders download navigation (${device.platform}, ${device.userAgent})`, () => {
    const app = setup(device);
    const tree = [...nodes(app.render()), ...nodes(app.nav())];
    assert.equal(
      tree.some((node) => node.type === app.components.MusicDownloader),
      false,
    );
    assert.equal(
      tree.some(
        (node) =>
          node.type === "button" &&
          node.props.children?.[1] === "Скачать музыку",
      ),
      false,
    );
    assert.equal(
      tree.some(
        (node) => node.type === "nav" && node.props.className === "navigation",
      ),
      false,
    );
  });
