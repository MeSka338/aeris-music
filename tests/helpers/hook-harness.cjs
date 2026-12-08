// Deterministic hook adapter for model tests, including dependency cleanup.
// It does not simulate React rendering, scheduling or StrictMode.
function createHookHarness() {
  const slots = [];
  let cursor = 0;
  let pending = [];
  const changed = (before, next) =>
    !before ||
    !next ||
    before.length !== next.length ||
    next.some((v, i) => !Object.is(v, before[i]));
  function effect(run, deps) {
    const index = cursor++;
    const previous = slots[index];
    if (changed(previous?.deps, deps)) {
      pending.push(() => {
        previous?.cleanup?.();
        slots[index] = { deps, cleanup: run() };
      });
    }
  }
  return {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots))
          slots[index] = typeof initial === "function" ? initial() : initial;
        return [
          slots[index],
          (value) => {
            slots[index] =
              typeof value === "function" ? value(slots[index]) : value;
          },
        ];
      },
      useRef(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = { current: initial };
        return slots[index];
      },
      useMemo(compute, deps) {
        const index = cursor++;
        if (changed(slots[index]?.deps, deps))
          slots[index] = { deps, value: compute() };
        return slots[index].value;
      },
      useCallback(callback, deps) {
        const index = cursor++;
        if (changed(slots[index]?.deps, deps))
          slots[index] = { deps, value: callback };
        return slots[index].value;
      },
      useEffect: effect,
      useLayoutEffect: effect,
    },
    render(hook) {
      cursor = 0;
      return hook();
    },
    flushEffects() {
      const current = pending;
      pending = [];
      current.forEach((run) => run());
    },
    unmount() {
      slots.forEach((slot) => slot?.cleanup?.());
    },
  };
}
module.exports = { createHookHarness };
