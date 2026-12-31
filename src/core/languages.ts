import type { Jam } from "./contracts.generated.js";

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
