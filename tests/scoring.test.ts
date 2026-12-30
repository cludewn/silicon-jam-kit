import { expect, it } from "vitest";
import {
  calculateStandings,
  deriveCompetition,
} from "../src/core/competition.js";
import {
  validateRecords,
  type Jam,
  type Judgment,
  type Progress,
} from "../src/core/index.js";

const review = { source: "private-review" } as const;
const publication = { source: "publication" } as const;
const definition = "jams/001/jam.json";
const file = "jams/001/progress.json";
const judgeFile = (id: string) => "jams/001/judgments/" + id + ".json";
const text = { sourceLanguage: "en", values: { en: "Test" } };
const entry = (id: string) => ({ id, agentId: "bot", operatorId: "j1" });
const equal = { theme: 25, creativity: 25, experience: 25, execution: 25 };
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
    { id: "01", type: "development" },
    { id: "10", type: "refinement" },
  ],
  entries: [
    entry("z"),
    entry("constructor"),
    entry("a"),
    entry("never"),
    entry("out"),
    entry("dq"),
  ],
  judging: {
    judges: ["j1", "constructor", "j2"],
    weights: { theme: 1, creativity: 49, experience: 25, execution: 25 },
  },
};
const setup = {
  "config.json": {
    schemaVersion: 1,
    name: "Test",
    people: jam.judging.judges.map((id) => ({ id })),
  },
  [definition]: jam,
};
const a = "a".repeat(40);
const b = "b".repeat(64);
const c = "c".repeat(40);
const old = "d".repeat(40);
const accept = (pullRequest: number, commit: string) => ({
  status: "accepted" as const,
  pullRequest,
  commit,
});
const failed = { status: "failed", reason: text } as const;
const withdrawn = { status: "withdrawn", reason: text } as const;
const dq = { status: "disqualified", reason: text } as const;
const progress: Progress = {
  schemaVersion: 1,
  stages: {
    "01": {
      outcomes: {
        a: accept(1, old),
        z: accept(2, b),
        constructor: accept(3, c),
        never: failed,
        out: accept(4, "e".repeat(40)),
        dq: accept(5, "f".repeat(40)),
      },
    },
    "10": {
      outcomes: {
        a: accept(6, a),
        constructor: failed,
        z: { status: "unchanged", commit: b, reason: text },
        never: failed,
        out: withdrawn,
        dq,
      },
    },
  },
};
const base = { ...setup, [file]: progress };
const submission = {
  schemaVersion: 1,
  summary: text,
  changes: text,
  verification: { status: "failed", details: text },
  initialIdea: text,
  project: { name: "Test", description: text, instructions: text },
};
const acceptedFiles = Object.fromEntries(
  ["a", "z", "constructor", "out", "dq"].map((id) => [
    "jams/001/entries/" + id + "/submissions/01.json",
    submission,
  ]),
);
const work = {
  ...acceptedFiles,
  "jams/001/entries/a/submissions/10.json": submission,
};
const scores = (value: number) => ({
  theme: value,
  creativity: value,
  experience: value,
  execution: value,
});
function judgment(z = 4, ctor = 4, last = 4): Judgment {
  return {
    schemaVersion: 1,
    entries: {
      a: { commit: a, scores: scores(last), overall: text },
      constructor: { commit: c, scores: scores(ctor), overall: text },
      z: { commit: b, scores: scores(z), overall: text },
    },
  };
}
const first = judgment();
first.entries.a.scores.theme = 5;
const complete = {
  ...base,
  [judgeFile("j2")]: judgment(),
  [judgeFile("j1")]: first,
  [judgeFile("constructor")]: judgment(),
};
const published = {
  ...complete,
  ...work,
  [file]: { ...progress, decision: { status: "published" } },
};
const unranked = [
  { entryId: "never", reason: "no-accepted-work" },
  { entryId: "out", reason: "withdrawn" },
  { entryId: "dq", reason: "disqualified" },
];

