import { readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function hasLiveSession(file, connect = net.createConnection) {
  let address;
  try {
    const info = JSON.parse(await readFile(file, "utf8"));
    address = new URL(`tcp://${info.addr}`);
  } catch (error) {
    if (
      error.code === "ENOENT" ||
      error instanceof SyntaxError ||
      error.code === "ERR_INVALID_URL"
    )
      return false;
    throw error;
  }
  if (
    !address.port ||
    !["127.0.0.1", "localhost", "[::1]"].includes(address.hostname)
  )
    return false;
  return new Promise((resolve, reject) => {
    const socket = connect({
      host: address.hostname.replace(/^\[|\]$/g, ""),
      port: Number(address.port),
    });
    const finish = (live) => {
      socket.destroy();
      resolve(live);
    };
    socket.setTimeout(500);
    socket.once("connect", () => finish(true));
    socket.once("error", (error) => {
      if (error.code === "EPERM" || error.code === "EACCES") {
        socket.destroy();
        reject(error);
      } else finish(false);
    });
    socket.once("timeout", () => finish(false));
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    if (await hasLiveSession(process.argv[2])) {
      console.error(
        "error: A Tauri iOS session is already running for this project. Use Run in Xcode, or stop that terminal session before starting another ios:dev, ios:build or ios:check command. The existing connection has been preserved.",
      );
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(
      `error: Could not check the existing Tauri session: ${error.message}`,
    );
    process.exitCode = 1;
  }
}
