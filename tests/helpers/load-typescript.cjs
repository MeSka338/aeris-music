const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

// Load actual application modules with isolated platform/hook adapters.
function createLoader(mocks = {}, globals = {}) {
  const cache = new Map();
  function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    vm.runInNewContext(
      source,
      {
        ...globals,
        exports,
        require(name) {
          if (Object.hasOwn(mocks, name)) return mocks[name];
          if (!name.startsWith("."))
            throw new Error(`Missing test adapter for ${name} in ${file}`);
          return load(path.resolve(path.dirname(file), `${name}.ts`));
        },
      },
      { filename: file },
    );
    return exports;
  }
  return load;
}
module.exports = { createLoader };
