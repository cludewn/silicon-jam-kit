import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, open, realpath, stat } from "node:fs/promises";
import { delimiter, dirname, isAbsolute, join, relative, sep } from "node:path";
import { CliError } from "./diagnostics.js";

const operations = {
  gitVersion: ["git", "--version"],
  gitPaths: [
    "git",
    "rev-parse",
    "--path-format=absolute",
    "--show-toplevel",
    "--absolute-git-dir",
    "--git-common-dir",
  ],
  existingRef: [
    "git",
    "--no-lazy-fetch",
    "for-each-ref",
    "--include-root-refs",
    "--count=1",
    "--format=%(refname)",
  ],
  localSettingsIndex: [
    "git",
    "--no-lazy-fetch",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "sparse.expectFilesOutsideOfPatterns=true",
    "ls-files",
    "--cached",
    "--sparse",
    "-z",
    "--",
    ":(icase,literal).silicon-jam",
  ],
  originUrl: [
    "git",
    "config",
    "--local",
    "--no-includes",
    "--null",
    "--get-all",
    "remote.origin.url",
  ],
  fetchUrl: ["git", "remote", "get-url", "--all", "origin"],
  pushUrl: ["git", "remote", "get-url", "--push", "--all", "origin"],
  pnpmVersion: ["pnpm", "--version"],
  ghVersion: ["gh", "--version"],
  ghAuthHelp: ["gh", "auth", "status", "--help"],
  ghAuthStatus: [
    "gh",
    "auth",
    "status",
    "--no-refresh",
    "--active",
    "--hostname",
    "github.com",
    "--json",
    "hosts",
  ],
} as const;
type Operation = keyof typeof operations;
type Tool = (typeof operations)[Operation][0];

function processFailure(operation: Operation) {
  return new CliError(
    3,
    "tool-check-failed",
    operation === "ghAuthStatus"
      ? "GitHub CLI could not complete authentication status with refresh disabled."
      : `${operations[operation][0]} could not complete its read-only environment check.`,
  );
}

const windows = process.platform === "win32";
const baseKeys = [
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "SYSTEMROOT",
  "WINDIR",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "XDG_CONFIG_HOME",
] as const;
const ghKeys = [
  "GH_CONFIG_DIR",
  "DBUS_SESSION_BUS_ADDRESS",
  "XDG_RUNTIME_DIR",
] as const;
const authPathKeys = [
  "GH_CONFIG_DIR",
  "XDG_CONFIG_HOME",
  "HOME",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "XDG_RUNTIME_DIR",
] as const;

function fullyQualified(path: string) {
  // Win32 isAbsolute also accepts paths relative to the root of the current drive.
  return windows
    ? /^(?:[a-z]:[\\/]|[\\/]{2}(?![?.][\\/])[^\\/]+[\\/][^\\/]+(?:[\\/]|$))/i.test(
        path,
      )
    : isAbsolute(path);
}

function ambiguousAuthConfiguration(key: string) {
  return new CliError(
    3,
    "auth-config-ambiguous",
    "Use a single, fully qualified location for " +
      key +
      " before checking authentication.",
  );
}

function inside(root: string, path: string) {
  const remainder = relative(root, path);
  return (
    remainder === "" ||
    (remainder !== ".." &&
      !remainder.startsWith(".." + sep) &&
      !isAbsolute(remainder))
  );
}

async function nativePnpm(path: string) {
  // pnpm's script and Corepack shims can bootstrap a binary even for --version.
  const file = await open(path, "r");
  try {
    const magic = Buffer.alloc(4);
    const { bytesRead } = await file.read(magic);
    if (bytesRead !== 4) return false;
    if (windows) return magic.subarray(0, 2).equals(Buffer.from("MZ"));
    const header = magic.readUInt32BE();
    if (process.platform !== "darwin") return header === 0x7f454c46;
    return [
      0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xcafebabf,
    ].includes(header);
  } finally {
    await file.close();
  }
}

export class SetupProcesses {
  private readonly path: Promise<string[]>;
  private readonly tools = new Map<Tool, string>();
  private readonly environment: NodeJS.ProcessEnv;
  private readonly conflictingAuthKey: string | undefined;

  constructor(
    private readonly root: string,
    source: NodeJS.ProcessEnv,
  ) {
    // Select the same spelling consistently for environment names on Windows.
    const keys = new Map(
      Object.keys(source).map((key) => [
        windows ? key.toUpperCase() : key,
        key,
      ]),
    );
    const value = (name: string) => source[keys.get(name) ?? name];
    this.path = Promise.all(
      (value("PATH") ?? "").split(delimiter).map(async (path) => {
        if (!isAbsolute(path) || inside(root, path)) return "";
        return realpath(path).catch(() => "");
      }),
    ).then((paths) => paths.filter((path) => path && !inside(root, path)));
    this.environment = Object.fromEntries(
      [...baseKeys, ...ghKeys].map((key) => [key, value(key)]),
    );
    this.conflictingAuthKey = windows
      ? [...authPathKeys, "DBUS_SESSION_BUS_ADDRESS"].find((name) =>
          Object.keys(source).some(
            (key) => key.toUpperCase() === name && source[key] !== value(name),
          ),
        )
      : undefined;
  }

