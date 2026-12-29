# Competition data contracts

The Kit ships eight [Draft 2020-12 JSON Schemas](../schemas/) and [shared definitions](../schemas/common.schema.json). The schemas define the stored JSON. The Kit also checks individual documents in memory. A successful check does **not** establish that a submission was accepted, that a file is safe to publish or that an operation is authorized.

## Use the validator

```ts
import {
  parseDocument,
  validateDocument,
  type Config,
} from "@cludewn/silicon-jam-kit/validation";

const text = '{"schemaVersion":1,"name":"Example","people":[]}';
const result = parseDocument("config", text);
if (result.ok) {
  const config: Config = result.value;
  validateDocument("config", { ...config, name: "New name" });
} else {
  for (const { code, path } of result.errors) console.error(code, path);
}
```

Choose the kind from the trusted operation and expected location. Use `parseDocument` for external JSON text. An ordinary JSON parser can discard duplicate keys before validation. The caller must limit incoming bytes and decode UTF-8 strictly. The Kit accepts strict JSON, checks decoded keys within each object and rejects unpaired surrogates, non-finite numbers and decimals silently rounded to an allowed integer. Version 1 uses only safe integers for numeric fields.

Use `validateDocument` for JSON-compatible form values. Both functions return the validated value without coercion, inserted defaults or removed fields. Treat the result as a snapshot for validation purposes. The in-memory API shares the original object, so validate again after editing. Supply plain data, never executable objects or proxies.

Use dense arrays with the current realm's `Array.prototype`. Apart from `length`, only own, enumerable data properties at consecutive indices are allowed. Frozen arrays are valid. Sparse arrays, array subclasses and arrays with custom or null prototypes are rejected.

Each input is limited to 32 nested containers. Text is limited to 1,048,576 UTF-16 code units. The in-memory traversal also budgets 1,048,576 units, counting one per value and one per UTF-16 code unit in object keys and strings. The core performs no file access, network access, repository discovery or command execution.

### Failure contract

An input failure returns `{ ok: false, errors: [{ code, path, message }] }`. The current implementation stops at one diagnostic. Use the code for control flow. The path is a JSON Pointer, with an empty string for the root. Messages are explanatory and can change. Escape diagnostics for the output context.

| Code                         | Meaning                                                  |
| ---------------------------- | -------------------------------------------------------- |
| `invalid-json`               | Invalid JSON, Unicode or an unrepresentable value        |
| `duplicate-key`              | A decoded object key occurs twice                        |
| `input-limit-exceeded`       | Size or nesting exceeds the input budget                 |
| `invalid-schema-version`     | Missing or malformed version                             |
| `unsupported-schema-version` | Unrecognized integer version                             |
| `schema-violation`           | Wrong document kind, shape, field, type, range or format |
| `duplicate-id`               | Repeated identity in a single list                       |
| `invalid-weights`            | Jam weights do not total 100                             |
| `invalid-language-map`       | Missing source language or duplicate language spellings  |

## Stored files

Every document has its own top-level integer `schemaVersion: 1`. Nested records omit it. Document versions are independent of the installed Kit version and the competition rules version. An incompatible change requires a version change. Readers reject unknown versions without guessing or rewriting input. Keep old valid fixtures when adding compatible optional fields.

The first two paths are relative to the competition root. The rest are relative to `jams/<jam>/`.

| Kind                                            | Location                                   | Content                                                                                                                  |
| ----------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| [config](../schemas/config.schema.json)         | `config.json`                              | Competition name, people with stable internal IDs and optional numeric GitHub IDs, optional language overrides           |
| [agent](../schemas/agent.schema.json)           | `agents/<agent>.json`                      | Current agent profile. Only `co-author` carries a name and email for attribution. `native` and `metadata-only` omit both |
| [jam](../schemas/jam.schema.json)               | `jam.json`                                 | Challenge, mode, stages, entries, judging terms, resolved languages, profile snapshots and versions                      |
| [progress](../schemas/progress.schema.json)     | `progress.json`                            | Released stages, confirmed outcomes and an optional publication or cancellation decision                                 |
| [submission](../schemas/submission.schema.json) | `entries/<entry>/submissions/<stage>.json` | Summary, changes, verification, initial idea, project updates and current limitations                                    |
| [feedback](../schemas/feedback.schema.json)     | `feedback/<stage>/<entry>.json`            | Contributors and observations with optional requests, or a reason playtesting was unavailable                            |
| [twist](../schemas/twist.schema.json)           | `twists/<stage>.json`                      | Common additional requirement for the next stage                                                                         |
| [judgment](../schemas/judgment.schema.json)     | `judgments/<judge>.json`                   | Entry-keyed commits, four scores, overall comments and optional strengths and weaknesses                                 |

