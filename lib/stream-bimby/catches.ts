/**
 * lib/stream-bimby/catches.ts — The chat lane's catches as a card of filings
 *
 * A chat line ("carl is getting ready for bed. thinking about a now bimby …") gets a reply from the
 * chat lane (`lib/bim-flow/chat-lane.ts`) and, beside it, the things it said worth keeping. Each catch
 * becomes one executor line on the same card the Stream BIMBY draws, so Accept files it the same way
 * and nothing is filed before that.
 *
 *   note  → `note: <text> at HH:MM`   (a Tracking note at the send minute; the Day Log reads it)
 *   idea  → `inbox: idea - <text>`
 *   todo  → `to do today: <text>`
 */
import type { ChatCatch } from "@/lib/bim-flow/chat-lane"
import type { ReportPlan } from "@/lib/report-bimby/types"
import { planFrom, type Filing } from "./parse"

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`

/** A colon in the text would read as a list path or a second verb; a dash keeps the words. */
const flat = (s: string) => s.replace(/\s*:\s*/g, " - ").replace(/\s+/g, " ").trim()

export function catchFiling(c: ChatCatch, now: Date): Filing {
  const text = flat(c.text)
  switch (c.kind) {
    case "note":
      return { route: "note", line: `note: ${text} at ${hhmm(now)}`, reasoning: "Something that happened, kept as a note at the minute you said it.", source: c.source }
    case "idea":
      return { route: "inbox", line: `inbox: idea - ${text}`, reasoning: "An idea for later, kept in Inbox.", source: c.source }
    case "todo":
      return { route: "todo", line: `to do today: ${text}`, reasoning: "Something to do, put on To Do today.", source: c.source }
  }
}

/** The card for a chat reply's catches, or null when there are none. The plan id says it came from chat. */
export function catchPlan(text: string, now: Date, catches: ChatCatch[]): ReportPlan | null {
  if (!catches.length) return null
  const plan = planFrom(text, now, catches.map((c) => catchFiling(c, now)), [`The chat lane caught ${catches.length} thing${catches.length === 1 ? "" : "s"} worth keeping in this line.`])
  const id = (s: string) => s.replace(/^stream_/, "catch_")
  return plan.effects.length ? { ...plan, id: id(plan.id), effects: plan.effects.map((e) => ({ ...e, id: id(e.id) })) } : null
}
