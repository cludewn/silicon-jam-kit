import {
  execFileSync,
  type ExecFileException,
  type ExecFileOptionsWithBufferEncoding,
} from "node:child_process";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  readdir,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkSetup, parseExpectedRepository } from "../src/cli/setup.js";

const substitute = vi.hoisted(() =>
  vi.fn<
    (
      file: string,
      args: readonly string[],
      options: ExecFileOptionsWithBufferEncoding,
    ) => string | undefined
  >(),
);
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    execFile(
      file: string,
      args: readonly string[],
      options: ExecFileOptionsWithBufferEncoding,
      callback: (
        error: ExecFileException | null,
        stdout: Buffer,
        stderr: Buffer,
      ) => void,
    ) {
      const code = substitute(file, args, options);
      return code === undefined
        ? actual.execFile(file, args, options, callback)
        : actual.execFile(process.execPath, ["-e", code], options, callback);
    },
  };
});

const githubUrl = "https://github.com/example/competition.git";
const supportedHelp =
  "FLAGS\n  -a, --active[=true|false]   Active account only\n      --no-refresh[=true|false]   Skip refresh\n      --json fields   Output JSON\n";
const success = {
  hosts: {
    "github.com": [
      { host: "github.com", active: true, state: "success", login: "example" },
    ],
  },
};
const windows = process.platform === "win32";
// Most cases run several Git and Node processes in sequence. The heavier
// cases also prepare a checkout, run two checks, or wait for a probe to expire.
const processTimeout = 20_000;
const extendedProcessTimeout = 30_000;
let temp: string;
let root: string;
let home: string;
let bin: string;
let env: NodeJS.ProcessEnv;
let authHelp: string;
let authProgram: string;
let fixtureWork: Promise<void> | undefined;

function withFixture<Args extends unknown[]>(
  run: (...args: Args) => Promise<void>,
) {
  return (...args: Args) => {
    const work = run(...args);
    fixtureWork = work;
    return work;
  };
}

function stdout(value: string) {
  return `process.stdout.write(${JSON.stringify(value)})`;
}

function git(...args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    env: {
      ...env,
      GIT_CONFIG_NOSYSTEM: "1",
    },
    encoding: "utf8",
    timeout: 5_000,
  }).trim();
}

function ghCalls() {
  return substitute.mock.calls.filter(([file]) =>
    /^gh(?:\.exe)?$/.test(basename(file)),
  );
}

function issueCodes(result: Awaited<ReturnType<typeof checkSetup>>) {
  return result.issues.map((issue) => issue.code);
}

function snapshot(paths: string[]) {
  return Promise.all(
    paths.map(async (file) => [
      await readFile(file),
      (await lstat(file, { bigint: true })).mtimeNs,
    ]),
  );
}

beforeEach(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), "jam setup 青 &-")));
  root = join(temp, "operator");
  home = join(temp, "home");
  bin = join(temp, "bin");
  const ghConfig = join(home, "gh");
  await Promise.all([
    mkdir(root),
    mkdir(bin),
    mkdir(ghConfig, { recursive: true }),
  ]);
  env = {
    PATH: [bin, process.env.PATH].join(delimiter),
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: home,
    GH_CONFIG_DIR: ghConfig,
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
  };
  authHelp = supportedHelp;
  authProgram = stdout(JSON.stringify(success));
  const pnpmMagic = windows
    ? "4d5a0000"
    : process.platform === "darwin"
      ? "cffaedfe"
      : "7f454c46";
  await Promise.all([
    writeFile(
      join(bin, windows ? "pnpm.exe" : "pnpm"),
      Buffer.from(pnpmMagic, "hex"),
      { mode: 0o755 },
    ),
    writeFile(join(bin, windows ? "gh.exe" : "gh"), "", { mode: 0o755 }),
    writeFile(
      join(root, "config.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "Test",
        people: [{ id: "judge" }],
      }),
    ),
  ]);
  git("init", "--quiet", "--template=");
  git("remote", "add", "origin", githubUrl);
  substitute.mockImplementation((file, args) => {
    switch (basename(file)) {
      case "pnpm":
      case "pnpm.exe":
        return stdout("12.30.1\n");
      case "gh":
      case "gh.exe": {
        const command = args.join(" ");
        if (command === "--version")
          return stdout("gh version 2.108.0 (2026-12-16)\n");
        if (command === "auth status --help") return stdout(authHelp);
        if (
          command ===
          "auth status --no-refresh --active --hostname github.com --json hosts"
        )
          return authProgram;
        throw new Error("Unexpected gh invocation");
      }
      default:
        return undefined;
    }
  });
});

