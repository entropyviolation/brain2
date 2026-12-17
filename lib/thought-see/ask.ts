/**
 * lib/thought-see/ask.ts — A small model proposes cluster names and CBT-style tags
 *
 * The night passes a `ModelCall`. A throw, or an answer that is not two words or not
 * in the tag list, leaves that name or tag empty. Nothing here is a forecast feature.
 */
import type { ModelCall } from "@/lib/bim-flow/ollama"
import type { NameProposer } from "./names"
import { twoWords } from "./names"
import type { TagProposer } from "./tags"
import { THOUGHT_TAGS } from "./types"

/** Lines tagged in one night. The rest wait for the next pass. */
const TAG_BATCH = 24

const NAME_SYSTEM =
  "You name thought clusters. Each cluster is a few lines one person wrote. " +
  'Reply with a two-word name for each, in order, no judgement. JSON: {"names":["two words"]}. ' +
  "Two words exactly. Skip a cluster with an empty string when the lines do not share a subject."

const TAG_SYSTEM =
  "You tag lines with thinking patterns. Use only these labels, and only when the line shows that pattern: " +
  `${THOUGHT_TAGS.join(", ")}. A line may have none. ` +
  'JSON: {"rows":[{"id":"...","tags":["planning"]}]}. Do not invent a label.'

/** One call, two-word names, aligned with the clusters passed in. */
export function nameProposer(ask: ModelCall): NameProposer {
  return async (clusters) => {
    const out = (await ask({
      system: NAME_SYSTEM,
      user: clusters.map((c, i) => `${i + 1}. ${c.samples.filter(Boolean).slice(0, 8).join(" | ") || "(no lines)"}`).join("\n"),
      schema: { type: "object", properties: { names: { type: "array", items: { type: "string" } } }, required: ["names"] },
      maxTokens: 120,
    })) as { names?: unknown } | null
    const names = Array.isArray(out?.names) ? out.names : []
    return clusters.map((_, i) => (typeof names[i] === "string" ? twoWords(names[i]) ?? null : null))
  }
}

/** One call for the lines that still have no tag. Unknown labels are dropped by `proposeTags`. */
export function tagProposer(ask: ModelCall): TagProposer {
  return async (lines) => {
    const batch = lines.slice(0, TAG_BATCH)
    if (!batch.length) return []
    const out = (await ask({
      system: TAG_SYSTEM,
      user: batch.map((l) => `${l.id}\t${l.text}`).join("\n"),
      schema: {
        type: "object",
        properties: {
          rows: {
            type: "array",
            items: {
              type: "object",
              properties: { id: { type: "string" }, tags: { type: "array", items: { type: "string" } } },
              required: ["id", "tags"],
            },
          },
        },
        required: ["rows"],
      },
      maxTokens: 400,
    })) as { rows?: unknown } | null
    if (!Array.isArray(out?.rows)) return []
    return out.rows.flatMap((row) => {
      if (!row || typeof row !== "object") return []
      const id = "id" in row && typeof row.id === "string" ? row.id : ""
      const tags = "tags" in row && Array.isArray(row.tags) ? row.tags.filter((t: unknown): t is string => typeof t === "string") : []
      return id ? [{ id, tags }] : []
    })
  }
}
