// Standalone Linux/WSL experiment. See docs/worktree-lifecycle.md.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const entry = "entry/001/blue";
const first = "work/001/blue/01";
const second = "work/001/blue/02";
const project = "jams/001/entries/blue/project";
const statusArgs = [
  "status",
  "--porcelain",
  "--untracked-files=all",
  "--ignored",
  "-z",
];
const read = (file: string) => readFileSync(file, "utf8");

function put(file: string, contents: string, mode = 0o600) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents, { mode });
}

function lab(t: TestContext) {
  const root = mkdtempSync("/tmp/jam-worktree-");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "operator");
  const home = join(root, "home");
  const parent = join(root, "operator-worktrees", "001");
  const path = join(parent, "blue");
  for (const dir of [repo, home, parent]) mkdirSync(dir, { recursive: true });
  const env = {
    HOME: home,
    PATH: "/usr/bin:/bin",
    LC_ALL: "C",
    GIT_CEILING_DIRECTORIES: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_ATTR_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: "file",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
    GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
    GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
  };
  function run(program: string, args: string[], extra = {}, input = "") {
    const result = spawnSync(program, args, {
      cwd: repo,
      env: { ...env, ...extra },
      input,
      shell: false,
      encoding: "utf8",
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    });
    if (result.error) throw result.error;
    assert.equal(result.signal, null);
    return result;
  }
  function git(...args: string[]) {
    const result = run("/usr/bin/git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trimEnd();
  }
  // Successful mutations may report progress. Inspections must be silent on stderr.
  function inspect(...args: string[]) {
    const result = run("/usr/bin/git", args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "", "inspection diagnostic");
    return result.stdout.trimEnd();
  }
  const work = (...args: string[]) => git("-C", path, ...args);
  const inspectWork = (...args: string[]) => inspect("-C", path, ...args);
  const list = () =>
    inspect("worktree", "list", "--porcelain", "-z").split("\0\0");
  git("init", "--template=", "--object-format=sha1", "-b", "main");
  put(join(repo, "rules"), "start");
  put(join(repo, ".gitignore"), "node_modules/\n.silicon-jam/\ncache/\n");
  git("add", "--", "rules", ".gitignore");
  git("commit", "-m", "Jam start");
  const start = git("rev-parse", "HEAD");
  git("branch", entry, start);

  // Deliberately narrow fixture. All Git directories and writers are controlled.
  function checkPin(pin: string) {
    assert.match(pin, /^[a-f0-9]{40}$/);
    assert.equal(inspect("cat-file", "-t", pin), "commit");
    assert.equal(
      inspect("rev-parse", "refs/heads/" + entry),
      pin,
      "entry moved",
    );
  }
  function checkPath() {
    assert.equal(realpathSync(parent), parent, "redirected parent");
    assert(
      !lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink(),
      "link",
    );
  }
  function registered(branch: string, tip: string) {
    return list().includes(
      [`worktree ${path}`, `HEAD ${tip}`, `branch refs/heads/${branch}`].join(
        "\0",
      ),
    );
  }
  // Small, single-writer fixture with regular files and literal UTF-8 names.
  // Enumerate from disk so Git's ignored paths and conversions cannot hide data.
  function checkFiles(tip: string) {
    const expected = new Set(
      inspect("ls-tree", "-r", "-z", tip).split("\0").filter(Boolean),
    );
    function visit(dir: string) {
      const names = readdirSync(join(path, dir));
      assert(names.length, "unexpected empty directory");
      for (const name of names) {
        const relative = join(dir, name);
        if (relative === ".git") continue; // Link checked separately.
        const stat = lstatSync(join(path, relative));
        if (stat.isDirectory()) {
          visit(relative);
          continue;
        }
        assert(stat.isFile(), "link or special file");
        const mode = stat.mode & 0o100 ? "100755" : "100644";
        const blob = inspectWork("hash-object", "--no-filters", "--", relative);
        assert(
          expected.delete(`${mode} blob ${blob}\t${relative}`),
          "unexpected path, mode or raw contents",
        );
      }
    }
    visit("");
    assert.equal(expected.size, 0, "missing files");
  }
  function ready(branch: string, tip: string) {
    checkPath();
    assert(registered(branch, tip), "unexpected registration");
    // Only one linked checkout named blue in this fixture.
    const admin = join(repo, ".git/worktrees/blue");
    const gitfile = join(path, ".git");
    assert(lstatSync(gitfile).isFile(), "unexpected gitfile");
    assert.equal(read(gitfile), `gitdir: ${admin}\n`);
    assert.equal(read(join(admin, "gitdir")).trimEnd(), gitfile);
    assert.equal(inspectWork("rev-parse", "--show-toplevel"), path);
    assert.equal(
      inspectWork("rev-parse", "--path-format=absolute", "--git-common-dir"),
      join(repo, ".git"),
    );
    assert.equal(inspectWork("symbolic-ref", "HEAD"), "refs/heads/" + branch);
    assert.equal(inspectWork("rev-parse", "HEAD"), tip);
    for (const state of [
      "MERGE_HEAD",
      "CHERRY_PICK_HEAD",
      "rebase-merge",
      "rebase-apply",
      "sequencer",
    ]) {
      assert(
        !existsSync(
          inspectWork(
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            state,
          ),
        ),
        "unfinished operation",
      );
    }
    assert(
      inspectWork("ls-files", "-v", "-z")
        .split("\0")
        .every((line) => !line || line.startsWith("H ")),
      "index flags",
    );
    assert.equal(inspectWork(...statusArgs), "", "dirty");
    checkFiles(tip);
  }
  function create(pin = start) {
    checkPin(pin);
    checkPath();
    if (existsSync(path)) {
      ready(first, pin);
      return;
    }
    assert(
      !list().some((row) => row.startsWith(`worktree ${path}\0`)),
      "stale registration",
    );
    git("worktree", "add", "-b", first, "--", path, pin);
    ready(first, pin);
  }
  function advance(tip: string, pin: string, from = first, to = second) {
    checkPin(pin);
    if (registered(to, pin)) {
      ready(to, pin);
      return;
    }
    ready(from, tip);
    work("switch", "--no-overwrite-ignore", "-c", to, "--", pin);
    ready(to, pin);
  }
  function remove(branch: string, tip: string) {
    ready(branch, tip);
    assert.equal(
      inspectWork(
        "for-each-ref",
        "--format=%(refname)",
        "refs/worktree/",
        "refs/bisect/",
        "refs/rewritten/",
      ),
      "",
      "preserve worktree refs",
    );
    git("worktree", "remove", "--", path);
    assert(!existsSync(path));
    assert(!list().some((row) => row.startsWith(`worktree ${path}\0`)));
    assert.equal(inspect("rev-parse", "refs/heads/" + branch), tip);
  }
  function develop() {
    put(join(path, project, "file"), "stage one");
    work("add", "--", project);
    work("commit", "-m", "Stage one");
    return work("rev-parse", "HEAD");
  }
  return {
    root,
    repo,
    home,
    parent,
    path,
    run,
    git,
    work,
    start,
    create,
    ready,
    advance,
    remove,
    develop,
  };
}

