import type {
  Config,
  Documents,
  Jam,
  LocalizedText,
  Progress,
  Submission,
} from "./contracts.generated.js";
import type { ValidationError, ValidationResult } from "./input.js";
import { languageRequirements } from "./languages.js";
import { validateDocument } from "./validation.js";

export type Files = Readonly<Record<string, unknown>>;
export type Scope = "partial" | "complete";
type PriorEvidence = { files: Files; released: number };
type Project = NonNullable<Submission["project"]>;

export function submissionPath(root: string, entryId: string, stageId: string) {
  return root + "entries/" + entryId + "/submissions/" + stageId + ".json";
}

export class InvalidRecord extends Error {
  readonly diagnostic: ValidationError;
  constructor(
    code: ValidationError["code"],
    message: string,
    document?: string,
    path = "",
  ) {
    super(message);
    this.diagnostic = {
      code,
      message,
      path,
      // Never echo arbitrary caller-supplied keys as logical file names.
      ...(document && /^[a-z0-9-]+(?:\/[a-z0-9-]+)*\.json$/.test(document)
        ? { document }
        : {}),
    };
  }
}

export function check<T>(read: () => T): ValidationResult<T> {
  try {
    return { ok: true, value: read() };
  } catch (error) {
    if (error instanceof InvalidRecord)
      return { ok: false, errors: [error.diagnostic] };
    throw error;
  }
}

export function recordMap<T>(files: Readonly<Record<string, T>>) {
  const entries = new Map<string, T>();
  if (
    !files ||
    typeof files !== "object" ||
    Array.isArray(files) ||
    (Object.getPrototypeOf(files) !== Object.prototype &&
      Object.getPrototypeOf(files) !== null)
  )
    throw new InvalidRecord(
      "invalid-record-path",
      "Expected a plain path-to-document map.",
    );
  for (const key of Reflect.ownKeys(files)) {
    const item = Object.getOwnPropertyDescriptor(files, key);
    if (typeof key !== "string" || !item?.enumerable || !("value" in item))
      throw new InvalidRecord(
        "invalid-record-path",
        "Expected enumerable data properties.",
      );
    entries.set(key, item.value as T);
  }
  return entries;
}

// Both operands have passed document validation. Array order matters, object
// insertion order does not. Compare only own keys, including "constructor".
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(
      ([key, child]) =>
        Object.hasOwn(b, key) &&
        equal(child, (b as Record<string, unknown>)[key]),
    )
  );
}

function preservePeople(before: Config, current: Config) {
  const people = new Map(current.people.map((person) => [person.id, person]));
  for (const { id, githubId } of before.people) {
    const person = people.get(id);
    if (githubId !== undefined && person?.githubId !== githubId)
      throw new InvalidRecord(
        "changed-record",
        "An existing account binding was removed or changed.",
        "config.json",
        "/people",
      );
  }
}

function preserveProgress(before: Progress, current: Progress, file: string) {
  if (before.decision && !equal(before, current))
    throw new InvalidRecord(
      "changed-record",
      "A terminal decision seals progress.",
      file,
    );
  for (const [stage, { outcomes }] of Object.entries(before.stages)) {
    const next = current.stages[stage];
    if (!Object.hasOwn(current.stages, stage))
      throw new InvalidRecord(
        "changed-record",
        "A released stage was removed.",
        file,
        "/stages/" + stage,
      );
    for (const [entry, outcome] of Object.entries(outcomes)) {
      if (
        !Object.hasOwn(next.outcomes, entry) ||
        !equal(next.outcomes[entry], outcome)
      )
        throw new InvalidRecord(
          "changed-record",
          "A confirmed outcome was removed or changed.",
          file,
          "/stages/" + stage + "/outcomes/" + entry,
        );
    }
  }
}

export function checked<K extends keyof Documents>(
  kind: K,
  value: unknown,
  file: string,
): Documents[K] {
  const result = validateDocument(kind, value);
  if (!result.ok) {
    const { code, message, path } = result.errors[0];
    throw new InvalidRecord(code, message, file, path);
  }
  return result.value;
}

function requireText(
  file: string,
  path: string,
  text: LocalizedText | undefined,
  languages: string[],
) {
  if (!text) return;
  const present = new Set(
    Object.keys(text.values).map((key) => key.toLowerCase()),
  );
  if (languages.some((tag) => !present.has(tag.toLowerCase())))
    throw new InvalidRecord(
      "missing-translation",
      "Missing a language required for this use.",
      file,
      path + "/values",
    );
}

