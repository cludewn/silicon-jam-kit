import { mkdir } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { reportError } from "../src/cli/diagnostics.js";
import { runProbe } from "../src/cli/probe.js";

vi.mock("node:child_process", () => ({ execFileSync: vi.fn() }));
vi.mock("node:fs/promises", () => ({
  cp: vi.fn(),
  lstat: vi.fn(() => ({ isFile: () => true, size: 32 })),
  mkdir: vi.fn(),
  mkdtemp: vi.fn(() => "/unused"),
  readFile: vi.fn(() => Buffer.from('[["jams","001","Example"]]')),
  rm: vi.fn(),
  symlink: vi.fn(),
  writeFile: vi.fn(),
}));

it.each([
  ["EACCES", 3, "ERROR [output-create-failed] probe-site"],
  ["EROFS", 3, "ERROR [output-create-failed] probe-site"],
  ["EEXIST", 1, "ERROR [output-exists]"],
  [undefined, 4, "ERROR [internal]"],
])("reports probe-site mkdir failure %s", async (code, status, diagnostic) => {
  const failure = new Error("raw OS details");
  if (code) Object.assign(failure, { code, syscall: "mkdir" });
  vi.mocked(mkdir).mockImplementation((path) =>
    path === "probe-site"
      ? Promise.reject(failure)
      : Promise.resolve(undefined),
  );
  const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  try {
    const result = await runProbe("/demo/").then(() => 0, reportError);
    expect(result).toBe(status);
    expect(stderr).toHaveBeenCalledOnce();
    const [message] = stderr.mock.calls[0];
    expect(message).toContain(diagnostic);
    expect(message).not.toContain("raw OS details");
  } finally {
    stderr.mockRestore();
  }
});
