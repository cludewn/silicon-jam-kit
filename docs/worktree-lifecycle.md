# Competition worktree lifecycle

[Issue #15](https://github.com/cludewn/silicon-jam-kit/issues/15) evaluates one directory per Jam and Entry, reused across Stages. **Keep linked worktrees for trusted workspace management only. Reject direct use of an operator-linked worktree by an untrusted agent.** In this experiment a checkout from the operator directory ran a hook shared with the Entry. Hiding the operator repository broke Git in the linked checkout. An independent clone inside a restricted environment retained working Git and lost access to the four operator and peer targets we tested.

This is an M1 recommendation. Deployment remains blocked until the chosen environment protects the operator and other Entries, including during handoff. The experiment adds no CLI or agent launcher.

## Reproduce

From the Kit root on Linux or WSL, follow the [pinned setup](../CONTRIBUTING.md#development-setup). Use a non-root account, a private writable and executable scratch area under `/tmp`, Git with worktree support, GNU coreutils and bubblewrap with user namespaces enabled. The mount test assumes the Ubuntu x86-64 layout under `/usr`. It fails if the isolation tool cannot run. Do not relax host security settings to make it pass.

```sh
node --version
pnpm --version
git --version
bwrap --version
pnpm install --frozen-lockfile
node --test tests/worktree-lifecycle.ts
pnpm check
```

The [standalone tests](../tests/worktree-lifecycle.ts) run separately from cross-platform Vitest, following the [Entry integration experiment](entry-integration.md). The file participates in lint, format and type checks. Each test creates and tears down a private temporary directory. The Git operations use synthetic SHA-1 repositories with fixed identities and dates, empty templates, a fresh home, no system or global Git config, no inherited agent environment and only local file transport. No repository, credentials or Entry input is accepted from the caller. The only executable fixtures are fixed local probes. The helper speaks to Git over standard streams without contacting a service.

**Measured on WSL2 Ubuntu**, kernel 6.6.87.2, Git 2.56.0, bubblewrap 0.9.0, Node.js 26.15.1 and pnpm 12.30.1. All 29 tests passed with the review changes applied locally to `072b2bb7007728b5f7d0288e17efb523cf9d8f3f`. This includes the original 21 tests and four pairs of Git controls and guarded operations. The permission test needs an unprivileged user subject to Unix mode bits. The FIFO test uses `/usr/bin/mkfifo`. The five sections below cover the five acceptance criteria in issue order.

## 1. Lifecycle and recovery

The initial topology was `operator/` on main and its sibling `operator-worktrees/001/blue/` on `work/001/blue/01`. The fixture models a trusted acceptance record separately from mutable refs. It verifies the full commit ID and current `entry/001/blue` tip before preparing a Stage.

```text
Jam start                   be5865c1acdebdc0e48e1cd974bd9c0bb7cbf405
Stage 01 work               d796a07e8b4dc64b4d75ac6bddf6edbdfc3cae18
Accepted merge (start, work) 7543001c395b599a1f05fab0f26c83406afb1cb3
```

| Case                 | Observed outcome                                                                                                                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start and retry      | `worktree add -b` from Jam start created one checkout. Repeating preparation verified the existing checkout.                                                                                                                              |
| Advance              | Main gained feedback. Stage 02 started on the exact two-parent acceptance, without the feedback file. The directory and Git administration path stayed the same. Repeating the switch request reused Stage 02.                            |
| Rejection            | After a rejected first Stage, Stage 02 started at Jam start. After a rejected second Stage, Stage 03 restored the accepted Stage 01 content. Both rejected tips remained on their old branches.                                           |
| Wrong target         | A branch name, option, abbreviated ID, missing object, blob and moved Entry failed before creation. Wrong tip, detached HEAD, another checkout holding the next branch and a substituted clone stopped reuse or removal.                  |
| Local changes        | Each of unstaged, staged, untracked (newline in name), ignored dependency and ignored context blocked switching and removal. Contents and index were preserved. A file added after preview and a later ref change were caught on recheck. |
| Unsafe control       | Plain status missed both ignored cases. An ordinary switch carried an ignored dependency forward. Ordinary `worktree remove` then deleted it without force.                                                                               |
| Hidden state         | Status including ignored files was empty during an unfinished empty merge and with a modified skip-worktree file. Separate checks caught both. Only the known fixture merge was explicitly aborted.                                       |
| Lock or missing path | Git refused removal while locked. After unlocking and a simulated external move, stale registration blocked recreation. A dry-run prune identified the record. Repair at the known location followed by `worktree move` restored it.      |
| Retirement           | Checked removal deleted the checkout and registration, retaining the branch and tip. Blind recreation with `-b` failed. Explicit reattachment of the verified existing branch succeeded.                                                  |

### Review regressions

Run the paired cases in Bash from the Kit root. On Node.js 26.15.1 a filter matching no test names still exits 0 and reports the file as one passing test. The following check prints the TAP report and exits 0 only if Node succeeds and all eight cases pass, four per group.

```bash
(
  set -o pipefail
  node --test --test-reporter=tap --test-name-pattern='^(Git control|guarded):' tests/worktree-lifecycle.ts |
    awk '
      { print }
      /^ok [0-9]+ - Git control:/ { controls++ }
      /^ok [0-9]+ - guarded:/ { guarded++ }
      /^# tests 8$/ { total = 1 }
      /^# pass 8$/ { passed = 1 }
      END { exit !(controls == 4 && guarded == 4 && total && passed) }
    '
)
```

Each control deliberately bypasses the guard in a separate disposable repository. Against the original inspection code all four guarded cases failed with a missing expected exception. The old checks allowed the first three switches and the fourth removal. All eight cases now pass.

| Case                     | Git control on this host                                                                                                                                                                                   | Revised fixture                                                                                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unreadable directory     | Mode 000 hid a file. Status exited 0 with empty stdout and a permission warning on stderr. Switch succeeded. Removal exited 255 and left a partial checkout.                                               | Any diagnostic from an inspection stops the operation. Both switch and removal stopped with the original branch, registration and files intact.                                                 |
| Untracked FIFO           | Even status with ignored files reported nothing. The FIFO survived a switch and disappeared on ordinary removal.                                                                                           | A separate directory walk detected the FIFO by type without opening it. Both operations stopped and preserved it.                                                                               |
| `ident` attribute        | An equal-length edit from `$Id: original $` to `$Id: modified $` with a changed mtime normalized to the same `$Id$` blob. Status was empty. Switching to a pin without the file discarded the edit.        | The raw hash differed from the committed blob. Both operations stopped with the edited bytes intact.                                                                                            |
| Worktree-only checkpoint | Only `refs/worktree/checkpoint` referenced a new commit. Removal preserved the work branch but deleted the private ref. The commit disappeared from `rev-list --all` while `cat-file` could still read it. | Removal stopped. In a separate explicit recovery step the fixture saved the exact SHA on a shared branch, verified it and retired the private ref. After removal the commit remained reachable. |

### Recovery after incomplete removal

In the permission control, Git removed the registration and administrative directory despite the error. The checkout's `.git` file was gone, while `rules`, the inaccessible notes and the shared branch survived. The test restored access to its own directory in teardown to verify the notes. Which files survive can depend on deletion order. Never infer rollback from a nonzero exit or successful cleanup from a missing registration.

Stop all writers. Preserve the remaining directory and any surviving Git metadata in place. Do not retry deletion, prune, repair, reset or recreate at that path. Record the diagnostics and reconcile the physical path, registration, administrative links, refs and known SHAs from the trusted side. Have the owner secure a separate verified copy of recoverable data before attempting repairs. Untracked data may have no Git copy. Continue in a fresh isolated environment at the verified pin and a different path. Recover local work separately under explicit review.

### Limits of the checks

The fixture independently enumerates the filesystem and checks types with `lstat`. It compares regular files against the expected commit's recursive tree using literal paths, Git executable mode and `hash-object --no-filters`. It accepts only the small, ordinary UTF-8 file trees used here. Even legitimate checkout transformations such as ident expansion or line-ending conversion can fail strict byte comparison. It cannot prove the absence of concurrent replacement, mounted content or changes to filesystem metadata. **If independent inspection is incomplete or unsafe, preserve the existing workspace and use a fresh isolated one.** Do not fall back to Git status alone.

The original retirement check verified only the expected shared branch tip. The revised fixture also blocks removal on refs under `refs/worktree/`, `refs/bisect/` or `refs/rewritten/`. The checkpoint case tests the first namespace. Object availability immediately after removal gives no retention guarantee. Before real retirement, inventory all required history including detached work, pseudorefs and reflog-only commits. Resolve uncertainty before removal. With authorization, preserve required tips in durable, access-controlled refs or a verified backup and check reachability before and after retirement. The fixture does not audit all recovery sources, simulate garbage collection or authorize sharing private work.

### Proposed operating procedure

1. Establish exclusive access in a trusted environment. Confirm the repository, assignment, released Stage, previous outcome and accepted full SHA from trusted records. Use the pinned Jam start until first acceptance. Supply new context separately from main. Stop on unresolved outcomes or drift. Show the exact changes, require explicit approval and recheck immediately before writing.
2. Derive the external path and work branch from those IDs. Inspect `git worktree list --porcelain -z` from the operator side. Match the registration, physical path, Git links in both directions, common repository, symbolic branch and expected tip. The fixture knows its administrative name. A real implementation must resolve it from trusted metadata. A retry with existing work needs an independently verified base and expected tip. Preserve unknown work for inspection.
3. Require successful inspections with empty stderr, empty `git status --porcelain --untracked-files=all --ignored -z` output, ordinary index flags, no unfinished operation and an independent filesystem check before reuse, switch or removal. Check again after checkout. Verify history retention before retirement. Move aside or dispose of known generated context, caches and dependencies only after review and authorization. Regenerate context for the new Stage.
4. Create a new branch from the pin with `worktree add -b` or `switch --no-overwrite-ignore -c`. Verify the result even after an error. Never recover by resetting a branch, forcing removal, cleaning unknown files or pruning all stale records. Inspect a known move before repair. Keep successful Entries intact and reconcile failures individually.

These checks assume controlled metadata and a single writer. The lock test covers removal only. Rechecking catches changes between checks but cannot exclude a writer racing the operation.

## 2. Shared resources and credential exposure

| Probe              | Observed from the other checkout                                                                                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HEAD, files, index | The operator stayed on main with original file and index contents while the Entry staged a different blob.                                                                                                                        |
| Objects and refs   | The operator read the Entry's staged blob by ID before commit. Branches and a tag were visible across checkouts. A `refs/worktree/` ref was absent from the operator's ordinary ref listing.                                      |
| Config             | An Entry-local repository setting changed the operator's value. `extensions.worktreeConfig` allowed a distinct override and still allowed the Entry to write common config.                                                       |
| Hooks              | Both resolved the same default hook directory. The shared post-checkout marker recorded execution in a new Entry and in the operator checkout.                                                                                    |
| Environment        | An explicitly supplied dummy child environment exposed both token variables, a dummy gh configuration file and an SSH socket placeholder. The allowlisted child environment omitted all four variables.                           |
| Git authentication | With that clean environment, `git credential fill` in the Entry still obtained a dummy password via the common local helper. Resetting the helper list for this probe with prompting disabled returned exit 128 and empty stdout. |

Git documents [which refs and configuration are shared](https://git-scm.com/docs/git-worktree#_refs). Per-worktree names and configuration are useful for organization. They confer no access control.

## 3. Operator and agent responsibilities

- **Agent** develops and commits only in its assigned environment. Exclude operator files, other Entries, privileged sockets, host home, shared writable caches, SSH agent, gh state, credential helpers, signing keys and tokens. Restrict network and access to unrelated history. A clone can contain other branches and objects even when the original directory is inaccessible.
- **Operator** runs a protected CLI with trusted dependencies, Git executable, config and working directory. Keep setup privileges separate from routine repository-scoped Git and API access. Verify both authentication paths independently. A local operator ID selects assignments only. Require human confirmation of completion and exact destination before submission, push or PR creation.
- **Handoff** treats all agent output, including Git metadata, as untrusted. Never invoke privileged Git in an agent-controlled repository, even for status. Transfer only the intended history through a separately reviewed low-privilege process into a clean verification environment. Validate repository identity, base, head, scope across history, tree and file types without installing dependencies, running Entry code or importing agent configuration. Keep playtesting separate. The transfer mechanism remains open.

[Issue #13](competition-workflows/README.md) observed a passing status reused by another PR on the same head and a lost publication update. Reconcile live PR, base, head, acceptance and release state independently of status or site output. [Issue #14](entry-integration.md) showed that matching trees can conceal lost ignored files and that preserving history requires more than matching content. Keep publication in a separate trusted checkout and verify ancestry and trees against fixed records.

## 4. Unsafe inputs and unintended execution

- The fixture admitted only the assigned lowercase ID. Traversal, absolute and Windows-style paths, option-like text, shell punctuation, control characters, case changes and an unassigned ID were refused. A symlink at the target or a redirected parent stopped creation. An impostor clone with the same branch and tip failed the Git link check.
- With fixed executables and argument arrays, shell-looking text became a literal filename and created no marker. Git still interpreted an option before `--` and a glob pathspec after it. Literal pathspec mode prevented the latter match. Derive refs and paths internally, bound inputs, output and runtime, and control cwd, environment, Git transport and repository identity. Never accept command strings or arbitrary configuration from competition data.
- A failing post-checkout hook returned exit 1 from both add and switch. The new checkout and branch existed and the operator branch had already changed. Inspect actual state after failure. Resolve the trust problem before retrying.
- A tracked attribute selected no executable on its own in the control. After the Entry configured a common smudge driver, checkout ran the marker even with hooks disabled. Protect all configuration sources and external drivers. Do not silently disable normal signing or user policy. See [Git's security guidance](https://git-scm.com/docs/git#_security) and [filter drivers](https://git-scm.com/docs/gitattributes#_filter).

## 5. Alternatives and remaining gates

| Environment                       | Measured benefit                                                                                                                                                           | Observed limit                                                                                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linked worktree                   | Shared objects and refs, separate index, cheap in-place Stage changes                                                                                                      | Same-user read and write permission on all four targets. Mounting only the linked checkout broke Git with exit 128 because its gitfile pointed outside. |
| Separate `clone --no-local`       | No inherited local setting or alternates. A new branch and new blob stayed local to the clone.                                                                             | The same OS user retained read and write permission on all four targets. The clone also recorded its source path.                                       |
| Independent clone with bubblewrap | With isolated namespaces, read-only `/usr`, a private device view and only the clone bound writable, Git resolved HEAD and created a branch. All four targets were absent. | Only this mount layout and fixed commands were tested. A separate clone needs its own storage, synchronization and trusted handoff.                     |

The four synthetic targets were operator Git configuration, an operator CLI dependency, another Entry's file and a dummy credential file. The controls used permission tests, without modifying the targets. The [bubblewrap security model](https://github.com/containers/bubblewrap#sandbox-security) depends on the selected policy. The limited filesystem visibility observed here leaves containment of hostile processes unproven.

Before adopting an execution environment, verify real agent compatibility, isolation of credentials and process access, network and resource limits, and an authenticated handoff preserving accepted history. Test races, path replacement, case and Unicode collisions, Windows junctions and reserved names, nested repositories, submodules, additional interrupted Git states and recovery across machines. No real authentication, SSH socket, keychain, remote write, GitHub policy, production CLI, agent workload, native Windows or macOS run was involved. If isolation or provenance cannot be established, stop before exposing operator authority.
