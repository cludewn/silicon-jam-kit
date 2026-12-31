import { execFileSync } from "node:child_process";
import {
  chmod,
  link,
  lstat,
  mkdir,
  open,
  opendir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deriveCompetition } from "../src/core/competition.js";
import { validateLocal } from "../src/cli/validate.js";
import type { Jam } from "../src/core/index.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, open: vi.fn(fs.open), opendir: vi.fn(fs.opendir) };
});
vi.mock("../src/core/competition.js", async (importOriginal) => {
  const core =
    await importOriginal<typeof import("../src/core/competition.js")>();
  return { ...core, deriveCompetition: vi.fn(core.deriveCompetition) };
});
const fileSystem =
  await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "jam validation 青-"));
});
afterEach(async () => {
  vi.clearAllMocks();
  vi.mocked(open).mockImplementation(fileSystem.open);
  vi.mocked(opendir).mockImplementation(fileSystem.opendir);
  await rm(root, { recursive: true, force: true });
});

const config = {
  schemaVersion: 1,
  name: "試験",
  people: [{ id: "judge" }],
};
const profile = {
  schemaVersion: 1,
  id: "bot",
  name: "Bot",
  attribution: { mode: "native" },
};
const text = { sourceLanguage: "en", values: { en: "Test" } };
const jam: Jam = {
  schemaVersion: 1,
  id: "001",
  rulesVersion: 1,
  kitVersion: "0.0.0",
  mode: "custom",
  challenge: { title: text, description: text },
  languages: {
    default: "en",
    prompt: "en",
    chat: "en",
    git: { commit: "en", pullRequest: { title: "en", body: ["en"] } },
    publication: { primary: "en", translations: [] },
  },
  agents: [{ id: "bot", name: "Bot", attribution: { mode: "native" } }],
  stages: [{ id: "01", type: "development" }],
  entries: [
    { id: "blue", operatorId: "judge", agentId: "bot" },
    { id: "red", operatorId: "judge", agentId: "bot" },
  ],
  judging: {
    judges: ["judge"],
    weights: { theme: 25, creativity: 25, experience: 25, execution: 25 },
  },
};
const progress = {
  schemaVersion: 1,
  stages: {
    "01": {
      outcomes: {
        blue: { status: "accepted", pullRequest: 1, commit: "a".repeat(40) },
        red: { status: "accepted", pullRequest: 2, commit: "b".repeat(40) },
      },
    },
  },
};
const submission = {
  schemaVersion: 1,
  summary: text,
  changes: text,
  initialIdea: text,
  project: { name: "Test", description: text, instructions: text },
  verification: { status: "not-run", details: text },
};

async function put(path: string, value: unknown) {
  const destination = join(root, path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(value) + "\r\n");
}

async function prepareJam() {
  await put("config.json", config);
  await put("jams/001/jam.json", jam);
}

it("validates config and profiles before any Jam exists", async () => {
  await put("config.json", config);
  await put("agents/bot.json", profile);
  await expect(validateLocal(root)).resolves.toEqual({ jams: 0, documents: 2 });
  await put("agents/bot.json", { ...profile, id: "other" });
  await expect(validateLocal(root)).rejects.toMatchObject({
    exitCode: 1,
    code: "invalid-record-path",
    document: "agents/bot.json",
  });
});

it("checks each local Jam without requiring unmerged Submission files", async () => {
  await prepareJam();
  await put("jams/001/progress.json", progress);
  await put("jams/002/jam.json", { ...jam, id: "002" });
  await expect(validateLocal(root)).resolves.toEqual({ jams: 2, documents: 4 });
  await put("jams/002/jam.json", jam);
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "invalid-record-path",
    document: "jams/002/jam.json",
  });
});

