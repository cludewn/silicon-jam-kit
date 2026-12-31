import { expect, it } from "vitest";
import {
  formatId,
  generateCommonPrompt,
  generateEntryContext,
  resolveEntryMetadata,
  resolveLanguages,
  suggestEntryIds,
  type EntryRelease,
} from "../src/core/generation.js";
import type { Jam, ValidationResult } from "../src/core/index.js";

function unwrap<T>(result: ValidationResult<T>) {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}
const config = {
  schemaVersion: 1,
  name: "Site",
  people: [{ id: "operator", githubId: 987654 }, { id: "other-judge" }],
};
const languages = unwrap(resolveLanguages(config)).languages;
const prose = (en: string, ja = "日本語") => ({
  sourceLanguage: "en",
  values: { en, ja },
});
const huge = "900719925474099312345";
const root = "jams/001/";
const definition = root + "jam.json";
const progress = root + "progress.json";
const feedback = root + "feedback/01/constructor.json";
const peer = root + "feedback/01/red.json";
const twist = root + "twists/01.json";
const jam: Jam = {
  schemaVersion: 1,
  rulesVersion: 1,
  kitVersion: "0.1.0",
  id: "001",
  mode: "custom",
  languages,
  agents: [
    {
      id: "bot",
      name: "Frozen",
      attribution: {
        mode: "co-author",
        name: "Sample",
        email: "test@example.invalid",
      },
    },
    { id: "peer", name: "Hidden agent", attribution: { mode: "native" } },
  ],
  entries: [
    {
      id: "constructor",
      agentId: "bot",
      operatorId: "operator",
      model: "Example Model",
      reasoningEffort: "medium",
      executionNotes: "PRIVATE",
      chatLanguage: "de",
    },
    {
      id: "red",
      agentId: "peer",
      operatorId: "other-judge",
      model: "Hidden model",
    },
  ],
  challenge: {
    title: prose("Time", "時間"),
    description: prose("Explore time.", "時間を表現してください。"),
    constraints: [prose("Offline")],
  },
  stages: [
    { id: "01", type: "prototype", after: ["twist", "feedback"] },
    {
      id: "03",
      type: "adaptation",
      after: ["feedback"],
      timeLimitMinutes: 30,
      deadline: "2027-02-01T00:00:00Z",
    },
    { id: huge, type: "custom", objective: prose("Future objective") },
  ],
  judging: {
    judges: ["other-judge"],
    weights: { theme: 25, creativity: 25, experience: 25, execution: 25 },
  },
};
const start = "a".repeat(40);
const release = "b".repeat(40);
const accepted = { status: "accepted", pullRequest: 1, commit: "c".repeat(40) };
const other = { ...accepted, pullRequest: 2, commit: "d".repeat(40) };
const failed = { status: "failed", reason: prose("Failure details") };
const target: EntryRelease = {
  source: "main",
  jamId: "001",
  entryId: "constructor",
  stageId: "03",
  jamStartCommit: start,
  releaseCommit: release,
};
const first = { ...target, stageId: "01", releaseCommit: start };
const last = { ...target, stageId: huge };
function state(stages: object) {
  return { schemaVersion: 1, stages };
}
const open = { outcomes: {} };
const done = { outcomes: { constructor: accepted, red: other } };
const setup = {
  "config.json": { ...config, languages: { default: "fr" } },
  "agents/bot.json": {
    schemaVersion: 1,
    id: "bot",
    name: "Changed",
    attribution: { mode: "metadata-only" },
  },
  [definition]: jam,
};
const initial = { ...setup, [progress]: state({ "01": open }) };
const second = {
  ...setup,
  [progress]: state({ "01": done, "03": open }),
  [feedback]: {
    schemaVersion: 1,
    contributors: ["other-judge"],
    observations: prose("Hard to read"),
    requests: prose("More contrast"),
  },
  [peer]: {
    schemaVersion: 1,
    contributors: ["operator"],
    observations: prose("Private peer notes"),
  },
  [twist]: { schemaVersion: 1, description: prose("Add a timer") },
};

