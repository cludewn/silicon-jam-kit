import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { inspect } from "./acceptance.mjs";
import { entry, run, work } from "./probe.mjs";

// Selected Lab identifiers. All HTTP responses, including the new job, are synthetic.
const repo = "cludewn/silicon-jam-lab";
const base = "06d0cb6affe1da2f5f47525cd70350ae9951bb27";
const head = "bb050a6a52c1ac33b74601e62c889dd3084eefe1";
const merge = "b1a1ec36a8e324e0e536c40a76a7db1284433b25";
const tree = "0f25b5de7b2b0fd0f20508a741fab28ba96e4645";
const main = "a".repeat(40);
const pin = {
  repo,
  pr: 1,
  base,
  head,
  main,
  workflow: 464931603,
  run: 101,
  attempt: 1,
};
const side = (ref, sha) => ({ repo: { full_name: repo }, ref, sha });
const open = {
  number: 1,
  base: side(entry, base),
  head: side(work, head),
  state: "open",
  merged: false,
  merged_at: null,
  draft: false,
  mergeable: true,
};
const list = "/pulls?state=all&base=entry%2F001%2Fblue&per_page=100";
const ref = "/git/ref/heads/";
const commit = "/git/commits/";
const actions = "/actions/runs/101";
const jobs = actions + "/attempts/1/jobs";
const binding = `validate 1 ${base} ${head} ${main}`;

function fixture(t, phase = "before", onJobs) {
  const root = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "safety-"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(root);
    rmSync(dir, { recursive: true, force: true });
  });
  writeFileSync("base.txt", base);
  Object.assign(process.env, {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF: "refs/heads/main",
    GH_TOKEN: "dummy",
    GITHUB_SHA: main,
    WORKFLOW_SHA: main,
    PAGES_MAIN: main,
    GITHUB_OUTPUT: "out",
  });
  const data = Buffer.from('[["jams","001","Demo"]]');
  const file = {
    path: "jams/001/entries/blue/probe.json",
    type: "blob",
    mode: "100644",
    size: data.length,
    sha: "d".repeat(40),
  };
  const success = {
    head_sha: head,
    status: "completed",
    conclusion: "success",
    run_attempt: 1,
  };
  const routes = {
    ["/contents/base.txt?ref=" + main]: {
      encoding: "base64",
      content: Buffer.from(base).toString("base64"),
    },
    [ref + "main"]: { object: { sha: main } },
    [ref + entry]: { object: { sha: base } },
    [ref + work]: { object: { sha: head } },
    "/pulls/1": globalThis.structuredClone(open),
    "/pulls/3": { ...open, number: 3, head: side("work/001/blue/02", head) },
    [commit + base]: { sha: base, tree: { sha: base } },
    [commit + head]: {
      sha: head,
      parents: [{ sha: base }],
      tree: { sha: tree },
    },
    [commit + merge]: {
      sha: merge,
      parents: [{ sha: base }, { sha: head }],
      tree: { sha: tree },
    },
    ["/git/trees/" + base + "?recursive=1"]: { truncated: false, tree: [] },
    ["/git/trees/" + tree + "?recursive=1"]: { truncated: false, tree: [file] },
    ["/git/blobs/" + file.sha]: {
      sha: file.sha,
      encoding: "base64",
      content: data.toString("base64"),
    },
    [actions]: {
      ...success,
      id: pin.run,
      workflow_id: pin.workflow,
      path: ".github/workflows/submission.yml",
      event: "pull_request_target",
      head_branch: work,
      repository: open.base.repo,
      head_repository: open.head.repo,
    },
    [jobs]: {
      total_count: 3,
      jobs: ["pending", binding, "finish"].map((name) => ({
        ...success,
        run_id: pin.run,
        name,
        steps:
          name === binding
            ? [
                {
                  name: "Validate fixture",
                  status: "completed",
                  conclusion: "success",
                },
              ]
            : [],
      })),
    },
    [list]: [open],
  };
  t.mock.method(globalThis, "fetch", async (url, { method, headers }) => {
    assert.equal(method, "GET");
    const prefix = "https://api.github.com/repos/" + repo;
    assert.ok(url.startsWith(prefix));
    const path = url.slice(prefix.length);
    assert.ok(Object.hasOwn(routes, path), "Unexpected read " + path);
    const version = headers["X-GitHub-Api-Version"];
    const mergedPull = phase === "after" && path === "/pulls/1";
    assert.equal(version, mergedPull ? "2022-11-28" : "2026-03-10", path);
    if (path === jobs) onJobs?.(routes);
    return globalThis.Response.json(routes[path], {
      status: routes[path] ? 200 : 503,
    });
  });
  return routes;
}