it("keeps current profiles out of each Jam snapshot after checking them individually", async () => {
  await prepareJam();
  await put("jams/002/jam.json", { ...jam, id: "002" });
  await put("agents/bot.json", profile);
  await expect(validateLocal(root)).resolves.toEqual({ jams: 2, documents: 4 });
  expect(deriveCompetition).toHaveBeenCalledTimes(2);
  for (const [files] of vi.mocked(deriveCompetition).mock.calls) {
    expect(Object.keys(files)).not.toContain("agents/bot.json");
  }

  await put("agents/bot.json", { ...profile, name: "" });
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "schema-violation",
    document: "agents/bot.json",
  });
  await put("agents/bot.json", profile);
  await put("jams/002/jam.json", { ...jam, id: "002", agents: [] });
  await expect(validateLocal(root)).rejects.toMatchObject({
    document: "jams/002/jam.json",
  });
});

it("stops before enumerating a directory opened after an ancestor moved", async () => {
  await prepareJam();
  await put("replacement/001/jam.json", jam);
  // validateLocal opens paths below the canonical competition root.
  const directory = join(await realpath(root), "jams/001");
  const reads: (() => number)[] = [];
  vi.mocked(opendir).mockImplementation(async (path, options) => {
    if (path !== directory) return fileSystem.opendir(path, options);
    await rename(join(root, "jams"), join(root, "previous"));
    await rename(join(root, "replacement"), join(root, "jams"));
    const handle = await fileSystem.opendir(path, options);
    const read = vi.spyOn(handle, "read");
    const iterate = vi.spyOn(handle, Symbol.asyncIterator);
    reads.push(() => read.mock.calls.length + iterate.mock.calls.length);
    return handle;
  });
  await expect(validateLocal(root)).rejects.toMatchObject({
    exitCode: 3,
    code: "record-changed",
    document: "jams/001",
  });
  expect(reads.map((count) => count())).toEqual([0]);
});

it("stops before reading an open file whose ancestor has moved", async () => {
  await prepareJam();
  await put("replacement/001/jam.json", jam);
  const pathToJam = join(await realpath(root), "jams/001/jam.json");
  const reads: (() => number)[] = [];
  vi.mocked(open).mockImplementation(async (path, flags, mode) => {
    if (path !== pathToJam) return fileSystem.open(path, flags, mode);
    await rename(join(root, "jams"), join(root, "previous"));
    await rename(join(root, "replacement"), join(root, "jams"));
    // Return the original file handle after moving the ancestor. Open it at
    // its new name so the fixture also works where an open file prevents rename.
    const handle = await fileSystem.open(
      join(root, "previous/001/jam.json"),
      flags,
      mode,
    );
    const read = vi.spyOn(handle, "read");
    reads.push(() => read.mock.calls.length);
    return handle;
  });
  await expect(validateLocal(root)).rejects.toMatchObject({
    exitCode: 3,
    code: "record-changed",
    document: "jams/001/jam.json",
  });
  expect(reads.map((count) => count())).toEqual([0]);
});

it("requires the rest of the accepted submissions when a local copy is present", async () => {
  await prepareJam();
  await put("jams/001/progress.json", progress);
  await put("jams/001/entries/blue/submissions/01.json", submission);
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "missing-record",
    document: "jams/001/entries/red/submissions/01.json",
  });
  await put("jams/001/entries/red/submissions/01.json", submission);
  await expect(validateLocal(root)).resolves.toEqual({ jams: 1, documents: 5 });
});

it("keeps published evidence requirements and rejects an unknown rules version", async () => {
  await prepareJam();
  await put("jams/001/progress.json", {
    ...progress,
    decision: { status: "published" },
  });
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "missing-record",
    document: "jams/001/entries/blue/submissions/01.json",
  });
  for (const entry of ["blue", "red"]) {
    await put("jams/001/entries/" + entry + "/submissions/01.json", submission);
  }
  const judgment = "jams/001/judgments/judge.json";
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "missing-record",
    document: judgment,
  });
  const scores = { theme: 0, creativity: 1, experience: 2, execution: 3 };
  await put(judgment, {
    schemaVersion: 1,
    entries: {
      blue: { commit: "a".repeat(40), scores, overall: text },
      red: { commit: "b".repeat(40), scores, overall: text },
    },
  });
  await expect(validateLocal(root)).resolves.toEqual({ jams: 1, documents: 6 });
  await put("jams/001/jam.json", { ...jam, rulesVersion: 2 });
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "unsupported-rules-version",
    document: "jams/001/jam.json",
  });
});

