import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve, sep } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import { verifySite } from "./verify-site.mjs";

const kit = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(join(kit, "package.json"), "utf8"));
const consumer = await mkdtemp(join(tmpdir(), "kit consumer-"));
const base = "/jam-demo/";
const rows = [
  ["jams", "001", "Maze & map"],
  ["agents", "blue", "青🍣 </title><script>throw Error()</script>"],
];

// Do not inherit the Kit checkout's binary search paths or package settings.
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH.split(delimiter)
    .filter((dir) => !dir.startsWith(kit + sep))
    .join(delimiter),
};
function run(file, args, cwd = consumer) {
  return execFileSync(file, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 120_000,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

function pack() {
  const expected = [
    "LICENSE",
    "README.md",
    "README.ja.md",
    "package.json",
    ...manifest.files,
  ].sort();
  assert.equal(manifest.private, true);
  for (const path of manifest.files) {
    assert.match(
      path,
      /^(?:dist\/(?:cli|core|web(?:\/app)?)\/[\w-]+(?:\.[\w-]+)*\.(?:js|css)|dist\/core\/[\w-]+(?:\.generated)?\.d\.ts|schemas\/[a-z]+\.schema\.json)$/,
    );
  }
  const args = [
    "pack",
    "--json",
    "--ignore-scripts",
    "--pack-destination",
    consumer,
  ];
  const [dry] = JSON.parse(run("npm", [...args, "--dry-run"], kit));
  assert.deepEqual(dry.files.map((file) => file.path).sort(), expected);
  const [packed] = JSON.parse(run("npm", args, kit));
  const files = run("tar", ["-tzf", packed.filename]).split("\n").sort();
  assert.deepEqual(
    files,
    expected.map((path) => "package/" + path),
  );
  process.stdout.write(
    `${packed.filename} (${packed.size} bytes)\n${files.join("\n")}\n`,
  );
  return packed.filename;
}

async function verifyContracts() {
  // Only the packed Kit is installed in the consumer. The verifier supplies
  // the compiler and bundler, with no checkout aliases or consumer config.
  const entry = join(consumer, "contracts.ts");
  await writeFile(
    entry,
    `
    import { parseDocument, validateDocument, validateRecords, type Config } from "${manifest.name}/validation";
    import {
      deriveCompetition, assessAdvance, calculateStandings, type EntryEvidence, type StandingsResult
    } from "${manifest.name}/competition";
    import {
      generateCommonPrompt, generateEntryContext, resolveLanguages, resolveEntryMetadata,
      formatId, suggestEntryIds, generateSubmissionPullRequest, type EntryRelease, type EntryMetadata,
      type SubmissionTarget
    } from "${manifest.name}/generation";
    const data: Config = {schemaVersion: 1, name: "競技", people: []};
    const result = validateDocument("config", data);
    if (!result.ok) throw new Error("Valid config rejected");
    const version: 1 = result.value.schemaVersion;
    // @ts-expect-error The version is a literal in the generated declaration.
    const wrong: Config = {...data, schemaVersion: 2};
    const prose = {sourceLanguage: "en", values: {en: "Test"}};
    const records = {
      "config.json": {...data, people: [{id: "constructor"}]},
      "jams/001/jam.json": {
        schemaVersion: 1, id: "001", kitVersion: "0.1.0", rulesVersion: 1,
        mode: "one-shot", challenge: {title: prose, description: prose},
        languages: {default: "en", prompt: "en", chat: "en",
          git: {commit: "en", pullRequest: {title: "en", body: ["en"]}},
          publication: {primary: "en", translations: []}},
        agents: [{id: "bot", name: "Bot", attribution: {mode: "native"}}],
        stages: [{id: "01", type: "development"}],
        entries: [{id: "constructor", operatorId: "constructor", agentId: "bot"}],
        judging: {judges: ["constructor"], weights: {theme: 25, creativity: 25, experience: 25, execution: 25}},
      },
      "jams/001/progress.json": {schemaVersion: 1, stages: {"01": {outcomes: {}}}},
    };
    const snapshot = validateRecords(records, {previous: records, previousScope: "complete"});
    if (!snapshot.ok || snapshot.value.scope !== "complete") throw new Error("Incomplete snapshot");
    const evidence: EntryEvidence[] = [
      { jamId: "001", stageId: "01", entryId: "constructor", kind: "none" }
    ];
    const current = deriveCompetition(records, { source: "main", evidence });
    if (!current.ok || current.value.source !== "main") throw new Error("Missing main state");
    const {state} = current.value;
    const plan = assessAdvance(records, { source: "main", evidence,
      exceptions: { constructor: {status: "failed" as const, reason: prose} } });
    if (!plan.ok || plan.value.status !== "prepared") throw new Error("Missing assessment");
    const commit = "a".repeat(40);
    const target: EntryRelease = {
      source: "main", jamId: "001", stageId: "01", entryId: "constructor",
      releaseCommit: commit, jamStartCommit: commit,
    };
    const language = resolveLanguages(data);
    const entry = resolveEntryMetadata(records, target);
    if (!entry.ok || !language.ok) throw new Error("Expected generation settings");
    const metadata: EntryMetadata = entry.value;
    const generationInputs = ["en", "ja"].map(prompt => {
      const title = {sourceLanguage: "en", values: {en: "Time", ja: "時間"}};
      const description = {sourceLanguage: "en", values: {en: "Explore time.", ja: "時間を表現してください。"}};
      const files = {...records, "jams/001/jam.json": {
        ...records["jams/001/jam.json"], languages: {...language.value.languages, prompt},
        challenge: {title, description},
      }};
      const common = generateCommonPrompt(files, target);
      const context = generateEntryContext(files, target);
      if (!common.ok || !context.ok) throw new Error("Expected generated stage input");
      const version: 1 = context.value.provenance.generationVersion;
      return {version, common: common.value, context: context.value};
    });
    const submissionTarget: SubmissionTarget = {...target, headCommit: "b".repeat(40)};
    const copy = {sourceLanguage: "en", values: {en: "Build the timer", ja: "タイマーを作る"}};
    const pr = generateSubmissionPullRequest({
      ...records,
      "jams/001/jam.json": {
        ...records["jams/001/jam.json"],
        languages: {...language.value.languages, git: {commit: "en", pullRequest: {title: "en", body: ["ja","en"]}}},
      },
    }, submissionTarget, {
      schemaVersion: 1, summary: copy, initialIdea: copy, changes: copy,
      project: {name: "Time", description: copy, instructions: copy},
      verification: {status: "not-run", details: copy},
    });
    if (!pr.ok) throw new Error("Expected generated submission PR");
    export const generation = {
      metadata, language, generationInputs, id: formatId("jam", "1"), slots: suggestEntryIds(["bot"]), pr: pr.value
    };
    const outcome = { status: "accepted", pullRequest: 1, commit };
    const progress = { schemaVersion: 1, stages: { "01": { outcomes: { constructor: outcome } } } };
    const final = { ...records, "jams/001/progress.json": progress };
    const missing = calculateStandings(final, { source: "private-review" });
    if (!missing.ok || missing.value.status !== "incomplete") throw new Error("Expected missing judge");
    const rated = { commit, scores: { theme: 0, creativity: 3, experience: 4, execution: 5 }, overall: prose };
    const reviewed = {
      ...final,
      "jams/001/judgments/constructor.json": { schemaVersion: 1, entries: { constructor: rated } },
    };
    const review = calculateStandings(reviewed, { source: "private-review" });
    const published = calculateStandings({
      ...reviewed,
      "jams/001/progress.json": { ...progress, decision: { status: "published" } },
      "jams/001/entries/constructor/submissions/01.json": {
        schemaVersion: 1, summary: prose, changes: prose, initialIdea: prose,
        verification: { status: "not-run", details: prose },
        project: { name: "Test", description: prose, instructions: prose },
      },
    }, { source: "publication" });
    if (!review.ok || !published.ok) throw new Error("Standings rejected");
    const standings: StandingsResult[] = [review.value, published.value];
    export const competition = [
      state.status, state.stages[0].status, state.entryAt("01", "constructor")?.status,
      plan.value.target, plan.value.confirmedCount, missing.value.missingJudges, standings
    ];
    export const results = [
      version,
      parseDocument("config", JSON.stringify(data)),
      validateDocument("config", wrong),
      validateDocument("config", {...data, people: null}),
      parseDocument("config", '{"name":"a","name":"b"}'),
      validateRecords({...records, "config.json": data}),
    ];
  `,
  );
  run(process.execPath, [
    fileURLToPath(import.meta.resolve("typescript/bin/tsc")),
    "--ignoreConfig",
    "--noEmit",
    "--strict",
    "--module",
    "NodeNext",
    "--lib",
    "ES2024",
    entry,
  ]);
  const schemas = manifest.files.filter((path) => path.startsWith("schemas/"));
  assert.equal(schemas.length, 9);
  const nodeResults = JSON.parse(
    run(process.execPath, [
      "--input-type=module",
      "-e",
      `
    import { competition, results, generation } from "./contracts.ts";
    for (const path of ${JSON.stringify(schemas)}) {
      const {default: schema} = await import("${manifest.name}/" + path, {with: {type:"json"}});
      if (!schema.$id.endsWith("/" + path.split("/").pop())) throw new Error(path);
    }
    console.log(JSON.stringify({results, competition, generation}));
  `,
    ]),
  );
  const [english, japanese] = nodeResults.generation.generationInputs;
  assert.match(english.context.text, /Explore time\./);
  assert.match(japanese.context.text, /時間を表現してください。/);
  assert.equal(
    nodeResults.generation.pr.title,
    "Jam 001 / constructor / S01: Build the timer",
  );
  assert.match(nodeResults.generation.pr.body, /### 概要[\s\S]+### Overview/);
  assert.equal(
    nodeResults.generation.metadata.branches.work,
    "work/001/constructor/01",
  );
  assert.deepEqual(nodeResults.competition, [
    "in-progress",
    "open",
    "ready",
    "judging",
    0,
    ["constructor"],
    ["private-review", "publication"].map((source) => ({
      source,
      status: "calculated",
      ranked: [
        {
          entryId: "constructor",
          commit: "a".repeat(40),
          rank: 1,
          score: { numerator: 300, denominator: 100 },
        },
      ],
      unranked: [],
    })),
  ]);
  assert.equal(nodeResults.results[0], 1);
  assert.equal(nodeResults.results[1].ok, true);
  assert.deepEqual(
    nodeResults.results.slice(2).map((result) => result.errors[0].code),
    [
      "unsupported-schema-version",
      "schema-violation",
      "duplicate-key",
      "unknown-reference",
    ],
  );
  await build({
    root: consumer,
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: {
      lib: {
        entry,
        name: "Contracts",
        formats: ["iife"],
        fileName: () => "contracts.js",
      },
      outDir: "bundle",
    },
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) => route.abort());
    await page.addScriptTag({ path: join(consumer, "bundle/contracts.js") });
    assert.deepEqual(
      await page.evaluate("Contracts.results"),
      nodeResults.results,
    );
    assert.deepEqual(
      await page.evaluate("Contracts.competition"),
      nodeResults.competition,
    );
    assert.deepEqual(
      await page.evaluate("Contracts.generation"),
      nodeResults.generation,
    );
  } finally {
    await browser.close();
  }
  process.stdout.write(
    "Verified schemas, declarations and Node/Chromium validation, competition state, standings and generation.\n",
  );
}

async function plantTraps() {
  const entry = join(consumer, "jams/001/entries/blue");
  const marker = join(consumer, "unexpected-execution");
  const trap = `import {writeFileSync} from "node:fs";
    writeFileSync(${JSON.stringify(marker)}, "unexpected");
    throw new Error("Unexpected execution");`;
  await mkdir(join(entry, "dependency"), { recursive: true });
  for (const directory of [consumer, entry]) {
    for (const config of [
      "vite.config.mjs",
      "react-router.config.js",
      "postcss.config.mjs",
    ]) {
      await writeFile(join(directory, config), trap);
    }
  }
  for (const directory of [entry, join(entry, "dependency")]) {
    await writeFile(join(directory, "index.js"), trap);
    await writeFile(
      join(directory, "package.json"),
      JSON.stringify({
        name: directory === entry ? "entry-probe" : "dependency-probe",
        version: "1.0.0",
        type: "module",
        main: "index.js",
        scripts: { postinstall: "node index.js", build: "node index.js" },
        dependencies:
          directory === entry
            ? { "dependency-probe": "file:./dependency" }
            : {},
      }),
    );
  }
  return () => {
    for (const path of [
      marker,
      join(entry, "node_modules"),
      join(entry, "pnpm-lock.yaml"),
      join(entry, "package-lock.json"),
    ]) {
      assert.equal(existsSync(path), false, path);
    }
  };
}

function jam(args, code = 0, bin) {
  const result = spawnSync(
    bin ? process.execPath : "pnpm",
    bin ? [bin, ...args] : ["--silent", "jam", ...args],
    {
      cwd: consumer,
      env: bin ? { PATH: "" } : env,
      encoding: "utf8",
      timeout: 120_000,
    },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, code, result.stdout + result.stderr);
  return result;
}

async function verifyCli(installed) {
  const bin = join(installed, manifest.bin["silicon-jam"]);
  // Without PATH, the installed CLI cannot rely on Git, gh, or pnpm.
  for (const args of [[], ["--help"]]) {
    const help = jam(args, 0, bin);
    assert.match(
      help.stdout,
      /validate\s+\[options\]\s+Validate local competition data/,
    );
    assert.match(
      help.stdout,
      /setup\s+\[options\]\s+Check the trusted operator environment/,
    );
    assert.doesNotMatch(help.stdout, /probe/);
    assert.equal(help.stderr, "");
  }
  assert.match(jam(["validate", "--help"], 0, bin).stdout, /competition root/);
  assert.match(jam(["setup", "--help"], 0, bin).stdout, /--check/);
  assert.match(
    jam(["setup", "--repository=example/competition", "--help"], 0, bin).stdout,
    /--check/,
  );
  for (const [first, second] of [
    ["example/competition", "example/competition"],
    ["example/competition", "example/different"],
    ["malformed", "example/competition"],
  ]) {
    for (const flag of ["--help", "--version"]) {
      const result = jam(
        ["setup", "--repository", first, "--repository=" + second, flag],
        2,
        bin,
      );
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /Specify --repository at most once\./);
    }
  }
  assert.match(
    jam(
      [
        "setup",
        "--check",
        "--repository=example/competition",
        "--repository",
        "example/competition",
      ],
      2,
      bin,
    ).stderr,
    /Specify --repository at most once\./,
  );
  for (const args of [
    ["--version"],
    ["validate", "--version"],
    ["--version", "validate"],
  ]) {
    const version = jam(args, 0, bin);
    assert.equal(version.stdout.trim(), manifest.version);
    assert.equal(version.stderr, "");
  }
  for (const args of [
    ["--unknown"],
    ["validate", "--unknown"],
    ["probe", "/demo/", "extra"],
    ["absent", "--version"],
    ["--version", "absent"],
    ["validate", "--no-such", "--version"],
    ["validate", "--version", "--no-such"],
    ["validate", "extra", "--version"],
    ["probe", "/demo/", "extra", "--version"],
    ["validate", "--no-such", "--help"],
    ["validate", "extra", "--help"],
    ["setup"],
    ["setup", "--check", "extra", "--help"],
    ["setup", "--repository", "not-a-repository", "--version"],
  ]) {
    const result = jam(args, 2, bin);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /ERROR \[usage\]/);
  }
  for (const [args, diagnostic] of [
    [["absent"], /ERROR \[usage\]\nUnknown command\./],
    [
      ["validate", "extra"],
      /ERROR \[usage\]\nUnexpected positional argument\./,
    ],
  ]) {
    const result = jam(args, 2, bin);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, diagnostic);
  }

  for (const flag of ["--version", "--help"]) {
    const invalid = jam(["probe", "/bad", flag], 2, bin);
    assert.equal(invalid.stdout, "");
    assert.equal(
      invalid.stderr,
      "ERROR [invalid-probe-base]\nExpected a base such as /demo/.\n",
    );
    for (const args of [
      ["probe", flag],
      ["probe", "/demo/", flag],
    ]) {
      const valid = jam(args, 0, bin);
      assert.equal(valid.stderr, "");
      if (flag === "--help")
        assert.match(valid.stdout, /Usage: silicon-jam probe/);
      else assert.equal(valid.stdout.trim(), manifest.version);
    }
  }

  const missingProbe = jam(["probe", base], 3, bin);
  assert.equal(missingProbe.stdout, "");
  assert.match(missingProbe.stderr, /ERROR \[read-failed\] probe\.json\n/);
  assert.doesNotMatch(missingProbe.stderr, /ENOENT|\[internal\]/);

  const config = join(consumer, "config.json");
  assert.match(
    jam(["setup", "--check"], 1, bin).stderr,
    /ERROR \[missing-record\] config\.json/,
  );
  assert.match(
    jam(["validate"], 1, bin).stderr,
    /ERROR \[missing-record\] config\.json/,
  );

  const data = '{"schemaVersion":1,"name":"青","people":[]}\n';
  await writeFile(config, data);
  const result = jam(["validate"]);
  assert.match(result.stdout, /1 JSON document\(s\) across 0 Jam\(s\)/);
  assert.match(result.stdout, /partial Jam validation/);
  assert.match(result.stdout, /submission provenance.*not verified/);
  assert.equal(result.stderr, "");
  assert.equal(await readFile(config, "utf8"), data);
  await writeFile(
    config,
    '{"schemaVersion":1,"name":"first","name":"second","people":[]}',
  );
  assert.match(
    jam(["validate"], 1).stderr,
    /ERROR \[duplicate-key\] config\.json/,
  );
  await rm(config);
  process.stdout.write(
    "Verified installed CLI help, version, argument errors, setup diagnostics and local validation.\n",
  );
}

