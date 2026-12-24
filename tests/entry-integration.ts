// Standalone Linux/WSL experiment. See docs/entry-integration.md.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const root = (id: string) => `jams/001/entries/${id}`;
const project = (id: string) => `${root(id)}/project`;
const trailer = "Co-authored-by: Fixture Peer <peer@example.invalid>";
type Entry = { id: string; sha: string };

function lab(t: TestContext) {
  const home = mkdtempSync("/tmp/jam-integration-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, "repo");
  mkdirSync(cwd);
  const env = {
    HOME: home,
    PATH: "/usr/bin:/bin",
    LC_ALL: "C",
    GIT_CEILING_DIRECTORIES: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Fixture Operator",
    GIT_AUTHOR_EMAIL: "operator@example.invalid",
    GIT_COMMITTER_NAME: "Fixture Operator",
    GIT_COMMITTER_EMAIL: "operator@example.invalid",
  };
  function invoke(args: string[], extra = {}, program = "git") {
    const result = spawnSync(program, args, {
      cwd,
      env: { ...env, ...extra },
      encoding: "utf8",
      timeout: 15000,
    });
    if (result.error) throw result.error;
    return result;
  }
  function run(args: string[], extra = {}, program = "git") {
    const result = invoke(args, extra, program);
    assert.equal(
      result.status,
      0,
      `${program} ${args.join(" ")}\n${result.stdout}${result.stderr}`,
    );
    return result.stdout;
  }
  const git = (...args: string[]) => run(args).trimEnd();
  const object = (sha: string) => run(["cat-file", "commit", sha]);
  function makeExecutable(file: string) {
    chmodSync(join(cwd, file), 0o755);
    git("add", "--", file);
  }
  git("init", "--template=", "--object-format=sha1", "-b", "main");
  assert.equal(git("rev-parse", "--show-toplevel"), cwd);
  const rev = (ref = "HEAD") => git("rev-parse", "--verify", ref);
  const parents = (sha: string) =>
    git("show", "-s", "--format=%P", sha).split(" ");
  function write(path: string, data: string) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), data);
    git("add", "--", path);
  }
  function commit(message: string, ...options: string[]) {
    git("commit", "-m", message, ...options);
    return rev();
  }
  write("rules.txt", "original");
  const start = commit("Prepare Jam");

  function enableSigning() {
    const key = join(home, "fixture");
    run(
      ["-q", "-t", "ed25519", "-N", "", "-C", "fixture", "-f", key],
      {},
      "ssh-keygen",
    );
    const allowed = join(home, "allowed");
    writeFileSync(
      allowed,
      "operator@example.invalid " + readFileSync(key + ".pub", "utf8"),
    );
    git("config", "--local", "gpg.format", "ssh");
    git("config", "--local", "user.signingKey", key);
    git("config", "--local", "gpg.ssh.allowedSignersFile", allowed);
  }

  function entry(id: string, stages = 1, signed = false): Entry {
    const branch = `entry/001/${id}`;
    git("switch", "-c", branch, start);
    for (let n = 1; n <= stages; n++) {
      const previous = rev();
      const stage = String(n).padStart(2, "0");
      git("switch", "-c", `work/001/${id}/${stage}`, previous);
      write(`${project(id)}/file`, stage);
      write(`${root(id)}/submissions/${stage}.json`, "{}");
      const work = commit(
        `Develop ${id} ${stage}\n\n${trailer}`,
        `--author=Fixture ${id} <${id}@example.invalid>`,
        ...(signed ? ["-S"] : []),
      );
      assert.deepEqual(parents(work), [previous]);
      git("switch", branch);
      git("merge", "--no-ff", "-m", `Accept ${id} ${stage}`, work);
      assert.deepEqual(parents(rev()), [previous, work]);
    }
    return { id, sha: rev() };
  }

  // The fixture trusts only its own IDs and accepted SHA records.
  function plan(base: string, entries: Entry[]) {
    assert.equal(rev("main"), base, "main moved");
    git("merge-base", "--is-ancestor", start, base);
    const pending: string[] = [];
    const seen = new Set<string>();
    for (const { id, sha } of entries) {
      assert(!seen.has(id), "duplicate entry");
      seen.add(id);
      assert.match(sha, /^[a-f0-9]{40}$/);
      assert.equal(rev(`${sha}^{commit}`), sha);
      git("merge-base", "--is-ancestor", start, sha);
      // Include side branches and changes later reverted. Compare each
      // commit to its first parent so a merge resolution is checked too.
      const history = git("rev-list", "--parents", `${start}..${sha}`);
      assert(history, "empty history");
      for (const line of history.split("\n")) {
        const [commit, parent] = line.split(" ");
        assert(parent, "unrelated root");
        const paths = git(
          "diff",
          "--no-renames",
          "--name-only",
          "-z",
          parent,
          commit,
        ).split("\0");
        for (const path of paths.filter(Boolean)) {
          assert(
            path.startsWith(project(id) + "/") ||
              new RegExp(`^${root(id)}/submissions/[0-9]{2}\\.json$`).test(
                path,
              ),
            "outside entry",
          );
        }
      }
      assert.equal(git("cat-file", "-t", `${sha}:${project(id)}`), "tree");
      const common = git("merge-base", "--all", base, sha);
      if (common === sha) {
        assert.equal(
          rev(`${base}:${root(id)}`),
          rev(`${sha}:${root(id)}`),
          "integrated tree changed",
        );
      } else {
        assert.equal(common, start, "unexpected shared history");
        assert.equal(
          git("ls-tree", base, "--", root(id)),
          "",
          "occupied entry",
        );
        pending.push(sha);
      }
    }
    // Build an independent expected tree without modifying the merge index.
    const index = { GIT_INDEX_FILE: join(home, "expected") };
    run(["read-tree", base], index);
    for (const { id, sha } of entries) {
      if (pending.includes(sha)) {
        run(
          ["read-tree", `--prefix=${root(id)}/`, `${sha}:${root(id)}`],
          index,
        );
      }
    }
    const tree = run(["write-tree"], index).trimEnd();
    function check(candidate: string) {
      for (const { id, sha } of entries) {
        git("merge-base", "--is-ancestor", sha, candidate);
        assert.equal(
          rev(`${candidate}:${project(id)}`),
          rev(`${sha}:${project(id)}`),
          "project mismatch",
        );
      }
      assert.equal(rev(`${candidate}^{tree}`), tree, "root mismatch");
    }
    return { pending, tree, check };
  }

  const merging = () => existsSync(join(cwd, ".git/MERGE_HEAD"));
  function assertCleanWorktree() {
    assert(!merging(), "unfinished merge");
    assert.equal(
      git("status", "--porcelain", "--untracked-files=all", "--ignored", "-z"),
      "",
      "dirty worktree",
    );
  }

  function integrate(base: string, entries: Entry[], branch = "publish/001") {
    const { pending, tree, check } = plan(base, entries);
    assertCleanWorktree();
    if (!pending.length) return base;
    if (git("branch", "--list", branch)) {
      const existing = rev(branch);
      assert.deepEqual(
        parents(existing),
        [base, ...pending],
        "unexpected parents",
      );
      check(existing);
      return existing;
    }
    git("switch", "--no-overwrite-ignore", "-c", branch, base);
    assertCleanWorktree();
    const strategy = pending.length === 1 ? "ort" : "octopus";
    git(
      "merge",
      "--no-overwrite-ignore",
      "--no-ff",
      "--no-commit",
      "-s",
      strategy,
      "--",
      ...pending,
    );
    assert.equal(git("write-tree"), tree, "unexpected index");
    const candidate = commit("Integrate");
    assert.deepEqual(parents(candidate), [base, ...pending]);
    check(candidate);
    return candidate;
  }
  return {
    cwd,
    git,
    object,
    makeExecutable,
    invoke,
    merging,
    rev,
    parents,
    write,
    commit,
    start,
    enableSigning,
    entry,
    plan,
    integrate,
  };
}

