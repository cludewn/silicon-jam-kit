import { lstat, opendir, realpath } from "node:fs/promises";
import { isAbsolute, join, normalize } from "node:path";
import manifest from "../../package.json" with { type: "json" };
import { readJson } from "../core/input.js";
import { CliError, hasCode, readAt } from "./diagnostics.js";
import { SetupProcesses } from "./setup-process.js";
import { readSetupConfiguration } from "./validate.js";

const repositoryName =
  /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i;
const operatorId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const localPath = ".silicon-jam/local.json";

function repository(value: string) {
  return !/[^a-z0-9_./-]/i.test(value) && repositoryName.test(value)
    ? value.toLowerCase()
    : undefined;
}

export function parseExpectedRepository(value: string) {
  const name = repository(value);
  if (!name)
    throw new CliError(
      2,
      "usage",
      "Expected --repository OWNER/NAME on github.com.",
    );
  return name;
}

function remoteRepository(url: string) {
  if (/[^\x21-\x7e]/.test(url)) return undefined;
  const match =
    /^(https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)(.+)$/i.exec(
      url,
    );
  if (!match || (match[1].includes("@") && !match[1].includes("git@")))
    return undefined;
  return repository(match[2].replace(/\.git$/i, ""));
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function repositoryMismatch() {
  return new CliError(
    1,
    "repository-path-mismatch",
    "Use the trusted competition root of a primary checkout with its own .git directory.",
  );
}

function indexUnavailable(message: string) {
  return new CliError(3, "index-check-unavailable", message, localPath);
}

async function checkLocalTracking(admin: string, run: SetupProcesses) {
  const hasIndex = await readAt(".git/index", async () => {
    let present = true;
    try {
      if (!(await lstat(join(admin, "index"))).isFile()) {
        throw indexUnavailable("Expected a regular Git index file.");
      }
    } catch (error) {
      if (!hasCode(error, "ENOENT")) throw error;
      present = false;
    }

    // Git refreshes a shared index's mtime on read, even with optional locks off.
    const directory = await opendir(admin);
    let count = 0;
    for await (const entry of directory) {
      if (entry.name.toLowerCase().startsWith("sharedindex.")) {
        throw indexUnavailable(
          "Use a checkout without shared index files for a read-only tracking check.",
        );
      }
      if (++count > 4096) {
        throw indexUnavailable(
          "Could not check for shared index files within the inspection limit.",
        );
      }
    }
    return present;
  });

  if (!hasIndex) {
    // An indexless new repository has no refs. A ref name is enough evidence
    // to stop on a missing index without looking up the object it names.
    if (await run.run("existingRef")) {
      throw indexUnavailable(
        "The Git index is missing in a repository with existing refs. Use a checkout with an intact index.",
      );
    }
    return;
  }

  const output = await run.run("localSettingsIndex");
  if (output && !output.endsWith("\0")) {
    throw indexUnavailable("Git did not return a complete index listing.");
  }
  const paths = output.toLowerCase().split("\0");
  if (paths.includes(localPath)) {
    throw new CliError(
      1,
      "local-config-tracked",
      "Keep this machine-local file outside Git tracking. Review the index entry before removing it.",
      localPath,
    );
  }
  if (paths.includes(".silicon-jam/")) {
    throw indexUnavailable(
      "A sparse index entry covers the settings directory. Use a checkout with that directory expanded.",
    );
  }
}

async function checkRepository(
  root: string,
  run: SetupProcesses,
  expected?: string,
) {
  // Establish the local administrative layout before asking Git to discover it.
  const admin = join(root, ".git");
  await readAt(".git", async () => {
    try {
      if (
        !(await lstat(admin)).isDirectory() ||
        (await realpath(admin)) !== admin
      ) {
        throw repositoryMismatch();
      }
      const config = await lstat(join(admin, "config"));
      if (!config.isFile()) throw repositoryMismatch();
    } catch (error) {
      if (hasCode(error, "ENOENT")) throw repositoryMismatch();
      throw error;
    }
    try {
      await lstat(join(admin, "commondir"));
      throw repositoryMismatch();
    } catch (error) {
      if (!hasCode(error, "ENOENT")) throw error;
    }
  });

  const paths = (await run.run("gitPaths"))
    .replace(/\r?\n$/, "")
    .split(/\r?\n/);
  const expectedPaths = [root, admin, admin];
  if (
    paths.length !== expectedPaths.length ||
    expectedPaths.some(
      (path, index) =>
        !isAbsolute(paths[index]) || normalize(paths[index]) !== path,
    )
  )
    throw repositoryMismatch();

  await checkLocalTracking(admin, run);

  // A directly configured origin provides the local baseline. Inspect Git's
  // full effective configuration separately so includes and rewrites count.
  const configured = await run.run("originUrl");
  if (configured === "") {
    throw new CliError(
      1,
      "origin-url-missing",
      "No origin URL is configured directly in this checkout. Set the local remote.origin.url to the intended GitHub.com repository and retry.",
    );
  }
  const fetch = await run.run("fetchUrl");
  const push = await run.run("pushUrl");
  const origin =
    configured.endsWith("\0") && remoteRepository(configured.slice(0, -1));
  if (
    !origin ||
    (expected !== undefined && origin !== expected) ||
    remoteRepository(fetch.replace(/\n$/, "")) !== origin ||
    remoteRepository(push.replace(/\n$/, "")) !== origin
  ) {
    throw new CliError(
      1,
      "remote-mismatch",
      "Expected one configured origin and one effective fetch and push URL for the same GitHub.com repository.",
    );
  }
}

async function checkLocalConfiguration({
  config,
  readLocal,
}: Awaited<ReturnType<typeof readSetupConfiguration>>) {
  const local = await readLocal();
  if (local === undefined) return "Optional operator settings absent.";

  const data = readJson(local);
  if (!data.ok || !object(data.value)) {
    throw new CliError(
      1,
      "invalid-local-config",
      "Expected a strict JSON object.",
      localPath,
    );
  }
  const { operatorId: id, workspaceRoot } = data.value;
  if (
    Object.keys(data.value).some(
      (key) => key !== "operatorId" && key !== "workspaceRoot",
    ) ||
    typeof id !== "string" ||
    /[^a-z0-9-]/.test(id) ||
    !operatorId.test(id) ||
    (workspaceRoot !== undefined &&
      (typeof workspaceRoot !== "string" ||
        !workspaceRoot.trim() ||
        /[\p{Cc}\p{Cs}]/u.test(workspaceRoot)))
  ) {
    throw new CliError(
      1,
      "invalid-local-config",
      "Expected an operatorId and, optionally, a nonempty workspaceRoot path.",
      localPath,
    );
  }
  if (!config.people.some((person) => person.id === id)) {
    throw new CliError(
      1,
      "unknown-operator",
      "Use an operatorId registered in config.json.",
      localPath,
    );
  }
  return "Local operator settings valid.";
}

function checkVersion(tool: string, version: string, required?: string) {
  if (!version || (required !== undefined && version !== required)) {
    throw new CliError(
      3,
      "tool-version-unavailable",
      required
        ? `Use ${tool} ${required} for this Kit version.`
        : `Could not identify the ${tool} version.`,
    );
  }
  return `${tool} ${version}`;
}

async function checkAuthentication(
  run: SetupProcesses,
  env: NodeJS.ProcessEnv,
) {
  const help = await run.run("ghAuthHelp");
  if (
    !/^[ \t]+--no-refresh(?:\[=true\|false\])?(?=[ \t\r\n]|$)/m.test(help) ||
    !/^[ \t]+--json[ \t]/m.test(help)
  ) {
    throw new CliError(
      3,
      "auth-check-unsupported",
      "Use a GitHub CLI version with auth status --no-refresh and --json support.",
    );
  }
  // Do not strip a selected environment credential and then use stored auth.
  const names = new Map(
    Object.keys(env).map((key) => [
      process.platform === "win32" ? key.toUpperCase() : key,
      key,
    ]),
  );
  const host = env[names.get("GH_HOST") ?? "GH_HOST"];
  if (
    names.has("GH_TOKEN") ||
    names.has("GITHUB_TOKEN") ||
    (host && host.toLowerCase() !== "github.com")
  ) {
    throw new CliError(
      3,
      "auth-check-unknown",
      "Authentication is unknown with environment-selected GitHub.com credentials or a different GitHub host.",
    );
  }
  const { output, diagnostics } = await run.authStatus();
  const status = readJson(output);
  if (status.ok && object(status.value) && object(status.value.hosts)) {
    const { hosts } = status.value;
    const entries: unknown = hosts["github.com"];
    const hostCount = Object.keys(hosts).length;
    // gh can emit a human-readable notice alongside the unauthenticated JSON.
    if (
      hostCount === 0 ||
      (hostCount === 1 && Array.isArray(entries) && entries.length === 0)
    ) {
      throw new CliError(
        3,
        "auth-unavailable",
        "No active GitHub.com authentication was reported.",
      );
    }
    if (
      !diagnostics &&
      hostCount === 1 &&
      Array.isArray(entries) &&
      entries.length === 1
    ) {
      const entry: unknown = entries[0];
      if (
        object(entry) &&
        entry.host === "github.com" &&
        entry.active === true &&
        entry.state === "success" &&
        (entry.error === undefined || entry.error === "")
      ) {
        return "GitHub.com reported successful authentication for the active account.";
      }
    }
  }
  throw new CliError(
    3,
    diagnostics ? "tool-check-failed" : "auth-check-unknown",
    "Could not confirm active GitHub.com authentication without refreshing it.",
  );
}

export async function checkSetup(
  directory: string,
  expected?: string,
  env = process.env,
) {
  const root = await readAt(".", () => realpath(directory));
  const run = new SetupProcesses(root, env);
  const messages: string[] = [];
  const issues: CliError[] = [];
  async function check<T>(test: () => T | Promise<T>) {
    try {
      return await test();
    } catch (error) {
      if (!(error instanceof CliError)) throw error;
      issues.push(error);
    }
  }

  async function report(test: () => string | Promise<string>) {
    const message = await check(test);
    if (message === undefined) return false;
    messages.push(message);
    return true;
  }

  await report(() =>
    checkVersion("Node.js", process.version, "v" + manifest.engines.node),
  );
  const configuration = await check(() => readSetupConfiguration(root));
  if (configuration) messages.push("Competition config valid.");
  await report(async () =>
    checkVersion(
      "pnpm",
      (await run.run("pnpmVersion")).replace(/\r?\n$/, ""),
      manifest.packageManager.slice("pnpm@".length),
    ),
  );
  const gitOk = await report(async () =>
    checkVersion(
      "Git",
      /^git version (\d+\.\d+\.\d+)(?=[. \r\n]|$)/.exec(
        await run.run("gitVersion"),
      )?.[1] ?? "",
    ),
  );
  const repositoryOk =
    configuration !== undefined &&
    gitOk &&
    (await report(async () => {
      await checkRepository(root, run, expected);
      return "Git worktree root, administrative paths and origin URLs agree.";
    }));
  const localOk =
    repositoryOk &&
    configuration !== undefined &&
    (await report(() => checkLocalConfiguration(configuration)));
  const ghOk = await report(async () =>
    checkVersion(
      "GitHub CLI",
      /^gh version (\d+\.\d+\.\d+)(?=[. \r\n]|$)/.exec(
        await run.run("ghVersion"),
      )?.[1] ?? "",
    ),
  );
  if (localOk && ghOk) await report(() => checkAuthentication(run, env));
  return { messages, issues };
}
