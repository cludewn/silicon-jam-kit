// Read-only operator probe for the single 001 / blue / 01 fixture.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import process from "node:process";
import { api, entry, sha, validateFixture, work } from "./probe.mjs";

async function checkRun(pin) {
  const { repo, head, workflow, run, attempt } = pin;
  const result = await api("/actions/runs/" + run);
  assert.ok(
    result.repository.full_name === repo &&
      result.head_repository.full_name === repo &&
      result.workflow_id === workflow &&
      result.path === ".github/workflows/submission.yml" &&
      result.event === "pull_request_target" &&
      result.head_branch === work &&
      result.head_sha === head &&
      result.id === run &&
      result.run_attempt === attempt &&
      result.status === "completed" &&
      result.conclusion === "success",
    "Wrong or unsuccessful validation run",
  );
}

async function checkJobs(pin) {
  const { pr, base, head, main, run, attempt } = pin;
  const { total_count, jobs } = await api(
    "/actions/runs/" + run + "/attempts/" + attempt + "/jobs",
  );
  const binding = `validate ${pr} ${base} ${head} ${main}`;
  const expected = new Set(["pending", binding, "finish"]);
  assert.equal(total_count, 3);
  for (const job of jobs) {
    assert.ok(
      job.run_id === run &&
        job.run_attempt === attempt &&
        job.head_sha === head &&
        job.status === "completed" &&
        job.conclusion === "success" &&
        expected.delete(job.name),
      "Unexpected validation job or binding",
    );
    if (job.name === binding) {
      const steps = job.steps.filter(
        (step) => step.name === "Validate fixture",
      );
      assert.equal(steps.length, 1);
      assert.ok(
        steps[0].status === "completed" && steps[0].conclusion === "success",
        "Missing successful validation step",
      );
    }
  }
  assert.equal(expected.size, 0, "Missing validation jobs");
}

// pin comes from trusted operator records, never from the candidate or status.
export async function inspect(pin, number, phase) {
  const { repo, pr, base, head, main, workflow, run, attempt } = pin;
  assert.ok(
    [pr, workflow, run, attempt].every((n) => Number.isSafeInteger(n) && n > 0),
  );
  assert.ok(phase === "before" || phase === "after");
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.match(repo, /^[\w.-]+\/[\w.-]+$/);
  assert.equal(number, pr, "Wrong PR");
  const path = "/pulls/" + number;
  // Only the post-merge PR read needs merge_commit_sha, removed in 2026-03-10.
  const pull =
    phase === "after"
      ? await api(path, undefined, "2022-11-28")
      : await api(path);
  assert.ok(
    pull.number === pr &&
      pull.base.repo.full_name === repo &&
      pull.head.repo.full_name === repo &&
      pull.base.ref === entry &&
      pull.head.ref === work &&
      pull.base.sha === sha(base) &&
      pull.head.sha === sha(head) &&
      pull.draft === false,
    "Wrong submission or stale SHA",
  );
  const record = await api("/contents/base.txt?ref=" + sha(main));
  assert.equal(record.encoding, "base64");
  assert.equal(
    Buffer.from(record.content, "base64").toString("utf8").trim(),
    base,
    "Wrong stage base",
  );
  // Recheck the local base.txt, linear history, paths and blob independently.
  const tree = await validateFixture(pull, true);
  const tip = async (branch) =>
    (await api("/git/ref/heads/" + branch)).object.sha;
  if (phase === "before") {
    assert.ok(
      pull.state === "open" && pull.merged === false && pull.mergeable === true,
      "Not ready",
    );
    assert.equal(await tip(work), head, "Work moved");
  } else {
    assert.ok(pull.state === "closed" && pull.merged === true, "Not merged");
    const id = sha(pull.merge_commit_sha);
    const merge = await api("/git/commits/" + id);
    assert.equal(merge.sha, id);
    assert.deepEqual(
      merge.parents.map((p) => p.sha),
      [base, head],
      "Wrong merge history",
    );
    assert.equal(merge.tree.sha, tree, "Wrong merge tree");
  }
  await checkRun(pin);
  await checkJobs(pin);
  assert.equal(
    await tip(entry),
    phase === "before" ? base : pull.merge_commit_sha,
    "Entry moved",
  );
  assert.equal(await tip("main"), sha(main), "Policy moved");
  // A rerun can supersede the attempt while its jobs are being read.
  await checkRun(pin);
  return phase === "before" ? "ready for review" : pull.merge_commit_sha;
}
