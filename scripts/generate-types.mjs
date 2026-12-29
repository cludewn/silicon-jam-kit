import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { compile } from "json-schema-to-typescript";
import { format, resolveConfig } from "prettier";

const root = resolve(import.meta.dirname, "..");
const cwd = resolve(root, "schemas");
const target = resolve(root, "src/core/contracts.generated.ts");
// Compile one graph so shared references produce one declaration.
const properties = {};
for (const file of (await readdir(cwd)).sort()) {
  if (file === "common.schema.json" || !file.endsWith(".schema.json")) continue;
  properties[file.split(".")[0]] = { $ref: file };
}
const source = await compile(
  {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  },
  "Documents",
  {
    cwd,
    $refOptions: { resolve: { http: false } },
    bannerComment:
      "// Generated from schemas/ by pnpm generate:types. Do not edit.",
    format: false,
  },
);
const output = await format(source, {
  ...(await resolveConfig(target)),
  filepath: target,
});
if (process.argv.includes("--check")) {
  if (output !== (await readFile(target, "utf8"))) {
    throw new Error("Outdated competition types. Run pnpm generate:types.");
  }
} else {
  await writeFile(target, output);
}