afterEach(async () => {
  const work = fixtureWork;
  fixtureWork = undefined;
  // A test timeout does not stop its child probes. Keep the fixture in place
  // until the test body settles, including any assertions that read the fixture.
  if (work) await Promise.allSettled([work]);
  substitute.mockReset();
  await rm(temp, {
    recursive: true,
    force: true,
    maxRetries: windows ? 4 : 0,
  });
}, 60_000);

it(
  "checks the root and HTTPS/SSH origin without changing the Git index, refs or auth files",
  withFixture(async () => {
    // Only fixture Git commands stage or commit. The check reads the existing state.
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "add",
      "config.json",
    );
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Fixture",
    );
    git(
      "config",
      "remote.origin.pushurl",
      "git@github.com:Example/Competition.git",
    );
    git("config", "core.fsmonitor", join(temp, "unexpected-fsmonitor"));
    git("config", "remote.origin.promisor", "true");
    await mkdir(join(root, ".silicon-jam"));
    const localPath = join(root, ".silicon-jam", "local.json");
    await writeFile(
      localPath,
      '{"operatorId":"judge","workspaceRoot":"../external"}',
    );
    const authPath = join(home, "gh", "hosts.yml");
    await writeFile(authPath, "synthetic auth fixture\n");
    const index = join(root, ".git", "index");
    const tracked = [
      index,
      join(root, ".git", "config"),
      join(root, ".git", "HEAD"),
      localPath,
      authPath,
    ];
    const before = await snapshot(tracked);
    const head = git("rev-parse", "HEAD");
    const result = await checkSetup(root, "example/competition", env);
    expect(result.issues).toEqual([]);
    expect(result.messages).toContain(
      "GitHub.com reported successful authentication for the active account.",
    );
    expect(result.messages.join("\n")).not.toContain("example");
    expect(await snapshot(tracked)).toEqual(before);
    expect(git("rev-parse", "HEAD")).toBe(head);
    await expect(lstat(join(root, ".git", "index.lock"))).rejects.toMatchObject(
      {
        code: "ENOENT",
      },
    );
    await expect(lstat(join(temp, "external"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }),
  extendedProcessTimeout,
);

it(
  "filters path, loader, Git config and gh overrides from the real child environment",
  withFixture(async () => {
    git("add", "--", "config.json");
    env.PATH = [".", root, env.PATH].join(delimiter);
    const injected = {
      ...env,
      GIT_DIR: join(temp, "wrong"),
      GIT_COMMON_DIR: join(temp, "wrong"),
      GIT_WORK_TREE: join(temp, "wrong"),
      GIT_INDEX_FILE: join(temp, "wrong-index"),
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "remote.origin.pushurl",
      GIT_CONFIG_VALUE_0: "git@github.com:example/wrong.git",
      GIT_CONFIG_GLOBAL: join(temp, "wrong-config"),
      GIT_TRACE: "1",
      GIT_OPTIONAL_LOCKS: "1",
      GIT_NO_LAZY_FETCH: "0",
      NODE_OPTIONS: "--require=unexpected-loader",
      GH_REPO: "example/wrong",
      GH_DEBUG: "api",
      GH_TELEMETRY: "log",
      npm_config_manage_package_manager_versions: "true",
    };
    const result = await checkSetup(root, undefined, injected);
    expect(result.issues).toEqual([]);
    for (const [, , options] of substitute.mock.calls) {
      expect(options.shell).toBe(false);
      expect(options.cwd).toBeTruthy();
      expect(options.timeout).toBeGreaterThan(0);
      expect(options.maxBuffer).toBe(64 * 1024);
      expect(options.env?.PATH?.split(delimiter)).not.toContain(root);
      for (const name of [
        "GIT_DIR",
        "GIT_COMMON_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_CONFIG_COUNT",
        "GIT_CONFIG_KEY_0",
        "GIT_CONFIG_VALUE_0",
        "GIT_CONFIG_GLOBAL",
        "GIT_TRACE",
        "NODE_OPTIONS",
        "GH_REPO",
        "GH_DEBUG",
      ])
        expect(options.env?.[name]).toBeUndefined();
    }
    const gitOptions = substitute.mock.calls.find(
      ([, args]) => args[0] === "rev-parse",
    )?.[2];
    expect(gitOptions?.cwd).toBe(root);
    expect(gitOptions?.env).toMatchObject({
      GIT_OPTIONAL_LOCKS: "0",
      GIT_NO_LAZY_FETCH: "1",
      GIT_ALLOW_PROTOCOL: "",
    });
    const indexCall = substitute.mock.calls.find(([, args]) =>
      args.includes("ls-files"),
    );
    expect(indexCall?.[1].slice(0, 6)).toEqual([
      "--no-lazy-fetch",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "sparse.expectFilesOutsideOfPatterns=true",
      "ls-files",
    ]);
    expect(indexCall?.[2].env).toMatchObject({
      GIT_OPTIONAL_LOCKS: "0",
      GIT_NO_LAZY_FETCH: "1",
      GIT_ALLOW_PROTOCOL: "",
    });
    expect(ghCalls().at(-1)?.[2].env).toMatchObject({
      GH_CONFIG_DIR: env.GH_CONFIG_DIR,
      GH_PROMPT_DISABLED: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
      GH_TELEMETRY: "false",
    });
  }),
  processTimeout,
);

async function expectTrackedLocalSettingsRejected(missing: boolean) {
  await mkdir(join(root, ".silicon-jam"));
  const local = join(root, ".silicon-jam", "local.json");
  await writeFile(local, '{"operatorId":"judge"}');
  git("add", "-f", "--", ".silicon-jam/local.json");
  if (missing) await rm(local);
  const hook = join(temp, "fsmonitor");
  await writeFile(hook, "#!/bin/sh\n: > unexpected-fsmonitor\n", {
    mode: 0o755,
  });
  git("config", "core.fsmonitor", hook);
  git("config", "remote.origin.promisor", "true");

  const admin = join(root, ".git");
  const paths = ["index", "config", "HEAD"].map((path) => join(admin, path));
  if (!missing) paths.push(local);
  const files = await readdir(admin, { recursive: true });
  const before = await snapshot(paths);
  const result = await checkSetup(root, undefined, env);

  expect(issueCodes(result)).toEqual(["local-config-tracked"]);
  expect(result.issues[0].exitCode).toBe(1);
  expect(await snapshot(paths)).toEqual(before);
  expect(await readdir(admin, { recursive: true })).toEqual(files);
  await expect(lstat(join(root, "unexpected-fsmonitor"))).rejects.toMatchObject(
    { code: "ENOENT" },
  );
  expect(ghCalls().map(([, args]) => args)).toEqual([["--version"]]);
}

it(
  "rejects tracked local settings",
  withFixture(() => expectTrackedLocalSettingsRejected(false)),
  processTimeout,
);

it(
  "rejects tracked local settings even when absent from the worktree",
  withFixture(() => expectTrackedLocalSettingsRejected(true)),
  processTimeout,
);

it(
  "accepts an indexless new repository without creating an index",
  withFixture(async () => {
    const admin = join(root, ".git");
    const index = join(admin, "index");
    await expect(lstat(index)).rejects.toMatchObject({ code: "ENOENT" });
    const before = await snapshot([join(admin, "HEAD"), join(admin, "config")]);
    const result = await checkSetup(root, undefined, env);
    expect(result.issues).toEqual([]);
    await expect(lstat(index)).rejects.toMatchObject({ code: "ENOENT" });
    expect(
      await snapshot([join(admin, "HEAD"), join(admin, "config")]),
    ).toEqual(before);
    expect(
      substitute.mock.calls.some(([, args]) => args.includes("ls-files")),
    ).toBe(false);
  }),
  processTimeout,
);

it(
  "reports missing index evidence when the repository has a commit",
  withFixture(async () => {
    git("add", "--", "config.json");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Fixture",
    );
    const admin = join(root, ".git");
    const index = join(admin, "index");
    await rm(index);
    const files = [join(admin, "HEAD"), join(admin, "config")];
    const before = await snapshot(files);
    const head = git("rev-parse", "HEAD");
    const result = await checkSetup(root, undefined, env);

    expect(issueCodes(result)).toEqual(["index-check-unavailable"]);
    expect(result.issues[0].exitCode).toBe(3);
    expect(result.issues[0].message).toContain("index is missing");
    expect(
      substitute.mock.calls.some(([, args]) => args.includes("ls-files")),
    ).toBe(false);
    await expect(lstat(index)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await snapshot(files)).toEqual(before);
    expect(git("rev-parse", "HEAD")).toBe(head);
  }),
  extendedProcessTimeout,
);

