/**
 * lib/modas/learning/distill.ts — A repeated, accepted model proposal becomes a words sensor (M6, pure)
 *
 * When the same reader keeps proposing the same kind of line for the same subject, and those rows keep being
 * accepted, propose one words sensor so the model call can stop. The spec is the words shared by those lines,
 * at least two of them, each at least four letters. The sentence itself is not stored. At most one a night.
 * It is a draft: the proposer still backtests it and never writes it live.
 */
import type { SensorDraft } from "./propose"

export const DISTILL_REPEATS = 3

const STOP = new Set("a an the to of and or i you me my we they it is was be for in on at with from that this your".split(" "))

export interface DistillCue {
  address: string
  source: string
  readerId: string
  kind: string
  text: string
  modaId: string
}

function contentWords(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const w of text.toLowerCase().split(/[^a-z]+/)) {
    if (w.length < 4 || STOP.has(w) || seen.has(w)) continue
    seen.add(w)
    out.push(w)
  }
  return out
}

/** The words every accepted text in the group shares, in first-seen order. */
function shared(texts: readonly string[]): string[] {
  if (!texts.length) return []
  let keep = contentWords(texts[0]!)
  for (const text of texts.slice(1)) {
    const have = new Set(contentWords(text))
    keep = keep.filter((w) => have.has(w))
  }
  return keep
}

/** At most one draft: the accepted group that repeated most, with two or more shared words. */
export function distillDrafts(cues: readonly DistillCue[], accepted: ReadonlySet<string>, min = DISTILL_REPEATS): SensorDraft[] {
  const groups = new Map<string, { source: string; modaId: string; kind: string; addresses: Set<string>; texts: string[] }>()
  for (const c of cues) {
    if (!accepted.has(c.address) || !c.modaId || !c.source) continue
    const key = `${c.readerId}|${c.kind}|${c.modaId}|${c.source}`
    const g = groups.get(key) ?? { source: c.source, modaId: c.modaId, kind: c.kind, addresses: new Set<string>(), texts: [] }
    if (!g.addresses.has(c.address)) {
      g.addresses.add(c.address)
      g.texts.push(c.text)
    }
    groups.set(key, g)
  }
  let best: { words: string[]; modaId: string; source: string; kind: string; n: number } | null = null
  for (const g of groups.values()) {
    if (g.addresses.size < min) continue
    const words = shared(g.texts)
    if (words.length < 2) continue
    if (!best || g.addresses.size > best.n) best = { words, modaId: g.modaId, source: g.source, kind: g.kind, n: g.addresses.size }
  }
  if (!best) return []
  return [
    {
      title: `Same lines: ${best.kind}`.slice(0, 80),
      kind: "words",
      spec: best.words.join("\n"),
      flags: "",
      family: best.kind.slice(0, 40),
      scope: [best.source],
      polarity: "excite",
      modaId: best.modaId,
    },
  ]
}
