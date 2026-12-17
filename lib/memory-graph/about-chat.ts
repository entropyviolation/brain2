/**
 * lib/memory-graph/about-chat.ts — the GRAPH tab's Summarize key
 *
 * Posts what the graph holds about one node as a BIM reply, straight from its id. No words are routed, so a
 * "tell me" in an unrelated line never lands here, and a node never gets logged as something you said.
 */

import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { bimLine, lineId } from "@/lib/ingest/bim-chat-line"
import { useItemTypeStore } from "@/lib/item-type-store"
import { itemTitle } from "@/lib/item-utils"
import { allRelations } from "@/lib/relation-registry"
import { useTaskStore } from "@/lib/task-store"
import { aboutAnswer } from "./about"

export function postAbout(itemId: string): boolean {
  const { tasks, lists } = useTaskStore.getState()
  const item = tasks.find((t) => t.id === itemId)
  if (!item) return false
  const chat = useBimChatStore.getState()
  const said = aboutAnswer({ item, items: tasks, lists, defs: allRelations().filter((d) => !d.archived), rules: useItemTypeStore.getState().relationRules, lines: chat.lines })
  const at = new Date().toISOString()
  const mine = { id: lineId(), at, who: "you" as const, text: `Summarize ${itemTitle(item) || "this"} from the graph.` }
  const reply = bimLine(said.text, { route: "GRAPH · summary · code", kind: "tell", replyTo: mine.id, listShow: { title: itemTitle(item) || "Untitled", itemIds: said.itemIds } })
  useBimChatStore.setState((s) => ({ lines: [...s.lines, mine, reply], openStartedAt: s.openStartedAt || at }))
  return true
}