it(
  "reports missing index evidence when only detached HEAD remains",
  withFixture(async () => {
    git("add", "--", "config.json");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Fixture",
    );
    const branch = git("symbolic-ref", "HEAD");
    const head = git("rev-parse", "HEAD");
    git("switch", "--quiet", "--detach", head);
    git("update-ref", "-d", branch);

    const admin = join(root, ".git");
    const index = join(admin, "index");
    await rm(index);
    expect(
      git("for-each-ref", "--include-root-refs", "--format=%(refname)"),
    ).toBe("HEAD");
    const before = await snapshot([join(admin, "HEAD")]);

    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual(["index-check-unavailable"]);
    expect(result.issues[0].exitCode).toBe(3);
    await expect(lstat(index)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await snapshot([join(admin, "HEAD")])).toEqual(before);
  }),
  extendedProcessTimeout,
);

it(
  "reports an unreadable Git index as unavailable",
  withFixture(async () => {
    const index = join(root, ".git", "index");
    await writeFile(index, "corrupt fixture");
    const before = await snapshot([index]);
    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual(["tool-check-failed"]);
    expect(result.issues[0].exitCode).toBe(3);
    expect(await snapshot([index])).toEqual(before);
  }),
  processTimeout,
);

it.each([false, true])(
  "preserves the shared index and declines tracking after split mode is disabled (%s)",
  withFixture(async (disableSplit) => {
    git("add", "--", "config.json");
    git("update-index", "--split-index");
    const admin = join(root, ".git");
    const shared = (await readdir(admin)).find((name) =>
      name.startsWith("sharedindex."),
    );
    if (shared === undefined)
      throw new Error("Expected a shared index fixture");
    if (disableSplit) {
      git("update-index", "--no-split-index");
      expect(git("rev-parse", "--shared-index-path")).toBe("");
    }
    const old = new Date("2020-01-01");
    await utimes(join(admin, shared), old, old);
    const paths = [join(admin, "index"), join(admin, shared)];
    const before = await snapshot(paths);
    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual(["index-check-unavailable"]);
    expect(result.issues[0].exitCode).toBe(3);
    expect(await snapshot(paths)).toEqual(before);
    expect(
      substitute.mock.calls.some(([, args]) => args.includes("ls-files")),
    ).toBe(false);
  }),
  extendedProcessTimeout,
);