function checkJam(
  jam: Jam,
  file: string,
  people: Set<string>,
  prompt: string[],
) {
  const agents = new Set(jam.agents.map((agent) => agent.id));
  const used = new Set<string>();
  for (const [i, entry] of jam.entries.entries()) {
    if (!agents.has(entry.agentId))
      throw new InvalidRecord(
        "unknown-reference",
        "Missing frozen agent profile.",
        file,
        `/entries/${i}/agentId`,
      );
    used.add(entry.agentId);
    if (!people.has(entry.operatorId))
      throw new InvalidRecord(
        "unknown-reference",
        "Unknown operator.",
        file,
        `/entries/${i}/operatorId`,
      );
  }
  if (used.size !== agents.size)
    throw new InvalidRecord(
      "unknown-reference",
      "Unused agent snapshot.",
      file,
      "/agents",
    );
  for (const [i, judge] of jam.judging.judges.entries()) {
    if (!people.has(judge))
      throw new InvalidRecord(
        "unknown-reference",
        "Unknown judge.",
        file,
        `/judging/judges/${i}`,
      );
  }
  requireText(file, "/challenge/title", jam.challenge.title, prompt);
  requireText(
    file,
    "/challenge/description",
    jam.challenge.description,
    prompt,
  );
  jam.challenge.constraints?.forEach((text, i) =>
    requireText(file, `/challenge/constraints/${i}`, text, prompt),
  );
  for (const [i, stage] of jam.stages.entries()) {
    // Canonical decimal strings can exceed the safe integer range.
    const prior = jam.stages[i - 1]?.id;
    if (
      i === 0
        ? stage.id !== "01"
        : stage.id.length < prior.length ||
          (stage.id.length === prior.length && stage.id <= prior)
    )
      throw new InvalidRecord(
        "inconsistent-record",
        "Stages must start at 01 and increase numerically.",
        file,
        `/stages/${i}/id`,
      );
    if (i === jam.stages.length - 1 && stage.after?.length)
      throw new InvalidRecord(
        "inconsistent-record",
        "The last stage has no following stage.",
        file,
        `/stages/${i}/after`,
      );
    requireText(file, `/stages/${i}/objective`, stage.objective, prompt);
  }
}

export function resolveSubmissionProject(
  file: string,
  submission: Submission,
  previous: Project | undefined,
  languages: ReturnType<typeof languageRequirements>,
) {
  const { summary, initialIdea, changes, verification, limitations } =
    submission;
  const project = { ...previous, ...submission.project };
  if (!previous && !initialIdea)
    throw new InvalidRecord(
      "inconsistent-record",
      "The first acceptance requires the initial idea.",
      file,
      "/initialIdea",
    );
  if (!project.name || !project.description || !project.instructions)
    throw new InvalidRecord(
      "inconsistent-record",
      "Missing required project information.",
      file,
      "/project",
    );
  const { body } = languages;
  requireText(file, "/summary", summary, languages.summary);
  requireText(file, "/initialIdea", initialIdea, languages.publication);
  // Inherited fields already passed the same frozen Jam requirements.
  requireText(
    file,
    "/project/description",
    submission.project?.description,
    body,
  );
  requireText(
    file,
    "/project/instructions",
    submission.project?.instructions,
    body,
  );
  requireText(file, "/changes", changes, body);
  requireText(file, "/verification/details", verification.details, body);
  requireText(file, "/limitations", limitations, body);
  const { name, description, instructions } = project;
  return { ...project, name, description, instructions };
}

function jamContext(jam: Jam, people: Set<string>) {
  const root = "jams/" + jam.id + "/";
  return {
    jam,
    people,
    root,
    progressFile: root + "progress.json",
    ...languageRequirements(jam.languages),
  };
}

function checkJudgment(
  file: string,
  entries: Documents["judgment"]["entries"],
  eligible: string[],
  latest: Map<string, string>,
  publication: string[],
) {
  if (Object.keys(entries).length !== eligible.length)
    throw new InvalidRecord(
      "inconsistent-record",
      "Expected exactly the eligible entries.",
      file,
      "/entries",
    );
  for (const entry of eligible) {
    const path = "/entries/" + entry;
    if (
      !Object.hasOwn(entries, entry) ||
      entries[entry].commit !== latest.get(entry)
    )
      throw new InvalidRecord(
        "inconsistent-record",
        "Expected the final accepted entry commit.",
        file,
        path,
      );
    const judgment = entries[entry];
    requireText(file, path + "/overall", judgment.overall, publication);
    requireText(file, path + "/strengths", judgment.strengths, publication);
    requireText(file, path + "/weaknesses", judgment.weaknesses, publication);
  }
}

