export default {
  // Correctness checks; Prettier owns formatting, CSS Modules retain camelCase.
  extends: ["stylelint-config-recommended-scss"],
  ignoreFiles: [
    "node_modules/**",
    "dist/**",
    "src-tauri/**",
    ".tools/**",
    ".pnpm-store/**",
    // Unmodified third-party Eric Meyer reset.
    "src/app/styles/reset.scss",
  ],
  overrides: [
    {
      // Intentionally empty stylesheet slots required by docs/architecture.md.
      files: [
        "src/features/edit-track/ui/TrackMetadataFields/TrackMetadataFields.module.scss",
        "src/features/music-import/ui/ImportHeader/ImportHeader.module.scss",
        "src/widgets/music-downloader/ui/DownloadDraftEditor/DownloadDraftEditor.module.scss",
      ],
      rules: { "no-empty-source": null },
    },
  ],
};
