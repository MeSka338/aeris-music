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

Run/Build works directly in Xcode with a bundled frontend. If no Tauri session is running, the **Build Rust Code** script temporarily starts `tauri ios build --open`, prepares the frontend, compiles Rust, then stops its helper. There is no nested Xcode build or dependency on a running Vite server.

For hot reload on iPhone, run `pnpm ios:dev` and keep that terminal open. Choose the computer's Wi-Fi address when prompted. Xcode reuses this session. `pnpm ios:build` opens Xcode with a bundled build session; `pnpm ios:check` builds for the simulator without signing.

The `ios:*` launchers refuse to start a second session while one is live. This prevents a second build from overwriting and deleting the connection file of a running development session. Use Run in Xcode, or stop the existing terminal session before launching a different mode. If an old session has already lost its connection file, stop it once before building again.

Rust/compiler/linker errors retain their original diagnostics; they do not trigger session recovery.

## iOS audio

On iOS, playback uses `src-tauri/ios/NativeAudio.mm` (AVAudioPlayer), built into the Rust library by `build.rs`. The UI sends commands through `native_audio` and receives authoritative `native-audio-state` snapshots. Neighboring files are prepared ahead of time; the native queue, repeat, remote controls, interruption handling and Now Playing metadata continue independently of the WebView. `UIBackgroundModes: audio` is required. Desktop/browser playback continues to use HTML audio.

With an iOS simulator already booted, run `pnpm test:ios-audio` to test the native implementation using generated WAV files in an isolated test app. It verifies playback, prepared switching latency, full-size artwork, Now Playing playback rate, interruptions, automatic advancement and repeat. The script removes its test app afterward.
