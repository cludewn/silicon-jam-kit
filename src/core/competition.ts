import type {
  Feedback,
  Outcome,
  Submission,
  Twist,
} from "./contracts.generated.js";
import { inspectValue, type ValidationResult } from "./input.js";
import {
  checked,
  checkFeedback,
  checkTwist,
  transitionRequirements,
  recordMap,
  inspectRecords,
  InvalidRecord,
  type Files,
  type Scope,
} from "./records.js";
import {
  standings,
  type StandingsResult,
  type StandingsSource,
} from "./scoring.js";
export type {
  RankedEntry,
  StandingsResult,
  StandingsSource,
  UnrankedEntry,
} from "./scoring.js";

type Observation =
  | { kind: "none" | "conflict" | "unavailable" }
  | { kind: "open" | "closed" | "merged-unverified"; pullRequest: number }
  | {
      kind: "verified-candidate";
      pullRequest: number;
      commit: string;
      previousCommit: string | null;
    };

export type EntryEvidence = Observation & {
  jamId: string;
  stageId: string;
  entryId: string;
};
export type CompetitionOptions = {
  source: "main" | "preview";
  scope?: Scope;
  evidence?: readonly EntryEvidence[];
};

export type EntryState =
  | { status: "pending" | "unknown" | "not-applicable" }
  | Outcome
  | {
      status: "candidate";
      evidence: Extract<EntryEvidence, { kind: "verified-candidate" }>;
    }
  | {
      status: "ready" | "submitted" | "unresolved";
      evidence: EntryEvidence;
    };

type Snapshot = ReturnType<typeof inspectRecords>;

function check<T>(read: () => T): ValidationResult<T> {
  try {
    return { ok: true, value: read() };
  } catch (error) {
    if (error instanceof InvalidRecord)
      return { ok: false, errors: [error.diagnostic] };
    throw error;
  }
}

function invalid(message: string): never {
  throw new InvalidRecord("inconsistent-record", message);
}

function snapshot(files: Files, scope: Scope) {
  if (scope !== "complete" && scope !== "partial")
    invalid("Unknown validation scope.");
  return inspectRecords(files, scope, undefined, 1);
}

// Recorded outcomes win, but their observations still reserve PRs and commits
// against other entries. An old observation may repeat its own acceptance.
function observations(
  { context: { jam, progressFile }, history, progress }: Snapshot,
  evidence: readonly EntryEvidence[],
) {
  const result = new Map<string, EntryEvidence>();
  if (!Array.isArray(evidence) || !inspectValue(evidence).ok)
    invalid("Expected submission evidence.");
  if (!evidence.length) return result;
  if (!progress || !history.released)
    invalid("Evidence requires a released stage.");
  const stageId = jam.stages[history.released - 1].id;
  const pulls = new Map(history.pulls);
  const commits = new Map(history.commits);
  for (const row of evidence as readonly EntryEvidence[]) {
    if (
      !row ||
      row.jamId !== jam.id ||
      row.stageId !== stageId ||
      (!history.active.has(row.entryId) && !history.terminated.has(row.entryId))
    )
      invalid("Evidence does not identify a current entry and stage.");
    const id = row.entryId;
    const recorded = Object.hasOwn(progress.stages[stageId].outcomes, id);
    if (
      !recorded &&
      (!history.active.has(id) || progress.decision || result.has(id))
    )
      invalid("Unexpected or ambiguous submission evidence.");
    switch (row.kind) {
      case "none":
      case "unavailable":
      case "conflict":
        break;
      case "open":
      case "closed":
      case "merged-unverified":
      case "verified-candidate": {
        const pr = row.pullRequest;
        const prOwner = pulls.get(pr);
        if (
          !Number.isSafeInteger(pr) ||
          pr < 1 ||
          (prOwner !== undefined && (!recorded || prOwner !== id))
        )
          invalid("Expected a distinct submission PR.");
        pulls.set(pr, id);
        if (row.kind === "verified-candidate") {
          const commitOwner = commits.get(row.commit);
          if (commitOwner !== undefined && (!recorded || commitOwner !== id))
            invalid("Expected a distinct submission commit.");
          commits.set(row.commit, id);
          if (recorded) continue;
          if (row.previousCommit !== (history.latest.get(id) ?? null))
            invalid("Stale or repeated acceptance candidate.");
          const outcome = {
            status: "accepted",
            pullRequest: pr,
            commit: row.commit,
          };
          checked(
            "progress",
            {
              schemaVersion: 1,
              stages: { [stageId]: { outcomes: { [id]: outcome } } },
            },
            progressFile,
          );
        }
        break;
      }
      default:
        invalid("Unknown evidence kind.");
    }
    if (!recorded) result.set(id, row);
  }
  return result;
}

function entryObservation(evidence?: EntryEvidence): EntryState {
  if (!evidence) return { status: "unknown" };
  switch (evidence.kind) {
    case "closed":
    case "none":
      return { status: "ready", evidence };
    case "open":
      return { status: "submitted", evidence };
    case "verified-candidate":
      return { status: "candidate", evidence };
    default:
      return { status: "unresolved", evidence };
  }
}

