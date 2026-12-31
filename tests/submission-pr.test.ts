import { expect, it } from "vitest";
import {
  generateSubmissionPullRequest,
  resolveLanguages,
  type SubmissionTarget,
} from "../src/core/generation.js";
import {
  validateRecords,
  type Jam,
  type Submission,
  type ValidationResult,
} from "../src/core/index.js";

function unwrap<T>(result: ValidationResult<T>) {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}

const text = (en: string, ja = en, fr = en) => ({
  sourceLanguage: "en",
  values: { en, "JA-jp": ja, fr },
});
const root = "jams/001/";
const jamFile = root + "jam.json";
const progress = `${root}progress.json` as const;
const entryId = "constructor";
const laterStage = "9007199254740993000";
const submission = (stageId: string) =>
  root + "entries/" + entryId + "/submissions/" + stageId + ".json";
const config = {
  schemaVersion: 1,
  name: "Time jam",
  people: [{ id: "sam" }],
  languages: {
    git: { pullRequest: { title: "JA-JP", body: ["ja-JP", "fr", "en"] } },
  },
};
const jam: Jam = {
  schemaVersion: 1,
  id: "001",
  rulesVersion: 1,
  kitVersion: "1.0.0",
  mode: "custom",
  languages: unwrap(resolveLanguages(config)).languages,
  agents: [{ id: "bot", name: "Bot", attribution: { mode: "native" } }],
  entries: [{ id: entryId, agentId: "bot", operatorId: "sam" }],
  stages: [
    { id: "01", type: "development" },
    { id: "03", type: "development" },
    { id: "05", type: "development" },
    { id: laterStage, type: "development" },
  ],
  challenge: {
    title: text("Time"),
    description: text("Make something about time."),
  },
  judging: {
    judges: ["sam"],
    weights: { theme: 25, creativity: 25, experience: 25, execution: 25 },
  },
};
const request: SubmissionTarget = {
  source: "main",
  jamId: "001",
  stageId: "01",
  entryId,
  releaseCommit: "a".repeat(40),
  jamStartCommit: "a".repeat(40),
  headCommit: "b".repeat(40),
};
const initial = {
  "config.json": { ...config, languages: { default: "en" } },
  [jamFile]: jam,
  [progress]: { schemaVersion: 1, stages: { "01": { outcomes: {} } } },
};
const first: Submission = {
  schemaVersion: 1,
  summary: text("Build the timer", "タイマーを作る"),
  initialIdea: { sourceLanguage: "en", values: { en: "Count time." } },
  project: {
    name: "Second Hand",
    description: text(
      "A visual timer.",
      "視覚で残り時間が分かるタイマー。",
      "Un minuteur visuel.",
    ),
    instructions: text(
      "Run npm start.",
      "npm start を実行します。",
      "Lancez npm start.",
    ),
  },
  changes: text("Added a timer.", "タイマーを追加。", "Ajout du minuteur."),
  verification: {
    status: "partial",
    details: text(
      "Checked the display.",
      "画面表示を確認。",
      "Affichage vérifié.",
    ),
  },
  limitations: text(
    "No alerts yet.",
    "通知は未実装です。",
    "Pas encore d’alertes.",
  ),
};
const accepted = "c".repeat(40);
const laterRequest = {
  ...request,
  stageId: laterStage,
  releaseCommit: "d".repeat(40),
  headCommit: "e".repeat(64),
};
const history = {
  ...initial,
  [progress]: {
    schemaVersion: 1,
    stages: {
      "01": {
        outcomes: {
          [entryId]: { status: "accepted", commit: accepted, pullRequest: 1 },
        },
      },
      "03": {
        outcomes: {
          [entryId]: { status: "failed", reason: text("No submission.") },
        },
      },
      "05": {
        outcomes: {
          [entryId]: {
            status: "unchanged",
            commit: accepted,
            reason: text("No changes."),
          },
        },
      },
      [laterStage]: { outcomes: {} },
    },
  },
  [submission("01")]: first,
};
const next: Submission = {
  schemaVersion: 1,
  summary: text("Add keyboard controls", "キーボード操作を追加"),
  changes: text(
    "Added a shortcut.",
    "ショートカットを追加。",
    "Raccourci ajouté.",
  ),
  verification: {
    status: "not-run",
    details: text(
      "Checks were not run.",
      "動作確認は未実施。",
      "Tests non exécutés.",
    ),
  },
};