it("resolves English defaults, overrides, exact language unions and order", () => {
  expect(languages).toEqual({
    default: "en",
    prompt: "en",
    chat: "en",
    git: { commit: "en", pullRequest: { title: "en", body: ["en"] } },
    publication: { primary: "en", translations: [] },
  });
  const settings = {
    default: "ja",
    chat: "it",
    prompt: "JA-jp",
    git: { commit: "es", pullRequest: { title: "EN", body: ["pt-BR", "JA"] } },
    publication: { translations: ["en", "fr"] },
  };
  const result = unwrap(resolveLanguages({ ...config, languages: settings }));
  expect(result.languages.publication.primary).toBe("ja");
  expect(result.required).toEqual({
    publication: ["ja", "en", "fr"],
    prompt: ["ja", "en", "fr", "JA-jp"],
    summary: ["ja", "en", "fr"],
    body: ["ja", "en", "fr", "pt-BR"],
  });
  expect(
    unwrap(
      resolveLanguages({
        ...config,
        languages: { git: { pullRequest: { title: "de" } } },
      }),
    ).required.summary,
  ).toEqual(["en", "de"]);
  expect(
    resolveLanguages({ ...config, languages: { default: "fr" } }),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "unsupported-prompt-language" }],
  });
  expect(
    resolveLanguages({
      ...config,
      languages: { publication: { translations: ["de", "DE"] } },
    }).ok,
  ).toBe(false);
});

it("formats decimal strings without rounding or renumbering and protects existing slots", () => {
  expect(unwrap(formatId("jam", "1"))).toBe("001");
  expect(unwrap(formatId("stage", "1"))).toBe("01");
  expect(unwrap(formatId("jam", huge))).toBe(huge);
  expect(unwrap(formatId("stage", huge))).toBe(huge);
  expect(formatId("jam", 1 as unknown as string).ok).toBe(false);
  for (const digits of ["0", "0001", "-1", "1e2", "../1", "1\n", ""])
    expect(formatId("jam", digits).ok).toBe(false);
  expect(
    unwrap(suggestEntryIds(["bot", "bot", "bot-1", "constructor"], ["bot-2"])),
  ).toEqual(["bot-3", "bot-4", "bot-1", "constructor"]);
  expect(unwrap(suggestEntryIds(["bot"], ["bot"]))).toEqual(["bot-1"]);
  expect(suggestEntryIds(["Bot"]).ok).toBe(false);
  expect(suggestEntryIds([], ["bot", "bot"]).ok).toBe(false);
});

it("uses the frozen profile and canonical slot, path and branch IDs", () => {
  const data = unwrap(resolveEntryMetadata(second, target));
  expect(data).toMatchObject({
    agentId: "bot",
    entryId: "constructor",
    operatorId: "operator",
    chatLanguage: "de",
    attribution: {
      mode: "co-author",
      agent: "Agent: bot",
      coAuthor: "Co-authored-by: Sample <test@example.invalid>",
    },
    branches: {
      entry: "entry/001/constructor",
      work: "work/001/constructor/03",
      prepare: "jam/001/prepare",
      feedback: "jam/001/feedback/03",
      twist: "jam/001/twist/03",
      publish: "publish/001",
    },
    paths: {
      project: root + "entries/constructor/project/",
      submission: root + "entries/constructor/submissions/03.json",
      context: ".silicon-jam/context.md",
      feedback: root + "feedback/03/constructor.json",
      twist: root + "twists/03.json",
    },
  });
  const red = { ...target, entryId: "red" };
  expect(unwrap(resolveEntryMetadata(second, red)).attribution).toEqual({
    mode: "native",
    agent: "Agent: peer",
  });
  const shared = {
    ...initial,
    [definition]: {
      ...jam,
      agents: [{ ...jam.agents[0], attribution: { mode: "metadata-only" } }],
      entries: jam.entries.map((entry) => ({ ...entry, agentId: "bot" })),
    },
  };
  expect(unwrap(resolveEntryMetadata(shared, first)).attribution).toEqual({
    mode: "metadata-only",
    agent: "Agent: bot",
  });
  expect(unwrap(generateEntryContext(shared, first)).text).toContain(
    "Metadata only",
  );
});

