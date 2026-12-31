import common from "../../schemas/common.schema.json" with { type: "json" };
import type { Entry, Jam } from "./contracts.generated.js";
import { inspectValue, type ValidationResult } from "./input.js";
import { check, InvalidRecord, submissionPath } from "./records.js";

// Use the same four string patterns as the stored documents.
const { $defs } = common as {
  $defs: Record<
    "jamId" | "stageId" | "identifier" | "commit",
    { pattern: string }
  >;
};
const jamId = new RegExp($defs.jamId.pattern, "u");
const stageId = new RegExp($defs.stageId.pattern, "u");
const identifier = new RegExp($defs.identifier.pattern, "u");
const commit = new RegExp($defs.commit.pattern, "u");

export function checkedCommit(value: string) {
  if (typeof value !== "string" || !commit.test(value))
    throw new InvalidRecord("schema-violation", "Expected a full commit ID.");
  return value;
}

export function formatId(
  kind: "jam" | "stage",
  digits: string,
): ValidationResult<string> {
  return check(() => {
    if (
      (kind !== "jam" && kind !== "stage") ||
      typeof digits !== "string" ||
      !inspectValue(digits).ok
    )
      throw new InvalidRecord(
        "schema-violation",
        "Expected a decimal Jam or stage ID.",
      );
    const id = digits.padStart(kind === "jam" ? 3 : 2, "0");
    if (!(kind === "jam" ? jamId : stageId).test(id))
      throw new InvalidRecord(
        "schema-violation",
        "Expected a positive ID without excess padding.",
      );
    return id;
  });
}

/** Suggest IDs for new slots in input order. Never rename existing entries. */
export function suggestEntryIds(
  agentIds: readonly string[],
  reserved: readonly string[] = [],
): ValidationResult<string[]> {
  return check(() => {
    for (const list of [agentIds, reserved]) {
      if (
        !Array.isArray(list) ||
        !inspectValue(list).ok ||
        list.some(
          (id: unknown) => typeof id !== "string" || !identifier.test(id),
        )
      )
        throw new InvalidRecord(
          "schema-violation",
          "Expected agent or entry identifiers.",
        );
    }
    const used = new Set(reserved);
    if (used.size !== reserved.length)
      throw new InvalidRecord("duplicate-id", "Duplicate reserved entry ID.");
    const counts = new Map<string, number>();
    for (const id of agentIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    // Protect a single agent's own ID even if it resembles another slot's suffix.
    for (const id of counts.keys()) used.add(id);
    const existing = new Set(reserved);
    const next = new Map<string, number>();
    return agentIds.map((id) => {
      if (counts.get(id) === 1 && !existing.has(id)) return id;
      let n = next.get(id) ?? 1;
      while (used.has(id + "-" + n)) n++;
      next.set(id, n + 1);
      const slot = id + "-" + n;
      used.add(slot);
      return slot;
    });
  });
}

export const contextPath = ".silicon-jam/context.md";

// These are candidates for development commits, never proof of contribution.
export function entryMetadata(jam: Jam, stage: string, entry: Entry) {
  const { id, agentId, operatorId } = entry;
  const { attribution } = jam.agents.find((agent) => agent.id === agentId)!;
  const root = "jams/" + jam.id + "/";
  const work = root + "entries/" + id + "/";
  const target = jam.id + "/" + id;
  let coAuthor: string | undefined;
  if (attribution.mode === "co-author") {
    const { name, email } = attribution;
    if (/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(name + email))
      throw new InvalidRecord("unsafe-output", "Unsafe co-author trailer.");
    coAuthor = "Co-authored-by: " + name + " <" + email + ">";
  }
  return {
    jamId: jam.id,
    stageId: stage,
    entryId: id,
    agentId,
    operatorId,
    chatLanguage: entry.chatLanguage ?? jam.languages.chat,
    attribution: {
      mode: attribution.mode,
      agent: "Agent: " + agentId,
      ...(coAuthor && { coAuthor }),
    },
    branches: {
      entry: "entry/" + target,
      work: "work/" + target + "/" + stage,
      prepare: "jam/" + jam.id + "/prepare",
      feedback: "jam/" + jam.id + "/feedback/" + stage,
      twist: "jam/" + jam.id + "/twist/" + stage,
      publish: "publish/" + jam.id,
    },
    paths: {
      context: contextPath,
      project: work + "project/",
      submission: submissionPath(root, id, stage),
      feedback: root + "feedback/" + stage + "/" + id + ".json",
      twist: root + "twists/" + stage + ".json",
    },
  };
}

export type EntryMetadata = ReturnType<typeof entryMetadata>;
