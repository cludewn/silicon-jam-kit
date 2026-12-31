import type { Jam, LocalizedText } from "./contracts.generated.js";

/** Call after the required language tags have been validated. */
export function localizedText(text: LocalizedText, language: string) {
  const tag = language.toLowerCase();
  const key = Object.keys(text.values).find(
    (key) => key.toLowerCase() === tag,
  )!;
  return text.values[key];
}

/** Keep the first spelling and order, comparing the entire language tag. */
function distinct(tags: string[]) {
  const seen = new Set<string>();
  return tags.filter((tag) => {
    const key = tag.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function languageRequirements(languages: Jam["languages"]) {
  const { primary, translations } = languages.publication;
  const publication = distinct([primary, ...translations]);
  const { title, body } = languages.git.pullRequest;
  return {
    publication,
    prompt: distinct([...publication, languages.prompt]),
    summary: distinct([...publication, title]),
    body: distinct([...publication, ...body]),
  };
}
