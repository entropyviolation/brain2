/**
 * lib/modas/activation/readers.ts — Readers that a woken moda runs (pure)
 *
 * M5. A reader registers against moda kinds and returns proposals; it never writes. Code places them. The only
 * reader here is the generic subject reader, so fan-out has something to do: for any non-`self` moda, when the row
 * names the moda's subject, it proposes a `state` claim that the row spoke of it, with the row as evidence.
 * The Told reader joins this registry with the Told port (**Planned**, M4 second part, after M1b).
 */
import type { Moda } from "@/lib/modas/moda-type"
import { namesIn } from "./fire"
import type { ActivationRow, ModaProposal, ModaReader, ReaderContext } from "./types"

/** True when the row touches or names the subject. */
export function rowNamesSubject(row: ActivationRow, subject: string, ctx: ReaderContext): boolean {
  if (row.itemIds?.includes(subject)) return true
  const names = ctx.names[subject] ?? []
  if (row.with && names.some((n) => n.toLowerCase() === row.with!.trim().toLowerCase())) return true
  return names.some((n) => namesIn(row.text, n))
}

export const SUBJECT_READER: ModaReader = {
  id: "subject",
  kinds: "non-self",
  model: false,
  read(row: ActivationRow, moda: Moda, ctx: ReaderContext): ModaProposal[] {
    if (!moda.subject || !rowNamesSubject(row, moda.subject, ctx)) return []
    return [
      {
        modaId: moda.id,
        readerId: "subject",
        kind: "state",
        order: row.order === "said" ? "said" : "counted",
        text: `Came up: ${row.text}`.slice(0, 280),
        supportedBy: [row.address],
      },
    ]
  },
}

export const DEFAULT_READERS: readonly ModaReader[] = [SUBJECT_READER]

export function readersFor(moda: Moda, readers: readonly ModaReader[]): ModaReader[] {
  return readers.filter((r) => (r.kinds === "non-self" ? moda.kind !== "self" : r.kinds.includes(moda.kind)))
}
