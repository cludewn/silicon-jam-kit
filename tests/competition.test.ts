import { expect, it } from "vitest";
import {
  assessAdvance,
  deriveCompetition,
  type EntryEvidence,
  type AdvanceInput,
} from "../src/core/competition.js";
import {
  validateRecords,
  type Jam,
  type ValidationResult,
} from "../src/core/index.js";

const text = { sourceLanguage: "en", values: { en: "Test" } };
const jam: Jam = {
  schemaVersion: 1,
  id: "001",
  kitVersion: "0.1.0",
  rulesVersion: 1,
  mode: "custom",
  challenge: { title: text, description: text },
  languages: {
    default: "en",
    prompt: "en",
    chat: "en",
    git: { commit: "en", pullRequest: { title: "en", body: ["en"] } },
    publication: { primary: "en", translations: [] },
  },
  agents: [{ id: "bot", name: "Bot", attribution: { mode: "native" } }],
  stages: [
    { id: "01", type: "development", after: ["feedback", "twist"] },
    { id: "03", type: "adaptation", after: ["feedback"] },
    { id: "100", type: "refinement" },
  ],
  entries: [
    { id: "constructor", operatorId: "judge", agentId: "bot" },
    { id: "b", operatorId: "judge", agentId: "bot" },
  ],
  judging: {
    judges: ["judge"],
    weights: { theme: 25, creativity: 25, experience: 25, execution: 25 },
  },
};
const root = "jams/001/";
const definition = "jams/001/jam.json";
const file = "jams/001/progress.json";
const setup = {
  "config.json": { schemaVersion: 1, name: "Test", people: [{ id: "judge" }] },
  [definition]: jam,
};
const source = "main" as const;
const a = "a".repeat(40);
const b = "b".repeat(64);
const submission = {
  schemaVersion: 1,
  initialIdea: text,
  summary: text,
  changes: text,
  project: { name: "Test", description: text, instructions: text },
  verification: { status: "failed", details: text },
} as const;
const feedback = {
  schemaVersion: 1 as const,
  contributors: ["judge"] as [string],
  unavailableReason: text,
};
const twist = { schemaVersion: 1 as const, description: text };
const failed = { status: "failed", reason: text } as const;
const withdrawn = { status: "withdrawn", reason: text } as const;
const accepted = { status: "accepted", pullRequest: 1, commit: a } as const;
const unchanged = { status: "unchanged", commit: a, reason: text } as const;
const slot = { jamId: jam.id, stageId: "01", entryId: "constructor" };
const candidate = {
  ...slot,
  kind: "verified-candidate",
  pullRequest: 1,
  commit: a,
  previousCommit: null,
} as const;
const absent = { ...slot, entryId: "b", kind: "none" } as const;
const open = {
  ...setup,
  [file]: { schemaVersion: 1, stages: { "01": { outcomes: {} } } },
};
const plan: AdvanceInput = {
  source,
  evidence: [candidate, absent],
  submissions: { constructor: submission },
  exceptions: { b: withdrawn },
};
const first = { "01": { outcomes: { constructor: accepted, b: withdrawn } } };
const second = {
  ...setup,
  [file]: { schemaVersion: 1, stages: { ...first, "03": { outcomes: {} } } },
  [root + "entries/constructor/submissions/01.json"]: submission,
  [root + "feedback/01/constructor.json"]: feedback,
  [root + "twists/01.json"]: twist,
};
const final = {
  ...second,
  [file]: {
    schemaVersion: 1,
    stages: {
      "100": { outcomes: { constructor: failed } },
      "03": { outcomes: { constructor: unchanged } },
      ...first,
    },
  },
};
function unwrap<T>(result: ValidationResult<T>) {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}
function main(files: Record<string, unknown>, evidence: EntryEvidence[] = []) {
  const view = unwrap(deriveCompetition(files, { source, evidence }));
  if (view.source !== "main") throw new Error("Expected main");
  return view.state;
}