it.each([
  ["agents/aux.json", "agents"],
  ["agents/Wrong.json", "agents"],
  ["jams/000/jam.json", "jams"],
  [
    "jams/001/entries/blue/submissions/001.json",
    "jams/001/entries/blue/submissions",
  ],
  ["jams/001/feedback/01.extra/blue.json", "jams/001/feedback"],
])("rejects an invalid record name at %s", async (path, document) => {
  await prepareJam();
  await put(path, {});
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "invalid-record-path",
    document,
  });
});

it("rejects an alternate spelling of a record directory", async () => {
  await put("config.json", config);
  await put("Agents/bot.json", profile);
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "invalid-record-path",
    document: "agents",
  });
});

it("rejects a linked directory before reading its contents", async () => {
  await prepareJam();
  const target = join(root, "external");
  await mkdir(target);
  await symlink(target, join(root, "jams/001/entries"), "junction");
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "invalid-record-path",
    document: "jams/001/entries",
  });
});

it("rejects a hard link and a directory masquerading as a JSON file", async () => {
  await put("raw.json", config);
  const path = join(root, "config.json");
  await link(join(root, "raw.json"), path);
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "invalid-record-path",
    document: "config.json",
  });
  await rm(path);
  await mkdir(path);
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "invalid-record-path",
  });
});

it.skipIf(process.platform === "win32")(
  "rejects a file symlink and a FIFO without opening the target",
  async () => {
    await put("target.json", config);
    const path = join(root, "config.json");
    await symlink("target.json", path);
    await expect(validateLocal(root)).rejects.toMatchObject({
      code: "invalid-record-path",
      document: "config.json",
    });
    await rm(path);
    execFileSync("mkfifo", [path]);
    await expect(validateLocal(root)).rejects.toMatchObject({
      code: "invalid-record-path",
      document: "config.json",
    });
  },
);

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "reports an unreadable file as missing evidence",
  async () => {
    await put("config.json", config);
    await chmod(join(root, "config.json"), 0);
    await expect(validateLocal(root)).rejects.toMatchObject({
      exitCode: 3,
      code: "read-failed",
      document: "config.json",
    });
  },
);

it("distinguishes a missing config from a directory that cannot be read", async () => {
  await expect(validateLocal(root)).rejects.toMatchObject({
    exitCode: 1,
    code: "missing-record",
  });
  await expect(validateLocal(join(root, "absent"))).rejects.toMatchObject({
    exitCode: 3,
    code: "read-failed",
  });
});

it("rejects decoding errors, duplicate JSON keys, and oversized input", async () => {
  const path = join(root, "config.json");
  await writeFile(
    path,
    Buffer.from('{"schemaVersion":1,"name":"a\xff","people":[]}', "latin1"),
  );
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "invalid-utf8",
  });
  await writeFile(
    path,
    '{"schemaVersion":1,"name":"a","name":"b","people":[]}',
  );
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "duplicate-key",
  });
  await truncate(path, 3 * 1024 * 1024 + 1);
  await expect(validateLocal(root)).rejects.toMatchObject({
    code: "input-limit-exceeded",
  });
});

it("does not descend into the project or change competition files", async () => {
  await prepareJam();
  const slot = "jams/001/entries/blue";
  await put(slot + "/project/config.json", { invalid: true });
  await put(slot + "/project/package.json", {
    scripts: { postinstall: "node index.js" },
  });
  const trap = join(root, slot, "project", "index.js");
  await writeFile(trap, 'throw new Error("Entry code must not run");');
  const configPath = join(root, "config.json");
  const before = await lstat(configPath);
  const rootEntries = await readdir(root);
  const source = await readFile(configPath);
  await expect(validateLocal(root)).resolves.toEqual({ jams: 1, documents: 2 });
  expect(await readdir(root)).toEqual(rootEntries);
  expect(await readFile(configPath)).toEqual(source);
  const after = await lstat(configPath);
  expect(after.mtimeMs).toBe(before.mtimeMs);
  expect(after.ctimeMs).toBe(before.ctimeMs);
  expect((await readdir(join(root, slot, "project"))).sort()).toEqual([
    "config.json",
    "index.js",
    "package.json",
  ]);
});