// A repeat playtest is optional even when the first attempt was unavailable.
export function transitionRequirements(
  stage: Jam["stages"][number],
  active: Set<string>,
  latest: Map<string, string>,
  reviewed: Map<string, string>,
) {
  const feedback = new Map<string, { commit: string; required: boolean }>();
  if (stage.after?.includes("feedback")) {
    for (const entry of active) {
      const commit = latest.get(entry);
      if (commit)
        feedback.set(entry, {
          commit,
          required: reviewed.get(entry) !== commit,
        });
    }
  }
  return { feedback, twist: stage.after?.includes("twist") ?? false };
}

export function checkFeedback(
  { people, prompt, publication }: ReturnType<typeof jamContext>,
  file: string,
  feedback: Documents["feedback"],
) {
  if (feedback.contributors.some((person) => !people.has(person)))
    throw new InvalidRecord(
      "unknown-reference",
      "Unknown feedback contributor.",
      file,
      "/contributors",
    );
  if ("observations" in feedback) {
    requireText(file, "/observations", feedback.observations, prompt);
    requireText(file, "/requests", feedback.requests, prompt);
  } else
    requireText(
      file,
      "/unavailableReason",
      feedback.unavailableReason,
      publication,
    );
}

export function checkTwist(
  { prompt }: ReturnType<typeof jamContext>,
  file: string,
  twist: Documents["twist"],
) {
  requireText(file, "/description", twist.description, prompt);
}