it("generates exactly one common prompt across entries and isolates context and provenance", () => {
  const red = { ...target, entryId: "red" };
  const before = structuredClone(second);
  const common = unwrap(generateCommonPrompt(second, target));
  expect(common.text).toBe(
    "Read `.silicon-jam/context.md` and carry out Stage 03 of Jam 001. Do not start if the target or working conditions do not match.",
  );
  expect(unwrap(generateCommonPrompt(second, red))).toEqual(common);
  const own = unwrap(generateEntryContext(second, target));
  const otherContext = unwrap(generateEntryContext(second, red));
  expect(own.provenance).toEqual({
    generationVersion: 1,
    kitVersion: "0.1.0",
    rulesVersion: 1,
    jamId: "001",
    stageId: "03",
    entryId: "constructor",
    releaseCommit: release,
    jamStartCommit: start,
    baseCommit: accepted.commit,
    feedbackStageId: "01",
    twistStageId: "01",
  });
  for (const text of [
    "Add a timer",
    "Hard to read",
    "More contrast",
    "Example Model",
    "medium",
    "30",
    "2027-02-01T00:00:00Z",
    "de / en",
    "test@example.invalid",
  ])
    expect(own.text).toContain(text);
  expect(own.text).not.toMatch(
    /Private peer|other-judge|Hidden|987654|PRIVATE|Future objective|initialIdea|\r/,
  );
  expect(otherContext.text).toContain("Private peer notes");
  expect(otherContext.text).not.toMatch(
    /constructor|More contrast|test@example|Example Model/,
  );
  const changed = {
    ...second,
    [peer]: { ...second[peer], observations: prose("Other feedback") },
    [definition]: {
      ...jam,
      entries: [
        jam.entries[0],
        { ...jam.entries[1], chatLanguage: "ko", model: "Changed" },
      ],
    },
  };
  expect(unwrap(generateEntryContext(changed, target))).toEqual(own);
  expect(unwrap(generateCommonPrompt(changed, target))).toEqual(common);
  expect(
    unwrap(
      generateEntryContext(
        Object.fromEntries(Object.entries(second).reverse()),
        target,
      ),
    ),
  ).toEqual(own);
  expect(second).toEqual(before);
});

it("uses first acceptance after failure and does not carry conditions over gaps", () => {
  const initialContext = unwrap(generateEntryContext(initial, first));
  expect(initialContext.text).toContain("working prototype");
  expect(initialContext.text).not.toMatch(
    /Time limit|Deadline|Add a timer|Hard to read/,
  );
  const { [feedback]: omitted, ...rest } = second;
  expect(omitted).toBeDefined();
  const later = {
    ...rest,
    [progress]: state({
      "01": { outcomes: { constructor: failed, red: other } },
      "03": open,
    }),
  };
  const firstWork = unwrap(generateEntryContext(later, target));
  expect(firstWork.provenance.baseCommit).toBe(start);
  expect(firstWork.text).toContain("initialIdea");
  expect(firstWork.text).not.toContain("Failure details");
  const unchanged = {
    status: "unchanged",
    commit: other.commit,
    reason: prose("No change"),
  };
  const third = {
    ...second,
    [progress]: state({
      [huge]: open,
      "03": { outcomes: { constructor: failed, red: unchanged } },
      "01": done,
    }),
  };
  const final = unwrap(generateEntryContext(third, last));
  expect(final.provenance.baseCommit).toBe(accepted.commit);
  expect(final.text).toContain("Future objective");
  expect(final.text).toContain("work/001/constructor/" + huge);
  expect(final.text).not.toMatch(
    /initialIdea|Hard to read|More contrast|Add a timer/,
  );
  expect(final.provenance).not.toHaveProperty("feedbackStageId");
  expect(final.provenance).not.toHaveProperty("twistStageId");
  expect(
    unwrap(generateEntryContext(third, { ...last, entryId: "red" })).provenance
      .baseCommit,
  ).toBe(other.commit);
});

