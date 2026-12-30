import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import {
  parseDocument,
  validateDocument,
  type Documents,
} from "../src/core/validation.js";

const text = { sourceLanguage: "ja", values: { ja: "作品", en: "Work" } };
const profile = {
  id: "bot",
  name: "Bot",
  attribution: { mode: "native" },
} as const;
const commit = "a".repeat(40);
const weights = { theme: 0, creativity: 50, experience: 25, execution: 25 };
const scores = { theme: 0, creativity: 5, experience: 2, execution: 4 };
const documents: Documents = {
  config: {
    schemaVersion: 1,
    name: "Example",
    people: [{ id: "host", githubId: 1 }, { id: "guest" }],
  },
  agent: { schemaVersion: 1, ...profile },
  jam: {
    schemaVersion: 1,
    id: "001",
    kitVersion: "0.1.0",
    rulesVersion: 1,
    mode: "playtest",
    languages: {
      default: "ja",
      prompt: "ja",
      chat: "ja",
      git: { commit: "en", pullRequest: { title: "en", body: ["ja", "en"] } },
      publication: { primary: "ja", translations: ["en"] },
    },
    challenge: { title: text, description: text, constraints: [] },
    agents: [profile],
    stages: [
      { id: "01", type: "prototype", after: ["feedback"] },
      { id: "02", type: "development", after: ["feedback"] },
      { id: "03", type: "refinement" },
    ],
    entries: [
      { id: "bot-1", agentId: "bot", operatorId: "host" },
      {
        id: "bot-2",
        agentId: "bot",
        operatorId: "host",
        chatLanguage: "es-MX",
      },
    ],
    judging: { judges: ["guest"], weights },
  },
  progress: {
    schemaVersion: 1,
    stages: {
      "01": {
        outcomes: {
          "bot-1": { status: "accepted", pullRequest: 2, commit },
          "bot-2": { status: "failed", reason: text },
        },
      },
      "02": { outcomes: {} },
    },
  },
  submission: {
    schemaVersion: 1,
    summary: text,
    changes: text,
    verification: { status: "not-run", details: text },
  },
  feedback: { schemaVersion: 1, contributors: ["guest"], observations: text },
  twist: { schemaVersion: 1, description: text },
  judgment: {
    schemaVersion: 1,
    entries: { "bot-1": { commit, scores, overall: text } },
  },
};
for (const kind of Object.keys(documents) as (keyof Documents)[]) {
  it(`checks ${kind} from text and form values with a closed, versioned root`, () => {
    const value = documents[kind];
    expect(validateDocument(kind, value)).toEqual({ ok: true, value });
    expect(parseDocument(kind, JSON.stringify(value))).toEqual({
      ok: true,
      value,
    });
    for (const bad of [
      { ...value, extra: true },
      { ...value, schemaVersion: "1" },
      { ...value, schemaVersion: 2 },
      { schemaVersion: 1 },
    ]) {
      expect(validateDocument(kind, bad).ok).toBe(false);
    }
  });
}

function valid(kind: keyof Documents, fields: object) {
  return validateDocument(kind, { ...documents[kind], ...fields }).ok;
}

it("keeps unique string lists on Ajv's indexed path even with referenced items", () => {
  // Ajv selects the algorithm from the immediate items.type, before resolving $ref.
  function check(schema: unknown) {
    if (!schema || typeof schema !== "object") return;
    if ("uniqueItems" in schema && schema.uniqueItems === true)
      expect(schema).toMatchObject({ items: { type: "string" } });
    for (const child of Object.values(schema)) check(child);
  }
  const dir = new URL("../schemas/", import.meta.url);
  for (const name of readdirSync(dir).filter((s) => s.endsWith(".schema.json")))
    check(JSON.parse(readFileSync(new URL(name, dir), "utf8")));

  const contributors = Array.from({ length: 4096 }, (_, i) => "id-" + i);
  expect(valid("feedback", { contributors })).toBe(true);
  for (const extra of [contributors[0], "Bad ID", 1])
    expect(valid("feedback", { contributors: [...contributors, extra] })).toBe(
      false,
    );
  for (const judges of [["same", "same"], ["Bad ID"], [1]])
    expect(valid("jam", { judging: { weights, judges } })).toBe(false);
});

