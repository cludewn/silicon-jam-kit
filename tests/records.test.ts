import { expect, it, vi } from "vitest";
import {
  validateRecords,
  type Documents,
  type Jam,
  type Submission,
} from "../src/core/index.js";

const root = "jams/001/";
const jamFile = root + "jam.json";
const progressFile = root + "progress.json";
const first = root + "entries/constructor/submissions/02.json";
const update = root + "entries/constructor/submissions/04.json";
const feedback = root + "feedback/02/constructor.json";
const twist = root + "twists/03.json";
const judge = root + "judgments/constructor.json";
const otherJudge = root + "judgments/second.json";
const a = "a".repeat(40);
const b = "b".repeat(40);
const text = { sourceLanguage: "ja", values: { ja: "作品", EN: "Work" } };
const reason = { status: "failed", reason: text } as const;
const project = {
  name: "Clock",
  description: text,
  instructions: text,
  technologies: ["JS"],
};
const submission: Submission = {
  schemaVersion: 1,
  summary: text,
  changes: text,
  verification: { status: "failed", details: text },
};
const accepted = { status: "accepted", pullRequest: 2, commit: a } as const;
const rated = {
  commit: b,
  scores: { theme: 0, creativity: 2, experience: 4, execution: 5 },
  overall: text,
};
const judgment = { schemaVersion: 1, entries: { constructor: rated } };
const profile = {
  id: "constructor",
  name: "Original",
  attribution: { mode: "native" },
} as const;
const config: Documents["config"] = {
  schemaVersion: 1,
  name: "Test",
  people: [{ id: "constructor", githubId: 7 }, { id: "second" }],
};
const jam: Jam = {
  schemaVersion: 1,
  id: "001",
  kitVersion: "0.1.0",
  rulesVersion: 1,
  mode: "custom",
  languages: {
    default: "ja",
    prompt: "ja",
    chat: "de",
    git: { commit: "fr", pullRequest: { title: "en", body: ["ja"] } },
    publication: { primary: "ja", translations: ["en"] },
  },
  challenge: { title: text, description: text, constraints: [text] },
  agents: [profile],
  stages: [
    { id: "01", type: "prototype", after: ["feedback"] },
    { id: "02", type: "development", after: ["feedback"] },
    { id: "03", type: "custom", objective: text, after: ["feedback", "twist"] },
    { id: "04", type: "refinement" },
  ],
  entries: [
    { id: "constructor", agentId: "constructor", operatorId: "constructor" },
    { id: "other", agentId: "constructor", operatorId: "constructor" },
  ],
  judging: {
    judges: ["constructor", "second"],
    weights: { theme: 0, creativity: 50, experience: 25, execution: 25 },
  },
};
const stages = {
  "01": { outcomes: { constructor: reason, other: reason } },
  "02": {
    outcomes: {
      constructor: accepted,
      other: { status: "withdrawn", reason: text },
    },
  },
  "03": {
    outcomes: { constructor: { status: "unchanged", commit: a, reason: text } },
  },
  "04": {
    outcomes: { constructor: { ...accepted, pullRequest: 4, commit: b } },
  },
};
const progress = {
  schemaVersion: 1,
  stages,
  decision: { status: "published" },
};
const setup = { "config.json": config, [jamFile]: jam };
const full: Record<string, unknown> = {
  ...setup,
  [progressFile]: progress,
  [first]: { ...submission, initialIdea: text, project },
  [update]: { ...submission, project: { technologies: [] } },
  [feedback]: {
    schemaVersion: 1,
    contributors: ["second"],
    observations: text,
  },
  [twist]: { schemaVersion: 1, description: text },
  [judge]: judgment,
  [otherJudge]: judgment,
};
function without(...paths: string[]) {
  const files = { ...full };
  for (const path of paths) delete files[path];
  return files;
}

