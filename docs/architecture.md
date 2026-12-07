# Frontend architecture

The frontend follows the layer, slice, segment and public API rules in [Feature-Sliced Design](https://feature-sliced.design/docs/reference). The component directory convention below is a project rule in addition to FSD.

## Layers and ownership

- `app`: application bootstrap, providers and global styles.
- `pages/music`: the music page and its page-specific navigation, collection state and action sheets. It composes widgets and features.
- `widgets/library-sync`: the sync button and the panel that composes connection/review, devices and recovery.
- `widgets/music-library`, `widgets/music-downloader`, `widgets/music-player`, `widgets/app-sidebar`: independent application blocks.
- `features/library-sync`: connection, pairing, comparison, conflict resolution and transfer progress.
- `features/manage-sync-devices`: inspecting and forgetting paired devices.
- `features/restore-track`: inspecting recovery records and restoring a track.
- `features/select-tracks`, `features/seek-track`, `features/edit-track`, `features/music-import`: individual user actions.
- `entities/sync-session`: session DTOs, native sync API, context and provider shared by the sync features.
- `entities/track`: track DTOs, library/download/recovery APIs, covers, library state and playback state. Playback depends on the track domain and therefore lives here rather than in Shared.
- `shared/ui`: reusable UI without application-domain dependencies.
- `shared/lib`: independent libraries for files, formatting and generic hooks.

## Dependencies and public APIs

Imports may point down the layer hierarchy: `app → pages → widgets → features → entities → shared`. Sibling slices do not import each other. Features coordinate through lower-layer entities or through composition in a widget/page.

Every slice exposes an explicit `index.ts`. External consumers import `@/entities/track`, `@/features/library-sync` or `@/widgets/library-sync`, not internal files. Inside a slice, use relative imports and avoid importing its own public barrel. Shared UI components and libraries have separate public entries, such as `@/shared/ui/Modal` and `@/shared/lib/format`.

Native requests and side effects belong to `api` and `model`; visual components consume model hooks. Generic formatters live in `shared/lib/format`, not in a UI directory.

## Component directories

Every React component, including internal components and providers, has this structure:

```text
ui/ComponentName/
  ComponentName.tsx
  ComponentName.module.scss
  index.ts
```

A provider may instead live under `model/ProviderName/`. Components import their own CSS module. They do not import a sibling component's stylesheet. Components without local visual rules, such as context providers and SVG glyphs, retain a documented stylesheet slot without adding artificial styles or DOM wrappers.

Shared presentation patterns can be composed through reusable UI or library mixins; component-specific selectors stay with their owner. Page-wide theme and basic element rules remain on the page root.

## Verification

```sh
pnpm test:architecture
pnpm test
pnpm build
```

The architecture tests check upward imports, sibling-slice imports, bypassed public APIs, component directory/style ownership and module cycles. They complement review of the business boundaries; they do not infer a slice's meaning from its name.
