# Submission and Pages safety follow-up

[Issue #13](https://github.com/cludewn/silicon-jam-kit/issues/13) tested two safeguards in a [separate Lab](#patched-lab-results-on-2026-12-29). The operator rejected a shared status on the wrong PR, and Pages rebuilt the latest state after competing events. [GitHub protection remains partial](#issue-13-assessment-and-adoption). The [original Lab record](README.md) describes the earlier workflows. Apply [the patch](safety.patch) only in a fresh prepared Lab directory.

## Read-only observations on 2026-12-29

- [PR #1](https://github.com/cludewn/silicon-jam-lab/pull/1) and [PR #3](https://github.com/cludewn/silicon-jam-lab/pull/3) had base `06d0cb6` and head `bb050a6`. [Success 62358615397](https://api.github.com/repos/cludewn/silicon-jam-lab/commits/bb050a6a52c1ac33b74601e62c889dd3084eefe1/statuses) points to [#6](https://github.com/cludewn/silicon-jam-lab/actions/runs/51262137225). [#8](https://github.com/cludewn/silicon-jam-lab/actions/runs/51306436720) failed in pending and skipped validation and finish. PR #3 closed unmerged. The button observation and the [separate pending publisher](README.md#publisher-identity) remain historical evidence only.
- On this read, the attempt API's `pull_requests` for [#6](https://api.github.com/repos/cludewn/silicon-jam-lab/actions/runs/51262137225/attempts/1) and [#9](https://api.github.com/repos/cludewn/silicon-jam-lab/actions/runs/51307876692/attempts/1) listed **#4** with a different head. [#8](https://api.github.com/repos/cludewn/silicon-jam-lab/actions/runs/51306436720/attempts/1) listed none. The run's own `head_sha` was the work commit. Neither field establishes the original PR, base and trusted main together.
- A local replay of [inspect](acceptance.mjs) using GET responses via `gh api` rejected #3 with #6 selected because the work branch ended in `02`. For #1, using the recorded main `8d59cbe` and #9 attempt 1, the fixture checks and [merge](https://github.com/cludewn/silicon-jam-lab/commit/b1a1ec36a8e324e0e536c40a76a7db1284433b25) checks passed. Parents were the ordered base and head. Both root trees were `0f25b5de7b2b0fd0f20508a741fab28ba96e4645`. Inspection then stopped at the original plain `validate` job. The new binding was absent. Main had also advanced to `e1a8c01`. No historical run was upgraded into a positive result.
- [Pages #11](https://github.com/cludewn/silicon-jam-lab/actions/runs/51299861868) was cancelled and [#12](https://github.com/cludewn/silicon-jam-lab/actions/runs/51300842196) skipped both jobs. See the [original race](README.md#a-stale-deployment-was-stopped-but-its-replacement-was-lost) for timing and recovery.

### API version correction

The original replay used `gh api` without forwarding the probe's version header. The default selected for PR #1 was `2022-11-28`. Replaying with the original probe's explicit `2026-03-10` reproduced `Invalid SHA` because GitHub [removed `merge_commit_sha`](https://docs.github.com/en/rest/about-the-rest-api/breaking-changes). With the fix, only the post-merge [PR detail GET](https://docs.github.com/en/rest/pulls/pulls?apiVersion=2022-11-28#get-a-pull-request) used `2022-11-28`. All other reads, including the pre-merge check of #3, used `2026-03-10`. Forwarding each header reproduced the merge checks and rejection of both historical candidates described above.

This exception is limited to M1. Reassess the supported API contract for obtaining the actual merge SHA before production. Missing or malformed evidence and failed reads block acceptance. The entry tip only corroborates the SHA returned for the merged PR.

## Reproduce the local checks

Use the [original prerequisites](README.md#reproduce-locally), GNU patch and actionlint. From the Kit root run the original preparation first. Substitute its newly printed directory below. Never apply this patch in the Kit or an existing Lab checkout.

```sh
bash docs/competition-workflows/prepare.sh
lab=/tmp/jam-workflows.REPLACE_ME
d=docs/competition-workflows
patch --batch --fuzz=0 -p1 -d "$lab" < "$d/safety.patch" &&
  cp "$d/acceptance.mjs" "$d/safety.test.mjs" "$lab/" &&
  actionlint "$lab"/.github/workflows/*.yml &&
  (cd "$lab" && node --test probe.test.mjs safety.test.mjs)
```

On WSL with Node 26.15.1 and pnpm 12.30.1 the original and patched tests passed. Actionlint 1.7.12 accepted both workflow pairs. [The additional tests](safety.test.mjs) use **synthetic responses** including success, a simplified history and a hypothetical successful bound job. They reuse selected Lab IDs. They check independent PR and branch mismatches, stale pins and refs, incomplete or invalid evidence, failed or skipped work, conflict, merge ancestry, tip and tree. Pages tests check the YAML conditions as text and run rebuilds and guards against changing data. They cannot establish how Actions schedules runs.

## What the patch tests

**Submission.** For Jam 001, blue, stage 01, the operator pins the canonical PR and reviewed inputs independently. The trusted workflow records the event PR, base, head and workflow SHA in the validation job name using [GitHub contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts). The [run](https://docs.github.com/en/rest/actions/workflow-runs#get-a-workflow-run) must match the pinned repository, workflow ID, path, event, head, run ID and current attempt. All three [attempt jobs](https://docs.github.com/en/rest/actions/workflow-jobs#list-jobs-for-a-workflow-run-attempt) and the validation step must succeed with the expected binding. No status, log, PR title or run association list supplies authority.

This relies on operator-only writers and reviewed default-branch workflow history. A job name alone proves nothing. Check that the full name survives hosting. Missing, truncated, ambiguous, superseded or unavailable evidence stops the check. The operator selects the current authorized run. The probe does not discover newer separate runs or prove a hostile writer could never forge evidence.

The probe reads the PR, trusted main pin and Git objects, repeats the bounded fixture validation and checks live refs. Before merge it requires an open, non-draft, mergeable PR. After merge it requires the actual merged PR, its commit at the entry tip, exactly the pinned parents in order and the independently validated head's entire root tree. Direct parentage plus the linear walk preserves the original commits. A moved work branch after merge supplies no evidence. Never execute entry code. A successful post-check identifies a provisional candidate only.

Both phases recheck the current run's identity, attempt and successful completion after reading the attempt jobs and live refs. In synthetic tests a rerun during job retrieval previously passed both phases and now stops both. These reads are not atomic. A rerun or ref change can still occur after the last corresponding read.

**Pages.** [Default concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) can replace a pending run. Every first attempt on default main shares `lab-pages` and rebuilds, even an unrelated PR edit. Other refs and retries get distinct groups and skip. No PR base filter excludes moves away from entry. A queued build checks out current main, compares workflow bytes if main advanced, reads all fixture PR states and stamps the snapshot. A full page of 100 still fails closed.

Build has read access only. Deploy alone gets Pages and OIDC writes in the main-only environment. It checks out the build SHA, rereads main and PR data after approval and checks the digest before publishing the current run and attempt's artifact. A changed workflow, stale snapshot or failed read blocks publication. Keep the previous site and use a fresh dispatch. The final read and deployment are separate operations. Event loss, failure of the last replacement and continuous changes can still prevent convergence.

## Patched Lab results on 2026-12-29

The [new Lab](https://github.com/cludewn/silicon-jam-lab-safety) ran the patched [submission](https://github.com/cludewn/silicon-jam-lab-safety/blob/993bebddb8f77a8262707bd162b3055b1a85f5d5/.github/workflows/submission.yml) and [Pages](https://github.com/cludewn/silicon-jam-lab-safety/blob/993bebddb8f77a8262707bd162b3055b1a85f5d5/.github/workflows/pages.yml) workflows. The operator ran [acceptance.mjs](acceptance.mjs) locally from Kit revision `efca7be8308e78f22e18965bd9a34e44e311677f` against live GitHub GET responses. Times are UTC. Run numbers below are local to each workflow in this Lab.

### Submission evidence

[PR #1](https://github.com/cludewn/silicon-jam-lab-safety/pull/1) targeted `entry/001/blue` from `work/001/blue/01`. [PR #2](https://github.com/cludewn/silicon-jam-lab-safety/pull/2) targeted main from `ops/probe`. [Checks #1](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52466693910/attempts/1) and [Checks #2](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52466757821/attempts/1) established the reporting contexts. Both effective rulesets required GitHub Actions (App `15368`), a PR and resolved conversations, and blocked deletion and force pushes. Main required `lab/main` and an up-to-date branch. Entry required `lab/submission` without a branch update and allowed only merge commits.

**Event controls.** [Checks #3](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52488216531/attempts/1) passed after the operator title edit. Reopening PR #1 passed [Checks #4](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52489058940/attempts/1). Retargeting it to main stopped [Checks #5](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52489661503/attempts/1) in pending with `Stale or unsupported PR`. Returning to Entry passed [Checks #6](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52490060102/attempts/1).

**Shared head.** Both PR #1 and [PR #3](https://github.com/cludewn/silicon-jam-lab-safety/pull/3) showed the same passing required status `62771181785` from [Checks #7](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52490964037/attempts/1) on `16fbb3c39aa04907556eeb496d9bd04a68044d0e`. PR #3's own [Checks #8](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52491688419/attempts/1) stopped in the pending job before reporting. The operator probe rejected candidate 3 against PR #1's pin with `Wrong PR`. Changing only the pinned number to 3 while reusing that run failed on `work/001/blue/02` before job verification. PR #3 closed without a merge attempt, so server-side enforcement remains untested. The same-branch job mismatch remains a synthetic case. Reopening #1 produced fresh evidence in [Checks #9](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52494462431/attempts/1).

**Path failure and correction.** After [Checks #10](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52496233182/attempts/1) and [Checks #11](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52496281303/attempts/1) passed, the squash of PR #2 added only `note.txt` to `51f1d2947c9c7134f6b6b33c7c2dab27eda7f84e`. On the new main, [Checks #12](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52497215298/attempts/1) rejected root `probe.json` on `32a36aee41230340037503a9ff2285f1058be80e` with `Unexpected change`. The reporting job succeeded in posting failure `62773462790`. The replacement commit changed `jams/001/entries/blue/probe.json` with the same blob `b9d1ee26bc8b123c477675c58623fc4a673f835e`. Both commits had the same parent. Only the corrected commit remained in #1's history. [Checks #13](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52497914860/attempts/1) passed all three jobs, including the bound [validation step](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52497914860/job/162412278332), and reported success `62773733844` on the corrected head.

### Fixed inputs and actual merge

| Evidence                                                                                                                        | Value                                      |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Repository and PR                                                                                                               | `cludewn/silicon-jam-lab-safety`, #1       |
| Trusted main                                                                                                                    | `993bebddb8f77a8262707bd162b3055b1a85f5d5` |
| Stage base and first parent                                                                                                     | `9c20602b9b82ba342865174a688f21736508f6e4` |
| Validated head and second parent                                                                                                | `20209ae0075bff27013d929b21c6c3373156cf82` |
| Workflow, run, attempt                                                                                                          | `472575225`, `52497914860`, `1`            |
| [Actual merge](https://github.com/cludewn/silicon-jam-lab-safety/commit/115c5e7238782a16c70832a0d5d4776cf10c8248) and Entry tip | `115c5e7238782a16c70832a0d5d4776cf10c8248` |
| Head and merge root tree                                                                                                        | `3e8886d74ee3d3c14115421806cb22ebe02cd7dc` |

Two operator copies on the same host matched the reviewed sources and used separate snapshots of all 22 main files. Both returned `ready for review` at 10:17. The operator merged at 11:19:07. This interval was not continuously monitored. Both copies used the unchanged pre-merge `pin-3.json` and returned the actual merge SHA at 11:43:48 and 11:43:55. Separate reads confirmed the PR's merge SHA, exactly two parents in the order above, identical full trees, and matching Entry and main tips. Only the merged PR detail used API `2022-11-28`. All other probe reads used `2026-03-10`, including the final run recheck. This establishes a provisional candidate.

### Pages events and publication

- **Baseline and replacement.** [Pages #1](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52462986118/attempts/1), [Pages #2](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52466694407/attempts/1) and [Pages #3](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52466757846/attempts/1) built with deployment disabled. [Pages #4](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52467544117/attempts/1) published the open PR. While [Pages #5](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52476193631/attempts/1) waited, closing PR #1 queued [Pages #6](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52487915062/attempts/1) at 09:07:42. An unrelated title edit on PR #2 triggered [Pages #7](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52488216408/attempts/1) at 09:09:36. #6 was cancelled one second later with zero jobs. #5 failed `Pages snapshot changed` after approval and skipped publication. #7 rebuilt the full list and deployed `closed` at 09:13:29 without another dispatch.
- **Retargeting and recovery.** Moving PR #1 to main removed it in [Pages #9](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52489661534/attempts/1). Moving back restored it in [Pages #10](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52490060060/attempts/1). The environment rejected [Pages #11](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52490396623/attempts/1). Deployment history kept #10 active until a **new** main dispatch [Pages #12](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52490591287/attempts/1) published `closed` at 09:25:15. We did not sample the public response immediately after rejection. Reopening produced [Pages #13](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52490963999/attempts/1), verified against the live site.
- **Retry isolation.** [Pages #4, attempt 2](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52467544117/attempts/2) skipped after [Pages #8](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52489058896/attempts/1) had already built. The stronger test held [Pages #14](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52491688533/attempts/1). Closing PR #3 triggered [Pages #15](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52493729489/attempts/1), cancelled without jobs after PR #1 closed. [Pages #16](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52493751786/attempts/1) existed at 09:43:30. [Pages #4, attempt 3](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52467544117/attempts/3) skipped both jobs at 09:44 while #16 still had no build job. #14 failed its snapshot check. GitHub created the build job for that same run at 09:45:54 and deployed `closed` at 09:47:01. [Pages #17](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52494462401/attempts/1) published `open` after PR #1 reopened.
- **Concurrent changes.** While [Pages #18](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52496094427/attempts/1) waited, two edits to PR #2 ([Pages #19](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52496233329/attempts/1) and [Pages #20](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52496281125/attempts/1)), the main push ([Pages #21](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52496616158/attempts/1)), PR #2 closing ([Pages #22](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52496618862/attempts/1)) and the wrong-path head ([Pages #23](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52497215323/attempts/1)) queued updates. All five were cancelled before any job ran. Their timing supports pending replacement. The API did not establish individual cancellation reasons. #18 stopped at `Stale or unexpected main` before publishing. The corrected head triggered [Pages #24](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52497914821/attempts/1), which deployed at 10:13:12 without a recovery dispatch. All 11 hosted files matched its artifact. Only `state.json` distinguished the two builds.
- **Merged state.** [Pages #25](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52509385999/attempts/1) ran on `pull_request_target` with execution ref `refs/heads/main` and both execution SHAs equal to the pinned main. After approval, [deployment 8929190779](https://github.com/cludewn/silicon-jam-lab-safety/actions/runs/52509385999/job/162451247954) succeeded at 11:41:48. We verified the ZIP digest of `site-52509385999-1`. At 11:44:22 both public HTML pages and [state.json](https://cludewn.github.io/silicon-jam-lab-safety/state.json) matched the artifact byte for byte. The snapshot generated at `2026-12-29T11:19:30.926Z` retained the pinned main and stage base. Its only record was `[1,"20209ae0075bff27013d929b21c6c3373156cf82","merged"]`. The page reports PR metadata. It published before the operator's post-check and cannot establish acceptance.

### Issue #13 assessment and adoption

| Original criterion                             | M1 assessment                                                                                                                                                               |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trusted submission validation                  | Met for the fixture. The workflow ran trusted main with frozen dependencies and read submission Git objects as data. Only reporting jobs had status writes.                 |
| Correct submission commit                      | Met. The failed and corrected heads received distinct results. The validation job also preserved the full PR, base, head and main binding.                                  |
| Required checks and protection                 | **Partially met.** Both rulesets accepted the intended reports. Even with the App fixed, #3 inherited #1's success. App identity alone cannot establish the workflow or PR. |
| Trusted publication and scoped permissions     | Met for the fixture. Build had read access. Only deploy had Pages and OIDC writes in the main-only environment.                                                             |
| Failures, stale results and conflicting events | Met for the cases above and the original Lab. Synthetic tests separately cover changed attempts, missing evidence, merge conflicts and invalid history or trees.            |
| Findings, constraints and decisions            | Met by the two Lab records and the decisions below.                                                                                                                         |

**M3 submission decision.** Keep the required checks and adopt trusted operator review, a manual merge commit and independent validation before and after merge. The safety goal is to prevent unverified advancement even if an operator merges the wrong PR. Require `jam advance` and trusted main CI to independently verify the evidence and record the accepted SHA before advancement, judging or official publication. On ambiguity, stop and preserve history. Define durable run selection, bounded handling of unknown mergeability, recovery from stranded pending reports and a supported merge API. Neither a dedicated App nor a new service is required under the operator-only write model. Reassess if that model changes.

**M6 Pages decision.** Adopt serialized full rebuilds, isolated retries, a post-approval freshness check and fresh dispatch for recovery. Require complete pagination, public-data filtering and tests across entries and deployment restrictions. The last read and publication remain separate. A lost event or failed final replacement can still require intervention.

The Lab did not test hostile writers, forks, an alternative App's rejection or direct deployment from a forbidden ref. The two local copies share a trust boundary. Keep the original protection criterion partial and review these results independently before deciding whether to close #13 or finish M1.

## Operator replay on GitHub

Use a new disposable repository with synthetic public data. Follow [Lab setup](README.md#recommended-github-settings-for-a-disposable-replay) using the **patched** files under the original paths, the reviewed package and lockfile, and your own seed in `base.txt`. Leave the original Lab alone. Keep the patch, tests, operator module and local pins out of the transfer. Verify event policies, source binding, main-only environment and the artifact before enabling `LAB_PAGES`. Start with the [two controls](README.md#replay-in-a-disposable-repository).

Run the Pages cases **before** merging the submission. After the operator PR changes main, refresh the local trusted files and trigger a fresh submission validation (for example by reopening the work PR). Record new pins. Alternatively use separate disposable repositories.

### Submission

In the prepared local directory use an exact copy of the reviewed trusted main files including `base.txt`. Supply `GITHUB_REPOSITORY` and a scoped read-only `GH_TOKEN` for contents, PRs and Actions through the environment. Never print the token. Keep a local `pin.json` outside the repository. Run `export PIN=/absolute/path/to/pin.json` with its actual path before starting Node.js.

| Fields                 | Operator source                                                              |
| ---------------------- | ---------------------------------------------------------------------------- |
| `repo`, `pr`           | Trusted `owner/name` and canonical PR number                                 |
| `main`, `base`, `head` | Full SHAs of reviewed main, authorized stage base and submission head        |
| `workflow`             | Numeric ID from `GET /repos/{owner}/{repo}/actions/workflows/submission.yml` |
| `run`, `attempt`       | Official run ID and current attempt number, both integers                    |

Compare them with the [read-only evidence](README.md#read-only-evidence-checks).

```sh
# Run locally. Set CANDIDATE to the PR number and PHASE to before or after.
node --input-type=module <<'JS'
import { readFileSync } from "node:fs";
import { inspect } from "./acceptance.mjs";
const pin = JSON.parse(readFileSync(process.env.PIN, "utf8"));
console.log(await inspect(pin, Number(process.env.CANDIDATE), process.env.PHASE));
JS
```

1. Export `CANDIDATE` and `PHASE=before`. Require a successful official check, the complete validation job name and `ready for review`. Repeat with an altered local base, head, workflow ID or attempt, or unavailable API access. Each must stop. Preserve the original pins.
2. Close the original and open another PR from `work/001/blue/02` at the same head to the same entry. Record the status, source, job conclusions and merge UI. Inspect the second number against the original pins. Expect rejection even with a green status. Close it **without merging**. Never manufacture success.
3. Reopen the original, review and pin fresh evidence, repeat the pre-check immediately before manual **Create a merge commit**. Keep main and entry stable. Export `PHASE=after` and repeat from independent trusted copies with the same pins. Both should return the actual merge SHA. Compare the PR, entry tip, parents and tree via the API. On any discrepancy preserve data and stop advancement, judging and publication. Do not rewrite history.

### Pages

1. With both controls open, retarget the work PR from entry to main and back. Expect removal then reappearance in `state.json`. Synchronize the head and verify its new SHA. If testing a Git conflict, use a disposable fixture with conflicting edits, verify event delivery and no acceptance, and leave it unmerged.
2. Repeat Pages #10–#12 with temporary approval on the main-only environment. Hold a fresh main dispatch after build, close the work PR, wait for the update to be pending, then edit the operator PR title. Confirm the replacement is pending. Release the held deployment. Expect the stale guard to fail before publish. Approve the successor after checking its artifact. **Without dispatching again**, verify the new public JSON shows the closed PR and omits the operator PR. If replacement did not occur, record the ordering and repeat.
3. Repeat with a pending reopen and retry an older dispatch while waiting. Expect the retry to skip in isolation and the pending rebuild to survive. Also queue a main push through the reviewed operator PR and a burst of edits. Compare the final public state with live main and the complete fixture list after events settle. Never deploy a previous attempt's artifact.
4. Verify a blocked deployment leaves the last site intact. For a controlled failure reject the waiting approval in the disposable environment. After diagnosing any failure, use a **new** main dispatch as in #13 and verify recovery. Remove only the temporary approval rule. Retain main restrictions.

Record UTC times, run and attempt URLs, job decisions, cancellation order, artifact name and snapshot, deployed JSON including generation time, and deployment status. Distinguish automatic recovery from manual recovery. Report gaps and obtain independent review before deciding whether to close #13. M3 still needs durable evidence selection, independent advancement and trusted CI checks, and recovery. M6 still needs complete pagination, public-data filtering and hosted deployment checks.