const repeat = root + "feedback/03/constructor.json";
const releasedProgress = {
  schemaVersion: 1,
  stages: { ...stages, "04": { outcomes: {} } },
};
const released = {
  ...without(judge, otherJudge, update),
  [progressFile]: releasedProgress,
};
const cancelled = {
  ...released,
  [progressFile]: {
    ...releasedProgress,
    decision: { status: "cancelled", reason: text },
  },
};
it.each([released, full, cancelled])(
  "seals optional feedback at release, including terminal snapshots (%#)",
  (previous) => {
    const options = { previous, previousScope: "complete" } as const;
    expect(validateRecords(previous, options).ok).toBe(true);
    expect(
      validateRecords({ ...previous, [repeat]: full[feedback] }, options),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "changed-record", document: repeat }],
    });
  },
);
it("allows feedback during a new transition and does not infer absence from partial evidence", () => {
  const previous = {
    ...setup,
    [feedback]: full[feedback],
    [first]: full[first],
    [progressFile]: {
      schemaVersion: 1,
      stages: { "01": stages["01"], "02": stages["02"], "03": stages["03"] },
    },
  };
  const next = { ...released, [repeat]: full[feedback] };
  expect(
    validateRecords(next, { previous, previousScope: "complete" }).ok,
  ).toBe(true);
  expect(
    validateRecords(next, { previous: next, previousScope: "complete" }).ok,
  ).toBe(true);
  expect(
    validateRecords(next, {
      previous: { [progressFile]: releasedProgress },
    }).ok,
  ).toBe(true);
  expect(
    validateRecords(next, { previous: released, previousScope: "partial" }).ok,
  ).toBe(true);
  expect(
    validateRecords(next, {
      previous: { [progressFile]: releasedProgress },
      previousScope: "complete",
    }),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "missing-record", document: "config.json" }],
  });
});
it("protects a supplied repeat playtest against deletion and modification", () => {
  const previous = { ...released, [repeat]: full[feedback] };
  const modified = {
    schemaVersion: 1,
    contributors: ["second"],
    unavailableReason: text,
  };
  expect(validateRecords({ ...released, [repeat]: modified }).ok).toBe(true);
  for (const files of [released, { ...released, [repeat]: modified }]) {
    expect(
      validateRecords(files, { previous, previousScope: "complete" }),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "changed-record", document: repeat }],
    });
  }
});
it("does not enumerate inherited translations again after their original acceptance", () => {
  const values = { ...text.values };
  const description = { ...text, values };
  const original = {
    ...submission,
    initialIdea: text,
    project: { ...project, description },
  };
  function visits(files: Record<string, unknown>) {
    const keys = vi.spyOn(Object, "keys");
    try {
      const result = validateRecords({ ...files, [first]: original });
      const count = keys.mock.calls.filter(([map]) => map === values).length;
      expect(result.ok).toBe(true);
      return count;
    } finally {
      keys.mockRestore();
    }
  }
  expect(visits(full)).toBe(visits(released));
});
it.each(["description", "instructions"])(
  "requires translations at first acceptance and on each %s update",
  (field) => {
    const missing = { sourceLanguage: "ja", values: { ja: "作品" } };
    reject(
      {
        ...full,
        [first]: {
          ...submission,
          initialIdea: text,
          project: { ...project, [field]: missing },
        },
      },
      "missing-translation",
    );
    reject(
      { ...full, [update]: { ...submission, project: { [field]: missing } } },
      "missing-translation",
    );
  },
);
it("does not probe absent judge paths during private review", () => {
  const lookup = vi.spyOn(Map.prototype, "has");
  try {
    const result = validateRecords(
      { ...without(otherJudge), [progressFile]: { schemaVersion: 1, stages } },
      { scope: "partial" },
    );
    const probed = lookup.mock.calls.some(([key]) => key === otherJudge);
    expect(result.ok).toBe(true);
    expect(probed).toBe(false);
  } finally {
    lookup.mockRestore();
  }
});
it("requires the missing assigned judge even if another file is supplied at publication", () => {
  const files = {
    ...without(otherJudge),
    [root + "judgments/unassigned.json"]: judgment,
  };
  expect(validateRecords(files)).toMatchObject({
    ok: false,
    errors: [{ code: "missing-record", document: otherJudge }],
  });
});
it("identifies safely named extra records", () => {
  const extra = root + "judgments/unassigned.json";
  expect(validateRecords({ ...full, [extra]: judgment })).toMatchObject({
    ok: false,
    errors: [{ code: "invalid-record-path", document: extra }],
  });
});
it("identifies safely named removed records", () => {
  expect(
    validateRecords(full, { previous: { [repeat]: full[feedback] } }),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "changed-record", document: repeat }],
  });
});
it.each([
  "../outside.json",
  root + "judgments/a\nb.json",
  "agents/..\\other.json",
])(
  "omits unsafe keys from extra and removed record diagnostics (%#)",
  (file) => {
    const extra = { [file]: judgment };
    for (const result of [
      validateRecords({ ...full, ...extra }),
      validateRecords(full, { previous: extra }),
    ]) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors[0]).not.toHaveProperty("document");
    }
  },
);
function outcomes(stage: string, values: object) {
  return {
    ...full,
    [progressFile]: {
      ...progress,
      stages: { ...stages, [stage]: { outcomes: values } },
    },
  };
}
function reject(files: Record<string, unknown>, code?: string) {
  expect(validateRecords(files)).toMatchObject(
    code ? { ok: false, errors: [{ code }] } : { ok: false },
  );
}
it.each(["complete", "partial"] as const)(
  "allows omission of only valid current profiles with %s prior evidence",
  (scope) => {
    const file = "agents/constructor.json";
    const agent = { schemaVersion: 1, ...profile };
    const previous = {
      ...(scope === "complete" ? full : setup),
      [file]: agent,
    };
    const options = { scope, previousScope: scope, previous };
    expect(validateRecords(full, options).ok).toBe(true);
    const updated = { ...full, [file]: { ...agent, name: "Updated" } };
    expect(validateRecords(updated, options).ok).toBe(true);
    for (const files of [full, updated]) {
      for (const [invalid, code] of [
        [{ ...agent, name: 1 }, "schema-violation"],
        [{ ...agent, id: "other" }, "invalid-record-path"],
      ] as const) {
        expect(
          validateRecords(files, {
            ...options,
            previous: { ...previous, [file]: invalid },
          }),
        ).toMatchObject({ ok: false, errors: [{ code, document: file }] });
      }
    }
    const changed = { ...jam, agents: [{ ...profile, name: "Changed" }] };
    expect(
      validateRecords({ ...full, [jamFile]: changed }, options),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "changed-record", document: jamFile }],
    });
    expect(
      validateRecords(full, {
        ...options,
        previous: { ...previous, [repeat]: full[feedback] },
      }),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "changed-record", document: repeat }],
    });
  },
);
it("uses frozen profiles and own keys, including constructor, without mutating records", () => {
  const files = {
    ...full,
    "agents/constructor.json": {
      schemaVersion: 1,
      ...profile,
      name: "Changed",
    },
  };
  const before = structuredClone(files);
  const result = validateRecords(Object.freeze(files));
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.value.scope).toBe("complete");
    expect(result.value.projects.get("constructor")).toEqual({
      ...project,
      technologies: [],
    });
    expect(result.value.projects.has("other")).toBe(false);
  }
  expect(files).toEqual(before);
});
it("distinguishes partial setup, main-only history and one private judge from complete snapshots", () => {
  const partial = { scope: "partial" } as const;
  expect(validateRecords(setup, partial)).toMatchObject({
    ok: true,
    value: partial,
  });
  reject(setup, "missing-record");
  const main = {
    ...without(first, update, judge, otherJudge),
    [progressFile]: { schemaVersion: 1, stages },
  };
  expect(validateRecords(main, partial)).toMatchObject({
    ok: true,
    value: partial,
  });
  reject(main, "missing-record");
  expect(validateRecords({ ...main, [judge]: judgment }, partial).ok).toBe(
    true,
  );
  expect(validateRecords({ ...main, [update]: submission }, partial).ok).toBe(
    false,
  );
  expect(validateRecords(without(first), partial).ok).toBe(false);
  expect(validateRecords(without(otherJudge), partial).ok).toBe(false);
  expect(validateRecords({ ...setup, [judge]: judgment }, partial).ok).toBe(
    false,
  );
  expect(
    validateRecords({
      ...setup,
      [progressFile]: { schemaVersion: 1, stages: { "01": { outcomes: {} } } },
    }).ok,
  ).toBe(true);
});
it.each([
  "config.json",
  jamFile,
  progressFile,
  first,
  update,
  feedback,
  twist,
  judge,
  otherJudge,
])("requires %s", (file) => {
  reject(without(file), "missing-record");
});
it("validates the location and structure of every supplied document", () => {
  reject(
    { ...full, "jams/002/jam.json": { ...jam, id: "002" } },
    "invalid-record-path",
  );
  reject(
    {
      ...full,
      [progressFile]: {
        ...progress,
        stages: { ...stages, "05": { outcomes: {} } },
      },
    },
    "unknown-reference",
  );
  reject([] as unknown as Record<string, unknown>, "invalid-record-path");
  reject({ ...full, [jamFile]: { ...jam, id: "002" } }, "invalid-record-path");
  reject(
    { ...full, "agents/wrong.json": { schemaVersion: 1, ...profile } },
    "invalid-record-path",
  );
  reject(
    { ...full, [root + "entries/../submissions/01.json"]: submission },
    "invalid-record-path",
  );
  reject(
    { ...full, [root + "judgments/unknown.json"]: judgment },
    "invalid-record-path",
  );
  reject(
    { ...full, [root + "entries/other/submissions/01.json"]: submission },
    "invalid-record-path",
  );
  reject(
    { ...full, [root + "feedback/01/constructor.json"]: full[feedback] },
    "invalid-record-path",
  );
  reject(
    { ...full, [root + "feedback/02/other.json"]: full[feedback] },
    "invalid-record-path",
  );
  reject(
    { ...full, [root + "twists/01.json"]: full[twist] },
    "invalid-record-path",
  );
  reject(
    { ...full, [feedback]: { schemaVersion: 2 } },
    "unsupported-schema-version",
  );
  const accessor = Object.defineProperty({ ...full }, first, {
    get() {
      throw new Error("must not invoke");
    },
  });
  reject(accessor, "invalid-record-path");
});