for (const prompt of ["en", "ja"] as const) {
  const ja = prompt === "ja";
  const settings = {
    ...languages,
    prompt,
    git: { commit: "en", pullRequest: { title: "fr", body: ["de"] } },
  };
  const records = { ...second, [definition]: { ...jam, languages: settings } };
  const opening = { ...initial, [definition]: records[definition] };

  it(`selects an adaptation objective from explicit text and the current twist (${prompt})`, () => {
    const stage = { id: "01", type: "adaptation" };
    const noTwist = {
      ...initial,
      [definition]: { ...jam, languages: settings, stages: [stage] },
    };
    const plain = unwrap(generateEntryContext(noTwist, first)).text;
    const extra = ja ? "追加条件" : "additional conditions";
    expect(plain).not.toContain(extra);
    expect(plain).toContain(
      ja ? "お題に合わせて" : "Adapt the work to the challenge",
    );
    expect(unwrap(generateEntryContext(records, target)).text).toContain(
      ja
        ? "追加条件に合わせて作品を発展させてください。"
        : "Adapt the work to the additional conditions.",
    );

    const objective = prose("Adjust the pace.", "テンポを調整してください。");
    const explicit = {
      ...records,
      [definition]: {
        ...records[definition],
        stages: [jam.stages[0], { ...jam.stages[1], objective }, jam.stages[2]],
      },
    };
    const text = unwrap(generateEntryContext(explicit, target)).text;
    expect(text).toContain(objective.values[prompt]);
    expect(text).not.toContain(ja ? "追加条件に合わせて" : "Adapt the work");
    expect(text).toContain(ja ? "## 追加条件" : "Add a timer");
  });

  it(`freezes work at every stop and distinguishes unavailable and unchanged work (${prompt})`, () => {
    const before = unwrap(generateEntryContext(opening, first)).text;
    const after = unwrap(generateEntryContext(records, target)).text;
    expect(before).not.toMatch(/時間上限|提出期限|Time limit|Deadline|cutoff/);
    expect(after).toContain(ja ? "上限・期限" : "cutoff");
    const oneMinute = {
      ...opening,
      [definition]: {
        ...opening[definition],
        stages: [{ id: "01", type: "development", timeLimitMinutes: 1 }],
      },
    };
    const timed = unwrap(generateEntryContext(oneMinute, first)).text;
    expect(timed).toContain(
      ja ? "時間上限（分）: 1" : "Time limit (minutes): 1",
    );
    expect(timed).not.toMatch(/提出期限|Deadline/);
    expect(before).toContain(
      ja ? "受理歴がないため" : "Without prior acceptance",
    );
    expect(after).not.toContain(
      ja ? "受理歴がないため" : "Without prior acceptance",
    );
    const unchanged = ja
      ? "受理済み作品に変更がなければ"
      : "If the accepted work is unchanged";
    expect(before).not.toContain(unchanged);
    expect(after).toContain(unchanged);
    for (const text of [before, after]) {
      expect(text).toContain(
        ja ? "Submissionや空コミットを作らず" : "no Submission or empty commit",
      );
      expect(text).toContain(
        ja ? "自主終了・運営停止" : "when you finish or the operator stops you",
      );
      expect(text).toContain(
        ja
          ? "追加開発や新たな説明の作成は禁止"
          : "No further development or new explanations",
      );
      expect(text).toContain(ja ? "既存の変更だけ" : "only existing changes");
      expect(text).toContain(ja ? "例外の確定は運営側" : "confirms exceptions");
    }
  });

  it(`separates per-submission requirements from first acceptance and project updates (${prompt})`, () => {
    const before = unwrap(generateEntryContext(opening, first)).text;
    const after = unwrap(generateEntryContext(records, target)).text;
    for (const text of [before, after]) {
      expect(text).toMatch(
        /(?:毎回必須|Always required).*schemaVersion.*summary.*changes.*verification\.status.*verification\.details/,
      );
      expect(text).toContain(
        ja ? "project.name は通常の文字列" : "project.name is a plain string",
      );
      expect(text).toMatch(/verification.*limitations.*(?:今回|current stage)/);
      expect(text).toContain("summary: en, fr");
      expect(text).toContain("project.instructions: en, de");
    }
    expect(before).toMatch(
      /(?:初回受理|First acceptance).*initialIdea.*project\.name.*project\.description.*project\.instructions/,
    );
    expect(before).toContain("initialIdea: en\n");
    expect(after).not.toContain("initialIdea");
    expect(after).toContain(
      ja ? "project の省略項目だけ" : "Only omitted project fields",
    );
  });
}

it("preserves untrusted provenance verbatim outside both generated texts", () => {
  const kitVersion = "build\n\u001b[31mtest";
  const files = { ...initial, [definition]: { ...jam, kitVersion } };
  for (const generate of [generateCommonPrompt, generateEntryContext]) {
    const result = unwrap(generate(files, first));
    expect(result.provenance.kitVersion).toBe(kitVersion);
    expect(result.text).not.toContain(kitVersion);
  }
});

it("selects regional templates but only exact content tags, keeping unavailable reasons private", () => {
  const regional = (en: string) => ({
    sourceLanguage: "en",
    values: { en, "ja-JP": "地域別", ja: "代用禁止" },
  });
  const settings = {
    ...jam,
    languages: { ...languages, prompt: "JA-jp" },
    challenge: { title: regional("Title"), description: regional("Text") },
    stages: [jam.stages[0], { ...jam.stages[1], after: [] }],
  };
  const unavailable = {
    schemaVersion: 1,
    contributors: ["operator"],
    unavailableReason: prose("Not for context"),
  };
  const files = {
    ...second,
    [definition]: settings,
    [feedback]: unavailable,
    [peer]: unavailable,
    [twist]: { schemaVersion: 1, description: regional("Twist") },
  };
  expect(unwrap(generateCommonPrompt(files, target)).text).toBe(
    "`.silicon-jam/context.md` を読み、Jam 001 の Stage 03 を実行してください。対象や作業条件が一致しない場合は開始しないでください。",
  );
  const result = unwrap(generateEntryContext(files, target));
  expect(result.text).toContain("地域別");
  expect(result.text).toContain("Playtestは実施できませんでした");
  expect(result.text).not.toMatch(/代用禁止|Not for context/);
  expect(
    generateEntryContext({ ...files, [twist]: second[twist] }, target),
  ).toMatchObject({ ok: false, errors: [{ code: "missing-translation" }] });
  const french = { sourceLanguage: "en", values: { en: "Time", fr: "Temps" } };
  const unsupported = {
    ...initial,
    [definition]: {
      ...jam,
      languages: { ...languages, prompt: "fr" },
      challenge: { title: french, description: french },
      stages: [{ id: "01", type: "development" }],
    },
  };
  for (const generate of [generateEntryContext, generateCommonPrompt])
    expect(generate(unsupported, first)).toMatchObject({
      ok: false,
      errors: [{ code: "unsupported-prompt-language" }],
    });
});

