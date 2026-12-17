/**
 * lib/thought-see/names.ts — A two-word name, proposed, then overwritten by the person
 *
 * The proposer is an interface. Clustering does not wait on it: a throw yields no names.
 * A stored rename wins over the proposal.
 */

export type NameProposer = (clusters: { key: string; samples: string[] }[]) => Promise<(string | null)[]>

/** The first two words, or nothing when the model said fewer. */
export function twoWords(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const words = raw.trim().split(/\s+/).filter(Boolean).slice(0, 2)
  return words.length === 2 ? words.join(" ") : undefined
}

export function clusterTitle(proposed: string | undefined, rename: string | undefined, index: number): string {
  const own = rename?.trim()
  if (own) return own
  const given = proposed?.trim()
  if (given) return given
  return `cluster ${index + 1}`
}

export function withRename(renames: Record<string, string>, key: string, name: string): Record<string, string> {
  const next = { ...renames }
  const t = name.trim()
  if (!t) delete next[key]
  else next[key] = t
  return next
}

/** Samples in, two-word names out, keyed by cluster. A failure returns an empty map. */
export async function proposeNames(
  clusters: { key: string; samples: string[] }[],
  proposer: NameProposer,
): Promise<Record<string, string>> {
  if (!clusters.length) return {}
  try {
    const raw = await proposer(clusters)
    const out: Record<string, string> = {}
    clusters.forEach((c, i) => {
      const name = twoWords(raw[i])
      if (name) out[c.key] = name
    })
    return out
  } catch {
    return {}
  }
}