async function verifyValidationWithEntry() {
  const config = join(consumer, "config.json");
  const jamPath = join(consumer, "jams/001/jam.json");
  const language = { sourceLanguage: "en", values: { en: "Test" } };
  await writeFile(
    config,
    JSON.stringify({
      schemaVersion: 1,
      name: "Test",
      people: [{ id: "operator" }],
    }),
  );
  await writeFile(
    jamPath,
    JSON.stringify({
      schemaVersion: 1,
      id: "001",
      kitVersion: manifest.version,
      rulesVersion: 1,
      mode: "one-shot",
      challenge: { title: language, description: language },
      languages: {
        default: "en",
        prompt: "en",
        chat: "en",
        git: { commit: "en", pullRequest: { title: "en", body: ["en"] } },
        publication: { primary: "en", translations: [] },
      },
      agents: [{ id: "bot", name: "Bot", attribution: { mode: "native" } }],
      stages: [{ id: "01", type: "development" }],
      entries: [{ id: "blue", operatorId: "operator", agentId: "bot" }],
      judging: {
        judges: ["operator"],
        weights: { theme: 25, creativity: 25, experience: 25, execution: 25 },
      },
    }),
  );
  const result = jam(["validate"]);
  assert.match(result.stdout, /2 JSON document\(s\) across 1 Jam\(s\)/);
  assert.equal(result.stderr, "");
  await rm(config);
  await rm(jamPath);
}