it("keeps incomplete setup, prepared Jam and released stage distinct", () => {
  const partial = unwrap(
    deriveCompetition(setup, { source, scope: "partial" }),
  );
  if (partial.source !== "main") throw new Error("Expected main");
  expect(partial.state.status).toBe("unknown");
  expect(partial.state.entryAt("01", "b")).toEqual({ status: "unknown" });
  expect(deriveCompetition(setup, { source }).ok).toBe(false);
  const ready = { ...setup, [file]: { schemaVersion: 1, stages: {} } };
  expect(main(ready).status).toBe("ready");
  expect(unwrap(assessAdvance(ready, { source }))).toMatchObject({
    reason: "not-started",
  });
  expect(main(open).entryAt("01", "constructor")).toEqual({
    status: "unknown",
  });
  expect(main(open).entryAt("03", "constructor")).toEqual({
    status: "pending",
  });
  expect(main(open).entryAt("02", "b")).toBeUndefined();
  expect(main(open).entryAt("01", "unknown")).toBeUndefined();
});

it.each([
  ["none", "ready"],
  ["closed", "ready"],
  ["open", "submitted"],
  ["merged-unverified", "unresolved"],
  ["unavailable", "unresolved"],
  ["conflict", "unresolved"],
] as const)("keeps %s evidence out of the barrier", (kind, status) => {
  const evidence = [{ ...slot, kind, pullRequest: 2 }];
  expect(main(open, evidence).entryAt("01", "constructor")?.status).toBe(
    status,
  );
  expect(unwrap(assessAdvance(open, { source, evidence }))).toMatchObject({
    status: "blocked",
    confirmedCount: 0,
    candidateCount: 0,
    unresolvedEntries: ["constructor", "b"],
    requiredFeedback: [],
    twistRequired: false,
  });
});

it("never promotes a candidate, even when the handoff is prepared", () => {
  const before = structuredClone(open);
  const state = main(open, [candidate]);
  expect(state.entryAt("01", "constructor")?.status).toBe("candidate");
  expect(state.lastAccepted.size).toBe(0);
  expect(state.judging).toBeUndefined();
  expect(state.stages[0]).toMatchObject({
    status: "open",
    activeCount: 2,
    recordedCount: 0,
  });
  expect(unwrap(assessAdvance(open, plan))).toMatchObject({
    status: "blocked",
    candidateCount: 1,
    confirmedCount: 0,
    unresolvedEntries: [],
    requiredFeedback: ["constructor"],
    missingFeedback: ["constructor"],
    blockers: ["missing-feedback", "missing-twist"],
    nextStageId: "03",
  });
  expect(
    unwrap(
      assessAdvance(open, {
        ...plan,
        feedback: { constructor: feedback },
        twist,
      }),
    ),
  ).toMatchObject({
    status: "prepared",
    target: "next-stage",
    confirmedCount: 0,
    blockers: [],
  });
  expect(open).toEqual(before);
  expect(main(open).status).toBe("in-progress");
  expect(
    validateRecords(second, { previous: open, previousScope: "complete" }).ok,
  ).toBe(true);
});

