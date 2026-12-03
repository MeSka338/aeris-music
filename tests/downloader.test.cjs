const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the real component handlers with controlled hooks and Tauri IPC.
function harness(file, exportName, mocks = {}) {
  const slots = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
      return [slots[slot], (value) => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
    },
    useRef(initial) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = { current: initial };
      return slots[slot];
    },
    useEffect() {},
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports,
    crypto: { randomUUID: () => 'test-session' },
    require(name) {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return require(name);
      if (name in mocks) return mocks[name];
      if (name.endsWith('.scss')) return { default: {} };
      return new Proxy({}, { get: (_, property) => String(property) });
    },
  });
  return (props = {}) => { cursor = 0; return exports[exportName](props); };
}
function nodes(element) {
  if (!element || typeof element !== 'object') return [];
  return [element, ...[element.props?.children].flat(Infinity).flatMap(nodes)];
}
function find(element, predicate) {
  const found = nodes(element).find(predicate);
  assert.ok(found, 'Expected element was rendered');
  return found;
}
const button = (element, text) => find(element, (node) => node.props?.children === text && typeof node.props.onClick === 'function');
const queue = (element) => find(element, (node) => node.props?.items && node.props.onSave);
const flush = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
function item(id, status = 'ready') {
  return { id, title: `Song ${id}`, status, percent: status === 'ready' ? 100 : 0,
    error: status === 'failed' ? 'Private video' : null, coverPath: null,
    track: status === 'ready' ? { id, title: `Song ${id}`, artist: 'Artist', album: null, genre: null } : null };
}
function setup({ save, listenerError } = {}) {
  const result = deferred();
  const calls = { downloads: [], saves: [], discards: [], unlisten: 0 };
  let notify;
  const render = harness('src/widgets/music-downloader/ui/MusicDownloader.tsx', 'MusicDownloader', {
    '@/entities/track/api/downloader': {
      listenYoutubeDownloadProgress: async (callback) => {
        if (listenerError) throw new Error(listenerError);
        notify = callback;
        return () => { calls.unlisten++; };
      },
      downloadYoutube: (...args) => { calls.downloads.push(args); return result.promise; },
      saveYoutubeTrack: async (...args) => { calls.saves.push(args); return save?.(...args); },
      discardYoutubeDownload: async (...args) => { calls.discards.push(args); },
    },
  });
  find(render(), (node) => node.props?.label === 'Ссылка на трек или плейлист').props.onChange({ target: { value: 'https://youtube.com/playlist?list=test' } });
  const start = () => find(render(), (node) => node.props?.icon === 'upload' && typeof node.props.onClick === 'function').props.onClick();
  return { render, start, calls, result, notify: (event) => notify(event) };
}

test('playlist progress keeps every entry and does not import before confirmation', async () => {
  const app = setup();
  app.start();
  app.start();
  await flush();
  assert.equal(app.calls.downloads.length, 1);
  const entries = [item('0', 'queued'), item('1', 'queued'), item('2', 'queued')];
  app.notify({ sessionId: 'other-session', items: entries, item: null });
  assert.equal(queue(app.render()).props.items.length, 0);
  app.notify({ sessionId: 'test-session', items: entries, item: null });
  app.notify({ sessionId: 'test-session', items: null, item: { ...entries[0], status: 'downloading', percent: 42 } });
  assert.equal(queue(app.render()).props.items[0].percent, 42);
  app.result.resolve({ items: [item('0'), item('1', 'failed'), item('2')] });
  await flush();
  const modal = queue(app.render());
  assert.equal(modal.props.items.length, 3);
  assert.equal(modal.props.items[1].error, 'Private video');
  assert.equal(modal.props.isDownloading, false);
  assert.equal(app.calls.saves.length, 0);
  assert.equal(app.calls.unlisten, 1);
});

