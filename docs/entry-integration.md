# Entry integration and history preservation

[Issue #14](https://github.com/cludewn/silicon-jam-kit/issues/14) tests local Git operations for a competition repository. **Recommend an octopus merge for two or more independent, pending Entries**, followed by a reviewed merge commit into `main`. Require both the expected history and the expected tree. In this experiment a clean merge produced the wrong project, and a squash produced the right files while losing all three accepted tips from its ancestry.

## Reproduce

Run from the Kit root on Linux or WSL with the [pinned tools](../CONTRIBUTING.md#development-setup), Git supporting SSH signing and the octopus and ort strategies, and OpenSSH with Ed25519 support. The fixture uses executables from `/usr/bin:/bin` and needs a writable `/tmp` with Unix file modes.

```sh
node --version
pnpm --version
git --version
ssh -V
pnpm install --frozen-lockfile
node --test tests/entry-integration.ts
pnpm check
```

Run [the integration tests](../tests/entry-integration.ts) explicitly. The cross-platform Vitest suite in `pnpm check` excludes this standalone Node test, which still goes through lint, formatting and type checks.

Each test creates a private directory under `/tmp`, initializes a fresh SHA-1 repository with no template or remote, and removes the directory during teardown. Child processes receive an isolated home and a fixed environment without system or global Git config, inherited Git variables or an SSH agent. The signing test generates a disposable key and allowed signers file outside the worktree and configures only the temporary repository. Identities and trailers are synthetic. All Entry files are inert fixtures. The experiment takes no repository or Entry arguments.

## Observations

On WSL Ubuntu with Git 2.56.0, OpenSSH 9.6p1, Node.js 26.15.1 and pnpm 12.30.1, all 13 tests passed after the worktree fixes below. The following IDs identify the original eight-test run on Kit baseline `db4b7e829220db338a3d124e5957770759e529e2`. Timestamps and fresh keys change commit IDs on reruns. Compare parent relationships within a run and tree IDs across runs.

```text
Octopus parents in order
main   42998a0952a7616ca6304aea844ba02ff384edf2
a      3dc74bc9dcdbd00c8deec5548cc025368486f2c3
b      6dcc68567aa9995bf8c7836e1fc01cf4affbf77a
c      56aac9daa01450e85c4b7e04acf57a89a34ae2ca

Published commit   30ec4dbbadac06973b84384d441f093a9b97a7e7
Expected, staged, integrated and published root
                   81f70c4deaa42556afc24c5f315baa74b6e2826a
```

Each Stage started at the previous acceptance or Jam start and ended with a two-parent `--no-ff` merge into its Entry. Entry A had two Stages, B and C one each. After pinning the final acceptance commits, the test advanced C's branch with unaccepted work and advanced main with feedback. The four-parent merge included the feedback and excluded C's later commit. A local two-parent merge from the publication branch into main modeled the final PR.

All **8 of 8 original commits** remained reachable from the published commit. The test checked each parent list during setup, then compared the complete `git cat-file commit` output before and after publication. This covers parent order, author, committer, timestamps, messages, trailers and embedded signatures. All four development commits retained their distinct author and committer fields and one `Co-authored-by` trailer each. All four passed `git verify-commit` both times. Stage merges carried no co-author trailer. The fixture signer was the committer. This establishes local signature preservation only.

| Case                                 | Observed result                                                                                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No targets or all already integrated | No merge. An empty list created no publication branch. Repeating after publication left main unchanged.                                                                                                            |
| One pending Entry                    | Explicit `--no-ff -s ort` retained two parents even when fast-forward was possible.                                                                                                                                |
| Mixed ancestry                       | A matched main exactly. Only B became a new parent. Changing A's integrated files caused rejection despite ancestry.                                                                                               |
| Retry before publication             | Matching parents and trees allowed reuse of the exact candidate SHA. A stale branch was preserved and rejected.                                                                                                    |
| Main advanced                        | A stale base stopped integration. Rebuilding on a fresh branch retained the new feedback file.                                                                                                                     |
| Occupied project                     | Preflight refused an extra file under A on main. Bypassing the guard produced a successful octopus merge with a different project tree.                                                                            |
| Invalid inputs                       | Duplicate Entry, branch name, missing object and unrelated history were refused.                                                                                                                                   |
| Out-of-scope history                 | Changes to rules, a sibling with a matching name prefix, a private Entry path and a workflow were detected even after reversion. Moving rules into the project also failed.                                        |
| Candidate changes                    | Content, an extra file and executable mode changes failed project checks. Removing a submission or altering shared rules failed the root check.                                                                    |
| Interrupted operation                | A clean merge paused before commit was rejected on retry even with the right index tree. Aborting and rebuilding on a fresh branch succeeded. An unrelated staged file also blocked integration and was preserved. |

### Worktree and retry regressions

All five new cases failed before the fix. An independent review also reproduced these results. The pre-fix commit `769172ff21f6000266a94ff2a55cbd15d8c0229f` was a local commit that was never published and cannot be fetched from the public repository.

In the first three cases, a local file containing `keep me` matched a rule in `.git/info/exclude`. Plain `git status --porcelain` reported no changes. The expected tree still matched after Git overwrote the file, so the tree check alone could not detect the loss.

| Operation                                                   | Before the fix                                         | After the fix                                                                                                                                    |
| ----------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Single Entry and two-Entry octopus (two tests)              | Both replaced A's ignored project file with `01`.      | Both stopped before branch creation and preserved `keep me`.                                                                                     |
| Switch from an older checkout to a new branch based on main | The switch replaced ignored feedback with `from main`. | The original branch, HEAD and file contents were unchanged.                                                                                      |
| Empty list and all pins integrated (two tests)              | Both returned success with an unfinished merge.        | Both rejected the retry, preserved `MERGE_HEAD` and returned the base after an explicit abort. Both also rejected and preserved a staged change. |

The retry tests merge an empty commit with `--no-ff --no-commit`. The index matches HEAD, so only checking file changes would miss the interrupted operation.

Integration checks for `MERGE_HEAD` and requires empty output from `git status --porcelain --untracked-files=all --ignored -z` before any early return or branch switch. It repeats the checks after switching and before merging. Both Git operations also request `--no-overwrite-ignore`. These checks assume exclusive access throughout the operation.

### Conflict and recovery

A deliberately invalid C commit overwrote A's file. Preflight rejected it. Two control branches bypassed that check to test actual Git failure behavior with the same three inputs in different orders.

| Merge order     | Exit | `MERGE_HEAD` | Unmerged index entries | Recovery observed                                |
| --------------- | ---: | ------------ | ---------------------- | ------------------------------------------------ |
| A, invalid C, B |    2 | Absent       | No                     | Git left a clean checkout. No abort needed.      |
| A, B, invalid C |    1 | Present      | Yes                    | `git merge --abort` restored the clean checkout. |

Both attempts left HEAD and main at the original base. A fresh candidate built from the three previously accepted pins passed. C's branch still pointed to the invalid commit, which remained outside the candidate's ancestry. No conflict resolution or change to the accepted projects was necessary.

Treat any failed command or failed invariant as a stop. Inspect HEAD, `MERGE_HEAD`, `git ls-files -u` and worktree status. Abort only a known, isolated merge started from a clean state. If ownership or recovery is uncertain, preserve the checkout for inspection. Never reset user work, edit an Entry to fit, or silently drop a conflicting pin. Reconfirm the authoritative acceptance records before retrying. If the accepted inputs themselves conflict, escalate for review.

### Alternatives

A separate run within the suite compared the same three pins from Jam start without feedback. All four tips had root `d00d2c08cc24c0d282ca1ba532dd64dbcd52aeb9`. Counts use `git rev-list --count --first-parent` from Jam start to each strategy's tip, excluding any later publication PR.

| Strategy                                       | New first-parent commits | Reachable accepted tips | Trade-off                                                                    |
| ---------------------------------------------- | -----------------------: | ----------------------: | ---------------------------------------------------------------------------- |
| Octopus on a temporary branch                  |                        1 |                     3/3 | One reviewable aggregate with explicit parents.                              |
| Sequential merge commits on a temporary branch |                        3 |                     3/3 | Retains one final PR and isolates each step. Check every intermediate state. |
| Individual merges into main                    |                        3 |                     3/3 | Models separate PRs. Main had partial results twice.                         |
| Squash of the aggregate                        |                        1 |                     0/3 | Fails history preservation.                                                  |

Prefer sequential temporary merges if multi-parent merges are unsuitable for the tooling. Consider separate reviewed Entry PRs only if partial publication is acceptable. Neither alternative relaxes validation or resolves an invalid input. Squashing and rewriting the original commits are incompatible with the required ancestry.

## Recommended procedure and limits

Production integration must use a fresh, dedicated, isolated environment with trusted Git configuration and exclusive write access for each attempt. Keep operator and Entry development checkouts untouched. A status check cannot prevent a concurrent writer from creating files after inspection. On retry, validate the existing candidate and inspect any interrupted checkout separately before deciding how to recover.

1. Freeze the trusted Jam start, current main, ordered Entry IDs and full accepted commit IDs. Validate each Stage boundary against acceptance records. The fixture constructs those records locally and assumes trusted IDs. For every commit in `start..accepted`, including side branches, inspect the first-parent diff with `--no-renames --name-only -z`. The fixture allows only each Entry's own `project/` and two-digit `submissions/NN.json` paths.
2. Skip reachable pins only when their entire Entry trees still match. For pending Entries require a unique common base at Jam start and an unoccupied Entry root. Build the expected root independently with `git read-tree` on main in a separate index, `read-tree --prefix` for each pending Entry subtree and `write-tree`.
3. On an isolated branch use `git merge --no-ff --no-commit -s octopus` with the pending SHAs, selecting the single or empty case above as needed. Compare the index tree before committing. Check exact ordered parents, ancestry, each project tree ID and the entire root after committing and before reuse. Recheck the trusted base and accepted set immediately before publication. On drift, stop and revalidate from the new state.
4. Preserve the final merge boundary and verify reachability and content again on main before retiring source branches. Any authorized publication data needs its own validated contribution to the expected tree. The experiment adds no results or judgments.

These are proposed guards for a future implementation. The fixture assumes complete, controlled histories, simple paths, one writer and trusted Git tooling. It does not validate hostile repositories, file types, path aliases, platform differences, resource limits or concurrent ref changes. A production design still needs trusted acceptance provenance, protected checks tied to the exact base and head, and recovery from partial remote operations. See the [competition workflow findings](competition-workflows/README.md). GitHub rules, PR behavior, hosted signature display and the policy for results when no Entry qualifies remain outside this local experiment.