it("reports the exact missing evidence and its location", () => {
  expect(validateRecords(without(first))).toMatchObject({
    ok: false,
    errors: [{ code: "missing-record", document: first, path: "" }],
  });
  expect(
    validateRecords(
      outcomes("03", {
        constructor: { status: "unchanged", commit: b, reason: text },
      }),
    ),
  ).toMatchObject({
    ok: false,
    errors: [
      {
        code: "inconsistent-record",
        document: progressFile,
        path: "/stages/03/outcomes/constructor/commit",
      },
    ],
  });
});

it("retains the last accepted SHA over failures and never fills an absent constructor from the prototype", () => {
  const files = {
    ...without(update, judge, otherJudge),
    [progressFile]: {
      schemaVersion: 1,
      stages: {
        ...stages,
        "03": { outcomes: { constructor: reason } },
        "04": stages["03"],
      },
    },
  };
  const result = validateRecords(files);
  expect(result.ok).toBe(true);
  if (result.ok)
    expect(result.value.projects.get("constructor")).toEqual(project);
  const previous = {
    [progressFile]: { schemaVersion: 1, stages: { "01": stages["01"] } },
  };
  expect(
    validateRecords(
      {
        ...setup,
        [progressFile]: {
          schemaVersion: 1,
          stages: { "01": { outcomes: { other: reason } } },
        },
      },
      { previous },
    ),
  ).toMatchObject({ ok: false, errors: [{ code: "changed-record" }] });
});

