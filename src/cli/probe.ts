import { execFileSync } from "node:child_process";
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseProbe } from "../core/probe.js";
import { CliError, hasCode, readAt } from "./diagnostics.js";

export async function runProbe(base: string) {
  const input = "probe.json";
  const stat = await readAt(input, () => lstat(input));
  if (!stat.isFile() || stat.size > 8192) {
    throw new CliError(
      1,
      "invalid-probe-input",
      "Expected a regular probe.json file up to 8 KiB.",
    );
  }
  const bytes = await readAt(input, () => readFile(input));
  let raw: string;
  try {
    raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new CliError(1, "invalid-utf8", "Expected UTF-8 in probe.json.");
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new CliError(1, "invalid-json", "Invalid JSON in probe.json.");
  }
  let pages: ReturnType<typeof parseProbe>;
  try {
    pages = parseProbe(data);
  } catch {
    throw new CliError(
      1,
      "invalid-probe-input",
      "Invalid probe row or collection in probe.json.",
    );
  }

  // Framework Mode needs an app root outside node_modules. Resolve only the
  // installed Kit's dependencies, even with pnpm's isolated dependency layout.
  const work = await mkdtemp(join(tmpdir(), "silicon-jam-"));
  try {
    await cp(new URL("../web/", import.meta.url), work, { recursive: true });
    await writeFile(
      join(work, "package.json"),
      JSON.stringify({ private: true, type: "module" }),
    );
    await writeFile(join(work, input), JSON.stringify({ base, pages }));
    await mkdir(join(work, "node_modules", "@react-router"), {
      recursive: true,
    });
    for (const name of [
      "@react-router/dev",
      "react",
      "react-dom",
      "react-router",
      "vite",
    ]) {
      const manifest = import.meta.resolve(`${name}/package.json`);
      await symlink(
        dirname(fileURLToPath(manifest)),
        join(work, "node_modules", name),
        "junction",
      );
    }
    const router = new URL(
      "bin.cjs",
      import.meta.resolve("@react-router/dev/package.json"),
    );
    execFileSync(process.execPath, [fileURLToPath(router), "build"], {
      cwd: work,
      env: { NODE_ENV: "production", SystemRoot: process.env.SystemRoot },
      stdio: "inherit",
      timeout: 120_000,
    });

    // Refuse to follow links or overwrite an existing output directory.
    try {
      await mkdir("probe-site");
    } catch (error) {
      if (hasCode(error, "EEXIST")) {
        throw new CliError(
          1,
          "output-exists",
          "The probe-site directory already exists.",
        );
      }
      if (!(
        error instanceof Error &&
        "syscall" in error &&
        error.syscall === "mkdir"
      )) {
        throw error;
      }
      throw new CliError(
        3,
        "output-create-failed",
        "Could not create the output directory. Check permissions and filesystem availability.",
        "probe-site",
      );
    }
    // Router puts documents under the basename and Vite puts assets alongside it.
    // Publish only the requested documents and assets, omitting the SPA fallback.
    const client = join(work, "build/client");
    for (const path of ["/", ...pages.map((page) => page.path)]) {
      await cp(
        join(client, base, path, "index.html"),
        join("probe-site", path, "index.html"),
        { force: false, errorOnExist: true },
      );
    }
    await cp(join(client, "assets"), "probe-site/assets", {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