it("renders a first submission with the frozen title language, ordered body languages and one identity", () => {
  const result = unwrap(generateSubmissionPullRequest(initial, request, first));
  expect(result.title).toBe("Jam 001 / constructor / S01: タイマーを作る");
  expect(result.body.match(/^#{1,3} .*$/gm)).toEqual([
    "# Jam 001 / constructor / S01",
    "## ja-JP",
    "### 概要",
    "### 今回の変更",
    "### 起動・操作方法",
    "### 検証結果",
    "### 既知の制限事項",
    "## fr",
    "### Overview",
    "### Changes",
    "### Running the entry",
    "### Verification",
    "### Known limitations",
    "## en",
    "### Overview",
    "### Changes",
    "### Running the entry",
    "### Verification",
    "### Known limitations",
  ]);
  for (const word of [
    "視覚で残り時間",
    "Un minuteur visuel.",
    "A visual timer.",
    "`一部のみ確認`",
    "`Partial`",
    "No alerts yet.",
  ])
    expect(result.body).toContain(word);
  expect(result.body.match(/Second Hand/g)).toHaveLength(1);
  expect(result.body).not.toContain("Count time.");
  expect(result.provenance).toEqual({
    generationVersion: 1,
    rulesVersion: 1,
    kitVersion: "1.0.0",
    jamId: "001",
    entryId,
    stageId: "01",
    baseCommit: request.jamStartCommit,
    jamStartCommit: request.jamStartCommit,
    releaseCommit: request.releaseCommit,
    headCommit: request.headCommit,
    submissionPath: submission("01"),
  });
});

it("inherits only accepted project fields across a failure and an unchanged stage", () => {
  const candidate = {
    ...next,
    project: {
      description: text(
        "A keyboard-friendly timer.",
        "キーボード対応のタイマー。",
      ),
    },
  };
  const before = structuredClone({ history, candidate });
  const result = unwrap(
    generateSubmissionPullRequest(history, laterRequest, candidate),
  );
  expect(result.title).toBe(
    `Jam 001 / constructor / S${laterStage}: キーボード操作を追加`,
  );
  for (const word of [
    "Second Hand",
    "A keyboard-friendly timer.",
    "Run npm start.",
    "Checks were not run.",
    "`未実施`",
    "`Not run`",
  ])
    expect(result.body).toContain(word);
  expect(result.body).not.toMatch(
    /A visual timer|Checked the display|No alerts yet|Known limitations|既知の制限事項|Count time|No submission|No changes/,
  );
  expect(result.provenance).toMatchObject({
    releaseCommit: laterRequest.releaseCommit,
    baseCommit: accepted,
    headCommit: laterRequest.headCommit,
    submissionPath: submission(laterStage),
  });
  const reordered = Object.fromEntries(Object.entries(history).reverse());
  expect(
    unwrap(
      generateSubmissionPullRequest(
        reordered,
        laterRequest,
        structuredClone(candidate),
      ),
    ),
  ).toEqual(result);
  expect({ history, candidate }).toEqual(before);
});

it("requires first acceptance fields after an earlier failure and refuses unrelated or missing history", () => {
  const failed = {
    ...initial,
    [progress]: {
      schemaVersion: 1,
      stages: {
        "01": {
          outcomes: {
            [entryId]: { status: "failed", reason: text("No submission.") },
          },
        },
        "03": { outcomes: {} },
      },
    },
  };
  const target = { ...request, stageId: "03" };
  expect(generateSubmissionPullRequest(failed, target, next)).toMatchObject({
    ok: false,
    errors: [
      {
        code: "inconsistent-record",
        path: "/initialIdea",
        document: submission("03"),
      },
    ],
  });
  expect(
    generateSubmissionPullRequest(failed, target, {
      ...first,
      project: { name: "Only name" },
    }),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "inconsistent-record", path: "/project" }],
  });
  expect(
    unwrap(generateSubmissionPullRequest(failed, target, first)).provenance
      .baseCommit,
  ).toBe(request.jamStartCommit);
  expect(
    generateSubmissionPullRequest(
      { ...initial, [progress]: history[progress] },
      laterRequest,
      next,
    ),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "missing-record", document: submission("01") }],
  });
  expect(
    generateSubmissionPullRequest(
      { ...history, [submission(laterStage)]: next },
      laterRequest,
      next,
    ).ok,
  ).toBe(false);
});