it(
  "declines an opaque sparse directory without expanding the index",
  withFixture(async () => {
    await mkdir(join(root, ".silicon-jam"));
    await mkdir(join(root, "kept"));
    await writeFile(
      join(root, ".silicon-jam", "local.json"),
      '{"operatorId":"judge"}',
    );
    await writeFile(join(root, "kept", "sample"), "");
    git(
      "add",
      "-f",
      "--",
      ".silicon-jam/local.json",
      "kept/sample",
      "config.json",
    );
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Fixture",
    );
    git("sparse-checkout", "set", "--cone", "--sparse-index", "kept");
    expect(git("ls-files", "--sparse")).toMatch(/^\.silicon-jam\/\r?$/m);
    // A present path outside the sparse patterns can make Git expand the index
    // while reading it. The settings check needs only the index's current paths.
    await mkdir(join(root, ".silicon-jam"));
    await writeFile(
      join(root, ".silicon-jam", "local.json"),
      '{"operatorId":"judge"}',
    );
    const index = join(root, ".git", "index");
    const before = await snapshot([index]);
    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual(["index-check-unavailable"]);
    expect(result.issues[0].exitCode).toBe(3);
    expect(await snapshot([index])).toEqual(before);
  }),
  extendedProcessTimeout,
);

it(
  "reports a missing directly configured origin instead of attempting effective URL checks",
  withFixture(async () => {
    git("config", "--unset-all", "remote.origin.url");
    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual(["origin-url-missing"]);
    expect(result.issues[0].exitCode).toBe(1);
    expect(result.issues[0].message).toContain(
      "Set the local remote.origin.url",
    );
    expect(
      substitute.mock.calls.some(([, args]) => args.includes("get-url")),
    ).toBe(false);
  }),
  processTimeout,
);

