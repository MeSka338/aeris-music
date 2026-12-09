const test = require("node:test");
const assert = require("node:assert/strict");
const { createHookHarness } = require("./helpers/hook-harness.cjs");
const { createLoader } = require("./helpers/load-typescript.cjs");

function setup({ reduced = false } = {}) {
  const harness = createHookHarness();
  const element = new EventTarget();
  element.scrollTop = 0;
  const ref = { current: element };
  const timers = new Map();
  let closed = 0;
  let timerId = 0;
  const { useSheetDismiss } = createLoader(
    { react: harness.react },
    {
      window: { innerHeight: 844 },
      matchMedia: () => ({ matches: reduced }),
      setTimeout: (callback) => {
        timers.set(++timerId, callback);
        return timerId;
      },
      clearTimeout: (id) => timers.delete(id),
    },
  )("src/shared/lib/hooks/useSheetDismiss.ts");
  const render = () => {
    const result = harness.render(() =>
      useSheetDismiss(ref, true, () => closed++),
    );
    harness.flushEffects();
    return result;
  };
  return { harness, timers, render, closed: () => closed };
}

test("close request keeps the sheet mounted for its exit and ignores repeated clicks", () => {
  const state = setup();
  const sheet = state.render();
  sheet.requestClose();
  sheet.requestClose();
  const closing = state.render();
  assert.equal(closing.closing, true);
  assert.equal(closing.dragging, false);
  assert.equal(closing.offset, 844);
  assert.equal(state.closed(), 0);
  assert.equal(state.timers.size, 1);
  [...state.timers.values()][0]();
  assert.equal(state.closed(), 1);
  state.harness.unmount();
});

test("unmount cancels a pending close callback", () => {
  const state = setup();
  state.render().requestClose();
  state.harness.unmount();
  assert.equal(state.timers.size, 0);
  assert.equal(state.closed(), 0);
});

test("reduced motion closes immediately without scheduling an animation", () => {
  const state = setup({ reduced: true });
  state.render().requestClose();
  assert.equal(state.closed(), 1);
  assert.equal(state.timers.size, 0);
  state.harness.unmount();
});
