/**
 * lib/memory-graph/about-chat.ts — the GRAPH tab's Summarize key
 *
 * Posts a distilled account of one record into BIM chat, from its id. The model writes it from everything
 * Brain2 holds on that record. The next statement in chat proposes edits to it. Nothing is logged as a capture.
 */

import { bimLine, lineId } from "@/lib/ingest/bim-chat-line"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { useBimLlmMode } from "@/lib/ingest/bim-switchboard"
import { summaryTitle, summarizeItem } from "@/lib/record-summary/run"
import { useTaskStore } from "@/lib/task-store"

export async function postAbout(itemId: string): Promise<boolean> {
  const item = useTaskStore.getState().tasks.find((t) => t.id === itemId)
  if (!item) return false
  const at = new Date().toISOString()
  const title = summaryTitle(item)
  const mine = { id: lineId(), at, who: "you" as const, text: `Summarize ${title} from the graph.` }
  const waitId = lineId()
  const waiting = { id: waitId, at, who: "bim" as const, text: "…", waiting: true, replyTo: mine.id }
  useBimChatStore.setState((s) => ({ lines: [...s.lines, mine, waiting], openStartedAt: s.openStartedAt || at }))
  let reply = bimLine("I couldn't summarize that.", { route: "RECORD · summary · code", kind: "tell", replyTo: mine.id })
  try {
    const said = await summarizeItem(item, { llm: useBimLlmMode.getState().on })
    reply = bimLine(said.text, { route: said.route, kind: "tell", replyTo: mine.id, summaryFor: said.itemId })
  } catch {
    /* the waiting line becomes the short miss below */
  }
  useBimChatStore.setState((s) => ({ lines: s.lines.map((l) => (l.id === waitId ? { ...reply, id: waitId, at, replyTo: mine.id } : l)) }))
  return true
}