it("rejects stale, ambiguous or malformed evidence and unrelated draft records", () => {
  for (const evidence of [
    [candidate, candidate],
    [{ ...candidate, jamId: "002" }],
    [{ ...candidate, stageId: "03" }],
    [{ ...candidate, entryId: "unknown" }],
    [{ ...candidate, previousCommit: b }],
    [{ ...candidate, pullRequest: 0 }],
    [{ ...candidate, commit: "bad" }],
    [candidate, { ...candidate, entryId: "b", pullRequest: 2 }],
    [candidate, { ...candidate, entryId: "b", commit: b }],
  ])
    expect(deriveCompetition(open, { source, evidence }).ok).toBe(false);
  const invalidPlans: AdvanceInput[] = [
    { ...plan, submissions: {} },
    { ...plan, submissions: { constructor: { ...submission, project: {} } } },
    { ...plan, feedback: { b: feedback } },
    {
      ...plan,
      feedback: {
        constructor: { ...feedback, contributors: ["unknown"] as [string] },
      },
    },
    { ...plan, exceptions: { b: unchanged } },
    { source, twist },
    { source, exceptions: { b: failed } },
  ];
  for (const input of invalidPlans)
    expect(assessAdvance(open, input).ok).toBe(false);
  expect(
    assessAdvance(open, {
      source,
      evidence: [absent],
      // @ts-expect-error External input cannot smuggle an acceptance into exceptions.
      exceptions: { b: accepted },
    }).ok,
  ).toBe(false);
  // @ts-expect-error Preview is never an advancement basis.
  expect(assessAdvance(open, { source: "preview" }).ok).toBe(false);
});

const partiallySettled = {
  ...open,
  [file]: { schemaVersion: 1, stages: { "01": { outcomes: { b: failed } } } },
};
const handoff = {
  source,
  submissions: plan.submissions,
  feedback: { constructor: feedback },
  twist,
};

it.each([
  ["PR and SHA", { ...candidate, entryId: "b" }],
  ["PR only", { ...candidate, entryId: "b", commit: b }],
  ["SHA only", { ...candidate, entryId: "b", pullRequest: 2 }],
  ["open PR", { ...absent, kind: "open", pullRequest: 1 }],
] as const)(
  "rejects cross-entry reuse of a confirmed entry's observation (%s) in either order",
  (_, stale) => {
    for (const evidence of [
      [candidate, stale],
      [stale, candidate],
    ]) {
      const rejected = { ok: false, errors: [{ code: "inconsistent-record" }] };
      expect
        .soft(assessAdvance(partiallySettled, { ...handoff, evidence }))
        .toMatchObject(rejected);
      expect
        .soft(deriveCompetition(partiallySettled, { source, evidence }))
        .toMatchObject(rejected);
    }
  },
);

it("ignores non-conflicting stale observations without replacing recorded outcomes", () => {
  const stale = {
    ...candidate,
    entryId: "b",
    pullRequest: 2,
    commit: b,
    previousCommit: a,
  };
  const evidence = [stale, candidate];
  expect(main(partiallySettled, evidence).entryAt("01", "b")).toEqual(failed);
  expect(
    unwrap(assessAdvance(partiallySettled, { ...handoff, evidence })),
  ).toMatchObject({
    status: "prepared",
    confirmedCount: 1,
    candidateCount: 1,
  });
});

it("preserves confirmations and does not release the next stage automatically", () => {
  const current = { ...second, [file]: { schemaVersion: 1, stages: first } };
  const between = {
    ...setup,
    [file]: current[file],
    [root + "entries/constructor/submissions/01.json"]: submission,
  };
  const state = main(between, [{ ...slot, kind: "open", pullRequest: 2 }]);
  expect(main(between, [candidate]).entryAt("01", "constructor")).toEqual(
    accepted,
  );
  expect(state.entryAt("01", "constructor")).toEqual(accepted);
  expect(state.stages.map((s) => s.status)).toEqual([
    "closed",
    "pending",
    "pending",
  ]);
  expect(state.entryAt("03", "b")?.status).toBe("not-applicable");
  expect(state.status).toBe("in-progress");
  expect(unwrap(assessAdvance(between, { source }))).toMatchObject({
    confirmedCount: 2,
    candidateCount: 0,
    twistMissing: true,
  });
  expect(validateRecords(current).ok).toBe(false);
  expect(main(second).stages[1]).toMatchObject({
    activeCount: 1,
    recordedCount: 0,
    status: "open",
  });
});