await test("retry, accept and switch in place from the fixed merge, then retire only the checkout", (t) => {
  const {
    git,
    work,
    path,
    repo,
    start,
    create,
    ready,
    advance,
    remove,
    develop,
  } = lab(t);
  create();
  const admin = work("rev-parse", "--absolute-git-dir");
  create();
  const tip = develop();
  git("switch", entry);
  git("merge", "--no-ff", "-m", "Accept", tip);
  const pin = git("rev-parse", "HEAD");
  assert.equal(git("show", "-s", "--format=%P", pin), start + " " + tip);
  git("switch", "main");
  put(join(repo, "feedback"), "later");
  git("add", "feedback");
  git("commit", "-m", "Release feedback");
  advance(tip, pin);
  advance(tip, pin);
  ready(second, pin);
  assert.equal(work("rev-parse", "--absolute-git-dir"), admin);
  assert.equal(read(join(path, project, "file")), "stage one");
  assert(!existsSync(join(path, "feedback")));
  assert.equal(git("rev-parse", first), tip);
  put(join(path, project, "file"), "rejected");
  work("commit", "-am", "Rejected second Stage");
  const rejected = work("rev-parse", "HEAD");
  const third = "work/001/blue/03";
  advance(rejected, pin, second, third);
  assert.equal(read(join(path, project, "file")), "stage one");
  assert.equal(git("rev-parse", second), rejected);
  remove(third, pin);
  t.diagnostic(`start ${start}, work ${tip}, accepted ${pin}`);
});