await test("pinned octopus and publication preserve all Stage objects and signatures", (t) => {
  const {
    git,
    object,
    rev,
    parents,
    write,
    commit,
    start,
    enableSigning,
    entry,
    plan,
    integrate,
  } = lab(t);
  enableSigning();
  const entries = [
    entry("a", 2, true),
    entry("b", 1, true),
    entry("c", 1, true),
  ];
  const pins = entries.map((e) => e.sha);
  const originals = git("rev-list", ...pins, "^" + start).split("\n");
  assert.equal(originals.length, 8);
  const snapshot = originals.map((sha) => {
    const raw = object(sha);
    if (parents(sha).length === 1) {
      assert.match(raw, /^author Fixture ([abc]) <\1@example\.invalid> /m);
      assert.match(
        raw,
        /^committer Fixture Operator <operator@example\.invalid> /m,
      );
      assert(raw.endsWith("\n\n" + trailer + "\n"));
      git("verify-commit", sha);
    } else {
      assert(!raw.includes(trailer));
    }
    return { sha, raw };
  });
  assert.equal(snapshot.filter(({ raw }) => raw.includes(trailer)).length, 4);
  // Move the last Entry ref after pinning its accepted SHA.
  write(`${project("c")}/file`, "unaccepted");
  const late = commit("Later work");
  git("switch", "main");
  write("feedback.txt", "approved");
  const base = commit("Feedback");
  const candidate = integrate(base, entries);
  const { check, tree } = plan(base, entries);
  assert.equal(integrate(base, entries), candidate);
  assert.equal(rev("publish/001"), candidate);
  assert.deepEqual(parents(candidate), [base, ...pins]);
  check(candidate);
  git("switch", "main");
  git("merge", "--no-ff", "-m", "Publish", candidate);
  const published = rev();
  assert.deepEqual(parents(published), [base, candidate]);
  check(published);
  assert(!git("rev-list", published).split("\n").includes(late));
  for (const { sha, raw } of snapshot) {
    git("merge-base", "--is-ancestor", sha, published);
    assert.equal(object(sha), raw);
    if (raw.includes(trailer)) git("verify-commit", sha);
  }
  assert.equal(integrate(published, entries), published);
  assert.equal(rev(), published);
  t.diagnostic(
    `pins ${pins.join(" ")}\nparents ${parents(candidate).join(" ")}\nroot ${tree} published ${published}`,
  );
});