it("shares candidate translation requirements with formal validation and never falls back", () => {
  const english = {
    sourceLanguage: "en",
    values: { en: "English", ja: "日本語" },
  };
  const cases = [
    [{ ...first, summary: english }, "/summary/values"],
    [{ ...first, changes: english }, "/changes/values"],
    [
      { ...first, verification: { status: "failed", details: english } },
      "/verification/details/values",
    ],
    [{ ...first, limitations: english }, "/limitations/values"],
    [
      { ...first, project: { ...first.project, instructions: english } },
      "/project/instructions/values",
    ],
  ] as const;
  for (const [candidate, path] of cases) {
    const error = {
      ok: false,
      errors: [
        { code: "missing-translation", path, document: submission("01") },
      ],
    };
    expect(
      generateSubmissionPullRequest(initial, request, candidate),
    ).toMatchObject(error);
    expect(
      validateRecords({
        ...initial,
        [progress]: {
          schemaVersion: 1,
          stages: { "01": history[progress].stages["01"] },
        },
        [submission("01")]: candidate,
      }),
    ).toMatchObject(error);
  }
  expect(
    generateSubmissionPullRequest(initial, request, {
      ...first,
      schemaVersion: 2,
    }),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "unsupported-schema-version" }],
  });
});

it("rejects invalid source, unreleased or confirmed targets and malformed SHA pins", () => {
  for (const target of [
    { ...request, source: "preview" as "main" },
    { ...request, stageId: "03" },
    { ...request, entryId: "missing" },
    { ...request, releaseCommit: "main" },
    { ...request, jamStartCommit: "short" },
    { ...request, headCommit: "HEAD" },
    { ...request, headCommit: request.jamStartCommit },
  ])
    expect(generateSubmissionPullRequest(initial, target, first).ok).toBe(
      false,
    );
  expect(generateSubmissionPullRequest(history, request, first).ok).toBe(false);
  const closed = {
    ...initial,
    [progress]: {
      schemaVersion: 1,
      stages: {
        "01": {
          outcomes: {
            [entryId]: { status: "withdrawn", reason: text("Withdrawn.") },
          },
        },
      },
    },
  };
  expect(generateSubmissionPullRequest(closed, request, first).ok).toBe(false);
});

it("keeps markup, mentions, autolinks and commands literal and uses LF", () => {
  const hostile =
    "🧪\r\n````\r# False heading\n@someone [site](https://example.invalid)\n<details>\nCloses #9\n$(echo command)";
  const candidate = {
    ...first,
    summary: text(
      "English title",
      "`` @someone [site](https://example.invalid) #9",
    ),
    project: { ...first.project, name: hostile, instructions: text(hostile) },
  };
  const { title, body } = unwrap(
    generateSubmissionPullRequest(initial, request, candidate),
  );
  const span = "```";
  expect(title).toBe(
    "Jam 001 / constructor / S01: " +
      span +
      " " +
      candidate.summary.values["JA-jp"] +
      " " +
      span,
  );
  expect(body).toContain(
    "\n`````\n" + hostile.replace(/\r\n?/g, "\n") + "\n`````\n",
  );
  expect(body).not.toContain("\r");
  expect(body.endsWith("\n")).toBe(true);
  for (const line of [
    "www.example.invalid",
    "https://example.invalid",
    "12+custom-scheme://host",
    "git+ssh://host",
    "_http://host",
    "deadbeef",
  ])
    expect(
      unwrap(
        generateSubmissionPullRequest(initial, request, {
          ...first,
          summary: text("English", line),
        }),
      ).title,
    ).toContain("` " + line + " `");
  for (const line of ["123://host", "scheme:/host", "deadbeefox"])
    expect(
      unwrap(
        generateSubmissionPullRequest(initial, request, {
          ...first,
          summary: text("English", line),
        }),
      ).title,
    ).toBe("Jam 001 / constructor / S01: " + line);
});

