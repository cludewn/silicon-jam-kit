import type { inspectRecords } from "./records.js";

export type StandingsSource = "private-review" | "publication";

export type RankedEntry = {
  entryId: string;
  commit: string;
  rank: number;
  score: { numerator: number; denominator: number };
};

export type UnrankedEntry = {
  entryId: string;
  reason: "no-accepted-work" | "withdrawn" | "disqualified";
};

export type StandingsResult = { source: StandingsSource } & (
  | { status: "not-ready" }
  | { status: "incomplete"; missingJudges: readonly string[] }
  | {
      status: "no-eligible-entries";
      ranked: readonly [];
      unranked: readonly UnrankedEntry[];
    }
  | {
      status: "calculated";
      ranked: readonly RankedEntry[];
      unranked: readonly UnrankedEntry[];
    }
);

export function standings(
  {
    context: { jam },
    history,
    judgments,
    missingJudges,
  }: ReturnType<typeof inspectRecords>,
  source: StandingsSource,
): StandingsResult {
  if (!history.final) return { source, status: "not-ready" };
  const eligible = new Set(history.eligible);
  if (eligible.size && missingJudges.size)
    return { source, status: "incomplete", missingJudges: [...missingJudges] };

  const unranked: UnrankedEntry[] = [];
  for (const { id } of jam.entries) {
    if (!eligible.has(id))
      unranked.push({
        entryId: id,
        reason: history.terminated.get(id)?.status ?? "no-accepted-work",
      });
  }
  if (!eligible.size)
    return { source, status: "no-eligible-entries", ranked: [], unranked };

  // Every assigned judge covers exactly the same eligible entries and commits.
  // Each contributes at most 500, so even the maximum JS array length is safe.
  const { judges, weights } = jam.judging;
  const denominator = 100 * judges.length;
  const ranked = history.eligible.map((entryId) => {
    let numerator = 0;
    for (const entries of judgments) {
      const { scores } = entries[entryId];
      numerator +=
        scores.theme * weights.theme +
        scores.creativity * weights.creativity +
        scores.experience * weights.experience +
        scores.execution * weights.execution;
    }
    return {
      entryId,
      commit: history.latest.get(entryId)!,
      score: { numerator, denominator },
      rank: 0,
    };
  });

  // The common denominator cancels. Stable sorting preserves Jam order within ties.
  ranked.sort((a, b) => b.score.numerator - a.score.numerator);
  for (const [index, row] of ranked.entries()) {
    const previous = ranked[index - 1];
    row.rank =
      previous?.score.numerator === row.score.numerator
        ? previous.rank
        : index + 1;
  }
  return { source, status: "calculated", ranked, unranked };
}