function jamStatus(
  { progress, history }: Snapshot,
  source: CompetitionOptions["source"],
) {
  if (!progress) return "unknown";
  if (progress.decision?.status === "cancelled")
    return source === "main" ? "cancelled" : "cancellation-pending";
  if (progress.decision?.status === "published")
    return source === "main" ? "completed" : "publication-pending";
  if (history.final) return "judging";
  return history.released ? "in-progress" : "ready";
}

function describe(
  records: Snapshot,
  source: CompetitionOptions["source"],
  evidence: Map<string, EntryEvidence>,
) {
  const {
    context: { jam },
    progress,
    history,
  } = records;
  const { released, final, latest, eligible, terminated } = history;
  const positions = new Map(jam.stages.map(({ id }, i) => [id, i]));
  const stages = jam.stages.map(({ id }, i) => {
    const summary = history.stages[i];
    if (!summary)
      return {
        id,
        status: progress ? ("pending" as const) : ("unknown" as const),
      };
    return {
      id,
      status: summary.closed ? ("closed" as const) : ("open" as const),
      activeCount: summary.activeCount,
      recordedCount: summary.recordedCount,
    };
  });

  // Keep the snapshot sparse: an unreleased schedule need not allocate a
  // stage-by-entry matrix.
  function entryAt(stageId: string, entryId: string): EntryState | undefined {
    const i = positions.get(stageId);
    const end = terminated.get(entryId)?.index;
    if (i === undefined || (end === undefined && !history.active.has(entryId)))
      return;
    if (!progress) return { status: "unknown" };
    if (end !== undefined && i > end) return { status: "not-applicable" };
    if (i >= released) return { status: "pending" };
    const { outcomes } = progress.stages[stageId];
    if (Object.hasOwn(outcomes, entryId)) return outcomes[entryId];
    return entryObservation(evidence.get(entryId));
  }

  return {
    jamId: jam.id,
    status: jamStatus(records, source),
    stages,
    entryAt,
    lastAccepted: latest as ReadonlyMap<string, string>,
    judging: final
      ? eligible.map((entryId) => ({ entryId, commit: latest.get(entryId)! }))
      : undefined,
  } as const;
}

type State = ReturnType<typeof describe>;
export type CompetitionState = { scope: Scope } & (
  { source: "main"; state: State } | { source: "preview"; projection: State }
);

/** A caller-supplied source describes provenance. It does not prove it. */
export function deriveCompetition(
  files: Files,
  options: CompetitionOptions,
): ValidationResult<CompetitionState> {
  return check(() => {
    if (options?.source !== "main" && options?.source !== "preview")
      invalid("Unknown competition source.");
    const { source, scope = "complete", evidence = [] } = options;
    const records = snapshot(files, scope);
    const view = describe(records, source, observations(records, evidence));
    return source === "main"
      ? { source, scope, state: view }
      : { source, scope, projection: view };
  });
}

/** Calculate one private review or read results from a trusted publication. */
export function calculateStandings(
  files: Files,
  options: { source: StandingsSource },
): ValidationResult<StandingsResult> {
  return check(() => {
    if (
      options?.source !== "private-review" &&
      options?.source !== "publication"
    )
      invalid("Unknown standings source.");
    const { source } = options;
    const published = source === "publication";
    const records = snapshot(files, published ? "complete" : "partial");
    if (published !== (records.progress?.decision?.status === "published"))
      throw new InvalidRecord(
        "inconsistent-record",
        "The standings source must match the publication decision.",
        records.context.progressFile,
        "/decision",
      );
    return standings(records, source);
  });
}

export type AdvanceInput = {
  source: "main";
  evidence?: readonly EntryEvidence[];
  exceptions?: Readonly<
    Record<string, Exclude<Outcome, { status: "accepted" }>>
  >;
  submissions?: Readonly<Record<string, Submission>>;
  feedback?: Readonly<Record<string, Feedback>>;
  twist?: Twist;
};

type Blocker =
  | "unresolved-entry"
  | "unverified-submission"
  | "conflicting-evidence"
  | "missing-feedback"
  | "missing-twist"
  | "no-active-entries";

export type AdvanceAssessment =
  | {
      status: "not-applicable";
      reason: "terminal-jam" | "not-started" | "judging";
    }
  | {
      status: "blocked" | "prepared";
      stageId: string;
      nextStageId?: string;
      target: "next-stage" | "judging";
      activeCount: number;
      confirmedCount: number;
      candidateCount: number;
      unresolvedEntries: readonly string[];
      requiredFeedback: readonly string[];
      missingFeedback: readonly string[];
      twistRequired: boolean;
      twistMissing: boolean;
      blockers: readonly Blocker[];
    };