  private checkAuthEnvironment() {
    if (this.conflictingAuthKey)
      throw ambiguousAuthConfiguration(this.conflictingAuthKey);
    for (const key of authPathKeys) {
      const path = this.environment[key];
      if (path && !fullyQualified(path)) throw ambiguousAuthConfiguration(key);
    }

    const {
      GH_CONFIG_DIR,
      XDG_CONFIG_HOME,
      APPDATA,
      HOME,
      USERPROFILE,
      DBUS_SESSION_BUS_ADDRESS,
    } = this.environment;
    if (!(
      GH_CONFIG_DIR ||
      XDG_CONFIG_HOME ||
      (windows ? APPDATA || USERPROFILE : HOME)
    )) {
      // With no home path, gh's final fallback can be relative to its cwd.
      throw ambiguousAuthConfiguration("GH_CONFIG_DIR");
    }
    for (const [, encoded] of (DBUS_SESSION_BUS_ADDRESS ?? "").matchAll(
      /(?:[:,;])(?:path|noncefile)=([^,;]*)/g,
    )) {
      if (!encoded) continue;
      try {
        if (fullyQualified(decodeURIComponent(encoded))) continue;
      } catch {
        // A malformed address does not identify a reliable keyring location.
      }
      throw ambiguousAuthConfiguration("DBUS_SESSION_BUS_ADDRESS");
    }
  }

  private async find(tool: Tool) {
    const cached = this.tools.get(tool);
    if (cached) return cached;
    for (const directory of await this.path) {
      try {
        const candidate = await realpath(
          join(directory, windows ? tool + ".exe" : tool),
        );
        if (inside(this.root, candidate) || !(await stat(candidate)).isFile())
          continue;
        await access(candidate, constants.X_OK);
        if (tool === "pnpm" && !(await nativePnpm(candidate))) continue;
        this.tools.set(tool, candidate);
        return candidate;
      } catch {
        // Try the next absolute PATH directory.
      }
    }
    throw new CliError(
      3,
      "tool-unavailable",
      tool === "pnpm"
        ? "Put a trusted, installed native pnpm executable on PATH for the environment check."
        : windows
          ? `Put a trusted ${tool}.exe on PATH for the environment check.`
          : `Put a trusted ${tool} executable on PATH for the environment check.`,
    );
  }

  async run(operation: Exclude<Operation, "ghAuthStatus">) {
    const { output, diagnostics } = await this.capture(operation);
    if (diagnostics) throw processFailure(operation);
    return output;
  }

  authStatus() {
    return this.capture("ghAuthStatus");
  }

  private async capture(operation: Operation) {
    const [tool, ...args] = operations[operation];
    if (tool === "gh") this.checkAuthEnvironment();
    const file = await this.find(tool);
    const {
      GH_CONFIG_DIR,
      DBUS_SESSION_BUS_ADDRESS,
      XDG_RUNTIME_DIR,
      ...base
    } = this.environment;
    const env: NodeJS.ProcessEnv = {
      ...base,
      PATH: (await this.path).join(delimiter),
      LC_ALL: "C",
    };
    if (tool === "git") {
      Object.assign(env, {
        GIT_OPTIONAL_LOCKS: "0",
        GIT_NO_LAZY_FETCH: "1",
        GIT_ALLOW_PROTOCOL: "",
        GIT_TERMINAL_PROMPT: "0",
      });
    } else if (tool === "pnpm") {
      Object.assign(env, {
        PNPM_CONFIG_PM_ON_FAIL: "ignore",
        npm_config_manage_package_manager_versions: "false",
        npm_config_update_notifier: "false",
        COREPACK_ENABLE_NETWORK: "0",
        COREPACK_ENABLE_AUTO_PIN: "0",
      });
    } else {
      Object.assign(env, {
        GH_CONFIG_DIR,
        DBUS_SESSION_BUS_ADDRESS,
        XDG_RUNTIME_DIR,
        GH_PROMPT_DISABLED: "1",
        GH_NO_UPDATE_NOTIFIER: "1",
        GH_NO_EXTENSION_UPDATE_NOTIFIER: "1",
        GH_TELEMETRY: "false",
        NO_COLOR: "1",
      });
    }

    return new Promise<{ output: string; diagnostics: boolean }>(
      (resolve, reject) => {
        const failed = () => reject(processFailure(operation));
        execFile(
          file,
          args,
          {
            cwd:
              tool === "git" && operation !== "gitVersion"
                ? this.root
                : dirname(file),
            env,
            shell: false,
            windowsHide: true,
            timeout: operation === "ghAuthStatus" ? 10_000 : 3_000,
            killSignal: "SIGKILL",
            maxBuffer: 64 * 1024,
            encoding: "buffer",
          },
          (error, stdout, stderr) => {
            // Child diagnostics and invalid responses can contain credentials or URLs.
            // The fixed git config query reports an absent key with a quiet exit 1.
            const missingOrigin =
              operation === "originUrl" &&
              error?.code === 1 &&
              stdout.length === 0 &&
              stderr.length === 0;
            if (error && !missingOrigin) {
              failed();
              return;
            }
            try {
              resolve({
                output: new TextDecoder("utf-8", {
                  fatal: true,
                  ignoreBOM: true,
                }).decode(stdout),
                diagnostics: stderr.length > 0,
              });
            } catch {
              failed();
            }
          },
        ).stdin?.end();
      },
    );
  }
}
