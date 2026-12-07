import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, open, readFile, rm, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(import.meta.url);
const missingSession =
  /failed to connect to the Tauri CLI|failed to read[^\n]*cli-options-server/;

export async function buildFromXcode({
  projectDir,
  configuration = "debug",
  args,
  cliPath = require.resolve("@tauri-apps/cli/tauri.js"),
  timeoutMs = 120_000,
}) {
  const root = path.resolve(projectDir, "../../..");
  const serverFile = path.join(projectDir, ".tauri/cli-options-server.json");
  const temporary = await mkdtemp(path.join(tmpdir(), "aeris-xcode-"));
  const children = new Set();
  let ownedServer;
  const previousServer = await readFile(serverFile, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const terminate = (child, signal = "SIGTERM") => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  const start = async (cliArgs, log) => {
    const output = await open(log, "w");
    const child = spawn(process.execPath, [cliPath, ...cliArgs], {
      cwd: root,
      env: process.env,
      detached: true,
      stdio: ["ignore", output.fd, output.fd],
    });
    children.add(child);
    // Attach handlers before closing the descriptor (the process can exit immediately).
    child.result = new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => resolve(code ?? 1));
    });
    await output.close();
    return child;
  };
  const onSignal = (signal) => {
    for (const child of children) terminate(child, "SIGKILL");
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  const onInterrupt = () => onSignal("SIGINT");
  const onTerminate = () => onSignal("SIGTERM");
  process.on("SIGINT", onInterrupt);
  process.on("SIGTERM", onTerminate);
  try {
    const buildLog = path.join(temporary, "rust.log");
    const first = await start(["ios", "xcode-script", ...args], buildLog);
    let status = await first.result;
    let output = await readFile(buildLog, "utf8");
    if (status === 0 || !missingSession.test(output)) {
      process.stdout.write(output);
      return status;
    }

    console.log(
      "note: Starting a temporary Tauri session for this Xcode build (bundled frontend).",
    );
    const helperLog = path.join(temporary, "session.log");
    const started = Date.now();
    const helperArgs = ["ios", "build", "--open", "--ci", "--no-sign"];
    if (configuration.toLowerCase() !== "release") helperArgs.push("--debug");
    // --open prepares the frontend and options server, without running a nested
    // xcodebuild. The helper is stopped as soon as this Rust build completes.
    const helper = await start(helperArgs, helperLog);
    let ready = false;
    while (Date.now() - started < timeoutMs) {
      if (helper.exitCode !== null || helper.signalCode !== null) break;
      try {
        if ((await stat(serverFile)).mtimeMs >= started - 1000) {
          const connection = await readFile(serverFile, "utf8");
          if (connection === previousServer) {
            await delay(100);
            continue;
          }
          ownedServer = connection;
          ready = true;
          break;
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      await delay(100);
    }
    if (!ready) {
      process.stdout.write(await readFile(helperLog, "utf8"));
      console.error(
        "error: Could not start the temporary Tauri session. See the frontend/session error above.",
      );
      return 1;
    }
    const retry = await start(["ios", "xcode-script", ...args], buildLog);
    status = await retry.result;
    output = await readFile(buildLog, "utf8");
    process.stdout.write(output);
    return status;
  } finally {
    for (const child of children) terminate(child);
    await Promise.race([
      Promise.allSettled([...children].map((child) => child.result)),
      delay(2000, undefined, { ref: false }),
    ]);
    for (const child of children) terminate(child, "SIGKILL");
    // Never delete connection details written by a different dev/build session.
    if (ownedServer) {
      try {
        if ((await readFile(serverFile, "utf8")) === ownedServer)
          await unlink(serverFile);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    process.off("SIGINT", onInterrupt);
    process.off("SIGTERM", onTerminate);
    await rm(temporary, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    process.exitCode = await buildFromXcode({
      projectDir: process.env.PROJECT_DIR,
      configuration: process.env.CONFIGURATION,
      args: process.argv.slice(2),
    });
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  }
}
