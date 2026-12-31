import { InvalidRecord } from "./records.js";

const unsafeControls = /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u;
const visibleCharacter =
  /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/u;
const titleLimit = 256;

function backticks(text: string, minimum: number) {
  let length = minimum;
  for (const run of text.matchAll(/`+/g))
    length = Math.max(length, run[0].length + 1);
  return "`".repeat(length);
}

export function literalBlock(value: string) {
  const text = value.replace(/\r\n?/g, "\n");
  if (unsafeControls.test(text.replace(/[\n\t]/g, "")))
    throw new InvalidRecord(
      "unsafe-output",
      "Unsafe control character in Markdown text.",
    );
  const fence = backticks(text, 3);
  return fence + "\n" + text + "\n" + fence;
}

function containsSchemeUrl(text: string) {
  // Consume each maximal scheme-character run once. A scheme can start at
  // the run's initial word boundary or after punctuation within that run.
  for (const run of text.matchAll(/[a-z0-9+.-]+/giu)) {
    const token = run[0];
    if (!text.startsWith("://", run.index + token.length)) continue;
    const startsAtBoundary =
      /^[a-z]/iu.test(token) && !/\w/iu.test(text.charAt(run.index - 1));
    if (startsAtBoundary || /[+.-][a-z]/iu.test(token)) return true;
  }
  return false;
}

export function renderPullRequestTitle(
  prefix: string,
  text: string,
  file: string,
) {
  if (unsafeControls.test(text))
    throw new InvalidRecord(
      "unsafe-output",
      "Expected a single-line PR summary without control characters.",
      file,
      "/summary",
    );
  const summary = text.trim();
  const budget = titleLimit - prefix.length;
  function tooLong(): never {
    throw new InvalidRecord(
      "output-limit-exceeded",
      "PR title exceeds 256 UTF-16 code units.",
      file,
      "/summary",
    );
  }
  if (summary.length > budget) tooLong();
  if (!visibleCharacter.test(summary))
    throw new InvalidRecord(
      "unsafe-output",
      "PR summary needs a visible character.",
      file,
      "/summary",
    );
  // GitHub titles can render inline markup. Quote markup, handles, references
  // and autolinks as code spans. The title prefix is always plain text.
  if (
    /[\\`*_~[\]<>@#&]|\bwww\.|\b[0-9a-f]{7,64}\b/iu.test(summary) ||
    containsSchemeUrl(summary)
  ) {
    const fence = backticks(summary, 1);
    if (summary.length + 2 * fence.length + 2 > budget) tooLong();
    return prefix + fence + " " + summary + " " + fence;
  }
  return prefix + summary;
}