it("compares exact scores even when all displayed values coincide, preserving Jam order within ties", () => {
  const before = structuredClone(complete);
  const result = calculateStandings(complete, review);
  if (!result.ok || result.value.status !== "calculated")
    throw new Error("Expected private standings");
  expect(result.value).toEqual({
    ...review,
    status: "calculated",
    unranked,
    ranked: [
      {
        entryId: "a",
        commit: a,
        rank: 1,
        score: { numerator: 1201, denominator: 300 },
      },
      {
        entryId: "z",
        commit: b,
        rank: 2,
        score: { numerator: 1200, denominator: 300 },
      },
      {
        entryId: "constructor",
        commit: c,
        rank: 2,
        score: { numerator: 1200, denominator: 300 },
      },
    ],
  });
  expect(
    result.value.ranked.map(({ score }) =>
      (score.numerator / score.denominator).toFixed(2),
    ),
  ).toEqual(["4.00", "4.00", "4.00"]);
  const current = deriveCompetition(complete, {
    source: "main",
    scope: "partial",
  });
  if (!current.ok || current.value.source !== "main")
    throw new Error("Expected judging");
  expect(current.value.state.judging).toEqual([
    { entryId: "z", commit: b },
    { entryId: "constructor", commit: c },
    { entryId: "a", commit: a },
  ]);
  expect(
    calculateStandings(
      Object.fromEntries(Object.entries(complete).reverse()),
      review,
    ),
  ).toEqual(result);
  expect(complete).toEqual(before);
});

it("applies all four frozen weights to every judge before averaging", () => {
  const j1 = judgment(0, 5, 0);
  const j2 = judgment(0, 5, 0);
  j1.entries.z.scores = {
    theme: 5,
    creativity: 4,
    experience: 3,
    execution: 4,
  };
  j2.entries.z.scores = {
    theme: 0,
    creativity: 3,
    experience: 3,
    execution: 5,
  };
  const files = {
    ...base,
    [definition]: {
      ...jam,
      judging: {
        judges: ["j1", "j2"],
        weights: { theme: 10, creativity: 20, experience: 30, execution: 40 },
      },
    },
    [judgeFile("j1")]: j1,
    [judgeFile("j2")]: j2,
  };
  expect(calculateStandings(files, review)).toMatchObject({
    ok: true,
    value: {
      status: "calculated",
      ranked: [
        {
          entryId: "constructor",
          rank: 1,
          score: { numerator: 1000, denominator: 200 },
        },
        // The two judges contribute 380 and 350 weighted points.
        { entryId: "z", rank: 2, score: { numerator: 730, denominator: 200 } },
        { entryId: "a", rank: 3, score: { numerator: 0, denominator: 200 } },
      ],
      unranked,
    },
  });
});

it("uses standard competition ranks for equal totals and ranks a real zero", () => {
  const one = judgment(5, 5, 0);
  one.entries.a.scores.theme = 5;
  const files = {
    ...base,
    [definition]: {
      ...jam,
      judging: {
        judges: ["j1"],
        weights: { theme: 0, creativity: 100, experience: 0, execution: 0 },
      },
    },
    [judgeFile("j1")]: one,
  };
  expect(calculateStandings(files, review)).toMatchObject({
    ok: true,
    value: {
      status: "calculated",
      ranked: [
        { entryId: "z", rank: 1, score: { numerator: 500, denominator: 100 } },
        {
          entryId: "constructor",
          rank: 1,
          score: { numerator: 500, denominator: 100 },
        },
        { entryId: "a", rank: 3, score: { numerator: 0, denominator: 100 } },
      ],
    },
  });
});

it("ties all entries with equal weights and different score distributions", () => {
  const one = judgment(0, 2, 4);
  one.entries.z.scores = {
    theme: 0,
    creativity: 5,
    experience: 3,
    execution: 0,
  };
  one.entries.a.scores = {
    theme: 4,
    creativity: 0,
    experience: 0,
    execution: 4,
  };
  const files = {
    ...base,
    [definition]: { ...jam, judging: { judges: ["j1"], weights: equal } },
    [judgeFile("j1")]: one,
  };
  expect(calculateStandings(files, review)).toMatchObject({
    ok: true,
    value: { ranked: [{ rank: 1 }, { rank: 1 }, { rank: 1 }] },
  });
});

it("withholds every total and rank until all assigned judges have supplied complete reviews", () => {
  expect(calculateStandings(base, review)).toEqual({
    ok: true,
    value: {
      ...review,
      status: "incomplete",
      missingJudges: jam.judging.judges,
    },
  });
  expect(
    calculateStandings({ ...base, [judgeFile("j2")]: judgment() }, review),
  ).toEqual({
    ok: true,
    value: {
      ...review,
      status: "incomplete",
      missingJudges: ["j1", "constructor"],
    },
  });
});