await test("a rejected Stage leaves its commits on the old branch only", (t) => {
  const { git, path, start, create, advance, develop } = lab(t);
  create();
  const tip = develop();
  advance(tip, start);
  assert.equal(git("rev-parse", first), tip);
  assert(!existsSync(join(path, project, "file")));
  assert.equal(git("rev-parse", second), start);
});

await test("reject stale, missing, non-commit and symbolic pins before creating a worktree", (t) => {
  const { git, path, start, create } = lab(t);
  for (const bad of [
    entry,
    "--help",
    start.slice(0, 8),
    "0".repeat(40),
    git("rev-parse", "HEAD:rules"),
  ]) {
    assert.throws(() => create(bad));
  }
  git("switch", entry);
  git("commit", "--allow-empty", "-m", "Moved");
  assert.throws(() => create(start), /entry moved/);
  assert(!existsSync(path));
  assert.equal(git("branch", "--list", first), "");
});

await test("preserve mismatched tips, detached checkouts and occupied branches", (t) => {
  const { git, work, start, create, advance, develop, parent, path } = lab(t);
  create();
  const tip = develop();
  assert.throws(() => create(), /unexpected registration/);
  work("switch", "--detach", tip);
  assert.throws(() => advance(tip, start), /unexpected registration/);
  work("switch", first);
  const other = join(parent, "other");
  git("worktree", "add", "-b", second, other, tip);
  assert.throws(() => advance(tip, start), /already exists/);
  assert.equal(work("branch", "--show-current"), first);
  assert.equal(git("-C", other, "rev-parse", "HEAD"), tip);
  assert.equal(read(join(path, project, "file")), "stage one");
});

await test("a foreign clone at the registered path cannot stand in for a missing checkout", (t) => {
  const { git, repo, path, start, create, remove } = lab(t);
  create();
  const saved = path + "-saved";
  renameSync(path, saved);
  git("clone", "--no-local", "--template=", repo, path);
  git("-C", path, "switch", first);
  assert.throws(() => remove(first, start), /unexpected gitfile/);
  assert(existsSync(join(path, ".git")));
  assert(existsSync(join(saved, ".git")));
});

for (const [file, mode] of [
  ["rules", "modified"],
  ["rules", "staged"],
  ["notes\nmore", "untracked"],
  ["node_modules/pkg/data", "ignored"],
  [".silicon-jam/context.md", "ignored"],
] as const) {
  await test(`stop switch and removal with ${mode} ${JSON.stringify(file)}`, (t) => {
    const { work, path, start, create, advance, remove } = lab(t);
    create();
    put(join(path, file), "keep");
    if (mode === "staged") work("add", "--", file);
    if (mode === "ignored") assert.equal(work("status", "--porcelain"), "");
    assert.throws(() => advance(start, start), /dirty/);
    assert.throws(() => remove(first, start), /dirty/);
    assert.equal(work("branch", "--show-current"), first);
    assert.equal(read(join(path, file)), "keep");
    assert.equal(work("show", ":rules"), mode === "staged" ? "keep" : "start");
  });
}

await test("plain switch carries ignored dependencies and plain remove can discard them", (t) => {
  const { git, work, start, create, path } = lab(t);
  create();
  const cache = join(path, "node_modules/pkg/data");
  put(cache, "stale");
  work("switch", "-c", second, start);
  assert.equal(read(cache), "stale");
  git("worktree", "remove", path);
  assert(!existsSync(cache));
});