test("a shared head and PR #1 success cannot authorize PR #3", async (t) => {
  const r = fixture(t);
  assert.equal(await inspect(pin, 1, "before"), "ready for review");
  await assert.rejects(inspect(pin, 3, "before"), /Wrong PR/);
  const other = { ...pin, pr: 3 };
  await assert.rejects(inspect(other, 3, "before"), /Wrong submission/);
  // Even a hypothetical reuse of the exact branch pair needs its own successful job.
  r["/pulls/3"].head = open.head;
  await assert.rejects(inspect(other, 3, "before"), /binding/);
});

test("stale inputs, unknown evidence and lookalike runs stop review", async (t) => {
  const r = fixture(t);
  const check = () => inspect(pin, 1, "before");
  const pr = r["/pulls/1"];
  const job = r[jobs].jobs[1];
  for (const [object, key, value, error] of [
    [
      r["/contents/base.txt?ref=" + main],
      "content",
      Buffer.from(head).toString("base64"),
      /Wrong stage base/,
    ],
    [pr.base, "sha", main, /stale SHA/],
    [pr.head, "sha", main, /stale SHA/],
    [pr.head.repo, "full_name", "fork/lab", /Wrong submission/],
    [pr, "mergeable", null, /Not ready/],
    [pr, "mergeable", false, /Not ready/],
    [r[ref + entry].object, "sha", merge, /Entry moved/],
    [r[ref + work].object, "sha", main, /Work moved/],
    [r[ref + "main"].object, "sha", head, /Policy moved/],
    [r[actions], "workflow_id", 2, /validation run/],
    [r[actions], "path", ".github/workflows/other.yml", /validation run/],
    [r[actions], "event", "push", /validation run/],
    [r[actions], "run_attempt", 2, /validation run/],
    [r[actions], "conclusion", "cancelled", /validation run/],
    [job, "name", "validate", /binding/],
    [job, "name", binding.replace(main, head), /binding/],
    [job, "name", binding.replace(base, main), /binding/],
    [job, "name", binding.replace(head, base), /binding/],
    [job, "conclusion", "skipped", /validation job/],
    [job, "conclusion", "failure", /validation job/],
    [job, "run_attempt", 2, /validation job/],
    [job.steps[0], "conclusion", "skipped", /validation step/],
    [r, jobs, null, /503/],
  ]) {
    const old = object[key];
    object[key] = value;
    await assert.rejects(check(), error);
    object[key] = old;
  }
  writeFileSync("base.txt", main);
  await assert.rejects(check(), /Entry moved/);
});

function markMerged(r) {
  Object.assign(r["/pulls/1"], {
    state: "closed",
    merged: true,
    merge_commit_sha: merge,
  });
  r[ref + entry].object.sha = merge;
}

for (const phase of ["before", "after"]) {
  test(`reject a rerun during job retrieval (${phase} merge)`, async (t) => {
    let replacement;
    const r = fixture(t, phase, (routes) => {
      routes[actions] = replacement;
    });
    if (phase === "after") markMerged(r);
    const original = r[actions];
    for (const change of [
      { run_attempt: 2 },
      { workflow_id: 2 },
      { status: "in_progress" },
      { conclusion: "failure" },
      null,
    ]) {
      r[actions] = original;
      replacement = change && { ...original, ...change };
      await assert.rejects(
        inspect(pin, 1, phase),
        change ? /validation run/ : /503/,
      );
    }
  });
}

test("a matching entry tip cannot replace missing PR merge evidence", async (t) => {
  const r = fixture(t, "after");
  markMerged(r);
  const check = () => inspect(pin, 1, "after");
  const pull = r["/pulls/1"];
  // The 2026-03-10 PR response omits this field even when merged is true.
  delete pull.merge_commit_sha;
  await assert.rejects(check(), /Invalid SHA/);
  for (const value of [null, "", 123, "bad-sha"]) {
    pull.merge_commit_sha = value;
    await assert.rejects(check(), /Invalid SHA/);
  }
  r["/pulls/1"] = null;
  await assert.rejects(check(), /503/);
});

