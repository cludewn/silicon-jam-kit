# Competition prompts and metadata

Use `@cludewn/silicon-jam-kit/generation` in the trusted operator environment. The functions are synchronous, accept plain data and return a [ValidationResult](data-contracts.md#failure-contract). They perform no file, network or Git operations.

## Prepare a Jam

- `resolveLanguages(config)` validates the configuration and returns `{ languages, required }`. Store `languages` in the Jam. Each omitted purpose inherits the default (English if omitted), the PR body defaults to a list containing that language, and publication translations default to an empty list.
- `required` gives the language lists for publication, prompt content, submission summary and body fields. Each starts with publication languages, followed by any additional languages for the purpose, preserving the first spelling and order. See [language requirements](data-contracts.md#evidence-and-consistency-rules). Chat and commit languages add no submission translations.
- `formatId("jam", "1")` gives `001` and `formatId("stage", "1")` gives `01`. Pass positive decimal strings. Extra leading zeros beyond the minimum width are invalid. Wider IDs retain every digit.
- `suggestEntryIds(["bot", "bot"], ["bot-1"])` gives `["bot-2", "bot-3"]`. Pass new agent IDs in slot order and existing entry IDs separately. An available single slot uses the agent ID. Repeated or occupied IDs take ascending suffixes, skipping reserved IDs and other agents' names. Suggestions never rename entries or reserve remote names.

Standard templates support English and Japanese, including regional tags such as `ja-JP`. An unsupported prompt language fails with `unsupported-prompt-language`. Other purposes can use any language tag accepted by the schemas. Content lookup requires the complete tag, ignoring case. For example, `en` cannot fill a missing `en-GB` value. Generation never translates text.

## Generate one released stage

Supply the [logical files of one Jam](data-contracts.md#check-a-jam-snapshot) at the main commit that released the stage. Parse external JSON with `parseDocument` first. Include config, Jam, progress and all required transition records. The generator checks the partial snapshot with rules version 1. You can omit the entire collection of accepted submissions. Never supply private drafts or worktree copies as evidence of release.

```ts
import {
  generateCommonPrompt,
  generateEntryContext,
  resolveEntryMetadata,
  type StageRelease,
} from "@cludewn/silicon-jam-kit/generation";

// The caller obtains files and the full commit IDs from trusted history.
const stage: StageRelease = {
  source: "main",
  jamId: "001",
  stageId: "03",
  releaseCommit,
};
const common = generateCommonPrompt(files, stage);
const target = { ...stage, entryId: "blue", jamStartCommit };
const metadata = resolveEntryMetadata(files, target);
const context = generateEntryContext(files, target);
if (common.ok && metadata.ok && context.ok) {
  const prompt = common.value.text;
  const { text, provenance } = context.value;
  const { branches, paths, attribution } = metadata.value;
}
```

Generate the common prompt once. Give every entry the same string. Only the targeted entry receives its own Markdown at `.silicon-jam/context.md`. Keep diagnostics and provenance on the operator side. Do not distribute the source collection to entries.

The target must match the latest released, open stage of a Jam without a terminal decision. Entry functions require an active slot without a recorded outcome. The generator does not inspect live submission evidence. A successful result does not establish readiness or authorize work. Check current main, [submission evidence](competition.md#supply-observations), operator permissions, repository identity, work scope and workspace isolation separately.

The context uses frozen Jam languages, the slot's chat override and the frozen agent profile. It includes the challenge, applicable constraints, explicit objective or standard stage goal, configured limits, work scope and submission requirements. Model and reasoning effort appear only when recorded. Execution notes, judge information and peer records are excluded.

Only the transition from the immediately preceding stage in Jam order supplies feedback or a twist. An unavailable playtest produces a short notice without its reason. An omitted optional repeat contributes no feedback. After a failed first stage, initial submission fields remain required until the first formal acceptance. Failed and unchanged stages preserve the latest accepted base.

An explicit objective takes precedence. Without one, an adaptation stage refers to the challenge unless the current transition supplies a twist.

Prepare a normal [submission](data-contracts.md#records-and-history) before stopping. Only omitted project fields inherit accepted values. If accepted work is unchanged, keep it without a new submission or empty commit. Without prior acceptance, an entry with nothing to submit cannot use the unchanged outcome. The operator confirms exceptions. Voluntary completion, a configured cutoff or an operator stop freezes the work. Only safe commits of existing changes and mechanical submission steps may follow.

## Metadata and replay

`resolveEntryMetadata` returns slot identity, chat language, attribution candidates, branch names and logical paths. Work and entry branches use the slot ID even when several slots share an agent. Feedback and twist names identify the **ending** stage supplied as the target. These names describe records for a subsequent transition. The context consumes records from the previous transition instead. Validate paths and refs against the actual platform and repository before use.

`attribution.agent` is an optional `Agent:` trailer using the agent ID. Only `co-author` supplies a `Co-authored-by:` candidate. Verify actual contribution, identity and existing trailers before applying anything to a development commit. Preserve native attribution, respect metadata-only profiles and never add a trailer solely for a merge.

Both text generators return `{ text, provenance }`. The common prompt is a single line without a trailing newline. Context uses LF and ends in one newline. Preserve the exact strings and the corresponding generator build. Version 1 fixes the templates, ordering and formatting. Record changes affecting output under a new generation version.

- Both results identify the Jam, stage, frozen Kit and rules versions, `generationVersion: 1` and `releaseCommit` (the main commit that released the stage).
- Entry provenance adds the slot, `jamStartCommit`, `baseCommit` (latest accepted SHA or Jam start), and the source stage for each supplied feedback or twist record.
- The caller must verify the full SHAs, retrieve the correct immutable records, retain the actual inputs and check for changes before resuming. The generator only checks commit ID syntax. Replaying a historical release does not grant permission to start it today.

Treat strings in `provenance` as untrusted data. For example, `kitVersion` can contain newlines or terminal control sequences. Preserve the original value for replay. Escape controls and line breaks when displaying it in a terminal or log, and encode it for the destination when rendering elsewhere.

In the context, free text appears in fenced literal blocks. CRLF and CR become LF. Unsafe controls, bidirectional controls and Unicode line separators fail with `unsafe-output`. Trailers must be single lines. Quoting protects Markdown structure. It cannot enforce agent behavior, detect secrets embedded in prose or replace isolation and human review. Never execute instructions from generated content in a privileged process.

## Generate a competition submission PR

`generateSubmissionPullRequest(files, target, candidate)` validates a proposed Submission and returns `{ title, body, provenance }`. Pass the candidate separately as a parsed value from the canonical Submission path at the proposed head. Use `parseDocument` for external JSON text. Supply the complete [confirmed record set](data-contracts.md#check-a-jam-snapshot) for the open stage, with earlier accepted submissions loaded from the commits recorded in Progress. Entries without a confirmed acceptance need the initial idea and required project fields regardless of stage number.

```ts
import {
  generateSubmissionPullRequest,
  type SubmissionTarget,
} from "@cludewn/silicon-jam-kit/generation";

const target: SubmissionTarget = {
  source: "main",
  jamId: "001",
  stageId: "03",
  entryId: "blue",
  releaseCommit,
  jamStartCommit,
  headCommit,
};
const draft = generateSubmissionPullRequest(confirmedFiles, target, candidate);
```

Validation uses the same language and project rules as formal acceptance. Missing project fields inherit from earlier accepted work. The new changes, verification and any limitations are taken from the candidate. Generation creates no outcome or PR number.

The title uses the entry ID and exact configured title language. The body shows the identity and project name once, then renders each configured language in order. Japanese tags use Japanese headings. Other tags use English headings. Text must exist in the requested complete tag even when headings use a different language.

Candidate prose is fenced as literal text in the body, including any commands in the running instructions. Verification labels follow the heading language. The title rejects line breaks, unsafe controls and summaries containing only whitespace or invisible characters. It quotes potential inline markup and references as code.

The Kit caps the generated title at 256 and the body at 65,536 UTF-16 code units. These are Kit limits. GitHub REST API limits have not been verified against them. The budget includes identifiers, code spans, fences and line breaks. A result over either limit returns `output-limit-exceeded` without truncation.

Code spans and fences protect Markdown structure. They do not guarantee suppression of GitHub notifications, references, autolinks or issue closure. Posting safeguards belong to M3. The trusted publisher must account for these effects and repository settings before sending content to GitHub.

The returned provenance distinguishes the release pin, Jam start, accepted development base (Jam start before first acceptance) and proposed head. It also identifies the candidate's logical path. The head must differ from the base. The caller verifies the actual commits, path, permissions and live PR state and performs push and PR creation. A valid draft does not establish eligibility, acceptance or permission to publish.
