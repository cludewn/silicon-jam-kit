import type { Jam, Submission } from "./contracts.generated.js";
import { localizedText } from "./languages.js";
import { literalBlock, renderPullRequestTitle } from "./markdown.js";
import { InvalidRecord, type resolveSubmissionProject } from "./records.js";

const headings = {
  en: [
    "Overview",
    "Changes",
    "Running the entry",
    "Verification",
    "Known limitations",
  ],
  ja: ["概要", "今回の変更", "起動・操作方法", "検証結果", "既知の制限事項"],
} as const;

const statuses = {
  en: {
    passed: "Passed",
    partial: "Partial",
    failed: "Failed",
    "not-run": "Not run",
  },
  ja: {
    passed: "成功",
    partial: "一部のみ確認",
    failed: "失敗",
    "not-run": "未実施",
  },
} satisfies Record<
  keyof typeof headings,
  Record<Submission["verification"]["status"], string>
>;

export function renderSubmissionPullRequest(
  jam: Jam,
  stageId: string,
  entryId: string,
  file: string,
  submission: Submission,
  project: ReturnType<typeof resolveSubmissionProject>,
) {
  const identity = `Jam ${jam.id} / ${entryId} / S${stageId}`;
  const { title: titleLanguage, body: bodyLanguages } =
    jam.languages.git.pullRequest;
  const title = renderPullRequestTitle(
    identity + ": ",
    localizedText(submission.summary, titleLanguage),
    file,
  );
  const parts: string[] = [];
  let bodyLength = 1; // The final LF is part of the budget.
  function append(...sections: string[]) {
    for (const section of sections) {
      bodyLength += section.length + (parts.length ? 2 : 0);
      if (bodyLength > 65536)
        throw new InvalidRecord(
          "output-limit-exceeded",
          "PR body exceeds 65536 UTF-16 code units.",
          file,
        );
      parts.push(section);
    }
  }
  append("# " + identity, literalBlock(project.name));
  for (const language of bodyLanguages) {
    const locale =
      language.split("-", 1)[0].toLowerCase() === "ja" ? "ja" : "en";
    const [overview, changes, running, verification, limitations] =
      headings[locale];
    append(
      "## " + language,
      "### " + overview,
      literalBlock(localizedText(project.description, language)),
      "### " + changes,
      literalBlock(localizedText(submission.changes, language)),
      "### " + running,
      literalBlock(localizedText(project.instructions, language)),
      "### " + verification,
      "`" + statuses[locale][submission.verification.status] + "`",
      literalBlock(localizedText(submission.verification.details, language)),
    );
    if (submission.limitations)
      append(
        "### " + limitations,
        literalBlock(localizedText(submission.limitations, language)),
      );
  }
  return { title, body: parts.join("\n\n") + "\n" };
}