it("reports only the matching oneOf branch or its parent", () => {
  function rejects(kind: keyof Documents, fields: object, path: string) {
    expect(
      validateDocument(kind, { ...documents[kind], ...fields }),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "schema-violation", path }],
    });
  }
  rejects(
    "jam",
    { stages: [{ id: "01", type: "custom" }] },
    "/stages/0/objective",
  );
  rejects("jam", { stages: [{ id: "01", type: "unknown" }] }, "/stages/0");
  rejects(
    "agent",
    { attribution: { mode: "native", email: "bad" } },
    "/attribution",
  );
  rejects(
    "agent",
    { attribution: { mode: "co-author", name: "Bot" } },
    "/attribution/email",
  );
  rejects("agent", { attribution: {} }, "/attribution");
  rejects(
    "progress",
    { decision: { status: "cancelled" } },
    "/decision/reason",
  );
  const outcome = (status: string) => ({
    stages: { "01": { outcomes: { bot: { status } } } },
  });
  for (const status of ["failed", "withdrawn", "disqualified"])
    rejects("progress", outcome(status), "/stages/01/outcomes/bot/reason");
  rejects("progress", outcome("unchanged"), "/stages/01/outcomes/bot/commit");
  rejects("progress", outcome("unknown"), "/stages/01/outcomes/bot");
  rejects("feedback", { unavailableReason: text }, "");
  const unavailable = {
    schemaVersion: 1,
    contributors: ["host"],
    unavailableReason: text,
  };
  expect(
    validateDocument("feedback", { ...unavailable, requests: text }),
  ).toMatchObject({
    ok: false,
    errors: [{ path: "" }],
  });
  expect(
    validateDocument("feedback", { ...unavailable, unavailableReason: {} }),
  ).toMatchObject({
    ok: false,
    errors: [{ path: "/unavailableReason/sourceLanguage" }],
  });
  expect(
    validateDocument("feedback", { schemaVersion: 1, contributors: ["host"] }),
  ).toMatchObject({
    ok: false,
    errors: [{ path: "" }],
  });
});

it.each(["config", "jam"] as const)(
  "checks full language tags per %s list without changing spelling",
  (kind) => {
    const { languages } = documents.jam;
    const tags = [
      "en",
      "en-US",
      "en-GB",
      "zh-Hant",
      "zh-Hans",
      "x-test",
      "x-test-a",
    ];
    for (const key of ["body", "translations"]) {
      const input = (list: string[]) => ({
        ...documents[kind],
        languages: {
          ...languages,
          git: {
            commit: "en",
            pullRequest: { title: "en", body: key === "body" ? list : tags },
          },
          publication: {
            primary: "ja",
            translations: key === "translations" ? list : tags,
          },
        },
      });
      const mixed = ["pt-BR", "PT-br"];
      const path =
        key === "body"
          ? "/languages/git/pullRequest/body"
          : "/languages/publication/translations";
      expect(validateDocument(kind, input(mixed))).toMatchObject({
        ok: false,
        errors: [{ code: "invalid-language-map", path }],
      });
      expect(mixed).toEqual(["pt-BR", "PT-br"]);
      const data = input(tags);
      const original = JSON.stringify(data);
      expect(validateDocument(kind, data).ok).toBe(true);
      expect(JSON.stringify(data)).toBe(original);
      for (const bad of [["en", "en"], ["en_US"]])
        expect(parseDocument(kind, JSON.stringify(input(bad))).ok).toBe(false);
    }
  },
);

it("validates optional identifiers, attribution and profile snapshots", () => {
  for (const person of [
    { id: "A" },
    { id: "a--b" },
    { id: "a", githubId: "1" },
    { id: "a", githubId: 0 },
    { id: "a", name: "A" },
  ]) {
    expect(valid("config", { people: [person] })).toBe(false);
  }
  const author = {
    mode: "co-author",
    name: "Example",
    email: "author@example.org",
  };
  expect(valid("agent", { attribution: author })).toBe(true);
  expect(valid("agent", { attribution: { mode: "metadata-only" } })).toBe(true);
  for (const attribution of [
    { mode: "co-author" },
    { ...author, email: "x" },
    { ...author, name: "a\nb" },
    { ...author, mode: "native" },
  ]) {
    expect(valid("agent", { attribution })).toBe(false);
    expect(valid("jam", { agents: [{ ...profile, attribution }] })).toBe(false);
  }
  expect(valid("jam", { agents: [documents.agent] })).toBe(false);
  expect(valid("agent", { url: "javascript:bad" })).toBe(false);
});

it("accepts BCP 47 syntax beyond template languages and rejects malformed tags", () => {
  for (const tag of [
    "zh-Hant-TW",
    "pt-BR",
    "de-CH-1901",
    "x-sample",
    "en-US-u-ca-gregory",
    "i-klingon",
  ]) {
    expect(valid("config", { languages: { default: tag } })).toBe(true);
    expect(
      valid("twist", {
        description: { sourceLanguage: tag, values: { [tag]: "OK" } },
      }),
    ).toBe(true);
  }
  for (const tag of ["", "en_US", "en-", "a", "ja-x", "../en", "en--US"]) {
    expect(valid("config", { languages: { prompt: tag } })).toBe(false);
    expect(
      valid("twist", {
        description: { ...text, values: { ja: "作品", [tag]: "Bad" } },
      }),
    ).toBe(false);
  }
  expect(
    valid("twist", { description: { ...text, values: { ja: " " } } }),
  ).toBe(false);
  expect(valid("jam", { languages: { default: "en" } })).toBe(false);
});