function checkHistory(
  context: ReturnType<typeof jamContext>,
  progress: Progress | undefined,
  needSubmissions: boolean,
  pending: ReadonlyMap<string, unknown>,
  take: <K extends keyof Documents>(kind: K, file: string) => Documents[K],
  previous: PriorEvidence,
) {
  const { jam, root, progressFile, publication } = context;
  const projects = new Map<string, Project>();
  const latest = new Map<string, string>();
  const reviewed = new Map<string, string>();
  // Retain only the transition into the latest released stage for generation.
  const releasedFeedback = new Map<string, Documents["feedback"]>();
  let releasedTwist: Documents["twist"] | undefined;
  const active = new Set(jam.entries.map((entry) => entry.id));
  const pulls = new Map<number, string>();
  const commits = new Map<string, string>();
  const released = Object.keys(progress?.stages ?? {}).length;
  const stages: {
    activeCount: number;
    recordedCount: number;
    closed: boolean;
  }[] = [];
  const terminated = new Map<
    string,
    { index: number; status: "withdrawn" | "disqualified" }
  >();
  if (released > jam.stages.length)
    throw new InvalidRecord(
      "unknown-reference",
      "Unknown stage.",
      progressFile,
      "/stages",
    );

  let closed = false;
  for (let i = 0; i < released; i++) {
    const stage = jam.stages[i];
    const record =
      progress && Object.hasOwn(progress.stages, stage.id)
        ? progress.stages[stage.id]
        : undefined;
    const stagePath = "/stages/" + stage.id;
    if (!record)
      throw new InvalidRecord(
        "inconsistent-record",
        "Releases must form a prefix of the stage list.",
        progressFile,
        stagePath,
      );
    const outcomes = Object.entries(record.outcomes);
    closed = outcomes.length === active.size;
    stages.push({
      activeCount: active.size,
      recordedCount: outcomes.length,
      closed,
    });
    const advanced = i + 1 < released;
    if (advanced && !closed)
      throw new InvalidRecord(
        "inconsistent-record",
        "The next stage requires all active outcomes.",
        progressFile,
        stagePath,
      );
    for (const [entry, outcome] of outcomes) {
      const path = stagePath + "/outcomes/" + entry;
      if (!active.has(entry))
        throw new InvalidRecord(
          "unknown-reference",
          "Unknown or terminated entry.",
          progressFile,
          path,
        );
      if (outcome.status === "accepted") {
        if (pulls.has(outcome.pullRequest) || commits.has(outcome.commit))
          throw new InvalidRecord(
            "inconsistent-record",
            "Acceptance requires a distinct PR and merge commit.",
            progressFile,
            path,
          );
        pulls.set(outcome.pullRequest, entry);
        commits.set(outcome.commit, entry);
        latest.set(entry, outcome.commit);
        if (needSubmissions) {
          const file = submissionPath(root, entry, stage.id);
          const project = resolveSubmissionProject(
            file,
            take("submission", file),
            projects.get(entry),
            context,
          );
          projects.set(entry, project);
        }
      } else {
        requireText(
          progressFile,
          path + "/reason",
          outcome.reason,
          publication,
        );
        if (
          outcome.status === "unchanged" &&
          outcome.commit !== latest.get(entry)
        )
          throw new InvalidRecord(
            "inconsistent-record",
            "Unchanged requires the last accepted commit.",
            progressFile,
            path + "/commit",
          );
        if (
          outcome.status === "withdrawn" ||
          outcome.status === "disqualified"
        ) {
          active.delete(entry);
          terminated.set(entry, { index: i, status: outcome.status });
        }
      }
    }

    if (advanced) {
      if (!active.size)
        throw new InvalidRecord(
          "inconsistent-record",
          "Cannot release a stage without active entries.",
          progressFile,
          "/stages/" + jam.stages[i + 1].id,
        );
      const { feedback, twist } = transitionRequirements(
        stage,
        active,
        latest,
        reviewed,
      );
      for (const [entry, { commit, required }] of feedback) {
        const file = root + "feedback/" + stage.id + "/" + entry + ".json";
        if (!required && !pending.has(file)) continue;
        // Feedback for stage i is fixed when stage i + 1 is released.
        if (i + 1 < previous.released && !Object.hasOwn(previous.files, file))
          throw new InvalidRecord(
            "changed-record",
            "Feedback cannot be added after the next stage was released.",
            file,
          );
        const record = take("feedback", file);
        checkFeedback(context, file, record);
        if (i + 2 === released) releasedFeedback.set(entry, record);
        reviewed.set(entry, commit);
      }
      if (twist) {
        const file = root + "twists/" + stage.id + ".json";
        const record = take("twist", file);
        checkTwist(context, file, record);
        if (i + 2 === released) releasedTwist = record;
      }
    }
  }

  return {
    released,
    stages,
    active,
    reviewed,
    releasedFeedback,
    releasedTwist,
    terminated,
    pulls,
    commits,
    projects,
    latest,
    eligible: [...active].filter((entry) => latest.has(entry)),
    final:
      closed &&
      released === jam.stages.length &&
      progress?.decision?.status !== "cancelled",
  };
}

