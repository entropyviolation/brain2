/**
 * lib/modas/learning/recall.ts — The nightly sample of rows that woke nothing (M6, pure)
 *
 * Feedback only arrives on rows that woke something, so a miss of the "should have woken" kind is never seen.
 * Each night, sample a small set of silent rows, stratified by source. One model call may label them; those
 * labels are `machine` and never evidence. Three go on the card for a person to confirm. Confirmed labels are
 * the recall set.
 */
export const RECALL_SAMPLE = 20
export const RECALL_CARD = 3

export interface SilentRow {
  address: string
  source: string
  day: string
  text: string
}

/** Up to `n` silent rows, round-robin across sources, in day then address order within a source. */
export function pickRecall(rows: readonly SilentRow[], n = RECALL_SAMPLE): SilentRow[] {
  const by = new Map<string, SilentRow[]>()
  const sorted = [...rows].filter((r) => r.address && r.text.trim()).sort((a, b) => a.day.localeCompare(b.day) || a.address.localeCompare(b.address))
  for (const r of sorted) {
    const list = by.get(r.source) ?? []
    list.push(r)
    by.set(r.source, list)
  }
  const sources = [...by.keys()].sort()
  const out: SilentRow[] = []
  let i = 0
  while (out.length < n) {
    let took = false
    for (const source of sources) {
      const row = by.get(source)![i]
      if (!row) continue
      out.push(row)
      took = true
      if (out.length === n) break
    }
    if (!took) break
    i += 1
  }
  return out
}

export interface RecallPrompt {
  system: string
  user: string
}

/** The one batched call. The rows are the batch; nothing else from the vault is in it. */
export function recallPrompt(rows: readonly SilentRow[], modas: readonly { id: string; title: string }[]): RecallPrompt {
  const subjects = modas.map((m) => `${m.id} (${m.title})`).join(", ") || "(none)"
  const lines = rows.map((r, i) => `${i + 1}. ${r.address} [${r.source}] ${r.text}`).join("\n")
  return {
    system:
      "You label rows that no detector noticed. For each row, say which subjects, if any, it is about. " +
      "Answer only with JSON {\"labels\":[{\"address\":\"...\",\"modaIds\":[\"...\"]}]}. " +
      "An empty modaIds means the row is about none of them. Use only the ids you were given.",
    user: `Subjects: ${subjects}\n\nRows:\n${lines}`,
  }
}

/** Labels the model returned, kept only when the address was in the batch and the id was a subject. */
export function parseRecall(raw: unknown, addresses: ReadonlySet<string>, modaIds: ReadonlySet<string>): { address: string; modaIds: string[] }[] {
  const labels = raw && typeof raw === "object" && "labels" in raw ? (raw as { labels?: unknown }).labels : raw
  if (!Array.isArray(labels)) return []
  const out: { address: string; modaIds: string[] }[] = []
  const seen = new Set<string>()
  for (const row of labels) {
    if (!row || typeof row !== "object") continue
    const address = "address" in row && typeof row.address === "string" ? row.address : ""
    if (!address || !addresses.has(address) || seen.has(address)) continue
    seen.add(address)
    const raw: unknown[] = "modaIds" in row && Array.isArray(row.modaIds) ? row.modaIds : []
    const ids = raw.filter((id): id is string => typeof id === "string" && modaIds.has(id))
    out.push({ address, modaIds: [...new Set(ids)] })
  }
  return out
}
