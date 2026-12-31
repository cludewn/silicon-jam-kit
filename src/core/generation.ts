import type { Jam } from "./contracts.generated.js";
import { inspectValue, type ValidationResult } from "./input.js";
import { languageRequirements } from "./languages.js";
import {
  checkedCommit,
  entryMetadata,
  type EntryMetadata,
} from "./metadata.js";
import { commonPrompt, renderContext, templateLanguage } from "./prompts.js";
import { renderSubmissionPullRequest } from "./pull-request.js";
import {
  check,
  checked,
  InvalidRecord,
  snapshot,
  resolveSubmissionProject,
  submissionPath,
  type Files,
  type Scope,
} from "./records.js";

export { formatId, suggestEntryIds, type EntryMetadata } from "./metadata.js";

export function resolveLanguages(config: unknown) {
  return check(() => {
    const { languages: settings } = checked("config", config, "config.json");
    const fallback = settings?.default ?? "en";
    const pr = settings?.git?.pullRequest;
    const languages: Jam["languages"] = {
      default: fallback,
      prompt: settings?.prompt ?? fallback,
      chat: settings?.chat ?? fallback,
      git: {
        commit: settings?.git?.commit ?? fallback,
        pullRequest: {
          title: pr?.title ?? fallback,
          body: pr?.body ? [...pr.body] : [fallback],
        },
      },
      publication: {
        primary: settings?.publication?.primary ?? fallback,
        translations: [...(settings?.publication?.translations ?? [])],
      },
    };
    templateLanguage(languages.prompt);
    return { languages, required: languageRequirements(languages) };
  });
}

type Target = { source: "main"; jamId: string; stageId: string };
export type StageRelease = Target & { releaseCommit: string };
export type EntryTarget = Target & { entryId: string };
export type EntryRelease = StageRelease &
  EntryTarget & { jamStartCommit: string };
export type SubmissionTarget = EntryRelease & { headCommit: string };

function released(files: Files, target: Target, scope: Scope = "partial") {
  if (!inspectValue(target).ok || target?.source !== "main")
    throw new InvalidRecord("inconsistent-record", "Expected main records.");
  const { context, history, progress } = snapshot(files, scope);
  const { jam } = context;
  const index = history.released - 1;
  const stage = jam.stages[index];
  if (
    jam.id !== target.jamId ||
    !stage ||
    stage.id !== target.stageId ||
    !progress ||
    progress.decision ||
    history.stages[index].closed
  )
    throw new InvalidRecord(
      "inconsistent-record",
      "Expected the current open stage.",
    );
  return {
    context,
    history,
    stage,
    outcomes: progress.stages[stage.id].outcomes,
  };
}

function assigned(files: Files, target: EntryTarget, scope?: Scope) {
  const current = released(files, target, scope);
  const {
    context: { jam },
    history,
    outcomes,
  } = current;
  const entry = jam.entries.find(({ id }) => id === target.entryId);
  if (
    !entry ||
    !history.active.has(entry.id) ||
    Object.hasOwn(outcomes, entry.id)
  )
    throw new InvalidRecord(
      "inconsistent-record",
      "Expected an active entry without a recorded outcome.",
    );
  return { ...current, entry };
}

export function resolveEntryMetadata(
  files: Files,
  target: EntryTarget,
): ValidationResult<EntryMetadata> {
  return check(() => {
    const {
      context: { jam },
      stage,
      entry,
    } = assigned(files, target);
    return entryMetadata(jam, stage.id, entry);
  });
}

function provenance(jam: Jam, target: StageRelease) {
  return {
    generationVersion: 1 as const,
    rulesVersion: jam.rulesVersion,
    kitVersion: jam.kitVersion,
    jamId: jam.id,
    stageId: target.stageId,
    releaseCommit: checkedCommit(target.releaseCommit),
  };
}

export function generateCommonPrompt(files: Files, target: StageRelease) {
  return check(() => {
    const {
      context: { jam },
      stage,
    } = released(files, target);
    const language = templateLanguage(jam.languages.prompt);
    return {
      text: commonPrompt(language, jam.id, stage.id),
      provenance: provenance(jam, target),
    };
  });
}

export function generateEntryContext(files: Files, target: EntryRelease) {
  return check(() => {
    const { context, history, stage, entry } = assigned(files, target);
    const { jam } = context;
    const jamStartCommit = checkedCommit(target.jamStartCommit);
    const accepted = history.latest.get(entry.id);
    const previous = jam.stages[history.released - 2];
    const feedback = history.releasedFeedback.get(entry.id);
    const twist = history.releasedTwist;
    return {
      provenance: {
        ...provenance(jam, target),
        entryId: entry.id,
        jamStartCommit,
        baseCommit: accepted ?? jamStartCommit,
        ...(feedback && { feedbackStageId: previous.id }),
        ...(twist && { twistStageId: previous.id }),
      },
      text: renderContext({
        metadata: entryMetadata(jam, stage.id, entry),
        stage,
        challenge: jam.challenge,
        languages: jam.languages,
        required: {
          publication: context.publication,
          summary: context.summary,
          body: context.body,
        },
        model: entry.model,
        reasoningEffort: entry.reasoningEffort,
        first: !accepted,
        final: stage === jam.stages.at(-1),
        feedback,
        twist,
      }),
    };
  });
}

/** Validate a candidate against confirmed history and render a competition PR. */
export function generateSubmissionPullRequest(
  files: Files,
  target: SubmissionTarget,
  candidate: unknown,
) {
  return check(() => {
    const { context, history, stage, entry } = assigned(
      files,
      target,
      "complete",
    );
    const { jam, root } = context;
    const jamStartCommit = checkedCommit(target.jamStartCommit);
    const baseCommit = history.latest.get(entry.id) ?? jamStartCommit;
    const headCommit = checkedCommit(target.headCommit);
    if (headCommit === baseCommit)
      throw new InvalidRecord(
        "inconsistent-record",
        "Submission head must differ from its base.",
      );
    const file = submissionPath(root, entry.id, stage.id);
    const submission = checked("submission", candidate, file);
    const project = resolveSubmissionProject(
      file,
      submission,
      history.projects.get(entry.id),
      context,
    );
    const refs = provenance(jam, target);
    return {
      ...renderSubmissionPullRequest(
        jam,
        stage.id,
        entry.id,
        file,
        submission,
        project,
      ),
      provenance: {
        ...refs,
        entryId: entry.id,
        jamStartCommit,
        baseCommit,
        headCommit,
        submissionPath: file,
      },
    };
  });
}