it.each([
  "process.exit(128)",
  "process.stderr.write('private config error'); process.exitCode = 1",
])(
  "keeps origin query failures separate from an absent URL (%#)",
  withFixture(async (program) => {
    const previous = substitute.getMockImplementation();
    substitute.mockImplementation((file, args, options) =>
      args.includes("--get-all") ? program : previous?.(file, args, options),
    );
    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual(["tool-check-failed"]);
    expect(result.issues[0].exitCode).toBe(3);
    expect(result.issues[0].message).not.toContain("private config error");
  }),
  processTimeout,
);

it.each([
  ["GH_CONFIG_DIR", "relative-gh"],
  ["XDG_CONFIG_HOME", "relative-xdg"],
  ["HOME", "relative-home"],
  ["XDG_RUNTIME_DIR", "relative-runtime"],
  ["DBUS_SESSION_BUS_ADDRESS", "unix:path=relative-socket"],
])(
  "rejects an ambiguous %s before starting gh",
  withFixture(async (key, value) => {
    const result = await checkSetup(root, undefined, { ...env, [key]: value });
    expect(issueCodes(result)).toEqual(["auth-config-ambiguous"]);
    expect(result.issues[0].exitCode).toBe(3);
    expect(result.issues[0].message).toContain(key);
    expect(result.issues[0].message).not.toContain(value);
    expect(ghCalls()).toHaveLength(0);
  }),
  processTimeout,
);

it(
  "rejects gh's cwd-relative fallback when no config or home directory is selected",
  withFixture(async () => {
    const result = await checkSetup(root, undefined, {
      ...env,
      GH_CONFIG_DIR: "",
      XDG_CONFIG_HOME: "",
      APPDATA: "",
      HOME: "",
      USERPROFILE: "",
    });
    expect(issueCodes(result)).toEqual(["auth-config-ambiguous"]);
    expect(ghCalls()).toHaveLength(0);
  }),
  processTimeout,
);

it.skipIf(!windows).each([
  ["Gh_Config_Dir", "C:drive-relative"],
  ["Xdg_Config_Home", "\\root-relative"],
  ["aPpDaTa", "/root-relative"],
  ["UserProfile", "C:relative-home"],
])(
  "rejects Windows-relative %s regardless of spelling",
  withFixture(async (key, value) => {
    const mixed = { ...env };
    delete mixed[key.toUpperCase()];
    const result = await checkSetup(root, undefined, {
      ...mixed,
      [key]: value,
    });
    expect(issueCodes(result)).toEqual(["auth-config-ambiguous"]);
    expect(ghCalls()).toHaveLength(0);
  }),
  processTimeout,
);

it.skipIf(!windows)(
  "refuses conflicting spellings of an auth path",
  withFixture(async () => {
    const result = await checkSetup(root, undefined, {
      ...env,
      gh_config_dir: join(home, "other"),
    });
    expect(issueCodes(result)).toEqual(["auth-config-ambiguous"]);
    expect(ghCalls()).toHaveLength(0);
  }),
  processTimeout,
);