test("actual merge must preserve the validated history and full tree", async (t) => {
  const r = fixture(t, "after");
  const check = () => inspect(pin, 1, "after");
  await assert.rejects(check(), /Not merged/);
  markMerged(r);
  const actual = r[commit + merge];
  assert.equal(await check(), merge);
  for (const parents of [
    [base],
    [head, base],
    [base, main],
    [base, head, main],
  ]) {
    actual.parents = parents.map((sha) => ({ sha }));
    await assert.rejects(check(), /merge history/);
  }
  actual.parents = [{ sha: base }, { sha: head }];
  actual.tree.sha = main;
  await assert.rejects(check(), /merge tree/);
  actual.tree.sha = tree;
  r[ref + entry].object.sha = head;
  await assert.rejects(check(), /Entry moved/);
  r[ref + entry].object.sha = merge;
  r[jobs].jobs[1].conclusion = "failure";
  await assert.rejects(check(), /validation job/);
  r[jobs].jobs[1].conclusion = "success";
  r[commit + head].parents = [];
  await assert.rejects(check(), /linear fixture/);
});

test("a replacement rebuild sees live PRs, including both retarget directions", async (t) => {
  const r = fixture(t);
  const refresh = async () => {
    await run("build");
    process.env.EXPECTED = readFileSync("out", "utf8").trim().split("=").at(-1);
    const data = JSON.parse(readFileSync("state.json", "utf8"));
    rmSync("state.json");
    rmSync("probe.json");
    return data.records;
  };
  assert.deepEqual(await refresh(), [[1, head, "open"]]);
  r[list] = [{ ...open, state: "closed" }];
  await assert.rejects(run("guard"), /snapshot changed/);
  assert.deepEqual(await refresh(), [[1, head, "closed"]]);
  await run("guard");
  r[list] = [];
  await assert.rejects(run("guard"), /snapshot changed/);
  assert.deepEqual(await refresh(), []);
  r[list] = [open];
  assert.deepEqual(await refresh(), [[1, head, "open"]]);
  r[ref + "main"].object.sha = head;
  await assert.rejects(run("guard"), /Stale/);
  r[ref + "main"].object.sha = main;
  r[list] = Array(100).fill(open);
  await assert.rejects(run("guard"), /complete PR list/);
  r[list] = null;
  await assert.rejects(refresh(), /503/);
});

const pages = ".github/workflows/pages.yml";
test("only runs that rebuild share the publication group", () => {
  const yaml = readFileSync(pages, "utf8").replace(/\s+/g, " ");
  const eligible =
    "github.ref == 'refs/heads/main' && github.event.repository.default_branch == 'main' && github.run_attempt == 1";
  assert.ok(
    yaml.includes(
      "group: >- ${{ " +
        eligible +
        " && 'lab-pages' || format('lab-pages-skip-{0}-{1}', github.run_id, github.run_attempt) }} cancel-in-progress: false",
    ),
  );
  assert.ok(yaml.includes("build: if: >- " + eligible + " runs-on:"));
  assert.match(
    yaml.split(" deploy: ")[1] ?? "",
    /uses: actions\/checkout@\S+ (?:# \S+ )?with: ref: \$\{\{ needs\.build\.outputs\.main \}\} /,
  );
  assert.ok(
    yaml.includes(
      "pull_request_target: types: [opened, reopened, synchronize, closed, edited] workflow_dispatch:",
    ),
  );
});

test("queued build uses current main only with the same workflow", async (t) => {
  const bytes = readFileSync(pages);
  const r = fixture(t);
  mkdirSync(".github/workflows", { recursive: true });
  writeFileSync(pages, bytes);
  const previous = { encoding: "base64", content: "" };
  r["/contents/" + pages + "?ref=" + main] = previous;
  const next = "f".repeat(40);
  process.env.PAGES_MAIN = r[ref + "main"].object.sha = next;
  await assert.rejects(run("build"), /workflow changed/);
  previous.content = bytes.toString("base64");
  await run("build");
  assert.equal(JSON.parse(readFileSync("state.json", "utf8")).main, next);
  process.env.EXPECTED = readFileSync("out", "utf8").trim().split("=")[1];
  await run("guard");
});
