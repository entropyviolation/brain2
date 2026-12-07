/**
 * lib/list-add-bimby/shown.ts — "add <thing>" right after BIM showed a list puts it on that list (pure)
 *
 * Why (2026-12-06): BIM showed a list card, and the next line, `add "help Carl with the boxes"`, was logged as a
 * Tracking line ("Logged: add …"). A bare add names no list; the list on screen is the one meant.
 *
 * Only a line that is all add: "add X", `add "X"`, "also add X", "put X on it", "add X to this list". A line that
 * names another place ("add milk to the grocery list") is the List Add lane's; "add a button …" is the buttons'.
 */

import type { ListShow } from "@/lib/list-show-bimby/run"
import { titleFrom, type AddAsk, type AddTarget } from "./parse"

const BARE =
  /^(?:(?:also|and|oh|ok(?:ay)?|pls|please|can\s+you|could\s+you)\s+)*(?:add|put|throw|stick|pop|toss)\s+(?:on\s+)?(?:(?:["“']([^"”]{2,120})["”'])|(.{2,120}?))(?:\s+(?:to|on|onto|in|into)\s+(?:it|that|this|there|that\s+one|(?:the|this|that)\s+(?:list|card|one)))?(?:\s+(?:too|as\s+well|also|pls|please))?\s*[.!]*$/i
/** A plain thing that names somewhere else, or is one of BIM's own kinds of thing, is not this lane's. */
const ELSEWHERE = /\b(?:to|on|onto|into|in|under)\s+(?:my|the|a|an|today|tomorrow|to\s*-?\s*do)\b|\blists?\b/i
const OWN_KIND = /^(?:an?\s+)?(?:new\s+)?(?:habit|reminder|timer|countdown|alarm|list|column|attribute|type)\b|\b(?:button|quick\s+keys?|widget)s?\b/i
const DEICTIC = /^(?:it|this|that|these|those|them|this\s+one|that\s+one)$/i

/** The thing a bare add names, or null when the line is not a bare add. */
export function readShownAdd(text: string): string | null {
  const t = text.trim().replace(/[‘’]/g, "'")
  const m = BARE.exec(t)
  if (!m) return null
  const quoted = m[1]?.trim()
  const plain = m[2]?.trim()
  const thing = quoted || plain
  if (!thing || DEICTIC.test(thing) || OWN_KIND.test(thing)) return null
  if (!quoted && ELSEWHERE.test(plain!)) return null
  return thing
}

/** Where the shown card puts it: the list(s) it showed, or the To Do day it showed. Null for a pick of items. */
export function shownTarget(show: ListShow, now: Date): AddTarget | null {
  if (show.listIds?.length) return { kind: "list", ids: show.listIds, name: show.title, said: show.title }
  if (show.period?.kind === "day") {
    const [y, mo, d] = show.period.date.split("-").map(Number)
    const day = new Date(y!, mo! - 1, d!)
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const offset = Math.round((day.getTime() - today.getTime()) / 86_400_000)
    if (offset < 0) return null
    return { kind: "todo", offset, label: offset === 0 ? "today" : offset === 1 ? "tomorrow" : show.period.label, said: show.title }
  }
  return null
}

/** The whole read: the thing, on the shown card's list. Null when either is missing. */
export function readShownAddAsk(text: string, show: ListShow | null, now: Date): AddAsk | null {
  if (!show) return null
  const thing = readShownAdd(text)
  if (!thing) return null
  const target = shownTarget(show, now)
  if (!target) return null
  const { title, urgent } = titleFrom(thing)
  if (!title) return null
  return { title, detail: "", urgent, steps: [], targets: [target], hedged: false }
}
