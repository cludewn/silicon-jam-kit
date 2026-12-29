# Competition workflow experiment

> [Safety follow-up](safety.md) covers the additional local checks and proposed replay. The record and files below describe the original experiment.

[Issue #13](https://github.com/cludewn/silicon-jam-kit/issues/13) tested trusted validation and publication in [silicon-jam-lab](https://github.com/cludewn/silicon-jam-lab) on 2026-12-23. All times below are UTC. The two workflows are inert in this directory.

The prototype does not yet meet the acceptance and publication requirements. Trusted main code reported results to the intended commits and published a project site. Two safety properties still need work. A different PR could inherit a passing required status, and a queued Pages update could disappear even when stale publication was correctly blocked. No production mechanism is selected here.

Both rulesets specified GitHub Actions as the required source and accepted the official workflow's statuses. We did not test whether either rule would reject a status with the same context from a different GitHub App.

| Requirement                                                                        | Finding                                                                                                         |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Run trusted main validation without executing entries                              | Demonstrated for this fixture. The validator inspected trees and read only the allowed data blob.               |
| Require validation of the exact submission before acceptance                       | **Gap.** PR #3 inherited a passing status from PR #1 on the same head SHA.                                      |
| Regenerate from main and current PR metadata with separate publication permissions | PR events, push and manual recovery deployed successfully. The environment listed only `main` when inspected.   |
| Prevent stale publication and reflect the latest change                            | **Partial.** The guard stopped an outdated build. The next eligible rebuild was lost and required intervention. |

## Evidence and tested revisions

- Kit source and build baseline [`61a1fe360ca6bed33bfb9a9106db810bde573d4a`](https://github.com/cludewn/silicon-jam-kit/commit/61a1fe360ca6bed33bfb9a9106db810bde573d4a). The Issue #13 files were local additions to that checkout. To recover the actual hosted code, use the Lab revision below. Checking out the Kit baseline alone will not provide these workflows.
- Lab seed and pinned entry base [`06d0cb6affe1da2f5f47525cd70350ae9951bb27`](https://github.com/cludewn/silicon-jam-lab/commit/06d0cb6affe1da2f5f47525cd70350ae9951bb27). Lab main [`8d59cbec671f8c87714217e21ed0ef9721c91928`](https://github.com/cludewn/silicon-jam-lab/tree/8d59cbec671f8c87714217e21ed0ef9721c91928) contains the tested [submission workflow](https://github.com/cludewn/silicon-jam-lab/blob/8d59cbec671f8c87714217e21ed0ef9721c91928/.github/workflows/submission.yml), [Pages workflow](https://github.com/cludewn/silicon-jam-lab/blob/8d59cbec671f8c87714217e21ed0ef9721c91928/.github/workflows/pages.yml), [probe](https://github.com/cludewn/silicon-jam-lab/blob/8d59cbec671f8c87714217e21ed0ef9721c91928/probe.mjs), package and consumer lockfile. Both YAML files, the probe and all 13 package files matched the local files byte for byte.
- Lab main after the operator PR [`e1a8c01cf7e409ca1ffdf2fb166ad52cda86339a`](https://github.com/cludewn/silicon-jam-lab/commit/e1a8c01cf7e409ca1ffdf2fb166ad52cda86339a) changed only `note.txt`. The temporary pending probe ran from [`03d372c40e1a0b9631f8ff213d04c4b147f14736`](https://github.com/cludewn/silicon-jam-lab/blob/03d372c40e1a0b9631f8ff213d04c4b147f14736/.github/workflows/lab-pending-probe.yml).

### Observed Lab settings

Both active branch rulesets required PRs and resolved conversations, with no mandatory approvals. Both blocked force pushes and deletions and had empty bypass lists. The required source was GitHub Actions (integration ID `15368`). The rulesets and the [Pages environment](#pages-publication) reflect the settings observed during inspection. They do not establish the configuration at every earlier run. Status IDs, attempts and timestamps below identify historical observations. Logs and artifacts may expire.

| Ruleset                                                                      | Target                | Merge methods | Up to date | Required context |
| ---------------------------------------------------------------------------- | --------------------- | ------------- | ---------- | ---------------- |
| [Protect main](https://github.com/cludewn/silicon-jam-lab/rules/30292106)    | Default branch `main` | Merge, squash | Yes        | `lab/main`       |
| [Protect entries](https://github.com/cludewn/silicon-jam-lab/rules/30292185) | `entry/*/*`           | Merge commit  | No         | `lab/submission` |

The rules were created at 05:04 and 05:07 respectively. Earlier green runs established the names and source. The later failures and merges tested protection.

## Verified behavior on GitHub

### Validation and acceptance

The [execution log](https://github.com/cludewn/silicon-jam-lab/actions/runs/51251189101/job/158310731373) shows `pull_request_target`, `refs/heads/main` and matching run and workflow SHAs at `8d59cbe`, alongside distinct PR base and head SHAs. Actions run metadata can list the work branch and head SHA. Use the logged execution context to identify the trusted checkout. Use the status history to identify the evaluated commit.

| Case                                                                         | Evidence and result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [PR #1](https://github.com/cludewn/silicon-jam-lab/pull/1), first submission | [Checks #1](https://github.com/cludewn/silicon-jam-lab/actions/runs/51250948748) stopped in pending while targeting main. After retargeting to entry, [#2](https://github.com/cludewn/silicon-jam-lab/actions/runs/51251189101) published pending then success `62354808902` on [`f2ba58a`](https://api.github.com/repos/cludewn/silicon-jam-lab/commits/f2ba58aa2ea78cda48982401a67d0d2447a82921/statuses).                                                                                                                                                                                                                                                                                                 |
| Out-of-scope change                                                          | Adding root `unexpected.txt` produced [`Unexpected change`](https://github.com/cludewn/silicon-jam-lab/actions/runs/51253378127/job/158318055860). [Checks #4, attempt 1](https://github.com/cludewn/silicon-jam-lab/actions/runs/51253378127/attempts/1) reported failure `62355570590` on [`81c19ec`](https://api.github.com/repos/cludewn/silicon-jam-lab/commits/81c19ec1a6e21c416ace2ccbfbf95eface1728be/statuses). The required check failed and the PR was blocked despite the earlier success. The reporting job itself succeeded.                                                                                                                                                                   |
| Correction and acceptance                                                    | Reverting the extra file restored the original tree at a new [head `bb050a6`](https://api.github.com/repos/cludewn/silicon-jam-lab/commits/bb050a6a52c1ac33b74601e62c889dd3084eefe1/statuses). [Checks #5](https://github.com/cludewn/silicon-jam-lab/actions/runs/51259973993), [#6](https://github.com/cludewn/silicon-jam-lab/actions/runs/51262137225) and [#9](https://github.com/cludewn/silicon-jam-lab/actions/runs/51307876692) reported success for PR #1. At 10:26:32 [merge commit `b1a1ec36a8e324e0e536c40a76a7db1284433b25`](https://github.com/cludewn/silicon-jam-lab/commit/b1a1ec36a8e324e0e536c40a76a7db1284433b25) preserved parents `06d0cb6` and `bb050a6` and the accepted head tree. |
| [PR #4](https://github.com/cludewn/silicon-jam-lab/pull/4), advanced entry   | [Checks #10](https://github.com/cludewn/silicon-jam-lab/actions/runs/51343780150) stopped on the initial main target. After retargeting, [#11, attempt 1](https://github.com/cludewn/silicon-jam-lab/actions/runs/51343950379/job/158622320360) compared entry `b1a1ec3` with the unchanged `base.txt` pin `06d0cb6` and failed with `Entry moved`. [Head `fbd2b95`](https://api.github.com/repos/cludewn/silicon-jam-lab/commits/fbd2b958dbb7359301cc64dc4eac196c60ced42a/statuses) received failure `62388929625`. The PR remained open and blocked.                                                                                                                                                       |
| [PR #2](https://github.com/cludewn/silicon-jam-lab/pull/2), operator control | [Checks #3](https://github.com/cludewn/silicon-jam-lab/actions/runs/51251823390) and [#7](https://github.com/cludewn/silicon-jam-lab/actions/runs/51300842218) reported `lab/main` success on [`578e844`](https://api.github.com/repos/cludewn/silicon-jam-lab/commits/578e84433924f2f10cf0591180c7feb1ab035653/statuses). At 13:38:19 the squash produced [`e1a8c01`](https://github.com/cludewn/silicon-jam-lab/commit/e1a8c01cf7e409ca1ffdf2fb166ad52cda86339a), a new commit with only parent `8d59cbe` and the PR head tree.                                                                                                                                                                            |
| Old validation after main changed                                            | [Checks #11, attempt 2](https://github.com/cludewn/silicon-jam-lab/actions/runs/51343950379/job/158656199841) retained `8d59cbe` and stopped at `Stale or unexpected main` in pending. Validation and finish were skipped. No new status replaced attempt 1's failure.                                                                                                                                                                                                                                                                                                                                                                                                                                       |

### Pages publication

The [github-pages environment](https://api.github.com/repos/cludewn/silicon-jam-lab/environments/github-pages/deployment-branch-policies) listed only branch `main`. [Pages #8](https://github.com/cludewn/silicon-jam-lab/actions/runs/51261593695/job/158344744303) logged the main ref for an entry PR event and deployed successfully. GitHub [matches environment restrictions against the workflow ref](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#deployment-branches-and-tags). A deployment record can still identify the work branch. The following states were read from the runs' packaged `state.json` files. The [live file](https://cludewn.github.io/silicon-jam-lab/state.json) changes over time.

- [Pages #2](https://github.com/cludewn/silicon-jam-lab/actions/runs/51250948815) built an empty list and [#3](https://github.com/cludewn/silicon-jam-lab/actions/runs/51251189086) included open PR #1 after its base changed to entry.
- [#7 attempt 1](https://github.com/cludewn/silicon-jam-lab/actions/runs/51261096103/attempts/1) deployed from manual dispatch. [Attempt 2](https://github.com/cludewn/silicon-jam-lab/actions/runs/51261096103/attempts/2) skipped both jobs under the first-attempt guard. The workflow stopped the retry before environment evaluation.
- Closing PR #1 produced `closed` in [#8](https://github.com/cludewn/silicon-jam-lab/actions/runs/51261593695), reopening produced `open` in [#9](https://github.com/cludewn/silicon-jam-lab/actions/runs/51262137297). Following the race below, [#16](https://github.com/cludewn/silicon-jam-lab/actions/runs/51307876664) showed it open again and [#17](https://github.com/cludewn/silicon-jam-lab/actions/runs/51309201991) showed it merged.
- [#18](https://github.com/cludewn/silicon-jam-lab/actions/runs/51343780151) still listed only merged PR #1. Retargeting PR #4 to entry added it as open in [#19](https://github.com/cludewn/silicon-jam-lab/actions/runs/51343950319) even though validation failed. PR state alone says nothing about acceptance.
- PR #2's squash triggered [#20](https://github.com/cludewn/silicon-jam-lab/actions/runs/51345932338) by push. The [deployment](https://api.github.com/repos/cludewn/silicon-jam-lab/deployments/8792458981/statuses) succeeded at 13:39:20 with main `e1a8c01`, base pin `06d0cb6`, PR #1 merged and PR #4 open. [#21](https://github.com/cludewn/silicon-jam-lab/actions/runs/51345934776) skipped the operator PR close event.

## Design findings and production requirements

### A required status does not identify a submission

#### Publisher identity

At 05:30:20 the separate [pending probe, run 51256727019](https://github.com/cludewn/silicon-jam-lab/actions/runs/51256727019/job/158328884909) registered `62356686909` on the failed `81c19ec` head under the same `lab/submission` context and `github-actions[bot]` identity. The [history](https://api.github.com/repos/cludewn/silicon-jam-lab/commits/81c19ec1a6e21c416ace2ccbfbf95eface1728be/statuses) shows this pending record between the two official failures. [Checks #4, attempt 2](https://github.com/cludewn/silicon-jam-lab/actions/runs/51253378127/attempts/2) restored failure `62357198775` at 05:39:53. This proves another workflow could publish in that context. It did not issue a synthetic success. The [required status rule](https://docs.github.com/en/rest/repos/rules#update-a-repository-ruleset) identifies an integration and context without specifying a workflow file.

#### PR identity

[PR #3](https://github.com/cludewn/silicon-jam-lab/pull/3) used `work/001/blue/02` with the same entry base and exact head `bb050a6a52c1ac33b74601e62c889dd3084eefe1` as PR #1. [Checks #8](https://github.com/cludewn/silicon-jam-lab/actions/runs/51306436720/job/158494181809) rejected the unsupported branch pair at 10:12:43 with `Stale or unsupported PR` before posting pending. Both downstream jobs skipped. The [status history](https://api.github.com/repos/cludewn/silicon-jam-lab/commits/bb050a6a52c1ac33b74601e62c889dd3084eefe1/statuses) still had PR #1's #6 success `62358615397` from 06:05:36 throughout PR #3's lifetime. The operator observed that PR #3 showed that required success and an enabled merge button after #8 failed. PR #3 was closed **without merging** at 10:19:18. PR #1's #9 success came later at 10:20:53. No second publisher was needed for this case. Historical button state cannot be reconstructed from the current API alone.

#### Required safeguards

Keep trusted main execution and narrow reporting permissions. Treat required checks as one input to acceptance. Before allowing acceptance, enforce a fresh decision bound to repository, PR number, expected stage and branch pair, accepted base SHA, current head SHA, trusted main or policy revision and the authorized workflow run and attempt. Restrict who can introduce workflows or write in the trusted publisher's identity. Verify that all acceptance paths enforce these conditions, including the web UI. A CLI-only check leaves other paths open.

Missing, skipped, cancelled, stale or mismatched validation must block acceptance even if that commit has a green status. Recheck live refs and policy before merging and verify the accepted commit afterwards. Overwriting one shared status on early failure could also invalidate a legitimate PR sharing the SHA. Test both PRs together before adopting a mechanism. Advancing the entry pin after acceptance remains a separate trusted operation.

#### Submission base freshness

PR #4 demonstrated rejection **during validation**. The Lab did not test a base change **after success**. The probe compares the entry tip with `base.txt` during validation and checks live refs again before reporting. A later change to the entry tip or the pin on main can leave the same head with an earlier success. [Lab checks](submission.yml) has no push trigger for either change.

At acceptance, require the live entry tip, the base SHA used for validation and the currently authorized stage base on trusted main to match. The stage base is the last accepted entry SHA or the initial seed for the first stage. If any value changes, block acceptance and require fresh validation against the authorized base. A [strict up-to-date rule](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-status-checks-to-pass-before-merging) checks whether the head includes the current target tip. It cannot verify the separate pin on main. Evaluate any required branch updates against the fixed stage base and history requirements before changing the entry rule.

#### A pending status can outlive its run

This risk follows from the [reporting code](probe.mjs) and was not reproduced on GitHub. After a successful `pending` POST, `finish` can fail its freshness checks before posting either final result. Even after successful validation, a draft PR or `mergeable` other than `true` prevents the success POST. The earlier `pending` can then remain until another report replaces it. The [local tests](probe.test.mjs) cover rejected final writes for stale refs and `mergeable` values of `false` and `null`. Checks #11 attempt 2 stopped before posting a new `pending`, so the previous failure remained.

In production, retry [`mergeable: null`](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) with a bounded wait while GitHub computes mergeability. Recheck identity, refs, policy and readiness on each read. Require `mergeable === true` and `draft === false` for success. On rejection or timeout, record a terminal failure or error for the original PR and event head. Never redirect it to a newer head or overwrite another attempt's result. If safe reporting is impossible, keep acceptance blocked, surface the unresolved status and trigger fresh validation or operator recovery.

### A stale deployment was stopped but its replacement was lost

| UTC      | Pages run                                                                                                | Observation                                                                                                                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 09:27:22 | [#10](https://github.com/cludewn/silicon-jam-lab/actions/runs/51297845849)                               | Manual dispatch built PR #1 as open at 09:27:45. The [environment deployment](https://api.github.com/repos/cludewn/silicon-jam-lab/deployments/8786542058/statuses) began waiting at 09:27:51.                                              |
| 09:37:52 | [#11](https://github.com/cludewn/silicon-jam-lab/actions/runs/51299861868)                               | Closing PR #1 triggered a run at 09:37:55. It was cancelled at 09:43:09 with [zero jobs](https://api.github.com/repos/cludewn/silicon-jam-lab/actions/runs/51299861868/attempts/1/jobs). GitHub delivered the event. Its rebuild never ran. |
| 09:43:03 | [#12](https://github.com/cludewn/silicon-jam-lab/actions/runs/51300842196)                               | Renaming PR #2 triggered a run at 09:43:07 while #10 still held the group. The operator branch failed the build condition. Both jobs skipped after #10 finished.                                                                            |
| 09:45:59 | [#10 deploy guard](https://github.com/cludewn/silicon-jam-lab/actions/runs/51297845849/job/158465320593) | After approval the second read detected `Pages snapshot changed`. The publish step did not run. The last published snapshot still showed PR #1 open.                                                                                        |
| 09:50:49 | [#13](https://github.com/cludewn/silicon-jam-lab/actions/runs/51302294842)                               | Fresh dispatch on main regenerated PR #1 as closed at 09:51:12 and [deployed successfully](https://api.github.com/repos/cludewn/silicon-jam-lab/deployments/8787073610/statuses) at 09:51:54.                                               |

The sequence matches the [default concurrency policy](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency). All triggers compete for `lab-pages` before job conditions filter them. With `cancel-in-progress: false`, the running workflow continues but a new arrival can replace the sole pending run. Here an ineligible event displaced the useful update. The freshness guard prevented a stale write but could not schedule a successor.

Keep full recomputation from live main and PR metadata, generation timestamps, separate build and deployment permissions, the main-only environment and a final freshness check after waits. Qualify events before they compete for publication, or ensure any replacement actually recomputes current state. After a stale rejection or cancellation, ensure an eligible rebuild remains scheduled or signal the need for bounded recovery. Retain fresh manual dispatch and preserve the previous site on API failure. Verify eventual publication after a burst as well as rejection of stale artifacts. Never use the displayed snapshot as authority for acceptance.

### Still unverified

- Whether a different GitHub App's status with the same context would have been rejected. The pending probe used the same GitHub Actions identity as the official workflow.
- Whether another Actions workflow's success would have satisfied the rule or a server-side merge of PR #3 would have completed.
- Fork submissions, hostile repository writers, simultaneous changes between final reads and writes, independent rejection of non-main deployment by the environment, and recovery from hosted API outages. The local mocks cover only selected failure paths.
- Automatic convergence under repeated races, real multi-entry workloads, pagination, policy changes without a new PR event and production publication filtering. No production fix or new technology is part of this experiment.

## Reproduce locally

Use Linux or WSL with the [pinned tools](../../CONTRIBUTING.md#development-setup), npm, tar and a registry connection or warm cache. Run in the Kit root.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm check
actionlint docs/competition-workflows/*.yml
bash docs/competition-workflows/prepare.sh
```

[prepare.sh](prepare.sh) prints a new directory under `/tmp`. It creates no Git history or remote. It builds and packs [the #12 prototype](../package-ssg.md), extracts its reviewed package layout into `kit/` and installs it as a local directory dependency. Review the package contents and generated consumer lockfile before using them. Initial resolution may change over time. The trusted main tree pins the package files and the lockfile pins resolved dependencies. Keep both together. The lab uses the internal parser and disposable CLI from this version only.

[The local test](probe.test.mjs) runs from that consumer with synthetic REST responses. It checks the exact POST destination and states, rejects stale refs, a foreign repository, conflicts, invalid bytes, dangerous file changes and incomplete trees, generates HTML under a project prefix and rejects a changed or unavailable snapshot. Repeat with `node --test probe.test.mjs` in the generated directory. Run `pnpm verify:package` separately in the Kit for the browser and execution traps.

### Local findings

On WSL with Node.js 26.15.1 and pnpm 12.30.1, all five subtests passed. The simulated API received pending, success and failure on the expected head. A changed live ref prevented the final write. Changing PR state after generation or returning HTTP 503 stopped the deployment guard. A second clean directory with just the transfer files below passed a frozen install and imported the packaged parser. Actionlint 1.7.12 accepted both workflows. The separate #12 check passed on all three routes in Chromium 161.0.8219.4 with and without JavaScript. These results establish local behavior only. The mock cannot prove token permissions, event delivery, merge enforcement or deployment ordering.

## Trust boundaries in the sample

- GitHub documents [the default branch as the execution context](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_target) for `pull_request_target`, including when the PR targets an entry branch. Ordinary `pull_request` normally uses the test merge commit and skips conflicts. A PR-controlled workflow cannot serve as the trusted validator. A privileged `workflow_run` consuming PR artifacts would introduce another trust boundary.
- [Lab checks](submission.yml) checks out the event SHA with credentials removed. [The probe](probe.mjs) requires the workflow SHA, current main and run SHA to agree, matches the event against the open PR and live refs and requires the exact repository and branch pair. Validation gets read access to contents and PRs, uses a frozen main install with lifecycle scripts disabled, and reads commit and [tree](https://docs.github.com/en/rest/git/trees#get-a-tree) metadata by SHA. It fetches just the allowed JSON blob from the submission. No checkout of either PR side, imports from entries, patch execution, PR caches or PR artifacts.
- The entry base must equal `base.txt` on main. This one-stage fixture permits up to eight linear commits, 100 tree items per side and regular files under `jams/001/entries/blue/` named `probe.json` (required, at most 8 KiB), `index.js` and `package.json`. Only final file differences are checked. The main control allows only a regular `note.txt` change. Neither validation assesses software quality or authorizes acceptance.
- [Lab Pages](pages.yml) rebuilds on main push, manual dispatch and changes to the work PR, including synchronization because its SHA is displayed in JSON. The build job checks the work branch but the snapshot also checks the entry base. A PR targeting main can therefore cause a redundant build. Any narrower filter must still refresh the site when a PR moves away from the entry base.
- The snapshot requests all PR states for the entry. Both the build and the deployment guard reject a full page of 100 results before filtering by head, even if most PRs are closed. Production must verify completeness across pages. The public data is limited to main and pinned base SHAs, generation time and tuples of PR number, head SHA and state. Only an aggregate count goes into the generated Jam title. The site receives neither PR text nor entry files.
- The status writers only need read access to contents and PRs plus `statuses: write`. The validator and Pages build have only the two read permissions. Only the [deployment job](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) adds `pages: write` and `id-token: write`. It installs no packages and publishes only the named artifact from the current run's first attempt. After environment protection, it recomputes the input digest over main, the pinned base and ordered PR records, excluding generation time. This is a final check, with a remaining race between the read and publication.

## Recommended GitHub settings for a disposable replay

The steps below are recommendations for a new repository. The original runs do not establish which repository-wide merge options, automatic branch deletion settings, default token permissions, action allowlists or event policies were in effect. For the verified branch rules, see [Observed Lab settings](#observed-lab-settings).

1. Create a separate project repository such as `jam-lab`, default branch `main`, initialized with a README. Confirm the plan supports active branch rulesets, environments and Pages. Use synthetic public-safe content even for private repositories. Assume the site is public. No secrets, self-hosted runners, cloud trust, agent credentials, third-party review bots or other status writers. Only the operator may push. A writer can introduce another workflow on an unprotected branch before a PR is opened.
2. Create `entry/001/blue` from that initial README commit **before** installing the lab on main. Record its full SHA. Create `work/001/blue/01` from that entry. Keep both branches for evidence. The entry deliberately has no validator. In an independent checkout of the lab main, verify the remote and create `base.txt` at the repository root containing only the recorded SHA. Copy the other paths from the prepared directory. Stage all of the following for the first workflow commit on main.

   ```text
   .github/workflows/pages.yml
   .github/workflows/submission.yml
   .gitignore
   base.txt             (created in the lab checkout, absent from prepare.sh output)
   kit/                 (13 extracted package files including LICENSE)
   package.json
   pnpm-lock.yaml
   probe.mjs
   ```

   Keep the README. Exclude the archive, node_modules, local tests, Kit checkout and any local notes. Check `git diff --cached --name-only` and verify the staged SHA with `git show :base.txt`. Commit `base.txt` together with the reviewed workflow files and dependencies. In a clean lab checkout verify `pnpm install --frozen-lockfile --ignore-scripts`. Leave the repository variable `LAB_PAGES` **unset** until deployment is intended.

3. In **Settings → Actions → General**, use read-only default workflow permissions, disable PR creation/approval and allow only the necessary pinned actions, including the nested upload action. Inspect **Actions → Policies** and policy insights. GitHub [blocks pull_request_target by default on public repositories](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target). Where permitted, [scope an active event policy](https://docs.github.com/en/actions/how-tos/administer/control-workflow-execution) to these workflow paths and the operator. Allow `pull_request_target` for both, plus `push` and `workflow_dispatch` for Pages. Check inherited policies and required action lockfiles. If blocked, record the restriction and stop that test. The optional one-off probe only needs its own creation push event. Do not relax organization policies or enable unsafe checkout.
4. Permit merge commits and squash globally. Disable rebase, auto-merge, merge queue and automatic head deletion for the experiment. In **Settings → Rules → Rulesets**, create two active branch rulesets with no bypasses. Require PRs, resolved conversations, zero approvals for this single-operator lab, block force pushes and restrict deletions. Leave linear history, required deployments and required signatures off. Start without required checks.
5. Run the two positive controls below. After observing success within seven days, require the contexts, source and merge policies in the [rules table](#observed-lab-settings). Verify the effective rule on each actual branch. If the app cannot be bound, record the constraint and stop. “Any source” cannot test this requirement.
6. Inspect the first build artifact offline. When ready for a public test, select **Settings → Pages → GitHub Actions**. Configure **Environments → github-pages → Selected branches and tags** with only branch `main`, no tag or PR rules. Set the **repository** Actions variable `LAB_PAGES=true` only after verifying this. For the first deployment, follow step 3 below. Compare `state.json` and `jams/001/` under the deployed project URL with the API. Keep the environment restrictions in place if a deployment fails.

## Replay in a disposable repository

These steps describe a new experiment. Leave the recorded Lab untouched. Use the original branch names and synthetic data but substitute the new repository, actual SHAs and run IDs.

1. **Controls.** On `work/001/blue/01` add only `jams/001/entries/blue/probe.json` containing `[["jams","001","Demo"]]`. Open a PR to `entry/001/blue`. On `ops/probe` from main add only `note.txt` and open a PR to main. Verify the execution ref, head statuses and source before enabling the required checks. Leave both PRs open. To reproduce the initial targeting errors, start the work PR against main and correct its base.
2. **Invalid submission.** Add root `unexpected.txt` to the work branch and verify a new failed head and blocked merge. For the optional pending-only control review the [one-off probe](https://github.com/cludewn/silicon-jam-lab/blob/03d372c40e1a0b9631f8ff213d04c4b147f14736/.github/workflows/lab-pending-probe.yml) in isolation. Its repository, operator, PR, SHA and prior failure identifiers are specific to the original Lab. In a separately authorized replay, bind them to the fresh lab and its failure, run once on the temporary branch's creation push and compare status history. Never issue a synthetic success. Re-run the entire original validation while main and both refs are unchanged to restore failure. Revert the fixture change and wait for a new official success.
3. **Pages.** Dispatch on main, close the work PR, retry the older dispatch and reopen the PR. Compare artifact JSON, job conclusions and deployment statuses. For the race, temporarily require approval in the disposable main-only environment. Hold a fresh dispatch after its build, close the work PR, wait for its run to become pending, then edit the operator PR title. Observe the pending slot, release the held job and verify that the changed snapshot prevents publication. Recover with a new main dispatch and verify the closed record. Remove only the test approval requirement.
4. **Shared head.** While the work PR is closed, use a second branch `work/001/blue/02` at its exact successful commit for a PR to the same entry. Compare the failed workflow, required status target and merge UI. Record the result and close the second PR without merging. Reopen the original and require fresh verification.
5. **Acceptance and stale runs.** In the disposable lab only, merge the reviewed original by merge commit. Verify the two parents, tree and published merged record. From the accepted tip use the original work branch name with a changed fixture and leave the main pin untouched. Verify rejection against entry. Squash the reviewed operator PR, confirm the push deployment, then re-run the previous failed validation and check that it stops before posting a new status.

### Read-only evidence checks

Use the recorded Lab values below to inspect the shared head. Repeat for the other PRs and SHAs above. Save the attempt number, job URL, status ID and timestamp. For a live replay also record the merge box before closing the PR, both head and test merge checks where available, and the artifact's `state.json` before expiry. Never capture tokens or full event dumps.

```sh
repo=cludewn/silicon-jam-lab
pr=3
gh api "repos/$repo/pulls/$pr" --jq '[.base.ref,.base.sha,.head.ref,.head.sha,.merged,.closed_at]'
head=$(gh api "repos/$repo/pulls/$pr" --jq .head.sha)
gh api "repos/$repo/commits/$head/statuses" --jq '.[] | [.id,.created_at,.context,.state,.creator.login,.target_url]'
gh api "repos/$repo/commits/$head/check-runs?filter=all" --jq '.check_runs[] | [.name,.app.slug,.conclusion,.html_url]'
gh api "repos/$repo/rules/branches/entry%2F001%2Fblue" --jq '.[] | [.type,.parameters]'
gh api "repos/$repo/rules/branches/main" --jq '.[] | [.type,.parameters]'
gh api "repos/$repo/environments/github-pages/deployment-branch-policies" --jq '.branch_policies'
gh api "repos/$repo/actions/runs?per_page=100" --jq '.workflow_runs[] | [.name,.run_number,.run_attempt,.html_url,.conclusion]'
gh api "repos/$repo/actions/runs/51343950379/attempts/1/jobs" --jq '.jobs[] | [.html_url,.conclusion]'
```

Disable the lab variable after testing and separately unpublish the site if desired. Disabling the variable does not remove an existing deployment.