// Consume only exact expected logical paths, derived from validated identifiers.
// Leftovers include misplaced records, unknown targets and premature releases.
export function inspectRecords(
  files: Files,
  scope: Scope,
  previous: PriorEvidence = { files: {}, released: 0 },
  supportedRulesVersion?: number,
) {
  const pending = recordMap(files);
  const prior = recordMap(previous.files);
  function take<K extends keyof Documents>(
    kind: K,
    file: string,
    compare?: (
      before: Documents[K],
      current: Documents[K],
      file: string,
    ) => void,
  ): Documents[K] {
    if (!pending.has(file))
      throw new InvalidRecord(
        "missing-record",
        "Expected a competition record.",
        file,
      );
    const value = checked(kind, pending.get(file), file);
    pending.delete(file);
    if (prior.has(file)) {
      const old = checked(kind, prior.get(file), file);
      prior.delete(file);
      if (compare) compare(old, value, file);
      else if (!equal(old, value))
        throw new InvalidRecord(
          "changed-record",
          "A fixed record was modified.",
          file,
        );
    }
    return value;
  }

  const config = take("config", "config.json", preservePeople);
  const people = new Set(config.people.map((person) => person.id));
  // Current profiles are optional in each snapshot. Frozen profiles are part of Jam.
  for (const records of [prior, pending]) {
    for (const [path, value] of records) {
      if (!/^agents\/[^/]+\.json$/.test(path)) continue;
      const agent = checked("agent", value, path);
      if (path !== "agents/" + agent.id + ".json")
        throw new InvalidRecord(
          "invalid-record-path",
          "Agent ID and location differ.",
          path,
          "/id",
        );
      records.delete(path);
    }
  }
  let jamFile: string | undefined;
  let hasSubmissions = false;
  for (const path of pending.keys()) {
    if (/^jams\/[^/]+\/jam\.json$/.test(path)) {
      if (jamFile)
        throw new InvalidRecord(
          "invalid-record-path",
          "Supply one Jam at a time.",
          path,
        );
      jamFile = path;
    }
    if (path.includes("/submissions/")) hasSubmissions = true;
  }
  if (!jamFile)
    throw new InvalidRecord("missing-record", "Expected one Jam definition.");
  const jam = take("jam", jamFile);
  if (
    supportedRulesVersion !== undefined &&
    jam.rulesVersion !== supportedRulesVersion
  )
    throw new InvalidRecord(
      "unsupported-rules-version",
      "Unsupported competition rules.",
      jamFile,
      "/rulesVersion",
    );
  const context = jamContext(jam, people);
  const { root, progressFile, publication, prompt } = context;
  if (jamFile !== root + "jam.json")
    throw new InvalidRecord(
      "invalid-record-path",
      "Jam ID and location differ.",
      jamFile,
      "/id",
    );
  checkJam(jam, jamFile, people, prompt);

  const progress =
    scope === "partial" && !pending.has(progressFile)
      ? undefined
      : take("progress", progressFile, preserveProgress);
  const published = progress?.decision?.status === "published";
  const needSubmissions = scope === "complete" || hasSubmissions || published;
  const history = checkHistory(
    context,
    progress,
    needSubmissions,
    pending,
    take,
    previous,
  );
  const { projects, eligible, latest, final, released } = history;
  if (progress?.decision?.status === "cancelled")
    requireText(
      progressFile,
      "/decision/reason",
      progress.decision.reason,
      publication,
    );
  if (published && !final)
    throw new InvalidRecord(
      "inconsistent-record",
      "Publication requires final outcomes.",
      progressFile,
      "/decision",
    );

  const remaining = new Set(jam.judging.judges);
  const judgments: Documents["judgment"]["entries"][] = [];
  const prefix = root + "judgments/";
  for (const file of pending.keys()) {
    if (!file.startsWith(prefix) || !file.endsWith(".json")) continue;
    const judge = file.slice(prefix.length, -".json".length);
    if (!remaining.delete(judge)) continue;
    if (!final || (!published && scope === "complete"))
      throw new InvalidRecord(
        "inconsistent-record",
        "Judgments require final outcomes and a private review or publication.",
        file,
      );
    const { entries } = take("judgment", file);
    checkJudgment(file, entries, eligible, latest, publication);
    judgments.push(entries);
  }
  if (published && remaining.size) {
    const [missing] = remaining;
    throw new InvalidRecord(
      "missing-record",
      "Expected a competition record.",
      prefix + missing + ".json",
    );
  }
  if (prior.size)
    throw new InvalidRecord(
      "changed-record",
      "A previous record is missing from the snapshot.",
      prior.keys().next().value,
    );
  if (pending.size)
    throw new InvalidRecord(
      "invalid-record-path",
      "Unexpected record location, stage or target.",
      pending.keys().next().value,
    );
  return {
    released,
    projects,
    context,
    progress,
    history,
    judgments,
    missingJudges: remaining,
  };
}

export function snapshot(files: Files, scope: Scope) {
  if (scope !== "complete" && scope !== "partial")
    throw new InvalidRecord("inconsistent-record", "Unknown validation scope.");
  return inspectRecords(files, scope, undefined, 1);
}

/** Check one Jam's logical files, including accepted records supplied from outside main. */
export function validateRecords(
  files: Files,
  options: { scope?: Scope; previous?: Files; previousScope?: Scope } = {},
): ValidationResult<{ scope: Scope; projects: ReadonlyMap<string, Project> }> {
  return check(() => {
    const {
      scope = "complete",
      previous = {},
      previousScope = "partial",
    } = options;
    if (
      (scope !== "complete" && scope !== "partial") ||
      (previousScope !== "complete" && previousScope !== "partial")
    )
      throw new InvalidRecord(
        "inconsistent-record",
        "Unknown validation scope.",
      );
    const released =
      previousScope === "complete"
        ? inspectRecords(previous, "complete").released
        : 0;
    const { projects } = inspectRecords(files, scope, {
      files: previous,
      released,
    });
    return { scope, projects };
  });
}
