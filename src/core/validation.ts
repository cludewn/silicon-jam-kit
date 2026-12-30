import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import { fullFormats } from "ajv-formats/dist/formats.js";
import common from "../../schemas/common.schema.json" with { type: "json" };
import config from "../../schemas/config.schema.json" with { type: "json" };
import agent from "../../schemas/agent.schema.json" with { type: "json" };
import jam from "../../schemas/jam.schema.json" with { type: "json" };
import progress from "../../schemas/progress.schema.json" with { type: "json" };
import submission from "../../schemas/submission.schema.json" with { type: "json" };
import feedback from "../../schemas/feedback.schema.json" with { type: "json" };
import twist from "../../schemas/twist.schema.json" with { type: "json" };
import judgment from "../../schemas/judgment.schema.json" with { type: "json" };
import type { Documents } from "./contracts.generated.js";
import {
  failure,
  inspectValue,
  readJson,
  type ValidationResult,
} from "./input.js";

export type {
  Agent,
  Config,
  Jam,
  Progress,
  Submission,
  Feedback,
  Twist,
  Judgment,
  Documents,
} from "./contracts.generated.js";
export type { ValidationResult, ValidationError } from "./input.js";

// Keep the published schemas standard. For tagged unions Ajv checks the
// required, disjoint const/enum tags at compile time and reports just that branch.
function withDiscriminators(schema: object): object {
  if ("oneOf" in schema) {
    const [first] = schema.oneOf as { properties: object }[];
    const propertyName = ["mode", "type", "status"].find((key) =>
      Object.hasOwn(first.properties, key),
    );
    return propertyName
      ? { ...schema, type: "object", discriminator: { propertyName } }
      : schema;
  }
  return Object.fromEntries(
    Object.entries(schema).map(([key, child]: [string, unknown]) => [
      key,
      child && typeof child === "object" && !Array.isArray(child)
        ? withDiscriminators(child)
        : child,
    ]),
  );
}

const ajv = new Ajv2020({
  strict: true,
  discriminator: true,
  ownProperties: true,
  coerceTypes: false,
  removeAdditional: false,
  useDefaults: false,
  allErrors: false,
  logger: false,
  formats: {
    "date-time": fullFormats["date-time"],
    email: fullFormats.email,
    uri: fullFormats.uri,
  },
  schemas: [withDiscriminators(common)],
});
const schemas = {
  config,
  agent,
  jam,
  progress,
  submission,
  feedback,
  twist,
  judgment,
} satisfies Record<keyof Documents, object>;
const validators = new Map(
  Object.entries(schemas).map(([kind, schema]) => [
    kind,
    ajv.compile(withDiscriminators(schema)),
  ]),
);

function schemaError(errors: ErrorObject[], value: object) {
  if (!errors.length)
    return failure("schema-violation", "Document does not match the schema.");
  // Feedback has no tag. Ignore the other branch's missing identifying field.
  const union = errors.find((error) => error.keyword === "oneOf");
  if (union) {
    const observed = Object.hasOwn(value, "observations");
    if (
      union.instancePath !== "" ||
      observed === Object.hasOwn(value, "unavailableReason")
    )
      return failure(
        "schema-violation",
        "Expected exactly one schema alternative.",
        union.instancePath,
      );
    const other = observed ? "unavailableReason" : "observations";
    errors = errors.filter(
      (error) =>
        error.keyword !== "required" || error.params.missingProperty !== other,
    );
  }

  // Never include input values or arbitrary additional property names.
  const detail = errors.reduce((a, b) =>
    b.instancePath.length > a.instancePath.length ? b : a,
  );
  let path = detail.instancePath;
  if (
    detail.keyword === "required" &&
    typeof detail.params.missingProperty === "string"
  ) {
    path += "/" + detail.params.missingProperty;
  }
  return failure(
    "schema-violation",
    "Expected a value matching the document schema (" + detail.keyword + ").",
    path,
  );
}