it.each([unchanged, failed])(
  "makes repeat feedback optional after $status on reviewed work",
  (outcome) => {
    const input = {
      source,
      evidence: [{ ...slot, stageId: "03", kind: "none" as const }],
      exceptions: { constructor: outcome },
    };
    expect(unwrap(assessAdvance(second, input))).toMatchObject({
      status: "prepared",
      requiredFeedback: [],
    });
    expect(
      unwrap(
        assessAdvance(second, {
          ...input,
          feedback: { constructor: feedback },
        }),
      ),
    ).toMatchObject({ status: "prepared" });
    const files: Record<string, unknown> = {
      ...second,
      [definition]: {
        ...jam,
        stages: [
          { id: "01", type: "development", after: ["twist"] },
          ...jam.stages.slice(1),
        ],
      },
    };
    delete files[root + "feedback/01/constructor.json"];
    expect(unwrap(assessAdvance(files, input))).toMatchObject({
      status: "blocked",
      missingFeedback: ["constructor"],
    });
  },
);

it("checks the previous acceptance, requires feedback for new work and never judges a candidate", () => {
  const row = {
    ...candidate,
    stageId: "03",
    commit: b,
    previousCommit: a,
    pullRequest: 2,
  };
  for (const stale of [
    { previousCommit: null },
    { pullRequest: 1 },
    { commit: a },
  ])
    expect(
      deriveCompetition(second, { source, evidence: [{ ...row, ...stale }] })
        .ok,
    ).toBe(false);
  const input = {
    source,
    evidence: [row],
    submissions: { constructor: submission },
  };
  expect(unwrap(assessAdvance(second, input))).toMatchObject({
    missingFeedback: ["constructor"],
  });
  const last = {
    ...final,
    [file]: {
      schemaVersion: 1,
      stages: { ...final[file].stages, "100": { outcomes: {} } },
    },
  };
  const evidence = [{ ...row, stageId: "100" }];
  expect(unwrap(assessAdvance(last, { ...input, evidence }))).toMatchObject({
    target: "judging",
    status: "prepared",
  });
  expect(main(last, evidence).judging).toBeUndefined();
  expect(main(last, evidence).lastAccepted.get("constructor")).toBe(a);
});

it("uses the last accepted SHA for judging, including main-only history", () => {
  const state = main(final);
  expect(state.status).toBe("judging");
  expect(state.judging).toEqual([{ entryId: "constructor", commit: a }]);
  expect(unwrap(assessAdvance(final, { source }))).toMatchObject({
    reason: "judging",
  });
  const files: Record<string, unknown> = { ...final };
  delete files[root + "entries/constructor/submissions/01.json"];
  const view = unwrap(deriveCompetition(files, { scope: "partial", source }));
  if (view.source !== "main") throw new Error("Expected main");
  expect(view.state.judging).toEqual(state.judging);
  expect(assessAdvance(files, { source }).ok).toBe(false);
});

it.each(["withdrawn", "disqualified"] as const)(
  "stops the next release after %s without preventing the final outcomes",
  (status) => {
    const outcome = { status, reason: text };
    const stages = { ...first, "03": { outcomes: { constructor: outcome } } };
    const settled = { ...second, [file]: { schemaVersion: 1, stages } };
    expect(
      validateRecords(settled, { previous: second, previousScope: "complete" })
        .ok,
    ).toBe(true);
    expect(
      unwrap(
        assessAdvance(second, {
          source,
          evidence: [{ ...slot, stageId: "03", kind: "none" }],
          exceptions: { constructor: outcome },
        }),
      ),
    ).toMatchObject({
      status: "blocked",
      blockers: ["no-active-entries"],
      unresolvedEntries: [],
    });
    expect(unwrap(assessAdvance(settled, { source }))).toMatchObject({
      status: "blocked",
      confirmedCount: 1,
    });
    expect(main(settled).entryAt("100", "constructor")?.status).toBe(
      "not-applicable",
    );
    const emptyRelease = {
      ...settled,
      [file]: {
        schemaVersion: 1,
        stages: { ...stages, "100": { outcomes: {} } },
      },
    };
    const rejected = {
      ok: false,
      errors: [
        { code: "inconsistent-record", document: file, path: "/stages/100" },
      ],
    };
    for (const scope of ["complete", "partial"] as const) {
      expect
        .soft(validateRecords(emptyRelease, { scope }))
        .toMatchObject(rejected);
      const view = deriveCompetition(emptyRelease, { source, scope });
      expect.soft(view).toMatchObject(rejected);
    }
    const ended = main({
      ...final,
      [file]: {
        schemaVersion: 1,
        stages: { ...final[file].stages, "100": stages["03"] },
      },
    });
    expect(ended.status).toBe("judging");
    expect(ended.judging).toEqual([]);
    expect(ended.lastAccepted.get("constructor")).toBe(a);
  },
);