for (const guarded of [false, true]) {
  const scenario = guarded ? "guarded" : "Git control";

  await test(`${scenario}: unreadable directory hides data and removal can fail partway`, (t) => {
    const { run, git, work, path, start, create, advance, remove } = lab(t);
    create();
    const admin = work("rev-parse", "--absolute-git-dir");
    const dir = join(path, "unreadable");
    const hidden = join(dir, "notes");
    put(hidden, "keep");
    chmodSync(dir, 0);
    try {
      const status = run("/usr/bin/git", ["-C", path, ...statusArgs]);
      assert.equal(status.status, 0);
      assert.equal(status.stdout, "");
      assert.match(status.stderr, /warning:.*unreadable.*Permission denied/);
      if (guarded) {
        assert.throws(() => advance(start, start), /inspection diagnostic/);
        assert.throws(() => remove(first, start), /inspection diagnostic/);
        assert.equal(work("branch", "--show-current"), first);
        assert.equal(git("branch", "--list", second), "");
        assert(existsSync(admin));
        assert.equal(read(join(path, "rules")), "start");
      } else {
        work("switch", "--no-overwrite-ignore", "-c", second, "--", start);
        const result = run("/usr/bin/git", ["worktree", "remove", "--", path]);
        assert.equal(result.status, 255, result.stderr);
        assert.match(result.stderr, /Permission denied/);
        assert.match(result.stderr, /failed to delete/);
        assert(!existsSync(admin));
        assert(
          !git("worktree", "list", "--porcelain", "-z").includes(
            `worktree ${path}\0`,
          ),
        );
        assert.equal(git("rev-parse", second), start);
        t.diagnostic(
          `after failure: rules ${existsSync(join(path, "rules"))}, gitfile ${existsSync(join(path, ".git"))}`,
        );
      }
    } finally {
      chmodSync(dir, 0o700);
    }
    assert.equal(read(hidden), "keep");
  });

  await test(`${scenario}: status misses an untracked FIFO`, (t) => {
    const { run, git, work, path, start, create, advance, remove } = lab(t);
    create();
    const pipe = join(path, "events");
    const result = run("/usr/bin/mkfifo", [pipe]);
    assert.equal(result.status, 0, result.stderr);
    assert(lstatSync(pipe).isFIFO());
    assert.equal(work(...statusArgs), "");
    if (guarded) {
      assert.throws(() => advance(start, start), /special file/);
      assert.throws(() => remove(first, start), /special file/);
      assert.equal(work("branch", "--show-current"), first);
      assert(lstatSync(pipe).isFIFO());
    } else {
      work("switch", "--no-overwrite-ignore", "-c", second, "--", start);
      assert(lstatSync(pipe).isFIFO());
      git("worktree", "remove", "--", path);
      assert(!existsSync(pipe));
    }
  });

  await test(`${scenario}: ident hides a byte change from Git status`, (t) => {
    const { work, path, start, create, advance, remove } = lab(t);
    create();
    const file = join(path, "note");
    put(join(path, ".gitattributes"), "note ident\n");
    put(file, "$Id: original $\n");
    work("add", "--", ".gitattributes", "note");
    work("commit", "-m", "Fixture ident");
    const tip = work("rev-parse", "HEAD");
    const edited = "$Id: modified $\n";
    put(file, edited);
    // Force a stat change so Git has to check the equal-length edit.
    utimesSync(file, 1, 1);
    const blob = work("rev-parse", "HEAD:note");
    assert.equal(work("hash-object", "note"), blob);
    assert.notEqual(work("hash-object", "--no-filters", "note"), blob);
    assert.equal(work(...statusArgs), "");
    assert.equal(work("show", "HEAD:note"), "$Id$");
    assert.equal(read(file), edited);
    if (guarded) {
      assert.throws(() => advance(tip, start), /raw contents/);
      assert.throws(() => remove(first, tip), /raw contents/);
      assert.equal(work("rev-parse", "HEAD"), tip);
      assert.equal(read(file), edited);
    } else {
      work("switch", "--no-overwrite-ignore", "-c", second, "--", start);
      assert(!existsSync(file));
    }
  });

  await test(`${scenario}: a private ref alone can retain a commit`, (t) => {
    const { git, work, path, start, create, remove } = lab(t);
    create();
    const ref = "refs/worktree/checkpoint";
    const checkpoint = work(
      "commit-tree",
      "HEAD^{tree}",
      "-p",
      start,
      "-m",
      "Checkpoint",
    );
    work("update-ref", ref, checkpoint);
    const admin = work("rev-parse", "--absolute-git-dir");
    assert(work("rev-list", "--all").split("\n").includes(checkpoint));
    assert.equal(
      work("for-each-ref", "--format=%(refname)", "--contains", checkpoint),
      ref,
    );
    if (guarded) {
      assert.throws(() => remove(first, start), /worktree refs/);
      assert.equal(work("rev-parse", ref), checkpoint);
      // Explicit fixture recovery after inspection, outside the removal guard.
      git("branch", "saved-checkpoint", checkpoint);
      assert.equal(git("rev-parse", "refs/heads/saved-checkpoint"), checkpoint);
      work("update-ref", "-d", ref, checkpoint);
      remove(first, start);
    } else {
      git("worktree", "remove", "--", path);
    }
    assert(!existsSync(admin));
    assert.equal(git("rev-parse", first), start);
    assert.equal(
      git("rev-list", "--all").split("\n").includes(checkpoint),
      guarded,
    );
    assert.equal(git("cat-file", "-t", checkpoint), "commit");
  });
}