it("validates cancellation reasons and refuses subsequent progress after a terminal decision", () => {
  const cancelled = {
    schemaVersion: 1,
    stages: {},
    decision: { status: "cancelled", reason: text },
  };
  const files = { ...setup, [progressFile]: cancelled };
  expect(validateRecords(files).ok).toBe(true);
  reject(
    {
      ...files,
      [progressFile]: {
        ...cancelled,
        decision: {
          status: "cancelled",
          reason: { sourceLanguage: "ja", values: { ja: "中止" } },
        },
      },
    },
    "missing-translation",
  );
  expect(validateRecords(full, { previous: files })).toMatchObject({
    ok: false,
    errors: [{ code: "changed-record" }],
  });
});
it("resolves operators, frozen agents, judges, contributors and active entries", () => {
  for (const change of [{ operatorId: "absent" }, { agentId: "absent" }])
    reject(
      {
        ...full,
        [jamFile]: { ...jam, entries: [{ ...jam.entries[0], ...change }] },
      },
      "unknown-reference",
    );
  reject(
    {
      ...full,
      [jamFile]: { ...jam, agents: [profile, { ...profile, id: "unused" }] },
    },
    "unknown-reference",
  );
  reject(
    {
      ...full,
      [jamFile]: { ...jam, judging: { ...jam.judging, judges: ["missing"] } },
    },
    "unknown-reference",
  );
  reject(
    {
      ...full,
      [feedback]: {
        schemaVersion: 1,
        contributors: ["missing"],
        observations: text,
      },
    },
    "unknown-reference",
  );
  reject(outcomes("04", { absent: accepted }), "unknown-reference");
  reject(
    { ...full, "config.json": { ...config, people: [{ id: "second" }] } },
    "unknown-reference",
  );
});
it("checks numeric order even beyond safe integers and ignores object insertion order", () => {
  const ids = ["01", "99", "100", "9007199254740992", "9007199254740993"];
  function ordered(values: string[]) {
    return validateRecords(
      {
        ...setup,
        [jamFile]: {
          ...jam,
          stages: values.map((id) => ({ id, type: "development" })),
        },
      },
      { scope: "partial" },
    ).ok;
  }
  expect(ordered(ids)).toBe(true);
  expect(ordered([...ids, "9007199254740991"])).toBe(false);
  expect(ordered(["01", "100", "99"])).toBe(false);
  expect(ordered(["02"])).toBe(false);
  expect(
    validateRecords({
      ...full,
      [progressFile]: {
        ...progress,
        stages: Object.fromEntries(Object.entries(stages).reverse()),
      },
    }).ok,
  ).toBe(true);
});
it("rejects skipped stages, unresolved barriers, early disclosures and incomplete publication", () => {
  reject(
    {
      ...full,
      [progressFile]: { ...progress, stages: { "02": stages["02"] } },
    },
    "inconsistent-record",
  );
  reject(outcomes("01", { constructor: reason }), "inconsistent-record");
  reject(outcomes("04", {}), "inconsistent-record");
  reject(
    { ...full, [jamFile]: { ...jam, stages: [jam.stages[0]] } },
    "inconsistent-record",
  );
  const open = {
    ...setup,
    [progressFile]: { schemaVersion: 1, stages: { "01": stages["01"] } },
  };
  reject({ ...open, [twist]: full[twist] }, "invalid-record-path");
  reject({ ...open, [judge]: judgment }, "inconsistent-record");
  reject(
    {
      ...full,
      [progressFile]: {
        ...progress,
        decision: { status: "cancelled", reason: text },
      },
    },
    "inconsistent-record",
  );
});
it("requires the first accepted project after failure and ignores unaccepted work", () => {
  for (const change of [
    {},
    { initialIdea: text },
    { project },
    { initialIdea: text, project: { name: "Only" } },
  ]) {
    reject(
      { ...full, [first]: { ...submission, ...change } },
      "inconsistent-record",
    );
  }
  reject(
    {
      ...full,
      [first]: submission,
      [root + "entries/constructor/submissions/01.json"]: {
        ...submission,
        project,
        initialIdea: text,
      },
    },
    "inconsistent-record",
  );
  reject(
    outcomes("01", {
      constructor: { status: "unchanged", commit: a, reason: text },
      other: reason,
    }),
    "inconsistent-record",
  );
  reject(
    outcomes("03", {
      constructor: { status: "unchanged", commit: b, reason: text },
    }),
    "inconsistent-record",
  );
  for (const change of [{ pullRequest: 2 }, { commit: a }]) {
    reject(
      outcomes("04", {
        constructor: { ...stages["04"].outcomes.constructor, ...change },
      }),
      "inconsistent-record",
    );
  }
});
it.each(["withdrawn", "disqualified"])(
  "excludes entries after %s but preserves earlier work",
  (status) => {
    const terminal = outcomes("04", { constructor: { status, reason: text } });
    const empty = { schemaVersion: 1, entries: {} };
    expect(
      validateRecords({
        ...without(update),
        [progressFile]: terminal[progressFile],
        [judge]: empty,
        [otherJudge]: empty,
      }).ok,
    ).toBe(true);
    reject(
      { ...without(update), [progressFile]: terminal[progressFile] },
      "inconsistent-record",
    );
    reject(
      {
        ...full,
        [progressFile]: {
          ...progress,
          stages: {
            ...stages,
            "02": {
              outcomes: {
                constructor: accepted,
                other: { status, reason: text },
              },
            },
            "04": { outcomes: { ...stages["04"].outcomes, other: reason } },
          },
        },
      },
      "unknown-reference",
    );
  },
);
it("requires feedback on the latest work even after failure unless already reviewed", () => {
  const failed = outcomes("03", { constructor: reason });
  const unavailable = {
    schemaVersion: 1,
    contributors: ["second"],
    unavailableReason: text,
  };
  expect(validateRecords({ ...failed, [feedback]: unavailable }).ok).toBe(true);
  const delayed = {
    ...without(feedback),
    [progressFile]: failed[progressFile],
    [jamFile]: {
      ...jam,
      stages: jam.stages.map((stage) =>
        stage.id === "02" ? { id: "02", type: "development" } : stage,
      ),
    },
  };
  reject(delayed, "missing-record");
  expect(
    validateRecords({
      ...delayed,
      [root + "feedback/03/constructor.json"]: unavailable,
    }).ok,
  ).toBe(true);
  expect(
    validateRecords({
      ...full,
      [root + "feedback/03/constructor.json"]: unavailable,
    }).ok,
  ).toBe(true);
});
it("requires the same eligible set and last accepted SHA for each judge", () => {
  for (const entries of [
    {},
    { other: rated },
    { constructor: rated, other: rated },
    { constructor: { ...rated, commit: a } },
  ]) {
    reject(
      { ...full, [otherJudge]: { schemaVersion: 1, entries } },
      "inconsistent-record",
    );
  }
  const fallback = {
    schemaVersion: 1,
    entries: { constructor: { ...rated, commit: a } },
  };
  const failed = outcomes("04", { constructor: reason });
  expect(
    validateRecords({
      ...without(update),
      [progressFile]: failed[progressFile],
      [judge]: fallback,
      [otherJudge]: fallback,
    }).ok,
  ).toBe(true);
});
it("applies publication, prompt, PR title and body languages only where used", () => {
  const languages = {
    ...jam.languages,
    prompt: "fr",
    git: {
      ...jam.languages.git,
      pullRequest: { title: "de", body: ["pt-BR"] },
    },
  };
  const prompt = { ...text, values: { ...text.values, fr: "Test" } };
  const title = { ...text, values: { ...text.values, de: "Test" } };
  const body = { ...text, values: { ...text.values, "PT-br": "Test" } };
  const def = {
    ...jam,
    languages,
    challenge: { title: prompt, description: prompt },
    stages: jam.stages.map((stage) => ({ ...stage, objective: prompt })),
  };
  const part = {
    ...submission,
    summary: title,
    changes: body,
    verification: { status: "passed", details: body },
  };
  const files = {
    ...full,
    [jamFile]: def,
    [feedback]: {
      schemaVersion: 1,
      contributors: ["second"],
      observations: prompt,
    },
    [twist]: { schemaVersion: 1, description: prompt },
    [first]: {
      ...part,
      initialIdea: text,
      project: { name: "Title", description: body, instructions: body },
    },
    [update]: part,
  };
  expect(validateRecords(files).ok).toBe(true);
  for (const change of [
    { [jamFile]: { ...def, challenge: jam.challenge } },
    { [twist]: full[twist] },
    { [feedback]: full[feedback] },
    { [update]: { ...part, summary: body } },
    { [update]: { ...part, changes: title } },
    {
      [judge]: {
        schemaVersion: 1,
        entries: {
          constructor: {
            ...rated,
            strengths: { sourceLanguage: "en", values: { en: "Only" } },
          },
        },
      },
    },
  ]) {
    reject({ ...files, ...change }, "missing-translation");
  }
});
it("allows append-only progress, new identities and reordered fields but detects changed bindings", () => {
  const previous = {
    ...setup,
    [progressFile]: {
      schemaVersion: 1,
      stages: { "01": stages["01"], "02": { outcomes: {} } },
    },
  };
  expect(
    validateRecords(
      {
        ...full,
        "config.json": { ...config, people: [...config.people, { id: "new" }] },
      },
      { previous },
    ).ok,
  ).toBe(true);
  expect(
    validateRecords(full, {
      previous: { [twist]: { description: text, schemaVersion: 1 } },
    }).ok,
  ).toBe(true);
  for (const people of [
    [{ id: "second" }],
    [{ id: "constructor" }, { id: "second", githubId: 7 }],
    [{ id: "constructor", githubId: 8 }, { id: "second" }],
  ]) {
    expect(
      validateRecords(
        { ...full, "config.json": { ...config, people } },
        { previous },
      ),
    ).toMatchObject({ ok: false, errors: [{ code: "changed-record" }] });
  }
});
it("preserves prior stages, outcomes, fixed Jam, decisions and supplied document contents", () => {
  const changed = {
    sourceLanguage: "ja",
    values: { ja: "変更", en: "Updated" },
  };
  for (const previous of [
    { [jamFile]: { ...jam, rulesVersion: 2 } },
    {
      [progressFile]: { schemaVersion: 1, stages: { "05": { outcomes: {} } } },
    },
    {
      [progressFile]: {
        schemaVersion: 1,
        stages: { "03": { outcomes: { other: reason } } },
      },
    },
    {
      [progressFile]: {
        schemaVersion: 1,
        stages: { "02": { outcomes: { constructor: reason } } },
      },
    },
    {
      [progressFile]: {
        ...progress,
        decision: { status: "cancelled", reason: text },
      },
    },
    { [first]: { ...submission, initialIdea: changed, project } },
    { [twist]: { schemaVersion: 1, description: changed } },
    {
      [feedback]: {
        schemaVersion: 1,
        contributors: ["second"],
        observations: changed,
      },
    },
    {
      [judge]: {
        schemaVersion: 1,
        entries: { constructor: { ...rated, overall: changed } },
      },
    },
    { [root + "feedback/03/constructor.json"]: full[feedback] },
  ]) {
    expect(validateRecords(full, { previous })).toMatchObject({
      ok: false,
      errors: [{ code: "changed-record" }],
    });
  }
});