it("keeps failed entries active even without an accepted SHA", () => {
  const stages = { "01": { outcomes: { constructor: failed, b: failed } } };
  const files = { ...setup, [file]: { schemaVersion: 1, stages } };
  expect(unwrap(assessAdvance(files, { source, twist }))).toMatchObject({
    status: "prepared",
    requiredFeedback: [],
  });
  const released = {
    ...files,
    [file]: { schemaVersion: 1, stages: { ...stages, "03": { outcomes: {} } } },
    [root + "twists/01.json"]: twist,
  };
  expect(validateRecords(released).ok).toBe(true);
  expect(main(released).stages[1]).toMatchObject({
    status: "open",
    activeCount: 2,
  });
  const one = {
    ...files,
    [definition]: { ...jam, stages: [{ id: "01", type: "development" }] },
  };
  expect(main(one).judging).toEqual([]);
  const published = {
    ...one,
    [file]: { schemaVersion: 1, stages, decision: { status: "published" } },
    [root + "judgments/judge.json"]: { schemaVersion: 1, entries: {} },
  };
  const preview = unwrap(deriveCompetition(published, { source: "preview" }));
  expect(preview).toMatchObject({
    source: "preview",
    projection: { status: "publication-pending" },
  });
  expect(preview).not.toHaveProperty("state");
  expect(main(published).status).toBe("completed");
  expect(unwrap(assessAdvance(published, { source }))).toMatchObject({
    reason: "terminal-jam",
  });
});

it("checks the progress input budget including the next stage key", () => {
  const next = "9".repeat(1000);
  const files = {
    ...setup,
    [definition]: {
      ...jam,
      stages: [
        { id: "01", type: "development" },
        { id: next, type: "refinement" },
      ],
    },
  };
  const large = {
    ...failed,
    reason: { ...text, values: { en: "x".repeat(1_048_000) } },
  };
  const stages = { "01": { outcomes: { constructor: large, b: failed } } };
  const settled = { ...files, [file]: { schemaVersion: 1, stages } };
  expect(validateRecords(settled).ok).toBe(true);
  const released = {
    ...files,
    [file]: {
      schemaVersion: 1,
      stages: { ...stages, [next]: { outcomes: {} } },
    },
  };
  const rejected = {
    ok: false,
    errors: [{ code: "input-limit-exceeded", document: file }],
  };
  expect(validateRecords(released)).toMatchObject(rejected);
  expect.soft(assessAdvance(settled, { source })).toMatchObject(rejected);
  expect
    .soft(
      assessAdvance(
        { ...files, [file]: open[file] },
        {
          source,
          evidence: [{ ...slot, kind: "none" }, absent],
          exceptions: stages["01"].outcomes,
        },
      ),
    )
    .toMatchObject(rejected);
});