Jam and stage IDs use positive decimal strings padded to at least three and two places respectively. Wider IDs have no extra leading zeros. Person, agent and entry IDs use lowercase letters and digits separated by single hyphens. Commits use full lowercase hexadecimal IDs (40 or 64 digits). Identifiers alone cannot establish a safe filesystem path or a valid Git object.

### Settings and language

Config stores current defaults. Omitted language settings inherit `languages.default`, which defaults to English. Additional publication translations default to an empty list. A formal Jam already contains the effective values, including the PR body languages, and one unversioned snapshot in `agents` per agent ID. Several entries can share one profile. Entry-specific `chatLanguage` can override chat without changing the common prompt. Do not reconstruct historical conditions from current defaults.

Localized prose uses `{"sourceLanguage":"ja","values":{"ja":"作品","en":"Work"}}`. Tags follow BCP 47 syntax, including private use. The validator compares complete tags case-insensitively within each language map, PR body list and publication translation list. It preserves the supplied spelling. For example, `pt-BR` and `PT-br` collide, while `pt`, `pt-BR` and `pt-PT` are distinct. The validator checks source presence without consulting a language registry or assessing translation quality. Names, identifiers and technology lists are plain strings.

Jam weights are four integer percentages totaling 100, including possible zero weights. A custom stage type requires an objective. Deadlines use UTC with a trailing `Z`. Time limits are positive whole minutes.

### Records and history

- A stage key in trusted main records its release. Outcomes start empty. `accepted` stores the PR number and commit. `unchanged` stores the previous accepted commit and a reason. `failed`, `withdrawn` and `disqualified` store a reason without an invented commit. Progress can carry `decision: { status: "published" }` or `decision: { status: "cancelled", reason: ... }`. Only a publication merged into main establishes completion.
- The first **accepted** submission needs `initialIdea` and project name, description and instructions, even after a failed first stage. Later omissions inherit the last accepted project information. An empty technologies array clears that optional list. Required project information cannot be cleared. Verification and limitations describe this stage only. Failed or unrun checks are valid records. Never execute instructions during validation.
- Feedback and twist filenames identify the stage that ended. Feedback concerns the latest accepted work. No accepted work, withdrawal or disqualification excludes an entry. Repeating a playtest on the same work is optional. Omit `requests` after observations when there is no request. Use `unavailableReason` in place of observations for an unavailable playtest. A missing required file is a separate condition.
- Each judge records the fixed evaluation commit and all four integer scores from 0 through 5. Zero is a score. Excluded entries receive no scores. Totals, rankings and derived progress do not belong in the documents.

### Limits of single-document validation

Agent profile URLs, including Jam snapshots, receive a URI format check and an HTTP(S) prefix check. These checks can accept a value such as `https://example.org:99999/` that a browser cannot use. Before rendering a link, navigating or fetching, the consuming feature must parse the URL with its platform's URL API and enforce its destination and scheme policy. Escape displayed content for its context. Fetchers must also check redirect targets.

Cross-record checks are separate work. These include path and ID correspondence, protecting historical person and account bindings, resolving agent and judge references, checking stage order and release barriers, verifying prior accepted work, enforcing the first-submission fields, identifying missing feedback and checking judging coverage and commits. Required translations depend on the resolved language settings and the intended use. The current functions do not fetch this context. Git, GitHub, permissions, actual merge evidence and publication filtering remain responsibilities of trusted callers.

## Schema and package verification

Use the [pinned tools](../CONTRIBUTING.md#development-setup). After editing schemas run `pnpm generate:types` and include [the generated file](../src/core/contracts.generated.ts) with the schema changes. The generator compiles a sorted graph with HTTP resolution disabled and formats it with the pinned Prettier. `pnpm check:types` compares in memory without writing. It is part of `pnpm typecheck` and `pnpm check`. Types cannot express all runtime constraints.

Consumers can import `@cludewn/silicon-jam-kit/schemas/jam.schema.json` and its siblings. Register the common schema locally under its declared ID, enable Draft 2020-12 and assert date-time, email and URI formats. The IDs are identifiers, not download endpoints. Only compile trusted Kit schemas. Runtime Ajv compilation requires an environment that permits dynamic code generation. A strict browser CSP may require precompiled validators.

Follow the [Linux/WSL package verification procedure](package-ssg.md#reproduce). In addition to the original M1 checks, `pnpm verify:package` checks the packed schema exports, type-checks a temporary consumer and compares the installed validator in Node.js and a Vite-built Chromium bundle. The M1 probe tuple and its limits remain a separate fixture.