await test("recheck after a clean preview when the accepted ref or files change", (t) => {
  const { git, work, path, start, create, ready, advance } = lab(t);
  create();
  ready(first, start);
  put(join(path, "cache/late"), "keep");
  assert.throws(() => advance(start, start), /dirty/);
  git("switch", entry);
  git("commit", "--allow-empty", "-m", "Concurrent acceptance");
  assert.throws(() => advance(start, start), /entry moved/);
  assert.equal(work("branch", "--show-current"), first);
  assert.equal(read(join(path, "cache/late")), "keep");
  assert.equal(git("branch", "--list", second), "");
});

await test("an empty interrupted merge and hidden edits both evade status", (t) => {
  const { git, work, start, path, create, advance } = lab(t);
  create();
  git("commit", "--allow-empty", "-m", "Empty");
  work("merge", "--no-ff", "--no-commit", "main");
  assert.equal(work("status", "--porcelain", "--ignored"), "");
  assert.throws(() => advance(start, start), /unfinished/);
  assert.equal(work("rev-parse", "MERGE_HEAD"), git("rev-parse", "main"));
  work("merge", "--abort");
  work("update-index", "--skip-worktree", "rules");
  put(join(path, "rules"), "hidden");
  assert.equal(work("status", "--porcelain", "--ignored"), "");
  assert.throws(() => advance(start, start), /index flags/);
  assert.equal(read(join(path, "rules")), "hidden");
});

await test("stop on locked or stale registrations, repair a known move and retry", (t) => {
  const { git, path, start, create, remove, ready, run } = lab(t);
  create();
  git("worktree", "lock", "--reason", "busy", path);
  assert.throws(() => remove(first, start), /registration/);
  assert.throws(() => git("worktree", "remove", path), /locked/);
  git("worktree", "unlock", path);
  const moved = path + "-moved";
  renameSync(path, moved);
  assert.throws(() => create(), /stale registration/);
  const preview = run("/usr/bin/git", [
    "worktree",
    "prune",
    "--dry-run",
    "--verbose",
    "--expire=now",
  ]);
  assert.equal(preview.status, 0);
  assert.match(preview.stderr, /Removing/);
  git("worktree", "repair", moved);
  git("worktree", "move", moved, path);
  ready(first, start);
  remove(first, start);
  assert.throws(() => create(), /already exists/);
  git("worktree", "add", "--", path, first);
  ready(first, start);
});

await test("only assigned IDs can select paths, and redirected paths stop before add", (t) => {
  const { git, path, parent, root, create } = lab(t);
  function select(id: string) {
    assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(id, "blue", "unassigned");
    return join(parent, id);
  }
  assert.equal(select("blue"), path);
  for (const id of [
    "../blue",
    path,
    "-f",
    "a:b",
    "C:\\tmp",
    "Blue",
    "blue\n",
    "blue;echo",
    "red",
    "con",
  ]) {
    assert.throws(() => select(id));
  }
  const target = join(root, "outside");
  mkdirSync(target);
  symlinkSync(target, path);
  assert.throws(() => create(), /link/);
  renameSync(parent, parent + "-original");
  symlinkSync(target, parent);
  assert.throws(() => create(), /redirected parent/);
  assert(!existsSync(join(target, "blue")));
  assert.equal(git("branch", "--list", first), "");
});

