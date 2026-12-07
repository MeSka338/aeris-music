# Manual Wi-Fi library sync

## User flow

Open Sync on the computer and choose **Prepare connection**. On iPhone, scan its QR inside the app. A QR is a one-use invitation valid for two minutes; the computer stops waiting after ten minutes without a connection. Camera access is requested only when the user chooses Scan. The computer and phone must be on the same local network; guest networks, VPN routes and firewalls may isolate them.

The phone controls review and start. Both apps must stay open. The next connection uses system Bonjour to locate the remembered computer, authenticates it with its pinned certificate and uses a Keychain token. Discovery is started only by the user's Connect/Resume action. If discovery is unavailable or the computer's address changes, scan a new QR. **Copy connection code** on the host and **Paste connection code** on iPhone offer an alternative when camera access is unavailable. Treat that one-use code as private.

Review includes incoming tracks for each side, metadata updates, deletions, playlist/favorite changes, conflicts and possible duplicate recordings. Identical audio files with different metadata are one song. Independently downloaded different files remain separate unless the user confirms a match and chooses an audio version. Candidate suggestions require normalized title and artist equality and duration difference ≤3 seconds; manual search allows other matches. This is not acoustic fingerprint recognition.

One-sided field edits since the last confirmed common snapshot propagate automatically. Two different edits of the same field require an explicit choice. Deletions require a choice even when the remaining copy is unchanged. For first-time pairing, absence means a new track, not a deletion. Independently created playlists remain separate even if names match. Playlist membership uses a three-way set merge; conflicting reorders and renames need decisions.

Library mutations are blocked during a prepared transfer. Playback continues; deleting the current track stops it after commit. Replacing audio leaves the current playback source intact until the next switch, and future playback uses the chosen version. Downloading into staging and folder-only exports remain possible; saving staged downloads to the library waits for sync to finish.

Pause, loss of Wi-Fi, native iOS suspension and app exit leave a journal and received blocks. Resume is manual. If changes have already committed on either device, cancellation is rejected and the user must resume confirmation. The host can stop accepting connections without abandoning that journal. A stale review requires starting comparison again; its old decisions are not applied to changed revisions.

## Storage and compatibility

SQLite `library.sqlite3` is the authoritative library after upgrade. `library.json` is imported once, preserving existing IDs, all edited metadata and audio paths. `library.before-sync-migration.json` preserves the old bytes. The browser's `aero.mobile.collections.v1` value is imported through `initialize_collections` once, with its backup retained in SQLite and the original localStorage value left in place. Subsequent collection reads/writes go through native commands; browser preview retains its localStorage fallback.

The SQLite database stores a transactional library snapshot, schema version, device identity, per-peer baselines, sync journal, asset index and recovery records. All writers use the same repository gate and native sync lock. Existing track IPC DTOs are preserved. Secret tokens and TLS private keys are stored in Apple Keychain; certificates and endpoint metadata are public pairing records.

Audio and cover files are immutable after import. A replacement gets a new path; old paths remain available for recovery. Deleted/replaced entries appear under **Recovery**. Restoring a replacement archives the current version first. Recovery has no automatic purge in v1. Temporary interrupted blocks reside in `sync-staging/<session-id>`; they are not published as library tracks.

Do not edit `library.json` to change the live library after migration. Use the app/native commands. Downgrading is not automatic: the preserved JSON is the pre-upgrade snapshot and does not contain subsequent SQLite edits. Unknown future database schema versions are rejected instead of overwritten.

## Implementation

- `repository`: serialized native access, SQLite transactions, migration, collection IPC and recovery.
- `sync/model` and `sync/merge`: clock-independent three-way merge and decision validation.
- `sync/storage`: SHA-256 asset indexing, path/symlink containment, disk preflight, durable 4 MiB blocks, checksum verification, idempotent apply and transactional confirmation.
- `sync/discovery`: Apple's system DNS-SD/Bonjour API (no raw multicast implementation).
- `sync/transport`: temporary HTTPS endpoint, pinned self-signed TLS certificate, one-time QR bootstrap, Keychain peer authentication, authenticated manifest/block operations and session coordinator.
- `entities/sync-session`: shared session provider, IPC adapter and sync DTOs.
- `features/library-sync`, `features/manage-sync-devices` and `features/restore-track`: independent sync, device and recovery actions; `widgets/library-sync` composes their UI. See [frontend architecture](architecture.md).

