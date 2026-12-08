import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const mode = process.argv[2];
const write = process.argv.includes("--write");
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
let failed = false;
function run(command, args) {
  console.log(`\n> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    stdio: "inherit",
    cwd: root,
    // Windows requires cmd.exe for the package manager's .cmd launcher.
    // Only fixed internal pnpm script names are passed through this shell.
    shell: process.platform === "win32" && command === pnpm,
  });
  if (result.error) console.error(result.error.message);
  if (result.error || result.status !== 0) failed = true;
}
function which(command) {
  const result = spawnSync(command, ["--version"], { encoding: "utf8" });
  return !result.error && result.status === 0;
}
function clangFormat() {
  if (which("clang-format")) return "clang-format";
  if (process.platform === "darwin") {
    const result = spawnSync("xcrun", ["--find", "clang-format"], {
      encoding: "utf8",
    });
    if (result.status === 0) return result.stdout.trim();
  }
  return "clang-format";
}
const shellFiles = readdirSync("scripts")
  .filter((file) => file.endsWith(".sh"))
  .map((file) => `scripts/${file}`);
const nativeFiles = [
  "src-tauri/ios/NativeAudio.mm",
  "tests/native-audio-ios.mm",
];
if (mode === "check" || mode === "lint") {
  // Run every check even if an earlier check fails.
  const checks =
    mode === "lint"
      ? ["lint:frontend", "lint:styles", "lint:rust"]
      : ["format:check", "lint", "typecheck", "test", "test:rust", "build"];
  for (const script of checks) run(pnpm, ["run", script]);
} else if (mode === "format" || mode === "format:check") {
  run(pnpm, ["exec", "prettier", write ? "--write" : "--check", "."]);
  run("cargo", [
    "fmt",
    "--manifest-path",
    "src-tauri/Cargo.toml",
    ...(write ? [] : ["--", "--check"]),
  ]);
} else if (mode === "shell") {
  if (process.platform === "win32") {
    console.log(
      "SKIP: ShellCheck/shfmt require a POSIX environment (use WSL).",
    );
  } else {
    run("shellcheck", ["--external-sources", ...shellFiles]);
    run("shfmt", [write ? "-w" : "-d", "-i", "2", ...shellFiles]);
  }
} else if (mode === "native-format") {
  run(clangFormat(), [
    write ? "-i" : "--dry-run",
    ...(write ? [] : ["--Werror"]),
    ...nativeFiles,
  ]);
} else if (mode === "native-analyze") {
  if (process.platform !== "darwin") {
    console.log(
      "SKIP: iOS static analysis requires macOS and the Xcode iPhoneSimulator SDK.",
    );
  } else {
    const sdk = spawnSync(
      "xcrun",
      ["--sdk", "iphonesimulator", "--show-sdk-path"],
      { encoding: "utf8" },
    );
    if (sdk.status !== 0) {
      console.error(sdk.stderr || "iPhoneSimulator SDK is unavailable");
      failed = true;
    } else {
      run("xcrun", [
        "--sdk",
        "iphonesimulator",
        "clang++",
        "--analyze",
        "-fobjc-arc",
        "-fblocks",
        "-target",
        "arm64-apple-ios15.0-simulator",
        "-isysroot",
        sdk.stdout.trim(),
        "-Xanalyzer",
        "-analyzer-output=text",
        "-o",
        "/dev/null",
        "src-tauri/ios/NativeAudio.mm",
      ]);
    }
  }
} else {
  console.error(`Unknown quality mode: ${mode}`);
  failed = true;
}
process.exitCode = failed ? 1 : 0;
