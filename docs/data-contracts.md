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

## Check a Jam snapshot

See [Competition state, progression and standings](competition.md) for the derived state, submission evidence, judging targets, handoff requirements and [score calculation](competition.md#calculate-standings).

See [Competition prompts and metadata](generation.md) for resolving language settings and generating stage inputs from released records.

Use `validateRecords` from the same package entry point for relationships between files. Supply a plain object keyed by exact competition-relative paths with forward slashes. Each value is the document itself. Parse untrusted text with `parseDocument` first and reject duplicate paths before constructing the object. The validator rechecks document structure and version. It never resolves paths on disk.

```ts
import { validateRecords } from "@cludewn/silicon-jam-kit/validation";

// The caller supplies one Jam, its config and all records for this snapshot.
const result = validateRecords(files, {
  previous: confirmedFiles,
  previousScope: "complete",
});
if (result.ok) {
  const project = result.value.projects.get("blue");
  console.log(project?.name);
}
```

Use one call per Jam. Include only competition JSON records. The caller must enumerate all relevant Jams when checking a proposed config change. Use the current `config.json` for people and the frozen profiles and effective languages in `jam.json` for historical conditions. Current `agents/<id>.json` files are optional and may differ from the snapshots. Their file names must agree with their IDs when supplied.

| Scope                | Required evidence                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `complete` (default) | Config, one Jam, progress, every accepted submission and all records required at the current release boundary. Publication additionally requires every judge's file. A complete snapshot can describe a Jam still in progress.                                                                                                                                                                         |
| `partial`            | Config and one Jam suffice for setup. With progress, check its entire released prefix and required feedback and twists. Before publication, the caller may omit the whole submission collection for a main-only view. Supplying any submission requires the full accepted history. Individual private judgments can be checked after final outcomes. A published decision still requires all evidence. |

Call `validateRecords(files, { scope: "partial" })` explicitly to request the second mode. Successful results retain their scope. Never use partial success to certify completeness. The returned `projects` map holds the last resolved project per entry with supplied accepted work, including historical work of terminated entries. It does not indicate judging eligibility. No project is inferred from absent submissions. Project updates replace only supplied fields. Nested values may share input references.

### Evidence and consistency rules

- Stages start at `01` and increase in numeric order. The stored list defines the sequence, independent of the mode preset and object key order. Released stages form a prefix. A later release requires a confirmed outcome for every previously active entry and at least one entry still participating. A failed entry remains active. If everyone withdraws or is disqualified, the outcomes remain valid but even an empty successor stage is invalid. The last defined stage cannot schedule a following activity.
- Each acceptance uses a distinct PR and merge commit within the Jam. Supply the submission at its canonical path from that accepted revision, even before integration into main. The caller must verify its provenance. A failed stage preserves prior work. Unchanged requires exactly that prior commit. Withdrawal and disqualification exclude the entry from later stages and judging.
- A transition consumes feedback and twists for its ending stage according to `after`. Feedback is required for each remaining entry with accepted work unless the same commit already has a feedback record. A file with an unavailable reason also records that attempt. Unknown contributors, unsolicited records, premature releases and unexpected paths fail.
- A complete snapshot includes judgments only at publication. Each supplied judge must be registered and assigned. Every file must cover exactly the active entries with accepted work and name each last accepted SHA, even after a final failure.
- Pass trusted prior records in `previous` to detect deletion or modification. Supply the earlier config to protect existing numeric account bindings. Previously unlinked people may gain an account. Current defaults and agent profiles can change. Jam conditions, confirmed outcomes, released stage keys, submissions, feedback, twists and judgments are preserved. Outcomes can be added to open stages. A terminal decision seals progress. Object key order is irrelevant. The validator cannot detect edits to history the caller omits.

`previousScope` describes the evidence in `previous` independently of the current `scope`. It defaults to `"partial"` for individual prior records. In that mode an omitted file proves nothing about its past existence. For a full comparison, the trusted caller must enumerate the entire prior snapshot, including optional feedback, and set `previousScope: "complete"`. The validator checks that snapshot against the complete requirements above. Only the caller can establish that no optional file was omitted.

Releasing the next stage fixes the entire feedback set for the ending stage. With complete prior evidence, even an optional repeat playtest cannot be added to a past transition, including after publication or cancellation. A new transition can include repeat feedback when it is first recorded.

All localized prose requires the Jam's publication primary and translation languages. Additional requirements depend on use.

| Use                                                                                          | Additional language requirements |
| -------------------------------------------------------------------------------------------- | -------------------------------- |
| Challenge, stage objective, feedback observations and requests, twist                        | Common prompt language           |
| Submission summary                                                                           | PR title language                |
| Resolved project description and instructions, changes, verification details and limitations | PR body languages                |
| Initial idea, outcome and cancellation reasons, unavailable reason and judging comments      | Publication languages only       |

Chat and commit settings do not add translation obligations. The validator checks presence, not semantic equivalence. Project translations are checked at first acceptance and whenever the corresponding field is supplied. Inherited fields already satisfy the same frozen language requirements.

Record errors use the same failure contract. When known, `document` identifies a logical file and `path` points inside it. This includes unexpected or removed records with safe logical names. Unsafe keys such as paths with traversal components are omitted from diagnostics. Additional codes are `invalid-record-path`, `missing-record`, `unknown-reference`, `inconsistent-record`, `missing-translation` and `changed-record`. Git history, repository identity, actual merge evidence, permissions and publication filtering remain responsibilities of trusted callers.

## Schema and package verification

Use the [pinned tools](../CONTRIBUTING.md#development-setup). After editing schemas run `pnpm generate:types` and include [the generated file](../src/core/contracts.generated.ts) with the schema changes. The generator compiles a sorted graph with HTTP resolution disabled and formats it with the pinned Prettier. `pnpm check:types` compares in memory without writing. It is part of `pnpm typecheck` and `pnpm check`. Types cannot express all runtime constraints.

Consumers can import `@cludewn/silicon-jam-kit/schemas/jam.schema.json` and its siblings. Register the common schema locally under its declared ID, enable Draft 2020-12 and assert date-time, email and URI formats. The IDs are identifiers, not download endpoints. Only compile trusted Kit schemas. Runtime Ajv compilation requires an environment that permits dynamic code generation. A strict browser CSP may require precompiled validators.

Follow the [Linux/WSL package verification procedure](package-ssg.md#reproduce). In addition to the original M1 checks, `pnpm verify:package` checks the packed schema exports, type-checks a temporary consumer and compares the installed validator in Node.js and a Vite-built Chromium bundle. The M1 probe tuple and its limits remain a separate fixture.