it("rejects a structurally valid 256 KiB summary as too long", () => {
  const long = "a-".repeat(131072);
  expect(
    generateSubmissionPullRequest(initial, request, {
      ...first,
      summary: text("English", long),
    }),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "output-limit-exceeded", path: "/summary" }],
  });
});

it("counts the title prefix, UTF-16 units and code-span delimiters at the limit", () => {
  const prefix = "Jam 001 / constructor / S01: ";
  const room = 256 - prefix.length;
  const generate = (ja: string) =>
    generateSubmissionPullRequest(initial, request, {
      ...first,
      summary: text("English", ja),
    });
  const emoji = "🧪".repeat(Math.floor(room / 2)) + "語".repeat(room % 2);
  expect(unwrap(generate(emoji)).title).toBe(prefix + emoji);
  expect(generate(emoji + "語")).toMatchObject({
    ok: false,
    errors: [{ code: "output-limit-exceeded" }],
  });
  const decorated = "@x" + "a".repeat(room - 6);
  expect(unwrap(generate(decorated)).title).toBe(
    prefix + "` " + decorated + " `",
  );
  expect(generate(decorated + "a")).toMatchObject({
    ok: false,
    errors: [{ code: "output-limit-exceeded" }],
  });
});

it("counts repeated body sections, fences and the final LF at the limit", () => {
  const generate = (ja: string) =>
    generateSubmissionPullRequest(initial, request, {
      ...first,
      changes: text("English", ja, "Français"),
    });
  const base = unwrap(generate("a")).body;
  const room = 65536 - base.length + 1;
  const atLimit = "🧪".repeat(Math.floor(room / 2)) + "語".repeat(room % 2);
  expect(unwrap(generate(atLimit)).body.length).toBe(65536);
  expect(generate(atLimit + "語")).toMatchObject({
    ok: false,
    errors: [{ code: "output-limit-exceeded" }],
  });
  const needsLongerFence = "````" + "a".repeat(room - 4);
  expect(generate(needsLongerFence)).toMatchObject({
    ok: false,
    errors: [{ code: "output-limit-exceeded" }],
  });
});

it("rejects invisible-only summaries and preserves visible Unicode sequences", () => {
  const generate = (ja: string) =>
    generateSubmissionPullRequest(initial, request, {
      ...first,
      summary: text("English", ja),
    });
  for (const hidden of ["\u200b\u2060", " \u034f\ufe0f　", "\u2800"])
    expect(generate(hidden)).toMatchObject({
      ok: false,
      errors: [{ code: "unsafe-output", path: "/summary" }],
    });
  expect(generate("  　").ok).toBe(false);
  const visible = "　👩‍💻 🇯🇵 Cafe\u0301 日本語 العربية　";
  expect(unwrap(generate(visible)).title).toBe(
    "Jam 001 / constructor / S01: " + visible.trim(),
  );
});

it.each([
  ["passed", "成功", "Passed"],
  ["partial", "一部のみ確認", "Partial"],
  ["failed", "失敗", "Failed"],
  ["not-run", "未実施", "Not run"],
] as const)(
  "localizes verification status %s for Japanese and English headings",
  (status, ja, en) => {
    const candidate = {
      ...first,
      verification: { ...first.verification, status },
    };
    const { body } = unwrap(
      generateSubmissionPullRequest(initial, request, candidate),
    );
    expect(body).toContain("### 検証結果\n\n`" + ja + "`\n\n");
    expect(body.split("### Verification\n\n`" + en + "`\n\n")).toHaveLength(3);
  },
);

it("rejects title line breaks and dangerous controls without rewriting the source", () => {
  for (const ch of [
    "\n",
    "\r",
    "\t",
    "\u0000",
    "\u001b",
    "\u007f",
    "\u0085",
    "\u2028",
    "\u2029",
    "\u202e",
  ]) {
    expect(
      generateSubmissionPullRequest(initial, request, {
        ...first,
        summary: text("English", "Unsafe" + ch),
      }),
    ).toMatchObject({
      ok: false,
      errors: [
        { code: "unsafe-output", path: "/summary", document: submission("01") },
      ],
    });
  }
  expect(
    generateSubmissionPullRequest(initial, request, {
      ...first,
      changes: text("x\u0000"),
    }),
  ).toMatchObject({
    ok: false,
    errors: [{ code: "unsafe-output" }],
  });
});
