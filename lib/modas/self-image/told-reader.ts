/**
 * lib/modas/self-image/told-reader.ts — The Told reader as a reader of the `self` moda (pure)
 *
 * M5. When activation wakes the `self` moda on a chat row, this reads the row the way the Told path does
 * (`readToldLine`, the same patterns, the same guards) and proposes each told sentence. It never writes: in shadow
 * the proposals go on the trace only, and the Told path still places. The shadow report compares the two.
 */
import type { ModaReader } from "@/lib/modas/activation/types"
import { readToldLine, type ToldPattern } from "./told"

export function toldModaReader(patterns?: readonly ToldPattern[]): ModaReader {
  return {
    id: "told",
    kinds: ["self"],
    model: false,
    read: (row, moda) =>
      row.source !== "chat" || row.machine
        ? []
        : readToldLine(row.text, patterns).map((r) => ({
            modaId: moda.id,
            readerId: "told",
            kind: r.kind,
            order: "said" as const,
            text: r.text,
            supportedBy: [row.address],
          })),
  }
}