await test("argv preserves shell text but Git still parses options and pathspecs", (t) => {
  const { git, repo } = lab(t);
  const name = "$(touch marker)";
  put(join(repo, name), "literal");
  git("add", "--", name);
  assert(!existsSync(join(repo, "marker")));
  assert.equal(git("ls-files", "--", name), name);
  assert.throws(
    () => git("ls-files", "--error-unmatch", "absent"),
    /did not match/,
  );
  assert.equal(git("ls-files", "--", "--error-unmatch", "absent"), "");
  assert.equal(git("ls-files", "--", ":(glob)r*"), "rules");
  assert.equal(git("--literal-pathspecs", "ls-files", "--", ":(glob)r*"), "");
});

await test("separate HEAD, index and worktree refs still share config, objects and ordinary refs", (t) => {
  const { git, work, path, repo, start, create } = lab(t);
  create();
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(work("branch", "--show-current"), first);
  put(join(path, "rules"), "changed");
  work("add", "rules");
  assert.equal(git("show", ":rules"), "start");
  assert.equal(read(join(repo, "rules")), "start");
  const blob = work("rev-parse", ":rules");
  assert.equal(git("cat-file", "blob", blob), "changed");
  work("update-ref", "refs/tags/shared", start);
  assert.equal(git("rev-parse", "refs/tags/shared"), start);
  work("update-ref", "refs/worktree/private", start);
  assert.equal(work("rev-parse", "refs/worktree/private"), start);
  assert.equal(git("for-each-ref", "refs/worktree/private"), "");
  work("config", "--local", "lab.label", "shared");
  assert.equal(git("config", "lab.label"), "shared");
  git("config", "extensions.worktreeConfig", "true");
  work("config", "--worktree", "lab.label", "blue");
  assert.equal(work("config", "lab.label"), "blue");
  assert.equal(git("config", "lab.label"), "shared");
  work("config", "--local", "lab.label", "changed");
  assert.equal(git("config", "lab.label"), "changed");
});

await test("a shared post-checkout hook runs in the operator checkout, and a failed add can leave state", (t) => {
  const { git, work, repo, root, parent, start, create, run } = lab(t);
  create();
  const hook = work(
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "hooks/post-checkout",
  );
  assert.equal(hook, join(repo, ".git/hooks/post-checkout"));
  const marker = join(root, "hook-ran");
  put(hook, '#!/bin/sh\npwd > "$HOME/../hook-ran"\nexit 1\n', 0o700);
  const branch = "work/001/red/01";
  const red = join(parent, "red");
  const failed = run("/usr/bin/git", [
    "worktree",
    "add",
    "-b",
    branch,
    red,
    start,
  ]);
  assert.equal(failed.status, 1);
  assert.equal(read(marker).trim(), red);
  assert.equal(git("-C", red, "rev-parse", "HEAD"), start);
  assert.equal(git("-C", red, "branch", "--show-current"), branch);
  assert.equal(run("/usr/bin/git", ["switch", entry]).status, 1);
  assert.equal(read(marker).trim(), repo);
  assert.equal(git("branch", "--show-current"), entry);
  assert.equal(work("branch", "--show-current"), first);
});

await test("attributes select a configured checkout filter even with hooks disabled", (t) => {
  const { git, work, repo, root, create, parent } = lab(t);
  create();
  const marker = join(root, "filter-ran");
  put(join(repo, ".gitattributes"), "rules filter=lab\n");
  git("add", ".gitattributes");
  git("commit", "-m", "Fixture attributes");
  git("worktree", "add", "--detach", join(parent, "control"), "main");
  assert(!existsSync(marker));
  work(
    "config",
    "--local",
    "filter.lab.smudge",
    'printf ran > "$HOME/../filter-ran" && cat',
  );
  git(
    "-c",
    "core.hooksPath=/dev/null",
    "worktree",
    "add",
    "--detach",
    join(parent, "filtered"),
    "main",
  );
  assert.equal(read(marker), "ran");
});