function expectProbeFailure(pattern) {
  const result = jam(["probe", base], 1);
  assert.match(result.stderr, pattern);
}

try {
  const tarball = pack();
  run("git", ["init", "--quiet"]);
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      packageManager: manifest.packageManager,
      scripts: { jam: "silicon-jam" },
      devDependencies: { [manifest.name]: "file:" + tarball },
    }),
  );
  run("pnpm", ["install", "--ignore-scripts"]);
  run("pnpm", ["install", "--ignore-scripts", "--frozen-lockfile"]);
  const installed = await realpath(
    join(consumer, "node_modules", manifest.name),
  );
  assert.ok(installed.startsWith(consumer + sep));
  for (const name of Object.keys(manifest.dependencies)) {
    assert.equal(existsSync(join(consumer, "node_modules", name)), false);
  }

  await verifyCli(installed);
  await verifyContracts();
  const input = join(consumer, "probe.json");
  const output = join(consumer, "probe-site");
  for (const character of ["\ud800", "\udfff", "\0", "\r", "\r\n"]) {
    await writeFile(
      input,
      JSON.stringify([["jams", "001", "a" + character + "b"]]),
    );
    expectProbeFailure(/Invalid probe row/);
    assert.equal(existsSync(output), false);
  }
  // Replacement decoding would leave a valid JSON string and pass validation.
  await writeFile(input, Buffer.from('[["jams","001","a\xffb"]]', "latin1"));
  expectProbeFailure(/ERROR \[invalid-utf8\]/);
  assert.equal(existsSync(output), false);

  await writeFile(input, JSON.stringify(rows));
  run("pnpm", ["jam", "probe", "/first/"]);
  const first = await readFile(join(output, "jams/001/index.html"), "utf8");
  assert.match(first, /href="\/first\/assets\//);
  await rename(output, join(consumer, "first-site"));

  const assertUntouched = await plantTraps();
  await verifyValidationWithEntry();
  assertUntouched();
  run("pnpm", ["jam", "probe", base]);
  assertUntouched();
  await rename(output, join(consumer, "standalone-site"));

  // Let Vite discover the consumer workspace above the temporary build root.
  await writeFile(join(consumer, "pnpm-workspace.yaml"), "packages: []\n");
  env.TMPDIR = join(consumer, "tmp");
  await mkdir(env.TMPDIR);
  process.stdout.write(run("pnpm", ["jam", "probe", base]) + "\n");
  assertUntouched();
  await verifySite(output, base, rows);

  expectProbeFailure(/ERROR \[output-exists\]/);
  await rename(input, join(consumer, "original.json"));
  await symlink("original.json", input);
  expectProbeFailure(/regular probe.json/);
  assertUntouched();
  process.stdout.write(
    "Verified tarball, independent builds, static pages, hydration and negative cases.\n",
  );
} finally {
  await rm(consumer, { recursive: true, force: true });
}
