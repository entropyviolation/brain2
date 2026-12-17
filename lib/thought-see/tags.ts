/**
 * lib/thought-see/tags.ts — CBT-style tags as proposals, and the count
 *
 * A small model may attach these labels. Code only keeps the ones in the list and counts them.
 * The person's own labels live beside the proposals (`toggleLabel`). The night does not clear them.
 */

import { THOUGHT_TAGS, type ThoughtTag } from "./types"

const ALLOWED = new Set<string>(THOUGHT_TAGS)

export type TagProposer = (lines: { id: string; text: string }[]) => Promise<{ id: string; tags: string[] }[]>

export function keepTags(tags: readonly string[]): ThoughtTag[] {
  const out: ThoughtTag[] = []
  for (const t of tags) {
    if (ALLOWED.has(t) && !out.includes(t as ThoughtTag)) out.push(t as ThoughtTag)
  }
  return out
}

/** Add or remove one of the person's labels. Proposals stay where the night put them. */
export function toggleLabel(labels: Record<string, ThoughtTag[]>, id: string, tag: ThoughtTag): Record<string, ThoughtTag[]> {
  const cur = keepTags(labels[id] ?? [])
  const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : keepTags([...cur, tag])
  const out = { ...labels }
  if (next.length) out[id] = next
  else delete out[id]
  return out
}

/** How many proposals carry each label. Unknown labels are not counted. */
export function countTags(rows: readonly { tags: readonly string[] }[]): Record<ThoughtTag, number> {
  const counts = Object.fromEntries(THOUGHT_TAGS.map((t) => [t, 0])) as Record<ThoughtTag, number>
  for (const row of rows) for (const t of keepTags(row.tags)) counts[t] += 1
  return counts
}

/**
 * Ask the proposer only for lines that have no proposal yet. A throw leaves the prior map
 * and does not stop the night.
 */
export async function proposeTags(
  lines: readonly { id: string; text: string }[],
  proposer: TagProposer,
  prior: Record<string, ThoughtTag[]>,
): Promise<{ tags: Record<string, ThoughtTag[]>; asked: boolean; failed?: string }> {
  const need = lines.filter((l) => !prior[l.id]?.length)
  if (!need.length) return { tags: prior, asked: false }
  try {
    const got = await proposer(need.map((l) => ({ id: l.id, text: l.text })))
    const tags = { ...prior }
    for (const row of got) {
      const kept = keepTags(row.tags)
      if (kept.length) tags[row.id] = kept
    }
    return { tags, asked: true }
  } catch (e) {
    return { tags: prior, asked: true, failed: e instanceof Error ? e.message : "tags skipped" }
  }
}