await test("no targets, one fast-forwardable target, mixed ancestry and a changed integrated tree", (t) => {
  const { git, rev, parents, write, commit, start, entry, integrate } = lab(t);
  assert.equal(integrate(start, []), start);
  assert.equal(git("branch", "--list", "publish/*"), "");
  const a = entry("a");
  const b = entry("b");
  const first = integrate(start, [a], "publish/one");
  assert.deepEqual(parents(first), [start, a.sha]);
  git("switch", "main");
  git("merge", "--no-ff", "-m", "Publish one", first);
  const base = rev();
  const mixed = integrate(base, [a, b]);
  assert.deepEqual(parents(mixed), [base, b.sha]);
  git("switch", "main");
  write(`${project("a")}/file`, "changed");
  const changed = commit("Change integrated work");
  assert.throws(() => integrate(changed, [a]), /integrated tree changed/);
  assert.equal(rev(), changed);
});

await test("main advances before publication, then overlaps an Entry without a Git conflict", (t) => {
  const { git, rev, write, commit, start, entry, plan, integrate } = lab(t);
  const entries = [entry("a"), entry("b")];
  const stale = integrate(start, entries);
  git("switch", "main");
  write("feedback.txt", "latest");
  const latest = commit("Advance main");
  assert.throws(() => integrate(start, entries), /main moved/);
  assert.throws(() => integrate(latest, entries), /unexpected parents/);
  const rebuilt = integrate(latest, entries, "publish/rebuilt");
  assert.equal(rev("publish/001"), stale);
  assert.equal(rev(rebuilt + ":feedback.txt"), rev(latest + ":feedback.txt"));
  git("switch", "main");
  write(`${project("a")}/extra`, "main only");
  const occupied = commit("Overlap");
  assert.throws(() => plan(occupied, entries), /occupied entry/);
  git("switch", "-c", "unchecked", occupied);
  git(
    "merge",
    "--no-ff",
    "-s",
    "octopus",
    "-m",
    "Control",
    ...entries.map((e) => e.sha),
  );
  assert.notEqual(
    rev(`HEAD:${project("a")}`),
    rev(`${entries[0].sha}:${project("a")}`),
  );
  assert.equal(rev("main"), occupied);
});

