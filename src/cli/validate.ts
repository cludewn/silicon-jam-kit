import type { BigIntStats } from "node:fs";
import { constants } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { deriveCompetition } from "../core/competition.js";
import {
  parseDocument,
  type Config,
  type ValidationResult,
} from "../core/index.js";
import { CliError, hasCode, readAt } from "./diagnostics.js";

const maxDocumentBytes = 3 * 1024 * 1024;
const maxTotalBytes = 64 * 1024 * 1024;
const maxDocuments = 4096;
const maxDirectoryEntries = 16384;

const identifier = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const jamId = /^(?!000$)(?:[0-9]{3}|[1-9][0-9]{3,})$/;
const stageId = /^(?!00$)(?:[0-9]{2}|[1-9][0-9]{2,})$/;
const reservedName = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
type Kind = Parameters<typeof parseDocument>[0];

function invalidPath(path: string, expected: string) {
  return new CliError(
    1,
    "invalid-record-path",
    `Expected ${expected}. Check the local competition file layout.`,
    path,
  );
}

function safeName(
  name: string,
  pattern: RegExp,
  parent: string,
  json: boolean,
) {
  const id = json && name.endsWith(".json") ? name.slice(0, -5) : name;
  if (
    (json && id === name) ||
    /[^a-z0-9.-]/.test(name) ||
    !pattern.test(id) ||
    reservedName.test(name)
  ) {
    throw invalidPath(
      parent,
      json
        ? "JSON files with portable record names"
        : "portable record directory names",
    );
  }
  return id;
}

function named(names: string[], name: string, parent: string) {
  // Detect alternate spellings even on a filesystem which distinguishes them.
  if (
    names.some(
      (item) =>
        item !== name && item.toLowerCase().replace(/[ .]+$/, "") === name,
    )
  ) {
    throw invalidPath(parent + name, "the exact record name and spelling");
  }
  return names.includes(name);
}

function unwrap<T>(result: ValidationResult<T>, document?: string): T {
  if (result.ok) return result.value;
  const { code, path, message, document: record } = result.errors[0];
  throw new CliError(
    1,
    code,
    message + " Correct the local data and run pnpm jam validate again.",
    record ?? document,
    path,
  );
}

function sameStat(first: BigIntStats, current: BigIntStats) {
  return (
    first.dev === current.dev &&
    first.ino === current.ino &&
    first.mode === current.mode &&
    first.nlink === current.nlink &&
    first.size === current.size &&
    first.mtimeNs === current.mtimeNs &&
    first.ctimeNs === current.ctimeNs
  );
}

function changed(path: string) {
  return new CliError(
    3,
    "record-changed",
    "The path changed during validation. Retry with a stable competition directory.",
    path,
  );
}

class Records {
  documents = 0;
  private bytes = 0;
  private entries = 0;
  private readonly directories = new Map<string, BigIntStats>();

  constructor(private readonly root: string) {}

  private async inspect(path: string, directory: boolean, logical: string) {
    const stat = await lstat(path, { bigint: true });
    if (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n) {
      throw invalidPath(
        logical,
        directory ? "a real directory" : "a regular file with one link",
      );
    }
    if ((await realpath(path)) !== path) {
      throw invalidPath(logical, "a path without links or aliases");
    }
    return stat;
  }

  private async verifyPath(
    logical: string,
    expected: BigIntStats,
    target: string,
  ) {
    const path = join(this.root, logical);
    try {
      if (
        !sameStat(expected, await lstat(path, { bigint: true })) ||
        (await realpath(path)) !== path
      ) {
        throw changed(target);
      }
    } catch (error) {
      if (hasCode(error, "ENOENT") || hasCode(error, "ENOTDIR")) {
        throw changed(target);
      }
      throw error;
    }
  }

  private async verifyAncestors(logical: string) {
    if (!logical) return;
    // Check the previously listed directories from the competition root down.
    // The checks and filesystem operations are separate and can still race.
    const segments = logical.split("/");
    for (let depth = 0; depth < segments.length; depth++) {
      const path = segments.slice(0, depth).join("/");
      const directory = this.directories.get(path);
      if (!directory) throw new Error("Record directory was not listed.");
      await this.verifyPath(path, directory, logical);
    }
  }

  async names(logical: string) {
    const target = logical || ".";
    const path = join(this.root, logical);
    return readAt(target, async () => {
      await this.verifyAncestors(logical);
      const initial = await this.inspect(path, true, target);
      const directory = await opendir(path);
      try {
        // Node's Dir does not expose a handle stat. Check the path before
        // consuming any entries and once more before using the names.
        await this.verifyAncestors(logical);
        await this.verifyPath(logical, initial, target);
        const names: string[] = [];
        for (
          let entry = await directory.read();
          entry;
          entry = await directory.read()
        ) {
          if (++this.entries > maxDirectoryEntries) {
            throw new CliError(
              1,
              "input-limit-exceeded",
              `Expected at most ${maxDirectoryEntries} directory entries in inspected directories.`,
              target,
            );
          }
          names.push(entry.name);
        }
        await this.verifyAncestors(logical);
        await this.verifyPath(logical, initial, target);
        this.directories.set(logical, initial);
        return names.sort();
      } finally {
        await directory.close();
      }
    });
  }

  async document<K extends Kind>(kind: K, logical: string) {
    return unwrap(parseDocument(kind, await this.text(logical)), logical);
  }