describe("repository mismatch", () => {
  it.each([
    [
      "a different push URL",
      "config",
      "remote.origin.pushurl",
      "git@github.com:example/other",
    ],
    ["multiple fetch URLs", "config", "--add", "remote.origin.url", githubUrl],
    [
      "multiple push URLs",
      "config",
      "--add",
      "remote.origin.pushurl",
      githubUrl,
    ],
    [
      "credentials in URL",
      "remote",
      "set-url",
      "origin",
      "https://secret@github.com/example/competition",
    ],
    [
      "like-looking host",
      "remote",
      "set-url",
      "origin",
      "https://github.com.example.invalid/example/competition",
    ],
    ["unsupported transport", "remote", "set-url", "origin", "ext::unexpected"],
  ])(
    "rejects %s",
    withFixture(async (_description, ...arguments_) => {
      if (_description === "multiple push URLs")
        git("config", "remote.origin.pushurl", githubUrl);
      git(...arguments_);
      expect(issueCodes(await checkSetup(root, undefined, env))).toEqual([
        "remote-mismatch",
      ]);
      expect(ghCalls().map(([, args]) => args)).toEqual([["--version"]]);
    }),
    processTimeout,
  );

  it(
    "rejects a different Git worktree root",
    withFixture(async () => {
      git("config", "core.worktree", "../..");
      expect(issueCodes(await checkSetup(root, undefined, env))).toEqual([
        "repository-path-mismatch",
      ]);
    }),
    processTimeout,
  );

  async function expectGlobalRewriteRejected(key: string) {
    git(
      "config",
      "--global",
      `url.https://github.com/example/other.git.${key}`,
      githubUrl,
    );
    expect(issueCodes(await checkSetup(root, undefined, env))).toEqual([
      "remote-mismatch",
    ]);
  }

  it(
    "honors trusted global insteadOf rewrites",
    withFixture(() => expectGlobalRewriteRejected("insteadOf")),
    processTimeout,
  );

  it(
    "honors trusted global pushInsteadOf rewrites",
    withFixture(() => expectGlobalRewriteRejected("pushInsteadOf")),
    processTimeout,
  );

  it(
    "checks the expected name independently and refuses an alternate Git directory",
    withFixture(async () => {
      expect(parseExpectedRepository("Example/Competition")).toBe(
        "example/competition",
      );
      expect(() =>
        parseExpectedRepository("github.com/Example/Competition"),
      ).toThrow();
      expect(issueCodes(await checkSetup(root, "example/wrong", env))).toEqual([
        "remote-mismatch",
      ]);
      await writeFile(join(root, ".git", "commondir"), "..\n");
      expect(issueCodes(await checkSetup(root, undefined, env))).toEqual([
        "repository-path-mismatch",
      ]);
    }),
    extendedProcessTimeout,
  );
});

it(
  "does not run a pnpm script shim",
  withFixture(async () => {
    await writeFile(
      join(bin, windows ? "pnpm.exe" : "pnpm"),
      "#!/bin/sh\nexit 97\n",
    );
    const result = await checkSetup(root, undefined, { ...env, PATH: bin });
    expect(issueCodes(result)).toContain("tool-unavailable");
    expect(
      substitute.mock.calls.some(([file]) =>
        /^pnpm(?:\.exe)?$/.test(basename(file)),
      ),
    ).toBe(false);
  }),
);

it(
  "times out a stuck version probe",
  withFixture(async () => {
    const previous = substitute.getMockImplementation();
    substitute.mockImplementation((file, args, options) => {
      if (/^pnpm(?:\.exe)?$/.test(basename(file)))
        return "setInterval(() => {}, 1000)";
      return previous?.(file, args, options);
    });
    expect(issueCodes(await checkSetup(root, undefined, env))).toEqual([
      "tool-check-failed",
    ]);
  }),
  extendedProcessTimeout,
);

