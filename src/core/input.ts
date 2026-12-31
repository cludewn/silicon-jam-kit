import { visit } from "jsonc-parser";

export interface ValidationError {
  code:
    | "invalid-json"
    | "duplicate-key"
    | "input-limit-exceeded"
    | "output-limit-exceeded"
    | "invalid-schema-version"
    | "unsupported-schema-version"
    | "unsupported-rules-version"
    | "unsupported-prompt-language"
    | "unsafe-output"
    | "duplicate-id"
    | "invalid-weights"
    | "invalid-language-map"
    | "invalid-record-path"
    | "missing-record"
    | "unknown-reference"
    | "inconsistent-record"
    | "missing-translation"
    | "changed-record"
    | "schema-violation";
  /** Competition-relative location for a record-set diagnostic. */
  document?: string;
  /** JSON Pointer, or the empty string for the document root. */
  path: string;
  message: string;
}

export type ValidationResult<T> =
  { ok: true; value: T } | { ok: false; errors: ValidationError[] };

export function failure(
  code: ValidationError["code"],
  message: string,
  path = "",
) {
  return { ok: false as const, errors: [{ code, message, path }] };
}

const maxLength = 1024 * 1024;
const maxDepth = 32;

// Decimal literals can round to an integer (including 0) before Ajv sees them.
// All numeric fields in v1 are integers. Compare significant digits when a
// fraction or exponent would otherwise silently change the input.
function roundedInteger(token: string, value: number) {
  if (!Number.isSafeInteger(value) || !/[.eE]/.test(token)) return false;
  const digits = token
    .split(/[eE]/, 1)[0]
    .replace(/[-.]/g, "")
    .replace(/^0+/, "");
  if (value === 0) return digits.length !== 0;
  let end = digits.length;
  while (digits[end - 1] === "0") end--;
  return digits.slice(0, end) !== String(Math.abs(value)).replace(/0+$/, "");
}

export function readJson(text: string): ValidationResult<unknown> {
  const invalid = failure(
    "invalid-json",
    "Expected strict JSON with valid Unicode and exact numbers.",
  );
  const limit = failure(
    "input-limit-exceeded",
    "Document exceeds the size or depth limit.",
  );
  if (typeof text !== "string") return invalid;
  if (text.length > maxLength) return limit;

  // Visit tokens before JSON.parse discards duplicate keys. Abort at the
  // boundary instead of letting the tolerant JSONC parser recover or recurse.
  const duplicate = new SyntaxError("Object keys must be unique.");
  const objects: Set<string>[] = [];
  let depth = 0;
  function enter() {
    if (++depth > maxDepth) throw new RangeError();
  }
  try {
    visit(
      text,
      {
        onObjectBegin() {
          enter();
          objects.push(new Set());
        },
        onObjectProperty(key) {
          const keys = objects[objects.length - 1];
          if (keys.has(key)) throw duplicate;
          keys.add(key);
        },
        onObjectEnd() {
          objects.pop();
          depth--;
        },
        onArrayBegin: enter,
        onArrayEnd() {
          depth--;
        },
        onLiteralValue(value: unknown, offset, length) {
          if (
            typeof value === "number" &&
            roundedInteger(text.slice(offset, offset + length), value)
          )
            throw new SyntaxError();
        },
        onError() {
          throw new SyntaxError();
        },
      },
      { disallowComments: true, allowTrailingComma: false },
    );
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch (error) {
    if (error === duplicate) return failure("duplicate-key", duplicate.message);
    if (error instanceof RangeError) return limit;
    if (error instanceof SyntaxError) return invalid;
    throw error;
  }
}

// In-memory form values must also be ordinary JSON data. Bound visits even
// for shared subtrees and cycles. Never coerce undefined, dates or non-finite numbers.
export function inspectValue(value: unknown): ValidationResult<unknown> {
  let remaining = maxLength;
  const limit = failure(
    "input-limit-exceeded",
    "Document exceeds the size or depth limit.",
  );
  const invalid = failure("invalid-json", "Expected a JSON value.");
  function check(item: unknown, depth: number): typeof invalid | undefined {
    if (--remaining < 0) return limit;
    if (item === null || typeof item === "boolean") return;
    if (typeof item === "number")
      return Number.isFinite(item) ? undefined : invalid;
    if (typeof item === "string") {
      remaining -= item.length;
      if (remaining < 0) return limit;
      return item.isWellFormed() ? undefined : invalid;
    }
    if (typeof item !== "object") return invalid;
    if (depth >= maxDepth) return limit;
    const array = Array.isArray(item);
    const prototype: unknown = Object.getPrototypeOf(item);
    if (
      array
        ? prototype !== Array.prototype
        : prototype !== Object.prototype && prototype !== null
    )
      return invalid;
    const keys = Reflect.ownKeys(item);
    if (array && (keys.pop() !== "length" || keys.length !== item.length))
      return invalid;
    for (const [index, key] of keys.entries()) {
      if (typeof key !== "string") return invalid;
      if (array && key !== String(index)) return invalid;
      if (!array) remaining -= key.length;
      if (!key.isWellFormed()) return invalid;
      const property = Object.getOwnPropertyDescriptor(item, key);
      if (!property?.enumerable || !("value" in property)) return invalid;
      const error = check(property.value, depth + 1);
      if (error) return error;
    }
  }
  return check(value, 0) ?? { ok: true, value };
}