  async text(logical: string) {
    if (++this.documents > maxDocuments) {
      throw new CliError(
        1,
        "input-limit-exceeded",
        `Expected at most ${maxDocuments} JSON documents.`,
        logical,
      );
    }
    const path = join(this.root, logical);
    const bytes = await readAt(logical, async () => {
      await this.verifyAncestors(logical);
      const initial = await this.inspect(path, false, logical);
      if (initial.size > BigInt(maxDocumentBytes)) {
        throw new CliError(
          1,
          "input-limit-exceeded",
          "Expected a JSON file up to 3 MiB.",
          logical,
        );
      }
      const size = Number(initial.size);
      this.bytes += size;
      if (this.bytes > maxTotalBytes) {
        throw new CliError(
          1,
          "input-limit-exceeded",
          "Expected at most 64 MiB of JSON files in total.",
          logical,
        );
      }

      // Use one handle, compare its identity before consuming bytes, and
      // bound reads even when a file grows after the size check.
      const flags =
        constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0);
      const file = await open(path, flags);
      try {
        const opened = await file.stat({ bigint: true });
        if (
          !opened.isFile() ||
          opened.nlink !== 1n ||
          !sameStat(initial, opened)
        ) {
          throw changed(logical);
        }
        await this.verifyAncestors(logical);
        await this.verifyPath(logical, initial, logical);
        const buffer = Buffer.alloc(size + 1);
        let offset = 0;
        while (offset < buffer.length) {
          const { bytesRead } = await file.read(
            buffer,
            offset,
            buffer.length - offset,
            offset,
          );
          if (!bytesRead) break;
          offset += bytesRead;
        }
        if (
          offset !== size ||
          !sameStat(initial, await file.stat({ bigint: true }))
        ) {
          throw changed(logical);
        }
        await this.verifyAncestors(logical);
        await this.verifyPath(logical, initial, logical);
        return buffer.subarray(0, size);
      } finally {
        await file.close();
      }
    });
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    } catch {
      throw new CliError(
        1,
        "invalid-utf8",
        "Save the JSON document as valid UTF-8.",
        logical,
      );
    }
  }

  async collect(
    files: Record<string, unknown>,
    directory: string,
    kind: Kind,
    pattern: RegExp,
  ) {
    for (const name of await this.names(directory)) {
      safeName(name, pattern, directory, true);
      const path = directory + "/" + name;
      files[path] = await this.document(kind, path);
    }
  }
}

async function readJam(records: Records, root: string, config: Config) {
  const files: Record<string, unknown> = { "config.json": config };
  const names = await records.names(root);
  for (const name of ["jam.json", "progress.json"] as const) {
    if (named(names, name, root + "/")) {
      const path = root + "/" + name;
      files[path] = await records.document(
        name === "jam.json" ? "jam" : "progress",
        path,
      );
    }
  }

  for (const [directory, kind, pattern] of [
    ["twists", "twist", stageId],
    ["judgments", "judgment", identifier],
  ] as const) {
    if (named(names, directory, root + "/")) {
      await records.collect(files, root + "/" + directory, kind, pattern);
    }
  }

  if (named(names, "feedback", root + "/")) {
    const directory = root + "/feedback";
    for (const stage of await records.names(directory)) {
      safeName(stage, stageId, directory, false);
      await records.collect(
        files,
        directory + "/" + stage,
        "feedback",
        identifier,
      );
    }
  }

  if (named(names, "entries", root + "/")) {
    const directory = root + "/entries";
    for (const entry of await records.names(directory)) {
      safeName(entry, identifier, directory, false);
      const slot = directory + "/" + entry;
      if (named(await records.names(slot), "submissions", slot + "/")) {
        await records.collect(
          files,
          slot + "/submissions",
          "submission",
          stageId,
        );
      }
    }
  }

  unwrap(
    deriveCompetition(files, { source: "preview", scope: "partial" }),
    root,
  );
}

export async function validateLocal(directory: string) {
  const root = await readAt(".", () => realpath(directory));
  const records = new Records(root);
  const names = await records.names("");
  if (!named(names, "config.json", "")) {
    throw new CliError(
      1,
      "missing-record",
      "Run pnpm jam validate from the competition root containing config.json.",
      "config.json",
    );
  }
  const config = await records.document("config", "config.json");
  if (named(names, "agents", "")) {
    for (const name of await records.names("agents")) {
      const id = safeName(name, identifier, "agents", true);
      const path = "agents/" + name;
      const profile = await records.document("agent", path);
      if (profile.id !== id) {
        throw invalidPath(path, "an Agent Profile ID matching its filename");
      }
    }
  }
  let jams = 0;
  if (named(names, "jams", "")) {
    for (const id of await records.names("jams")) {
      safeName(id, jamId, "jams", false);
      await readJam(records, "jams/" + id, config);
      jams++;
    }
  }
  return { jams, documents: records.documents };
}

export async function readSetupConfiguration(root: string) {
  const records = new Records(root);
  const names = await records.names("");
  if (!named(names, "config.json", "")) {
    throw new CliError(
      1,
      "missing-record",
      "Run pnpm jam setup --check from the trusted competition root containing config.json.",
      "config.json",
    );
  }
  const config = await records.document("config", "config.json");
  return {
    config,
    readLocal: async () => {
      const directory = ".silicon-jam";
      if (
        named(names, directory, "") &&
        named(await records.names(directory), "local.json", directory + "/")
      ) {
        return records.text(directory + "/local.json");
      }
    },
  };
}