it.each([
  '{"operatorId":"judge","operatorId":"judge"}',
  '{"operatorId":"judge","remote":"example/repo"}',
  '{"operatorId":"judge","workspaceRoot":23}',
  '{"operatorId":"judge","workspaceRoot":""}',
  '{"operatorId":"judge\\n"}',
])(
  "rejects invalid local settings before auth",
  withFixture(async (text) => {
    await mkdir(join(root, ".silicon-jam"));
    await writeFile(join(root, ".silicon-jam", "local.json"), text);
    expect(issueCodes(await checkSetup(root, undefined, env))).toEqual([
      "invalid-local-config",
    ]);
    expect(ghCalls().map(([, args]) => args)).toEqual([["--version"]]);
  }),
  processTimeout,
);

it(
  "does not treat an unknown local operator as a GitHub account",
  withFixture(async () => {
    await mkdir(join(root, ".silicon-jam"));
    await writeFile(
      join(root, ".silicon-jam", "local.json"),
      '{"operatorId":"unknown"}',
    );
    expect(issueCodes(await checkSetup(root, undefined, env))).toEqual([
      "unknown-operator",
    ]);
  }),
  processTimeout,
);

it(
  "checks capability without running status on unsupported gh",
  withFixture(async () => {
    authHelp = "Flags:\n      --json fields   Output JSON\n";
    expect(issueCodes(await checkSetup(root, undefined, env))).toEqual([
      "auth-check-unsupported",
    ]);
    expect(ghCalls().map(([, args]) => args)).toEqual([
      ["--version"],
      ["auth", "status", "--help"],
    ]);
  }),
  processTimeout,
);

it.each(["GH_TOKEN", "GITHUB_TOKEN", "GH_HOST"])(
  "does not switch auth source when %s is set",
  withFixture(async (name) => {
    const result = await checkSetup(root, undefined, {
      ...env,
      [name]: "synthetic-override",
    });
    expect(issueCodes(result)).toEqual(["auth-check-unknown"]);
    expect(ghCalls()).toHaveLength(2);
    expect(
      ghCalls().every(([, , options]) => options.env?.[name] === undefined),
    ).toBe(true);
  }),
  processTimeout,
);

it.each([
  ["{}", "auth-check-unknown"],
  ['{"hosts":{}}', "auth-unavailable"],
  ['{"hosts":{"github.com":[]}}', "auth-unavailable"],
  [
    '{"hosts":{"wrong.example":[{"host":"wrong.example","active":true,"state":"success"}]}}',
    "auth-check-unknown",
  ],
  [
    '{"hosts":{"github.com":[{"host":"github.com","active":false,"state":"success"}]}}',
    "auth-check-unknown",
  ],
  [
    '{"hosts":{"github.com":[{"host":"github.com","active":true,"state":"success","error":"synthetic secret"}]}}',
    "auth-check-unknown",
  ],
  [
    '{"hosts":{"github.com":[{"host":"github.com","active":true,"state":"error","error":"synthetic secret"}]}}',
    "auth-check-unknown",
  ],
  [
    '{"hosts":{"github.com":[{"host":"github.com","active":true,"state":"timeout"}]}}',
    "auth-check-unknown",
  ],
  ["invalid JSON with synthetic secret", "auth-check-unknown"],
])(
  "classifies JSON status even with exit code zero (%#)",
  withFixture(async (text, code) => {
    authProgram = stdout(text);
    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual([code]);
    expect(result.issues[0].message).not.toContain("synthetic secret");
  }),
  processTimeout,
);

it.each([
  "process.stderr.write('synthetic secret')",
  "process.exit(1)",
  "process.stdout.write('x'.repeat(65537))",
  stdout(JSON.stringify(success)) +
    "; process.stderr.write('synthetic secret')",
])(
  "reports a bounded, sanitized auth process failure (%#)",
  withFixture(async (program) => {
    authProgram = program;
    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual(["tool-check-failed"]);
    expect(result.issues[0].message).not.toContain("synthetic secret");
  }),
  processTimeout,
);

it(
  "uses the empty status JSON when gh also writes a human-readable notice",
  withFixture(async () => {
    authProgram =
      stdout('{"hosts":{}}') + "; process.stderr.write('synthetic notice')";
    const result = await checkSetup(root, undefined, env);
    expect(issueCodes(result)).toEqual(["auth-unavailable"]);
    expect(result.issues[0].message).not.toContain("synthetic notice");
  }),
  processTimeout,
);
