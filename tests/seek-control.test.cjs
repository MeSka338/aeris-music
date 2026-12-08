const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./helpers/load-typescript.cjs");
const { createHookHarness } = require("./helpers/hook-harness.cjs");

function setup() {
  const hooks = createHookHarness();
  const commits = [];
  const node = (type, props) => ({ type, props });
  const { SeekControl } = createLoader(
    {
      react: hooks.react,
      "react/jsx-runtime": { jsx: node, jsxs: node },
      "@/shared/ui/RangeSlider": { RangeSlider: "slider" },
      "@/shared/lib/format": { formatTime: (time) => String(time) },
      "./SeekControl.module.scss": { default: {} },
    },
    { window: { setTimeout: () => 1, clearTimeout() {} } },
  )("src/features/seek-track/ui/SeekControl/SeekControl.tsx");
  const props = {
    currentTime: 12,
    duration: 230,
    onCommit: (time) => commits.push(time),
  };
  const input = {
    getBoundingClientRect: () => ({ left: 0, width: 240 }),
    focus() {},
    setPointerCapture() {},
    hasPointerCapture: () => true,
    releasePointerCapture() {},
  };
  const pointer = (clientX, clientY = 10, pointerType = "mouse") => ({
    currentTarget: input,
    clientX,
    clientY,
    pointerType,
    pointerId: 1,
    isPrimary: true,
    button: 0,
    preventDefault() {},
  });
  function render(time = props.currentTime) {
    props.currentTime = time;
    const root = hooks.render(() => SeekControl(props));
    hooks.flushEffects();
    const findSlider = (node) => {
      if (node?.type === "slider") return node.props;
      const children = node?.props?.children;
      for (const child of Array.isArray(children) ? children : [children]) {
        if (child && typeof child === "object") {
          const slider = findSlider(child);
          if (slider) return slider;
        }
      }
    };
    return findSlider(root);
  }
  return { render, pointer, commits };
}

test("seek pointer preview survives time updates and release until media confirmation", () => {
  const app = setup();
  app.render().onPointerDown(app.pointer(20));
  app.render().onPointerMove(app.pointer(160));
  const preview = app.render().value;
  assert.ok(preview > 150);
  assert.deepEqual(app.commits, []);
  assert.equal(app.render(12).value, preview);
  app.render().onPointerUp(app.pointer(160));
  app.render().onLostPointerCapture();
  assert.equal(app.render().value, preview);
  assert.deepEqual(app.commits, [preview]);
  app.render(preview + 0.2);
  assert.equal(app.render().value, preview + 0.2);
});

test("seek keyboard commits once on release; escape and vertical touch cancel", () => {
  const app = setup();
  app.render().onKeyDown({ key: "ArrowRight" });
  app.render().onChange({ currentTarget: { value: "50" } });
  assert.deepEqual(app.commits, []);
  app.render().onKeyUp({ key: "ArrowRight" });
  app.render().onBlur();
  assert.deepEqual(app.commits, [50]);
  app.render(50);
  app.render();
  app.render().onKeyDown({ key: "ArrowRight" });
  app.render().onChange({ currentTarget: { value: "60" } });
  app.render().onKeyDown({ key: "Escape", preventDefault() {} });
  assert.equal(app.render().value, 50);
  app.render().onPointerDown(app.pointer(20, 10, "touch"));
  app.render().onPointerMove(app.pointer(21, 40, "touch"));
  app.render().onPointerUp(app.pointer(21, 40, "touch"));
  assert.deepEqual(app.commits, [50]);
  assert.equal(app.render().value, 50);
});