await test("reject invalid inputs and even reverted writes outside the allowed paths", (t) => {
  const { git, rev, write, commit, start, entry, plan } = lab(t);
  const a = entry("a");
  assert.throws(() => plan(start, [a, a]), /duplicate entry/);
  assert.throws(
    () => plan(start, [{ ...a, sha: "entry/001/a" }]),
    /did not match/,
  );
  assert.throws(
    () => plan(start, [{ ...a, sha: "f".repeat(40) }]),
    /rev-parse/,
  );
  const orphan = git(
    "commit-tree",
    rev(a.sha + "^{tree}"),
    "-m",
    "Different base",
  );
  assert.throws(() => plan(start, [{ ...a, sha: orphan }]), /is-ancestor/);
  for (const path of [
    "rules.txt",
    root("ab") + "/project/file",
    root("a") + "/private",
    ".github/workflows/test.yml",
  ]) {
    git("switch", "--detach", a.sha);
    write(path, "out of scope");
    const bad = commit("Forbidden change");
    assert.throws(() => plan(start, [{ ...a, sha: bad }]), /outside entry/);
    git("revert", "--no-edit", bad);
    assert.equal(rev("HEAD^{tree}"), rev(a.sha + "^{tree}"));
    assert.throws(() => plan(start, [{ ...a, sha: rev() }]), /outside entry/);
  }
  git("switch", "--detach", a.sha);
  git("mv", "rules.txt", project("a") + "/renamed");
  const moved = commit("Move rules into project");
  assert.throws(() => plan(start, [{ ...a, sha: moved }]), /outside entry/);
  assert.equal(rev("main"), start);
  assert.equal(git("branch", "--list", "publish/*"), "");
});

await test("detect mutations to a candidate before reusing it", (t) => {
  const {
    git,
    rev,
    makeExecutable,
    write,
    commit,
    start,
    entry,
    plan,
    integrate,
  } = lab(t);
  const entries = [entry("a"), entry("b")];
  const { check } = plan(start, entries);
  const candidate = integrate(start, entries);
  const file = project("a") + "/file";
  for (const [label, mutate, reason] of [
    ["content", () => write(file, "altered"), /project mismatch/],
    ["extra", () => write(project("a") + "/new", "extra"), /project mismatch/],
    ["mode", () => makeExecutable(file), /project mismatch/],
    [
      "missing",
      () => git("rm", root("b") + "/submissions/01.json"),
      /root mismatch/,
    ],
    ["unrelated", () => write("rules.txt", "altered"), /root mismatch/],
  ] as const) {
    git("switch", "--detach", candidate);
    mutate();
    const tampered = commit(label);
    assert.throws(() => check(tampered), reason);
  }
  assert.equal(rev("main"), start);
  assert.equal(rev("publish/001"), candidate);
  check(candidate);
});

for (const scenario of ["single Entry", "octopus", "branch switch"]) {
  await test(`protect ignored files during ${scenario}`, (t) => {
    const { cwd, git, rev, write, commit, start, entry, integrate } = lab(t);
    const entries = [entry("a")];
    if (scenario === "octopus") entries.push(entry("b"));
    git("switch", "main");
    const path =
      scenario === "branch switch" ? "feedback.txt" : project("a") + "/file";
    if (scenario === "branch switch") {
      write(path, "from main");
      commit("Add feedback");
      git("switch", "-c", "scratch", start);
    }
    const base = rev("main");
    const branch = git("branch", "--show-current");
    const file = join(cwd, path);
    mkdirSync(join(cwd, ".git/info"), { recursive: true });
    writeFileSync(join(cwd, ".git/info/exclude"), `/${path}\n`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "keep me", { flag: "wx" });
    git("check-ignore", "--", path);
    assert.equal(git("status", "--porcelain"), "");
    assert.throws(() => integrate(base, entries), /dirty worktree/);
    assert.equal(readFileSync(file, "utf8"), "keep me");
    assert.equal(git("branch", "--show-current"), branch);
    assert.equal(rev(), start);
    assert.equal(rev("main"), base);
    assert.equal(git("branch", "--list", "publish/*"), "");
  });
}

for (const scenario of ["no targets", "all integrated"]) {
  await test(`reject an unfinished merge or dirty worktree with ${scenario}`, (t) => {
    const { git, rev, write, commit, entry, integrate } = lab(t);
    const entries: Entry[] = [];
    if (scenario === "all integrated") {
      const a = entry("a");
      git("switch", "main");
      git("merge", "--no-ff", "-m", "Publish", a.sha);
      entries.push(a);
    }
    const base = rev();
    git("switch", "-c", "side");
    const side = commit("Same tree", "--allow-empty");
    git("switch", "main");
    git("merge", "--no-ff", "--no-commit", side);
    assert.equal(git("status", "--porcelain"), "");
    assert.equal(rev("MERGE_HEAD"), side);
    assert.throws(() => integrate(base, entries), /unfinished merge/);
    assert.equal(rev("MERGE_HEAD"), side);
    assert.equal(rev(), base);
    git("merge", "--abort");
    assert.equal(integrate(base, entries), base);
    write("local.txt", "keep me");
    assert.throws(() => integrate(base, entries), /dirty worktree/);
    assert.equal(git("show", ":local.txt"), "keep me");
    assert.equal(rev("main"), base);
  });
}