/** Assess one prospective handoff. Never returns an updated official snapshot. */
export function assessAdvance(
  files: Files,
  input: AdvanceInput,
): ValidationResult<AdvanceAssessment> {
  return check<AdvanceAssessment>(() => {
    if (input?.source !== "main")
      invalid("Advancement requires current main records.");
    const current = snapshot(files, "complete");
    const { context, progress, history } = current;
    const { jam, root, progressFile } = context;
    if (progress?.decision)
      return { status: "not-applicable", reason: "terminal-jam" };
    if (!progress || !history.released)
      return { status: "not-applicable", reason: "not-started" };
    if (history.final) return { status: "not-applicable", reason: "judging" };

    const {
      evidence: rows = [],
      exceptions: decisions = {},
      submissions: work = {},
      feedback: drafts = {},
    } = input;
    const evidence = observations(current, rows);
    const exceptions = recordMap(decisions);
    const submissions = recordMap(work);
    const feedback = recordMap(drafts);
    const index = history.released - 1;
    const stage = jam.stages[index];
    const stageId = stage.id;
    const next = jam.stages[index + 1];
    const { activeCount, recordedCount } = history.stages[index];
    const outcomes = { ...progress.stages[stageId].outcomes };
    const proposed = { ...files };
    const unresolvedEntries: string[] = [];
    const blockers = new Set<Blocker>();
    let candidateCount = 0;
    for (const id of history.active) {
      if (Object.hasOwn(outcomes, id)) continue;
      const row = evidence.get(id);
      if (row?.kind === "verified-candidate") {
        const path =
          root + "entries/" + id + "/submissions/" + stageId + ".json";
        const submission = submissions.get(id);
        if (!submission)
          throw new InvalidRecord(
            "missing-record",
            "Expected the candidate submission.",
            path,
          );
        submissions.delete(id);
        proposed[path] = submission;
        outcomes[id] = {
          status: "accepted",
          pullRequest: row.pullRequest,
          commit: row.commit,
        };
        candidateCount++;
        continue;
      }
      const exception = exceptions.get(id);
      if (exception && (row?.kind === "none" || row?.kind === "closed")) {
        if (
          !inspectValue(exception).ok ||
          (exception as Outcome).status === "accepted"
        )
          invalid("An exception cannot accept a submission.");
        outcomes[id] = exception;
        exceptions.delete(id);
        continue;
      }
      unresolvedEntries.push(id);
      blockers.add(
        row?.kind === "conflict"
          ? "conflicting-evidence"
          : row?.kind === "merged-unverified" ||
              row?.kind === "unavailable" ||
              !row
            ? "unverified-submission"
            : "unresolved-entry",
      );
    }
    if (exceptions.size || submissions.size)
      invalid("Unexpected or conflicting proposed result.");

    // Reuse the full history checks on a private projection, including first
    // acceptance, project inheritance, exception reasons and unchanged SHAs.
    const stages = { ...progress.stages, [stageId]: { outcomes } };
    proposed[progressFile] = { ...progress, stages };
    const projected =
      candidateCount || input.exceptions
        ? snapshot(proposed, "complete").history
        : history;
    const requiredFeedback: string[] = [];
    const missingFeedback: string[] = [];
    if (next && !projected.active.size) blockers.add("no-active-entries");
    const resolved = !unresolvedEntries.length && projected.active.size > 0;
    const requirements = resolved
      ? transitionRequirements(
          stage,
          projected.active,
          projected.latest,
          projected.reviewed,
        )
      : undefined;
    if (requirements) {
      for (const [id, { required }] of requirements.feedback) {
        if (required) requiredFeedback.push(id);
        if (feedback.has(id)) {
          const file = root + "feedback/" + stageId + "/" + id + ".json";
          checkFeedback(
            context,
            file,
            checked("feedback", feedback.get(id), file),
          );
          feedback.delete(id);
        } else if (required) missingFeedback.push(id);
      }
    }
    if (feedback.size) invalid("Unexpected or premature feedback.");
    if (missingFeedback.length) blockers.add("missing-feedback");
    const twistRequired = requirements?.twist ?? false;
    const twistMissing = twistRequired && input.twist === undefined;
    if (twistMissing) blockers.add("missing-twist");
    if (input.twist !== undefined) {
      if (!twistRequired) invalid("Unexpected or premature twist.");
      const file = root + "twists/" + stageId + ".json";
      checkTwist(context, file, checked("twist", input.twist, file));
    }
    // The release key itself counts against the progress document's input budget.
    if (next && !blockers.size)
      checked(
        "progress",
        {
          ...progress,
          stages: { ...stages, [next.id]: { outcomes: {} } },
        },
        progressFile,
      );
    return {
      status: blockers.size ? "blocked" : "prepared",
      stageId,
      target: next ? "next-stage" : "judging",
      ...(next && { nextStageId: next.id }),
      activeCount,
      confirmedCount: recordedCount,
      candidateCount,
      unresolvedEntries,
      requiredFeedback,
      missingFeedback,
      twistRequired,
      twistMissing,
      blockers: [...blockers],
    };
  });
}