await test("only dummy credentials reach a synthetic child and a local Git helper", (t) => {
  const { run, git, work, home, root, path, create } = lab(t);
  create();
  const config = join(home, "gh");
  const socket = join(home, "agent-placeholder");
  put(join(config, "hosts.yml"), "dummy");
  put(socket, "dummy");
  const check = join(root, "check");
  put(
    check,
    `#!/bin/sh
test "$GH_TOKEN" = dummy && test "$GITHUB_TOKEN" = dummy &&
test -r "$GH_CONFIG_DIR/hosts.yml" && test -r "$SSH_AUTH_SOCK"
`,
    0o700,
  );
  const dummy = {
    GH_TOKEN: "dummy",
    GITHUB_TOKEN: "dummy",
    GH_CONFIG_DIR: config,
    SSH_AUTH_SOCK: socket,
  };
  assert.equal(run(check, [], dummy).status, 0);
  for (const name of Object.keys(dummy)) {
    assert.equal(run("/usr/bin/printenv", [name]).status, 1);
  }
  const helper = join(root, "dummy-helper");
  put(
    helper,
    '#!/bin/sh\nprintf "username=fixture\\npassword=dummy\\n"\n',
    0o700,
  );
  git("config", "--local", "credential.helper", helper);
  assert.equal(work("config", "credential.helper"), helper);
  const args = ["credential", "fill"];
  const request = "protocol=https\nhost=fixture.invalid\n\n";
  const reply = run("/usr/bin/git", ["-C", path, ...args], {}, request);
  assert.equal(reply.status, 0);
  assert(reply.stdout.includes("password=dummy\n"));
  const blocked = run(
    "/usr/bin/git",
    ["-C", path, "-c", "credential.helper=", ...args],
    {},
    request,
  );
  assert.equal(blocked.status, 128);
  assert.equal(blocked.stdout, "");
});

await test("compare same-user clone and restricted mounts using existing bubblewrap", (t) => {
  const { git, repo, root, path, home, parent, run, create, start } = lab(t);
  create();
  const clone = join(root, "clone");
  git("config", "lab.operator", "shared");
  git("clone", "--no-local", "--template=", repo, clone);
  assert.equal(
    git("-C", clone, "config", "--get-regexp", "^remote\\.origin\\.url$"),
    "remote.origin.url " + repo,
  );
  assert.equal(
    run("/usr/bin/git", ["-C", clone, "config", "lab.operator"]).status,
    1,
  );
  git("-C", clone, "branch", "clone-only");
  assert.equal(git("branch", "--list", "clone-only"), "");
  assert(!existsSync(join(clone, ".git/objects/info/alternates")));
  put(join(clone, "new"), "clone only");
  const blob = git("-C", clone, "hash-object", "-w", "new");
  assert.equal(git("-C", clone, "cat-file", "blob", blob), "clone only");
  assert.equal(run("/usr/bin/git", ["cat-file", "-e", blob]).status, 1);

  const targets = [
    join(repo, ".git/config"),
    join(repo, "node_modules/kit/index.js"),
    join(parent, "red/file"),
    join(home, "dummy-credential"),
  ];
  for (const target of targets.slice(1)) put(target, "dummy");

  // Fixed test invocation only. No host home, network, agent socket or operator mount.
  function restricted(dir: string, ...command: string[]) {
    return run("/usr/bin/bwrap", [
      "--unshare-all",
      "--die-with-parent",
      "--new-session",
      "--ro-bind",
      "/usr",
      "/usr",
      "--symlink",
      "usr/bin",
      "/bin",
      "--symlink",
      "usr/lib",
      "/lib",
      "--symlink",
      "usr/lib64",
      "/lib64",
      "--dev",
      "/dev",
      "--bind",
      dir,
      dir,
      "--chdir",
      dir,
      "--",
      ...command,
    ]);
  }
  const rev = ["/usr/bin/git", "rev-parse", "HEAD"];
  const linked = restricted(path, ...rev);
  assert.equal(linked.status, 128);
  assert.match(
    linked.stderr,
    /gitfile does not point to a valid repository|not a git repository/,
  );
  const independent = restricted(clone, ...rev);
  assert.equal(independent.status, 0, independent.stderr);
  assert.equal(independent.stdout.trim(), start);
  assert.equal(restricted(clone, "/usr/bin/git", "branch", "inside").status, 0);
  assert.equal(git("-C", clone, "rev-parse", "inside"), start);
  for (const target of targets) {
    for (const dir of [path, clone]) {
      for (const flag of ["-r", "-w"]) {
        assert.equal(
          run("/usr/bin/env", ["-C", dir, "/usr/bin/test", flag, target])
            .status,
          0,
        );
      }
    }
    assert.equal(restricted(clone, "/usr/bin/test", "-e", target).status, 1);
  }
});