// After schema validation, only LocalizedText has a sourceLanguage property.
// The active document alone cannot tell us which translations are required.
function checkSources(
  value: unknown,
  path = "",
): ValidationResult<never> | undefined {
  if (typeof value !== "object" || value === null) return;
  if (
    "sourceLanguage" in value &&
    typeof value.sourceLanguage === "string" &&
    "values" in value &&
    typeof value.values === "object" &&
    value.values
  ) {
    const tags = Object.keys(value.values);
    const languages = new Set(tags.map((tag) => tag.toLowerCase()));
    if (
      languages.size !== tags.length ||
      !languages.has(value.sourceLanguage.toLowerCase())
    ) {
      return failure(
        "invalid-language-map",
        "Expected the original language and distinct language tags.",
        path + "/values",
      );
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const error = checkSources(child, path + "/" + key);
    if (error) return error;
  }
}

function checkIds(rows: { id: string; githubId?: number }[], path: string) {
  const ids = new Set<string>();
  const accounts = new Set<number>();
  for (let index = 0; index < rows.length; index++) {
    const { id, githubId } = rows[index];
    if (ids.has(id))
      return failure(
        "duplicate-id",
        "Expected a unique identifier.",
        path + "/" + index + "/id",
      );
    ids.add(id);
    if (githubId !== undefined) {
      if (accounts.has(githubId))
        return failure(
          "duplicate-id",
          "Expected a unique GitHub account.",
          path + "/" + index + "/githubId",
        );
      accounts.add(githubId);
    }
  }
}

function checkTags(tags: string[] | undefined, path: string) {
  if (!tags) return;
  const seen = new Set<string>();
  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i].toLowerCase();
    if (seen.has(tag))
      return failure(
        "invalid-language-map",
        "Expected distinct language tags.",
        path,
      );
    seen.add(tag);
  }
}

// These checks require no history, filesystem or related documents.
function checkContents(document: Documents[keyof Documents]) {
  if ("languages" in document && document.languages) {
    const { git, publication } = document.languages;
    const error =
      checkTags(git?.pullRequest?.body, "/languages/git/pullRequest/body") ??
      checkTags(
        publication?.translations,
        "/languages/publication/translations",
      );
    if (error) return error;
  }
  if ("people" in document) return checkIds(document.people, "/people");
  if ("judging" in document) {
    const sum = Object.values(document.judging.weights).reduce(
      (a, b) => a + b,
      0,
    );
    if (sum !== 100)
      return failure(
        "invalid-weights",
        "Weights must total 100 percent.",
        "/judging/weights",
      );
    for (const key of ["agents", "stages", "entries"] as const) {
      const error = checkIds(document[key], "/" + key);
      if (error) return error;
    }
  }
  return checkSources(document);
}

/** Validate JSON-compatible form values. Use parseDocument for external text. */
export function validateDocument<K extends keyof Documents>(
  kind: K,
  value: unknown,
): ValidationResult<Documents[K]> {
  const validate = validators.get(kind);
  if (!validate) return failure("schema-violation", "Unknown document kind.");
  const input = inspectValue(value);
  if (!input.ok) return input;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return failure("schema-violation", "Expected a document object.");
  }
  if (
    !Object.hasOwn(value, "schemaVersion") ||
    !("schemaVersion" in value) ||
    !Number.isSafeInteger(value.schemaVersion)
  ) {
    return failure(
      "invalid-schema-version",
      "Expected an integer schema version.",
      "/schemaVersion",
    );
  }
  if (value.schemaVersion !== 1) {
    return failure(
      "unsupported-schema-version",
      "Unsupported schema version.",
      "/schemaVersion",
    );
  }
  if (!validate(value)) return schemaError(validate.errors ?? [], value);
  // The generated document map and the validators share the same schema roots.
  const document = value as Documents[K];
  return checkContents(document) ?? { ok: true, value: document };
}

/** Reject ambiguous input before parsing destroys information about duplicate keys. */
export function parseDocument<K extends keyof Documents>(
  kind: K,
  text: string,
): ValidationResult<Documents[K]> {
  const input = readJson(text);
  return input.ok ? validateDocument(kind, input.value) : input;
}
