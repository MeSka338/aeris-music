import js from "@eslint/js";
import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";

// TypeScript's existing strict/noUnused checks remain authoritative.
export default [
  {
    ignores: [
      "node_modules/**",
      ".pnpm-store/**",
      ".tools/**",
      ".codegraph/**",
      "src-tauri/**",
      "dist/**",
      "dist-ssr/**",
      "target/**",
      "build/**",
      "public/**",
    ],
  },
  {
    files: ["src/**/*.{ts,tsx}", "vite.config.ts"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "@typescript-eslint": tseslint.plugin, "react-hooks": hooks },
    rules: {
      ...tseslint.configs.recommended.reduce(
        (rules, config) => ({ ...rules, ...config.rules }),
        {},
      ),
      "@typescript-eslint/no-unused-vars": "off", // Already enforced by tsc.
      "@typescript-eslint/no-explicit-any": "warn",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: ["scripts/**/*.{mjs,cjs,js}", "tests/**/*.cjs", "*.mjs"],
    languageOptions: {
      globals: Object.fromEntries(
        [
          "console",
          "process",
          "Buffer",
          "URL",
          "URLSearchParams",
          "setTimeout",
          "setImmediate",
          "queueMicrotask",
          "clearTimeout",
          "setInterval",
          "clearInterval",
          "fetch",
          "structuredClone",
          "require",
          "module",
          "__dirname",
          "window",
          "document",
          "navigator",
          "Event",
          "EventTarget",
          "CustomEvent",
          "HTMLElement",
          "HTMLInputElement",
          "HTMLMediaElement",
          "Audio",
          "Image",
          "performance",
          "localStorage",
          "requestAnimationFrame",
          "cancelAnimationFrame",
          "getComputedStyle",
          "MediaMetadata",
          "MutationObserver",
          "ResizeObserver",
          "matchMedia",
          "crypto",
        ].map((name) => [name, "readonly"]),
      ),
    },
    rules: js.configs.recommended.rules,
  },
];