it("checks padded IDs, UTC dates, integer budgets and custom objectives", () => {
  for (const id of [1, "01", "000", "0001", "aaa"])
    expect(valid("jam", { id })).toBe(false);
  const stage = {
    id: "100",
    type: "custom",
    objective: text,
    deadline: "2028-02-29T23:59:59Z",
    timeLimitMinutes: 1,
    after: ["twist", "feedback"],
  };
  expect(valid("jam", { mode: "custom", id: "1000", stages: [stage] })).toBe(
    true,
  );
  for (const change of [
    { id: "1" },
    { id: "00" },
    { id: 1 },
    { after: ["twist", "twist"] },
    { deadline: "2027-02-29T00:00:00Z" },
    { deadline: "2028-02-29T00:00:00+01:00" },
    { timeLimitMinutes: 0 },
    { timeLimitMinutes: 1.1 },
  ]) {
    expect(valid("jam", { stages: [{ ...stage, ...change }] })).toBe(false);
  }
  expect(valid("jam", { stages: [{ id: "01", type: "custom" }] })).toBe(false);
});

it("distinguishes all five confirmed outcomes from derived states and decisions", () => {
  const accepts = (record: object) =>
    valid("progress", { stages: { "01": { outcomes: { bot: record } } } });
  for (const status of ["failed", "withdrawn", "disqualified"]) {
    expect(accepts({ status, reason: text })).toBe(true);
    expect(accepts({ status, commit, reason: text })).toBe(false);
  }
  expect(accepts({ status: "unchanged", reason: text, commit })).toBe(true);
  for (const bad of [
    { status: "accepted", commit },
    { status: "accepted", pullRequest: 1, commit: "abcd" },
    { status: "unchanged", commit },
    { status: "submitted" },
    { status: "failed" },
  ])
    expect(accepts(bad)).toBe(false);
  expect(valid("progress", { decision: { status: "published" } })).toBe(true);
  expect(
    valid("progress", { decision: { status: "cancelled", reason: text } }),
  ).toBe(true);
  expect(valid("progress", { decision: { status: "published", commit } })).toBe(
    false,
  );
  expect(valid("progress", { stages: { "1": { outcomes: {} } } })).toBe(false);
});

it("allows partial project updates and explicit technology removal", () => {
  expect(
    valid("submission", {
      initialIdea: text,
      project: { name: "Example", description: text, instructions: text },
    }),
  ).toBe(true);
  expect(valid("submission", { project: { technologies: [] } })).toBe(true);
  for (const project of [
    {},
    { name: null },
    { description: null },
    { instructions: "" },
    { technologies: null },
  ])
    expect(valid("submission", { project })).toBe(false);
  for (const status of ["passed", "partial", "failed", "not-run"])
    expect(
      valid("submission", { verification: { status, details: text } }),
    ).toBe(true);
  expect(valid("submission", { commit })).toBe(false);
});

it("distinguishes playtest observations with no request from unavailable and missing feedback", () => {
  expect(valid("feedback", { requests: text })).toBe(true);
  const unavailable = {
    schemaVersion: 1,
    contributors: ["host"],
    unavailableReason: text,
  };
  expect(validateDocument("feedback", unavailable).ok).toBe(true);
  expect(valid("feedback", { unavailableReason: text })).toBe(false);
  expect(
    validateDocument("feedback", { schemaVersion: 1, contributors: ["host"] })
      .ok,
  ).toBe(false);
});

it("uses four integer scores and percentages with separate ranges", () => {
  for (const theme of [-1, 6, 1.5, "5", null])
    expect(
      valid("judgment", {
        entries: {
          bot: { scores: { ...scores, theme }, overall: text, commit },
        },
      }),
    ).toBe(false);
  for (const theme of [-1, 101, 1.5, "0"])
    expect(
      valid("jam", {
        judging: { judges: ["host"], weights: { ...weights, theme } },
      }),
    ).toBe(false);
  expect(valid("jam", { judging: { judges: ["host"] } })).toBe(false);
  expect(valid("judgment", { entries: { bot: { scores, commit } } })).toBe(
    false,
  );
});

it("checks local totals, identifiers and the original text without loading another record", () => {
  expect(
    validateDocument("jam", {
      ...documents.jam,
      judging: { judges: ["guest"], weights: { ...weights, theme: 1 } },
    }),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "invalid-weights", path: "/judging/weights" }],
  });
  expect(
    valid("config", { people: [{ id: "host" }, { id: "host", githubId: 1 }] }),
  ).toBe(false);
  expect(
    valid("config", {
      people: [
        { id: "a", githubId: 42 },
        { id: "b", githubId: 42 },
      ],
    }),
  ).toBe(false);
  for (const key of ["agents", "stages", "entries"] as const) {
    const first = documents.jam[key][0];
    expect(valid("jam", { [key]: [first, first] })).toBe(false);
  }
  expect(
    valid("twist", {
      description: { sourceLanguage: "pt-br", values: { "pt-BR": "Oi" } },
    }),
  ).toBe(true);
  expect(
    valid("twist", {
      description: { ...text, values: { ja: "作品", JA: "作品" } },
    }),
  ).toBe(false);
  expect(
    validateDocument("submission", {
      ...documents.submission,
      verification: {
        status: "passed",
        details: { sourceLanguage: "ja", values: { en: "OK" } },
      },
    }),
  ).toMatchObject({
    ok: false,
    errors: [
      { code: "invalid-language-map", path: "/verification/details/values" },
    ],
  });
});