The `sync/transport.rs` facade exposes the existing IPC-facing API; its modules separate server lifecycle, RPC handling, pairing/client connections, transfer coordination and cover previews. The coordinator names the prepare, copy, apply and confirm stages explicitly. `sync/storage` separates snapshots/validation, asset indexing, resumable blocks and transactional commits. `sync/merge` separates identity reconciliation, track fields and collections. UI sections and model hooks belong to their feature slices; the `SyncPanel` shell lives in `widgets/library-sync`. Each component has its own directory, CSS module and public entry. The QR countdown only updates the pairing view.

The applied journal phase commits in the same SQLite transaction as the library and durable applied marker. Status and cancellation also consult that marker to recover journals left by older versions. Resuming verifies and publishes a complete staging file, or reindexes a file renamed before an interruption.

Protocol v1 is a single authenticated JSON RPC endpoint over HTTPS. Binary blocks use base64 and are bounded at 4 MiB; request bodies are bounded at 16 MiB. Only hashes in the approved result can be transferred; remote clients cannot request filesystem paths. Cover previews are restricted to active cover hashes and ≤4 MiB. TLS validation is never disabled. Outbound connections are limited to local/private addresses, and system proxies are bypassed.

A transfer locks revisions, stages/checks all missing assets, commits the computer, commits the phone, then confirms. It does not claim distributed atomicity across a network outage: an applied-but-unconfirmed journal remains recoverable and repeat requests are idempotent. Baselines, confirmation markers, journal removal and unlocking commit transactionally. A peer can be forgotten only after its pending session is resolved.

IPC: `sync_get_state`, `sync_get_peers`, `sync_prepare`, `sync_connect`, `sync_get_comparison`, `sync_decide`, `sync_preview_cover`, `sync_start`, `sync_pause`, `sync_resume`, `sync_cancel`, `sync_forget`; `initialize_collections`, `get_collections`, `save_collections`, `get_recovery`, `restore_track`. `sync-state` events carry a session ID and monotonic sequence. `library-changed` refreshes collection views and player metadata. Current state is queryable independently of event delivery.

## Verification

Use Node ≥22.12 with the installed Vite version:

```sh
pnpm build
node --test tests/*.test.cjs
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo check --manifest-path src-tauri/Cargo.toml --target aarch64-apple-ios-sim
pnpm tauri ios build --debug --target aarch64-sim --no-sign --ci
```

Rust tests use temporary libraries, never the personal collection. The HTTPS integration test uses real TLS and local sockets, with an in-memory substitute only for Keychain; it checks authorization, one-use pairing, bidirectional files, resumed offsets, commit, lost-confirmation recovery and repeat-sync idempotence. Socket access must be allowed by the execution environment.

UI state/viewport checks (install Playwright separately or set `PLAYWRIGHT_MODULE` to an available Playwright module):

```sh
pnpm dev --host 127.0.0.1 --port 1422
AERO_TEST_URL=http://127.0.0.1:1422 node tests/sync-ui.check.cjs
```

The UI check uses mocked Tauri IPC and covers host QR, review, conflicts, progress, interruption, resume, confirmation, devices/recovery and widths 320–1440. It does not prove camera or local-network permissions work on a physical iPhone.

Before shipping, run the real Mac/iPhone acceptance pass: pair by camera, copy different tracks in both directions, resolve edited titles, remove/restore a track, interrupt Wi-Fi and background the phone, resume, verify a second sync transfers nothing, and check Keychain persistence after both apps restart. Keep the pre-upgrade backup until that pass completes.