test('deleting a draft removes its files and excludes it from later saves', async () => {
  const app = setup();
  app.start();
  await flush();
  app.result.resolve({ items: [item('0'), item('1'), item('2', 'failed')] });
  await flush();
  await queue(app.render()).props.onRemove('0');
  assert.deepEqual(app.calls.discards[0], ['test-session', '0']);
  assert.equal(queue(app.render()).props.items[0].status, 'removed');
  queue(app.render()).props.onChange({ ...item('1'), track: { ...item('1').track, title: 'Edited title', album: 'New album' }, customCoverPath: '/chosen/cover.png' });
  queue(app.render()).props.onSave();
  await flush();
  assert.equal(app.calls.saves.length, 1);
  assert.equal(app.calls.saves[0][1], '1');
  assert.equal(app.calls.saves[0][2].title, 'Edited title');
  assert.equal(app.calls.saves[0][2].album, 'New album');
  assert.equal(app.calls.saves[0][3], '/chosen/cover.png');
  assert.equal(queue(app.render()).props.items[1].status, 'saved');
});

test('a save error does not stop other tracks and retry excludes successful tracks', async () => {
  let fail = true;
  const app = setup({ save: (_, id) => { if (id === '0' && fail) throw new Error('Disk full'); } });
  app.start();
  await flush();
  app.result.resolve({ items: [item('0'), item('1'), item('2')] });
  await flush();
  queue(app.render()).props.onSave();
  queue(app.render()).props.onSave();
  await flush();
  assert.equal(app.calls.saves.length, 3);
  assert.deepEqual(app.calls.saves.map((args) => args[1]), ['2', '1', '0']);
  assert.match(queue(app.render()).props.items[0].error, /Disk full/);
  assert.equal(queue(app.render()).props.items[1].status, 'saved');
  assert.equal(queue(app.render()).props.items[2].status, 'saved');
  fail = false;
  queue(app.render()).props.onSave();
  await flush();
  assert.equal(app.calls.saves.length, 4);
  assert.equal(app.calls.saves[3][1], '0');
});

test('closing during download only minimizes; closing afterward deletes unsaved drafts', async () => {
  const app = setup();
  app.start();
  await flush();
  queue(app.render()).props.onClose();
  await flush();
  assert.equal(app.calls.discards.length, 0);
  button(app.render(), 'Показать ход скачивания').props.onClick();
  app.result.resolve({ items: [item('0')] });
  await flush();
  queue(app.render()).props.onClose();
  await flush();
  assert.deepEqual(app.calls.discards, [['test-session']]);
  assert.equal(app.calls.saves.length, 0);
  assert.equal(button(app.render(), 'Скачать музыку').props.disabled, false);
});

test('listener failure leaves a closable modal and resets downloading state', async () => {
  const app = setup({ listenerError: 'Cannot subscribe' });
  app.start();
  await flush();
  assert.equal(app.calls.downloads.length, 0);
  assert.equal(queue(app.render()).props.isDownloading, false);
  queue(app.render()).props.onClose();
  await flush();
  assert.equal(button(app.render(), 'Скачать музыку').props.disabled, false);
});

test('editor draft save bypasses all library mutations', async () => {
  const mutations = [];
  let saved;
  let updated;
  const values = { title: '  Edited  ', artist: ' Artist ', album: ' Album ', genre: '' };
  const render = harness('src/features/edit-track/ui/EditTrackModal.tsx', 'EditTrackModal', {
    'react-hook-form': { useForm: () => ({ register: () => ({}), reset() {}, formState: { errors: {} }, handleSubmit: (callback) => () => callback(values) }) },
    '@/entities/track/api/library': {
      updateTrackMetadata: () => mutations.push('metadata'),
      updateTrackCover: () => mutations.push('cover'),
    },
  });
  const element = render({ track: item('0').track, onClose() {}, onUpdated: (track) => { updated = track; }, onSave: async (metadata) => { saved = metadata; return { ...item('0').track, ...metadata }; } });
  await find(element, (node) => node.type === 'form').props.onSubmit();
  assert.equal(saved.title, 'Edited');
  assert.equal(saved.genre, null);
  assert.equal(updated.album, 'Album');
  assert.deepEqual(mutations, []);
});
