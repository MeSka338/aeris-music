const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const sourceRoot = path.resolve(__dirname, "../src");
function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
const files = walk(sourceRoot);
const code = files.filter((file) => /\.tsx?$/.test(file));
const layers = ["shared", "entities", "features", "widgets", "pages", "app"];
const parts = (file) => path.relative(sourceRoot, file).split(path.sep);
function slice(file) {
  const [layer, name] = parts(file);
  return ["entities", "features", "widgets", "pages"].includes(layer)
    ? `${layer}/${name}`
    : null;
}
function sharedPackage(file) {
  const [layer, segment, name] = parts(file);
  return layer === "shared" && ["ui", "lib"].includes(segment)
    ? path.join(sourceRoot, layer, segment, name)
    : null;
}
function resolve(file, specifier) {
  const base = specifier.startsWith("@/")
    ? path.join(sourceRoot, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(file), specifier)
      : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find(
    (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
  );
}
const imports = new Map(
  code.map((file) => {
    const parsed = ts.createSourceFile(
      file,
      fs.readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const dependencies = [];
    function visit(node) {
      const specifier =
        ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
          ? node.moduleSpecifier
          : ts.isCallExpression(node) &&
              node.expression.kind === ts.SyntaxKind.ImportKeyword
            ? node.arguments[0]
            : null;
      if (specifier && ts.isStringLiteral(specifier)) {
        dependencies.push({
          specifier: specifier.text,
          target: resolve(file, specifier.text),
        });
      }
      ts.forEachChild(node, visit);
    }
    visit(parsed);
    return [file, dependencies];
  }),
);

test("FSD imports point downwards and enter other slices through public APIs", () => {
  const violations = [];
  for (const [file, dependencies] of imports) {
    for (const { specifier, target } of dependencies) {
      if (!target || !/\.tsx?$/.test(target)) continue;
      const fromLayer = parts(file)[0],
        toLayer = parts(target)[0];
      const fromSlice = slice(file),
        toSlice = slice(target);
      if (layers.includes(fromLayer) && layers.includes(toLayer)) {
        if (layers.indexOf(toLayer) > layers.indexOf(fromLayer)) {
          violations.push(
            `${path.relative(sourceRoot, file)} imports a higher layer: ${specifier}`,
          );
        }
        if (
          fromSlice &&
          toSlice &&
          fromLayer === toLayer &&
          fromSlice !== toSlice
        ) {
          violations.push(`${fromSlice} imports its sibling ${toSlice}`);
        }
      }
      if (
        toSlice &&
        fromSlice !== toSlice &&
        target !== path.join(sourceRoot, toSlice, "index.ts")
      ) {
        violations.push(
          `${path.relative(sourceRoot, file)} bypasses the public API: ${specifier}`,
        );
      }
      const shared = sharedPackage(target);
      if (
        shared &&
        shared !== sharedPackage(file) &&
        target !== path.join(shared, "index.ts")
      ) {
        violations.push(
          `${path.relative(sourceRoot, file)} bypasses a shared library API: ${specifier}`,
        );
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("each component has its own directory, stylesheet and public entry", () => {
  for (const file of code.filter(
    (file) => file.endsWith(".tsx") && path.basename(file) !== "main.tsx",
  )) {
    const name = path.basename(file, ".tsx");
    assert.equal(path.basename(path.dirname(file)), name, file);
    for (const required of [`${name}.module.scss`, "index.ts"]) {
      assert.ok(
        fs.existsSync(path.join(path.dirname(file), required)),
        `${file}: missing ${required}`,
      );
    }
    for (const { specifier } of imports.get(file)) {
      if (!specifier.endsWith(".module.scss")) continue;
      assert.equal(
        path.resolve(path.dirname(file), specifier),
        path.join(path.dirname(file), `${name}.module.scss`),
        `${file} must own its stylesheet`,
      );
    }
  }
});

test("public APIs do not introduce module import cycles", () => {
  const visited = new Set(),
    active = new Set();
  function visit(file, trail) {
    assert.ok(
      !active.has(file),
      `Import cycle: ${[...trail, file].map((p) => path.relative(sourceRoot, p)).join(" -> ")}`,
    );
    if (visited.has(file)) return;
    active.add(file);
    for (const { target } of imports.get(file) || []) {
      if (target && imports.has(target)) visit(target, [...trail, file]);
    }
    active.delete(file);
    visited.add(file);
  }
  for (const file of code) visit(file, []);
});