it("requires complete evidence and an explicit matching publication decision", () => {
  const privateResult = calculateStandings(complete, review);
  if (!privateResult.ok) throw new Error("Expected private review");
  expect(calculateStandings(published, publication)).toEqual({
    ok: true,
    value: { ...privateResult.value, ...publication },
  });
  expect(calculateStandings(published, review).ok).toBe(false);
  expect(calculateStandings({ ...base, ...work }, publication).ok).toBe(false);
  expect(calculateStandings({ ...complete, ...work }, publication).ok).toBe(
    false,
  );
  expect(validateRecords({ ...complete, ...work }).ok).toBe(false);
  expect(
    calculateStandings({ ...complete, [file]: published[file] }, publication),
  ).toMatchObject({ ok: false, errors: [{ code: "missing-record" }] });
  const missing: Record<string, unknown> = { ...published };
  delete missing[judgeFile("j2")];
  expect(calculateStandings(missing, publication)).toMatchObject({
    ok: false,
    errors: [{ code: "missing-record", document: judgeFile("j2") }],
  });
  // @ts-expect-error Unknown provenance must fail at runtime too.
  expect(calculateStandings(complete, { source: "preview" }).ok).toBe(false);
});

it("keeps partial setup, unfinished outcomes and cancellation out of judging", () => {
  const ongoing = {
    ...base,
    [file]: {
      schemaVersion: 1,
      stages: { "01": progress.stages["01"], "10": { outcomes: {} } },
    },
  };
  const cancelled = {
    ...base,
    [file]: { ...progress, decision: { status: "cancelled", reason: text } },
  };
  for (const files of [setup, ongoing, cancelled]) {
    expect(calculateStandings(files, review)).toEqual({
      ok: true,
      value: { ...review, status: "not-ready" },
    });
    expect(
      calculateStandings({ ...files, [judgeFile("j1")]: judgment() }, review)
        .ok,
    ).toBe(false);
  }
});

it("returns empty standings without making a decision, while publication still needs every empty judge file", () => {
  const files = {
    ...setup,
    [definition]: { ...jam, stages: [jam.stages[0]] },
    [file]: {
      schemaVersion: 1,
      stages: {
        "01": {
          outcomes: {
            z: failed,
            constructor: failed,
            a: failed,
            never: failed,
            out: withdrawn,
            dq,
          },
        },
      },
    },
  };
  const empty = { schemaVersion: 1, entries: {} };
  const result = {
    status: "no-eligible-entries",
    ranked: [],
    unranked: [
      { entryId: "z", reason: "no-accepted-work" },
      { entryId: "constructor", reason: "no-accepted-work" },
      { entryId: "a", reason: "no-accepted-work" },
      ...unranked,
    ],
  };
  expect(calculateStandings(files, review)).toEqual({
    ok: true,
    value: { ...review, ...result },
  });
  expect(files[file]).not.toHaveProperty("decision");
  const decided = {
    ...files,
    [file]: { ...files[file], decision: { status: "published" } },
  };
  expect(calculateStandings(decided, publication).ok).toBe(false);
  expect(
    calculateStandings(
      {
        ...decided,
        ...Object.fromEntries(
          jam.judging.judges.map((id) => [judgeFile(id), empty]),
        ),
      },
      publication,
    ),
  ).toEqual({ ok: true, value: { ...publication, ...result } });
});

it.each([review, publication])(
  "refuses unsupported rules in $source",
  (options) => {
    expect(
      calculateStandings(
        { ...published, [definition]: { ...jam, rulesVersion: 2 } },
        options,
      ),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "unsupported-rules-version", path: "/rulesVersion" }],
    });
  },
);

it("rejects inconsistent or malformed reviews even when other judges are missing", () => {
  const { entries } = judgment();
  for (const invalid of [
    { z: entries.z, a: entries.a },
    { ...entries, out: entries.a },
    { ...entries, a: { ...entries.a, commit: old } },
    { ...entries, a: { ...entries.a, scores: { theme: 0 } } },
    { ...entries, a: { ...entries.a, scores: scores(6) } },
  ]) {
    const files = {
      ...base,
      [judgeFile("j1")]: { schemaVersion: 1, entries: invalid },
    };
    expect(calculateStandings(files, review).ok).toBe(false);
  }
  expect(
    calculateStandings(
      { ...complete, [judgeFile("other")]: judgment() },
      review,
    ).ok,
  ).toBe(false);
});
