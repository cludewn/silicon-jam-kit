import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";
import moduleBoundaries from "./scripts/eslint/module-boundaries.mjs";

const kitTypeScript = [
  "src/**/*.ts",
  "src/web/**/*.tsx",
  "tests/**/*.ts",
  "vitest.config.ts",
];
const nodeTypeScript = [
  "src/cli/**/*.ts",
  "src/**/*.{test,spec}.ts",
  "tests/**/*.ts",
  "vitest.config.ts",
];

export default defineConfig(
  globalIgnores(["**/.local/", "**/coverage/", "**/dist/", "**/jams/"]),
  {
    files: ["**/*.{js,mjs,cjs}", ...kitTypeScript],
    extends: [js.configs.recommended],
  },
  {
    files: kitTypeScript,
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        project: "./src/tsconfig.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["src/web/**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: { project: "./src/web/tsconfig.json" },
    },
  },
  {
    files: nodeTypeScript,
    languageOptions: {
      parserOptions: { project: "./tsconfig.json" },
    },
  },
  {
    files: ["src/{core,cli,web}/**/*.{ts,tsx}"],
    plugins: { kit: { rules: { "module-boundaries": moduleBoundaries } } },
    rules: { "kit/module-boundaries": "error" },
  },
  {
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          globals: [
            "process",
            "Buffer",
            "global",
            "window",
            "document",
            "fetch",
            "console",
          ],
          checkGlobalObject: true,
        },
      ],
    },
  },
  prettier,
);
