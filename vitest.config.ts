import { configDefaults, defineConfig } from "vitest/config";

const ignoredDirectories = [
  "**/.local/**",
  "**/coverage/**",
  "**/dist/**",
  "**/jams/**",
];
const testFiles = "{src,tests}/**/*.{test,spec}.ts";

export default defineConfig({
  test: {
    include: [testFiles],
    exclude: [...configDefaults.exclude, ...ignoredDirectories],
    passWithNoTests: false,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        testFiles,
        "**/*.d.ts",
        "**/node_modules/**",
        ...ignoredDirectories,
      ],
    },
  },
});