it("respects cancellation and refuses unsupported rules without changing validation", () => {
  const cancelled = {
    ...final,
    [file]: { ...final[file], decision: { status: "cancelled", reason: text } },
  };
  expect(main(cancelled).status).toBe("cancelled");
  expect(
    unwrap(deriveCompetition(cancelled, { source: "preview" })),
  ).toMatchObject({
    source: "preview",
    projection: { status: "cancellation-pending" },
  });
  expect(main(cancelled).judging).toBeUndefined();
  expect(unwrap(assessAdvance(cancelled, { source }))).toMatchObject({
    reason: "terminal-jam",
  });
  const future = { ...open, [definition]: { ...jam, rulesVersion: 2 } };
  expect(validateRecords(future).ok).toBe(true);
  for (const result of [
    deriveCompetition(future, { source }),
    deriveCompetition(
      { ...setup, [definition]: future[definition] },
      { source },
    ),
    assessAdvance(future, { source }),
  ])
    expect(result).toMatchObject({
      ok: false,
      errors: [{ code: "unsupported-rules-version", path: "/rulesVersion" }],
    });
});

it("counts early exceptions once and keeps a partial stage open until the remaining outcome is recorded", () => {
  const partial = {
    ...open,
    [file]: {
      schemaVersion: 1,
      stages: { "01": { outcomes: { b: withdrawn } } },
    },
  };
  const state = main(partial, [candidate]);
  expect(state.stages[0]).toMatchObject({
    status: "open",
    activeCount: 2,
    recordedCount: 1,
  });
  expect(state.entryAt("01", "b")).toEqual(withdrawn);
  expect(state.entryAt("03", "b")).toEqual({ status: "not-applicable" });
  expect(
    unwrap(
      assessAdvance(partial, {
        source,
        evidence: [candidate],
        submissions: { constructor: submission },
      }),
    ),
  ).toMatchObject({
    status: "blocked",
    confirmedCount: 1,
    candidateCount: 1,
    unresolvedEntries: [],
    missingFeedback: ["constructor"],
  });
  expect(assessAdvance(partial, plan).ok).toBe(false);
});

it("cannot resolve unknown or conflicting evidence with an exception", () => {
  for (const kind of [
    "open",
    "merged-unverified",
    "conflict",
    "unavailable",
  ] as const) {
    const evidence = [{ ...absent, kind, pullRequest: 3 }];
    expect(
      assessAdvance(open, { source, evidence, exceptions: { b: failed } }).ok,
    ).toBe(false);
  }
});

it("uses the frozen schedule for a one-shot handoff and allows the last participant to withdraw", () => {
  const single = {
    ...open,
    [definition]: {
      ...jam,
      mode: "one-shot",
      stages: [{ id: "01", type: "development" }],
    },
  };
  const evidence = [
    { ...slot, kind: "closed" as const, pullRequest: 1 },
    absent,
  ];
  const exceptions = { constructor: withdrawn, b: withdrawn };
  expect(
    unwrap(assessAdvance(single, { source, evidence, exceptions })),
  ).toMatchObject({
    status: "prepared",
    target: "judging",
    blockers: [],
    requiredFeedback: [],
    twistRequired: false,
  });
  expect(
    main({
      ...single,
      [file]: { schemaVersion: 1, stages: { "01": { outcomes: exceptions } } },
    }).judging,
  ).toEqual([]);
});

it("uses exact stage IDs beyond safe integers and preserves Jam order regardless of object key order", () => {
  const large = "9007199254740992";
  const next = "9007199254740993";
  const files = {
    ...setup,
    [definition]: {
      ...jam,
      stages: ["01", large, next].map((id) => ({ id, type: "development" })),
    },
    [file]: {
      schemaVersion: 1,
      stages: {
        [large]: { outcomes: {} },
        "01": { outcomes: { constructor: failed, b: withdrawn } },
      },
    },
  };
  expect(main(files).stages.map((s) => s.id)).toEqual(["01", large, next]);
  expect(unwrap(assessAdvance(files, { source }))).toMatchObject({
    stageId: large,
    nextStageId: next,
    unresolvedEntries: ["constructor"],
  });
});
