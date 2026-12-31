export class CliError extends Error {
  constructor(
    readonly exitCode: 1 | 2 | 3,
    readonly code: string,
    message: string,
    readonly document?: string,
    readonly pointer?: string,
  ) {
    super(message);
  }
}

export function hasCode(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code;
}

export async function readAt<T>(document: string, read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof Error && "syscall" in error)) throw error;
    throw new CliError(
      3,
      "read-failed",
      "Could not read the path. Check that it still exists and is readable.",
      document,
    );
  }
}

function display(value: string) {
  // Keep diagnostics on one line. Strip terminal and directional controls,
  // and limit the space consumed by values derived from external data.
  return (
    value.slice(0, 240).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "?") +
    (value.length > 240 ? "…" : "")
  );
}

export function reportError(error: unknown) {
  if (!(error instanceof CliError)) {
    process.stderr.write(
      "ERROR [internal] Unexpected CLI failure. Report the command and Kit version.\n",
    );
    return 4;
  }

  const location = [error.document, error.pointer]
    .filter(Boolean)
    .map((part) => display(part ?? ""));
  process.stderr.write(
    `ERROR [${error.code}]${location.length ? " " + location.join(" ") : ""}\n` +
      display(error.message) +
      "\n",
  );
  return error.exitCode;
}
