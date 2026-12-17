/**
 * lib/graph/extract/line-run.ts — Run the extractor on a BIM line (idea 14)
 *
 * Proposals land in the graph inbox. Accept writes a link. Dismiss writes
 * nothing. A line that names no vault item adds nothing.
 */
import { allRelations } from "@/lib/relation-registry"
import { useTaskStore } from "@/lib/task-store"
import { useGraphInboxStore } from "@/lib/graph/graph-inbox-store"
import { extractFromLine } from "@/lib/graph/extract/vault-extract"

export function extractOnSend(text: string, now = new Date()): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  const items = useTaskStore.getState().tasks
  const rows = extractFromLine(trimmed, items, allRelations(), now)
  if (!rows.length) return 0
  return useGraphInboxStore.getState().addProposals(rows)
}
