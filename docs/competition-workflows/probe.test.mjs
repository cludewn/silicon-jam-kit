import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { run } from "./probe.mjs";

test("isolated competition with synthetic GitHub responses", async (t) => {
  const root = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "lab-"));
  process.chdir(dir);
  t.after(() => {
    process.chdir(root);
    rmSync(dir, { recursive: true, force: true });
  });

  const main = "a".repeat(40),
    base = "b".repeat(40),
    head = "c".repeat(40);
  const repo = { full_name: "demo/jam-lab" };
  const pr = {
    number: 1,
    state: "open",
    merged_at: null,
    draft: false,
    mergeable: true,
    title: "<script>untrusted</script>",
    base: { ref: "entry/001/blue", sha: base, repo },
    head: { ref: "work/001/blue/01", sha: head, repo },
  };
  const event = () =>
    writeFileSync("event", JSON.stringify({ number: 1, pull_request: pr }));
  event();
  writeFileSync("base.txt", base);
  Object.assign(process.env, {
    GITHUB_REPOSITORY: repo.full_name,
    GITHUB_REF: "refs/heads/main",
    GITHUB_SHA: main,
    WORKFLOW_SHA: main,
    GITHUB_EVENT_PATH: "event",
    GITHUB_OUTPUT: "output",
    GH_TOKEN: "dummy",
    RESULT: "success",
  });
  const prefix = "jams/001/entries/blue/";
  const data = Buffer.from('[["jams","001","<script>untrusted</script>"]]');
  const file = {
    type: "blob",
    mode: "100644",
    size: data.length,
    path: prefix + "probe.json",
    sha: "d".repeat(40),
  };
  const before = { truncated: false, tree: [] };
  const after = {
    truncated: false,
    tree: [file, { ...file, path: prefix + "index.js", sha: "e".repeat(40) }],
  };
  const live = { object: { sha: main } };
  const routes = {
    "/git/ref/heads/main": live,
    "/git/ref/heads/entry/001/blue": { object: { sha: base } },
    "/git/ref/heads/work/001/blue/01": { object: { sha: head } },
    "/git/ref/heads/ops/probe": { object: { sha: head } },
    "/pulls/1": pr,
    ["/git/commits/" + head]: { tree: { sha: head }, parents: [{ sha: base }] },
    ["/git/commits/" + base]: { tree: { sha: base } },
    ["/git/trees/" + base + "?recursive=1"]: before,
    ["/git/trees/" + head + "?recursive=1"]: after,
    ["/git/blobs/" + file.sha]: {
      sha: file.sha,
      encoding: "base64",
      content: data.toString("base64"),
    },
    "/pulls?state=all&base=entry%2F001%2Fblue&per_page=100": [pr],
  };
  const posts = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const start = "https://api.github.com/repos/demo/jam-lab";
    assert.ok(url.startsWith(start));
    const path = url.slice(start.length);
    if (options.method === "POST") {
      assert.equal(path, "/statuses/" + head);
      const { state, context } = JSON.parse(options.body);
      posts.push([state, context]);
      return globalThis.Response.json({}, { status: 201 });
    }
    assert.ok(Object.hasOwn(routes, path), "Unexpected read " + path);
    return globalThis.Response.json(routes[path], {
      status: routes[path] ? 200 : 503,
    });
  });

  await t.test(
    "only the fixture blob is read and only the head receives status",
    async () => {
      await run("pending");
      await run("validate");
      await run("finish");
      process.env.RESULT = "failure";
      await run("finish");
      process.env.RESULT = "success";
      assert.deepEqual(
        posts,
        ["pending", "success", "failure"].map((s) => [s, "lab/submission"]),
      );
    },
  );
  await t.test("stale or conflicting reports stop before POST", async () => {
    pr.head.sha = base;
    await assert.rejects(run("finish"), /Stale/);
    pr.head.sha = head;
    pr.base.sha = main;
    await assert.rejects(run("finish"), /Stale/);
    pr.base.sha = base;
    live.object.sha = base;
    await assert.rejects(run("finish"), /Stale/);
    live.object.sha = main;
    const branch = routes["/git/ref/heads/work/001/blue/01"];
    branch.object.sha = base;
    await assert.rejects(run("finish"), /Stale PR refs/);
    branch.object.sha = head;
    pr.head.repo = { full_name: "other/fork" };
    await assert.rejects(run("finish"), /unsupported/);
    pr.head.repo = repo;
    for (pr.mergeable of [false, null])
      await assert.rejects(run("finish"), /not ready/);
    pr.mergeable = true;
    assert.equal(posts.length, 3);
  });
  await t.test(
    "reject forbidden paths, links, truncation, bad bytes and moved entry",
    async () => {
      after.tree.push({ ...file, path: "package.json" });
      await assert.rejects(run("validate"), /Unexpected change/);
      after.tree.pop();
      file.mode = "120000";
      await assert.rejects(run("validate"), /Unexpected change/);
      file.mode = "100644";
      after.truncated = true;
      await assert.rejects(run("validate"), /Incomplete/);
      after.truncated = false;
      routes["/git/blobs/" + file.sha].content = Buffer.alloc(
        data.length,
        255,
      ).toString("base64");
      await assert.rejects(run("validate"), /Invalid probe/);
      writeFileSync("base.txt", main);
      await assert.rejects(run("validate"), /Entry moved/);
      writeFileSync("base.txt", base);
    },
  );
  await t.test(
    "rebuild from live metadata, render under a project path and reject stale deployment",
    async () => {
      await run("build");
      process.env.EXPECTED = readFileSync("output", "utf8")
        .trim()
        .split("=")[1];
      await run("guard");
      const state = readFileSync("state.json", "utf8");
      assert.deepEqual(JSON.parse(state).records, [[1, head, "open"]]);
      assert.ok(!state.includes("untrusted"));
      writeFileSync(
        "postcss.config.mjs",
        'throw Error("unexpected execution")',
      );
      execFileSync(join(root, "node_modules/.bin/silicon-jam"), [
        "probe",
        "/jam-lab/",
      ]);
      assert.ok(existsSync("probe-site/index.html"));
      assert.match(
        readFileSync("probe-site/jams/001/index.html", "utf8"),
        /Open submissions: 1/,
      );
      pr.state = "closed";
      await assert.rejects(run("guard"), /snapshot changed/);
      routes["/pulls?state=all&base=entry%2F001%2Fblue&per_page=100"] = null;
      await assert.rejects(run("guard"), /503/);
    },
  );
  await t.test("main control has a distinct context", async () => {
    pr.state = "open";
    pr.base.ref = "main";
    pr.base.sha = main;
    routes["/git/commits/" + main] = routes["/git/commits/" + base];
    routes["/git/commits/" + head].parents[0].sha = main;
    pr.head.ref = "ops/probe";
    event();
    await assert.rejects(run("validate"), /Unexpected change/);
    after.tree = [{ ...file, path: "note.txt" }];
    await run("validate");
    await run("finish");
    assert.deepEqual(posts.at(-1), ["success", "lab/main"]);
  });
});