it("rejects premature and incomplete conditions even when the requested stage matches", () => {
  for (const file of [feedback, peer, twist]) {
    const partial = Object.fromEntries(
      Object.entries(second).filter(([key]) => key !== file),
    );
    expect(generateEntryContext(partial, target)).toMatchObject({
      ok: false,
      errors: [{ code: "missing-record", document: file }],
    });
    expect(
      generateEntryContext({ ...initial, [file]: second[file] }, first),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "invalid-record-path", document: file }],
    });
  }
});

it("rejects drafts, premature, stale, closed, cancelled or inconsistent releases", () => {
  const invalid = [
    setup,
    { ...setup, [progress]: state({}) },
    initial,
    { ...initial, [twist]: second[twist] },
    { ...initial, [progress]: state({ "01": open, "03": open }) },
    { ...initial, [progress]: state({ "01": done }) },
    {
      ...second,
      [progress]: {
        ...second[progress],
        decision: { status: "cancelled", reason: prose("Closed") },
      },
    },
    { ...second, [definition]: { ...jam, rulesVersion: 2 } },
    { ...second, [root + "twists/03.json"]: second[twist] },
    { ...second, [root + "feedback/03/red.json"]: second[peer] },
  ];
  for (const records of invalid)
    expect(generateEntryContext(records, target).ok).toBe(false);
  expect(
    generateCommonPrompt(
      { ...initial, [progress]: state({ "01": done }) },
      first,
    ).ok,
  ).toBe(false);
  for (const changes of [
    { jamId: "002" },
    { stageId: "01" },
    { entryId: "missing" },
    { releaseCommit: "a" },
    { jamStartCommit: "Z".repeat(40) },
    { source: "preview" },
  ])
    expect(
      generateEntryContext(second, { ...target, ...changes } as EntryRelease)
        .ok,
    ).toBe(false);
  for (const status of ["failed", "withdrawn", "disqualified", "accepted"]) {
    const outcome = status === "accepted" ? accepted : { ...failed, status };
    const recorded = {
      ...initial,
      [progress]: state({ "01": { outcomes: { constructor: outcome } } }),
    };
    expect(generateEntryContext(recorded, first).ok).toBe(false);
    expect(
      generateEntryContext(recorded, { ...first, entryId: "red" }).ok,
    ).toBe(true);
  }
});

it("contains hostile Markdown and rejects unsafe controls and multiline trailers", () => {
  const hostile = "🧪 $& <b>\r\n````\r## injected\n@name ![alt](url) ~~~";
  const files = {
    ...initial,
    [definition]: {
      ...jam,
      challenge: { ...jam.challenge, description: prose(hostile) },
    },
  };
  const text = unwrap(generateEntryContext(files, first)).text;
  expect(text).toContain(
    "\n`````\n" + hostile.replace(/\r\n?/g, "\n") + "\n`````\n",
  );
  expect(text.endsWith("\n")).toBe(true);
  for (const ch of ["\u0000", "\u001b", "\u202e", "\u2028", "\u0085"]) {
    const unsafe = {
      ...initial,
      [definition]: {
        ...jam,
        challenge: { ...jam.challenge, title: prose("Hi" + ch) },
      },
    };
    expect(generateEntryContext(unsafe, first)).toMatchObject({
      ok: false,
      errors: [{ code: "unsafe-output" }],
    });
  }
  for (const ch of ["\n", "\r", "\u2028", "\u2029", "\u0085"]) {
    const profile = {
      ...jam.agents[0],
      attribution: {
        mode: "co-author",
        name: "Name" + ch + "Injected",
        email: "test@example.invalid",
      },
    };
    expect(
      resolveEntryMetadata(
        {
          ...initial,
          [definition]: { ...jam, agents: [profile, jam.agents[1]] },
        },
        first,
      ).ok,
    ).toBe(false);
  }
});
