# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

# aeris-music

## YouTube downloads

The downloader package and Deno runtime are installed in `.tools` and are intentionally kept out of Git. To set them up in a fresh checkout, use Python 3 and install Deno 2.3 or newer for your platform:

```sh
python3 -m pip install --target .tools/yt-dlp -r requirements-downloader.txt
```

On macOS Apple Silicon, put the Deno executable at `.tools/deno/deno`. The app uses that project-local runtime when downloading from YouTube.
