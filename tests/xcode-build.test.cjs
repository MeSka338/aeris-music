const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

async function fixture(t, mode, configuration = "debug") {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "aeris-xcode-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const projectDir = path.join(root, "src-tauri/gen/apple");
  await fs.mkdir(path.join(projectDir, ".tauri"), { recursive: true });
  const server = path.join(projectDir, ".tauri/cli-options-server.json");
  const cliPath = path.join(root, "cli.cjs");
  await fs.writeFile(
    cliPath,
    `
    const fs = require("node:fs");
    const args = process.argv.slice(2);
    const server = ${JSON.stringify(server)};
    const mode = ${JSON.stringify(mode)};
    fs.appendFileSync("calls.jsonl", JSON.stringify(args) + "\\n");
    if (args[1] === "xcode-script") {
      if (mode === "compiler") { console.error("ld: Undefined symbols for architecture arm64"); process.exit(23); }
      if (!fs.existsSync(server) || fs.readFileSync(server, "utf8") === "stale") {
        console.error("failed to read cli-options-server.json; Tauri CLI session is not running"); process.exit(1);
      }
      console.log("Rust build completed"); process.exit(0);
    }
    if (mode === "frontend") { console.error("Frontend compilation failed"); process.exit(7); }
    fs.writeFileSync(server, "temporary-session");
    setInterval(() => {}, 1000);
  `,
  );
  if (mode === "live") await fs.writeFile(server, "existing-dev-session");
  if (mode === "stale") await fs.writeFile(server, "stale");
  const { buildFromXcode } = await import(
    pathToFileURL(path.resolve("scripts/xcode-build.mjs"))
  );
  const status = await buildFromXcode({
    projectDir,
    configuration,
    args: ["--platform", "iOS", "arm64"],
    cliPath,
    timeoutMs: 2000,
  });
  const calls = (await fs.readFile(path.join(root, "calls.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map(JSON.parse);
  return { status, calls, server };
}

test("Xcode bootstraps a missing CLI session, retries and removes its helper connection", async (t) => {
  const { status, calls, server } = await fixture(t, "missing");
  assert.equal(status, 0);
  assert.deepEqual(
    calls.map((args) => args[1]),
    ["xcode-script", "build", "xcode-script"],
  );
  assert.ok(calls[1].includes("--open"));
  assert.ok(calls[1].includes("--debug"));
  await assert.rejects(fs.access(server), { code: "ENOENT" });
});
test("existing hot-reload session is reused and its connection is preserved", async (t) => {
  const { status, calls, server } = await fixture(t, "live");
  assert.equal(status, 0);
  assert.equal(calls.length, 1);
  assert.equal(await fs.readFile(server, "utf8"), "existing-dev-session");
});
test("stale sessions are replaced and Release uses a release helper", async (t) => {
  const { status, calls } = await fixture(t, "stale", "release");
  assert.equal(status, 0);
  assert.equal(calls[1].includes("--debug"), false);
});
test("real linker errors retain their exit status and do not start a helper", async (t) => {
  const { status, calls } = await fixture(t, "compiler");
  assert.equal(status, 23);
  assert.equal(calls.length, 1);
});
test("frontend errors fail the build without pretending the session is ready", async (t) => {
  const { status, calls } = await fixture(t, "frontend");
  assert.equal(status, 1);
  assert.equal(calls.length, 2);
});
