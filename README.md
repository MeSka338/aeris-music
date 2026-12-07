# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

# aeris-music

Frontend layers, public APIs and component directories are documented in [architecture](docs/architecture.md). Run `pnpm test:architecture` to check the boundaries.

## YouTube downloads

The downloader package and Deno runtime are installed in `.tools` and are intentionally kept out of Git. To set them up in a fresh checkout, use Python 3 and install Deno 2.3 or newer for your platform:

```sh
python3 -m pip install --target .tools/yt-dlp -r requirements-downloader.txt
```

On macOS Apple Silicon, put the Deno executable at `.tools/deno/deno`. The app uses that project-local runtime when downloading from YouTube.

## iOS development in Xcode

Before building or running from Xcode, start the Tauri development session and keep it running:

```sh
pnpm tauri ios dev --open --host
```

Select the computer's Wi-Fi address when prompted. This command starts Vite, opens Xcode and provides the local Tauri service used by the **Build Rust Code** phase.

If Xcode reports `failed to read .../.tauri/cli-options-server.json`, restart this development session before pressing Run again. Do not run a separate `tauri ios build` alongside an open dev session for this checkout; after a standalone build, restart `ios dev` to restore Xcode's connection.
