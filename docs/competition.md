# Competition state, progression and standings

The `@cludewn/silicon-jam-kit/competition` entry point provides three synchronous functions for one Jam. Each accepts the [logical files used by validateRecords](data-contracts.md#check-a-jam-snapshot) and returns a `ValidationResult`. Parse external text with `parseDocument` first. Keep inputs unchanged while using a result. Some returned values share input references.

The caller establishes the source of the records and evidence. **Neither a successful result nor a prepared assessment authenticates a PR, authorizes an operation or changes the competition.** Use trusted code to verify repository identity, current refs, the exact PR and validation run, base and head, merge parents, tree, permitted changes and submission provenance. Repeat those checks before advancing and in trusted CI. Never read a claim of verified evidence or main provenance from a submission or Studio draft.

## Read a snapshot

```ts
import {
  deriveCompetition,
  assessAdvance,
  type EntryEvidence,
} from "@cludewn/silicon-jam-kit/competition";

// files contains the validated source documents for one Jam.
// A successful lookup found no valid PR for blue.
const evidence: EntryEvidence[] = [
  { jamId: "001", stageId: "01", entryId: "blue", kind: "none" },
];
const view = deriveCompetition(files, { source: "main", evidence });
if (view.ok && view.value.source === "main") {
  const { state } = view.value;
  console.log(state.status, state.stages, state.entryAt("01", "blue"));
  console.log(state.lastAccepted.get("blue"), state.judging);
}
```

Use `source: "main"` for trusted main records, supplemented with accepted submissions at the recorded commits. Use `source: "preview"` for proposals. A preview returns only a `projection`, separate from main's `state`. All its outcomes, commits and judging targets are hypothetical. Publication and cancellation in a preview appear as `publication-pending` and `cancellation-pending`. Only merged decisions establish `completed` or `cancelled`.

The default scope is `complete`. For a main-only view without submissions, use `scope: "partial"`. Both results retain the scope. A missing progress document in partial setup yields `unknown` for the Jam, stages and entries. Local drafts are outside this API. All three functions support competition rules version 1. Other versions return `unsupported-rules-version`, independently of the document schema version.

- A Jam with progress and no releases is `ready`. A released Jam is `in-progress` until all final outcomes are recorded, then `judging`. A terminal decision takes precedence.
- Stages follow the frozen list in Jam order. An absent stage key means `pending`. A released stage is `open` until its `recordedCount` equals the `activeCount` at the start of that stage. A `closed` stage does not release its successor.
- `entryAt(stageId, entryId)` returns the recorded outcome in preference to current observations. Withdrawal and disqualification make later stages `not-applicable`. Other unreleased cells are `pending`. Unknown IDs return `undefined`.
- `lastAccepted` retains historical work, including that of terminated entries. Failed and unchanged outcomes preserve the previous commit. An entry without an acceptance has no commit. `judging` is undefined until final outcomes and remains undefined after cancellation. It lists active entries and their last accepted commits, even after a final failure. An empty list means nobody qualifies. It implies no decision to publish or cancel.

## Supply observations

Provide at most one normalized observation per unresolved entry in the latest released stage. Include the exact Jam, stage and entry IDs. Missing evidence leaves the cell `unknown`. Use `conflict` for ambiguous candidates. Duplicate rows, stale bases and mismatched targets for unresolved entries are input errors.

An earlier observation for an entry with a recorded outcome cannot override that outcome. It may refer to the entry's own recorded PR or commit. `deriveCompetition` rejects a PR number or candidate merge commit claimed by different entries, regardless of observation order or whether either entry already has a recorded outcome. `assessAdvance` checks these conflicts only when a handoff applies. It returns `not-applicable` before examining observations for an unstarted, judging or terminal Jam.

| Evidence kind             | Additional fields                                                 | Entry status |
| ------------------------- | ----------------------------------------------------------------- | ------------ |
| `none`                    | None, after a complete lookup                                     | `ready`      |
| `closed`                  | `pullRequest` closed without merge and no other active submission | `ready`      |
| `open`                    | Valid open `pullRequest`                                          | `submitted`  |
| `merged-unverified`       | `pullRequest`                                                     | `unresolved` |
| `conflict`, `unavailable` | None                                                              | `unresolved` |
| `verified-candidate`      | `pullRequest`, actual merge `commit`, `previousCommit`            | `candidate`  |

For a first acceptance use `previousCommit: null`. The trusted caller still verifies the Jam start commit. A candidate cannot change the recorded count, close a stage, replace the last accepted commit or add a judging target.

## Assess a handoff

```ts
// Start with a complete snapshot of main. The trusted caller has checked
// the merged PR. The operator has decided that red failed this stage.
const result = assessAdvance(files, {
  source: "main",
  evidence: [
    {
      jamId: "001",
      stageId: "01",
      entryId: "blue",
      kind: "verified-candidate",
      pullRequest: 12,
      previousCommit: null,
      commit: mergeCommit,
    },
    { jamId: "001", stageId: "01", entryId: "red", kind: "none" },
  ],
  submissions: { blue: submission },
  exceptions: { red: { status: "failed", reason } },
});
if (result.ok && result.value.status === "blocked") {
  const { unresolvedEntries, missingFeedback, twistMissing } = result.value;
  console.log(unresolvedEntries, missingFeedback, twistMissing);
}
```

Supply the submission from each candidate commit. Exceptions take the existing non-acceptance outcome shapes and require a confirmed absence of an active submission (`none` or `closed`). Verify and resolve conflicts before proposing an exception. The assessment checks a temporary projection of these outcomes against the same history rules as stored records. `confirmedCount` counts existing outcomes only. `candidateCount` counts verified acceptance candidates. Proposed exceptions can resolve remaining entries for planning.

Once every result is accounted for, use `requiredFeedback`, `missingFeedback`, `twistRequired` and `twistMissing` to prepare the ending stage's records. Pass them as `feedback` keyed by entry and a single `twist` in another assessment. Keep drafts separate from the current files. Only active entries with accepted work need feedback when scheduled. Repeating a recorded attempt on the same commit is optional, including after an unavailable playtest.

- `not-applicable` means no stage has started, the Jam is judging or a terminal decision exists.
- `blocked` lists unmet conditions. With zero remaining participants, `no-active-entries` stops release of a successor. Recording outcomes alone remains valid. History validation also rejects an empty successor in this case. Failed entries stay active.
- `prepared` identifies the next stage or final handoff to judging. Before reporting a prepared release, the assessment validates progress including the new stage ID and empty outcomes against the in-memory input budget. Exceeding it returns `input-limit-exceeded`. Final outcomes can be recorded even with no judging targets. No new official records are returned.

Before saving, check the exact serialized JSON separately with `parseDocument`. Whitespace, punctuation and escaping contribute to the text limit of 1,048,576 UTF-16 code units. An in-memory value can pass assessment while its serialized form exceeds this limit.

Invalid documents, conflicting proposals and premature intermission records return validation errors. Before accepting a real change, validate the whole proposed snapshot against complete prior records with `validateRecords` and `previousScope: "complete"`. Confirm outcomes, intermission records and the next release together. Never publish private drafts or use derived state as an additional source of truth.

## Calculate standings

```ts
import { calculateStandings } from "@cludewn/silicon-jam-kit/competition";

const result = calculateStandings(files, { source: "private-review" });
if (result.ok && result.value.status === "calculated") {
  const format = new Intl.NumberFormat("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  for (const { entryId, rank, score } of result.value.ranked) {
    const display = format.format(score.numerator / score.denominator);
    console.log(rank, entryId, display);
  }
}
```

The source is required and appears in every successful result. Choose it in trusted code.

- `private-review` uses partial validation before publication. Use the frozen Jam, progress and transition records with the independently collected judgments. The entire submission collection may be omitted. If present, it must cover every acceptance. Keep scores private until all judges have finished. A published decision is invalid here.
- `publication` requires a complete snapshot with a published decision, every accepted submission and every assigned judge's file. The caller must establish that the publication merged into trusted main. A proposal containing the same JSON cannot prove this.

| Status                | Meaning                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `not-ready`           | Final outcomes are unavailable or the Jam was cancelled. There are no standings.                                                      |
| `incomplete`          | Private review is missing one or more assigned judges. `missingJudges` lists their IDs in Jam order. No scores or ranks are returned. |
| `no-eligible-entries` | `ranked` is empty. The operator decides how to proceed. Publication still requires an empty `entries` object in each judge's file.    |
| `calculated`          | Every eligible entry has a rank, its last accepted commit and an exact score.                                                         |

The last two results also include `unranked` with a reason for each excluded entry (`no-accepted-work`, `withdrawn` or `disqualified`). A failed final stage preserves a prior acceptance. Zero is a ranked score. A supplied judgment with an omitted entry, missing score, wrong commit or extra entry is a validation error even during private review. Each judge must supply all four integer scores, including those with zero weight.

For each entry, the numerator sums each judge's four scores multiplied by their frozen integer percentage weights. The denominator is 100 times the number of assigned judges. The result ranges from 0 to 5. All entries share the denominator, so the Kit compares integer numerators directly. Equal totals share a rank and retain Jam order. Two first places are followed by third place. Round only for display. For example, 1201/300 and 1200/300 both display as 4.00 but the former ranks higher.