await test("recover from an interrupted clean merge without reusing a partial candidate", (t) => {
  const { git, merging, rev, start, entry, plan, integrate } = lab(t);
  const entries = [entry("a"), entry("b")];
  const { pending, tree } = plan(start, entries);
  git("switch", "-c", "publish/interrupted", start);
  git("merge", "--no-ff", "--no-commit", "-s", "octopus", "--", ...pending);
  assert.equal(git("write-tree"), tree);
  assert.throws(() => integrate(start, entries), /unfinished merge/);
  assert(merging());
  assert.equal(rev("main"), start);
  git("merge", "--abort");
  assert.equal(git("status", "--porcelain"), "");
  assert.throws(
    () => integrate(start, entries, "publish/interrupted"),
    /unexpected parents/,
  );
  const recovered = integrate(start, entries);
  assert.equal(rev(recovered + "^{tree}"), tree);
  assert.equal(rev("publish/interrupted"), start);
  assert.equal(rev("main"), start);
});

await test("stop on real octopus conflicts, inspect state and retry only valid pins", (t) => {
  const {
    git,
    invoke,
    merging,
    rev,
    write,
    commit,
    start,
    entry,
    plan,
    integrate,
  } = lab(t);
  const a = entry("a");
  const b = entry("b");
  const c = entry("c");
  write(project("a") + "/file", "conflict");
  const bad = commit("Overwrite another project");
  assert.throws(() => plan(start, [a, b, { ...c, sha: bad }]), /outside entry/);

  // Deliberately bypass preflight in disposable control branches only.
  for (const [label, pins] of [
    ["early", [a.sha, bad, b.sha]],
    ["last", [a.sha, b.sha, bad]],
  ] as const) {
    git("switch", "-c", label, start);
    const result = invoke([
      "merge",
      "--no-ff",
      "--no-commit",
      "-s",
      "octopus",
      "--",
      ...pins,
    ]);
    const unmerged = git("ls-files", "-u");
    t.diagnostic(
      `${label} exit=${result.status} MERGE_HEAD=${merging()} unmerged=${!!unmerged}`,
    );
    assert(result.status === 1 || result.status === 2);
    assert.match(result.stdout + result.stderr, /conflict/i);
    assert.equal(rev(), start);
    assert.equal(rev("main"), start);
    assert.equal(merging(), !!unmerged);
    if (merging()) git("merge", "--abort");
    assert.equal(merging(), false);
    assert.equal(git("status", "--porcelain"), "");
    assert.equal(rev(), start);
    assert.equal(rev("entry/001/c"), bad);
  }
  write("local.txt", "keep me");
  assert.throws(() => integrate(start, [a, b, c]), /dirty worktree/);
  assert.equal(git("show", ":local.txt"), "keep me");
  commit("Keep unrelated changes on control branch");
  const recovered = integrate(start, [a, b, c]);
  assert.equal(rev("main"), start);
  assert.equal(rev("entry/001/c"), bad);
  assert.equal(git("merge-base", recovered, bad), c.sha);
});

await test("compare sequential merges, direct integration and squash on the same pins", (t) => {
  const { git, rev, parents, commit, start, entry, plan, integrate } = lab(t);
  const entries = [entry("a", 2), entry("b"), entry("c")];
  const { check, tree } = plan(start, entries);
  const octopus = integrate(start, entries);
  const count = (head: string) =>
    git("rev-list", "--count", "--first-parent", start + ".." + head);
  assert.equal(count(octopus), "1");
  git("switch", "-c", "sequential", start);
  for (const { sha } of entries) {
    const previous = rev();
    git("merge", "--no-ff", "-m", "Integrate one", sha);
    assert.deepEqual(parents(rev()), [previous, sha]);
    assert.equal(rev("main"), start);
  }
  check(rev());
  assert.equal(count(rev()), "3");
  git("switch", "-c", "squash", start);
  git("merge", "--squash", octopus);
  const squash = commit("Flatten");
  assert.equal(rev(squash + "^{tree}"), tree);
  for (const { sha } of entries)
    assert.equal(git("merge-base", squash, sha), start);
  git("switch", "main");
  for (const [i, { sha }] of entries.entries()) {
    git("merge", "--no-ff", "-m", "Direct merge", sha);
    if (i < entries.length - 1) assert.notEqual(rev("main^{tree}"), tree);
  }
  check("main");
  assert.equal(count("main"), "3");
  t.diagnostic(`all four trees ${tree}, first-parent counts 1/3/1/3`);
});
