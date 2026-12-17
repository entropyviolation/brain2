/**
 * lib/reviewer-bimby/sources.ts — Read one day's material from the live stores and the hub
 *
 * Tracking (every view) through the Day Log's sources and ledger; BIM chat conversations whole; the day's texts
 * from the texts report; what the phone heard, grouped into talks; open loops. Secret rows and `\secret` spans
 * stay out. A source that cannot be read is named in `missing`, so the review says what it did not see.
 */
"use client"

import { groupConversations } from "@/lib/ambient/conversations"
import { personSpans } from "@/lib/ambient/ask"
import { loadHeard } from "@/lib/ambient/client"
import { gatherDay } from "@/lib/day-log-bimby/gather"
import { readDaySources } from "@/lib/day-log-bimby/sources"
import { chatStore } from "@/lib/ingest/bim-chat-convos"
import { convoEntries, convoLabel } from "@/lib/ingest/bim-chat"
import { liveLoops } from "@/lib/open-loops/run"
import { stripSecretsDeep } from "@/lib/secrets"
import { liveStreamOf } from "@/lib/stream/read"
import { loadTextsDay } from "./client"
import { distillConvos } from "./distill"
import { bimConvos, heardConvos, ledgerLines, textConvos } from "./gather"
import type { PassiveDay } from "./review"
import type { DayMaterial, ReviewConvo } from "./types"
import { checkUse } from "./used"

const dayBounds = (date: string): [number, number] => {
  const [y, m, d] = date.split("-").map(Number)
  const from = new Date(y!, m! - 1, d!).getTime()
  return [from, new Date(y!, m! - 1, d! + 1).getTime()]
}

async function passiveConvos(date: string, missing: string[], src: ReturnType<typeof readDaySources>): Promise<ReviewConvo[]> {
  const [from, to] = dayBounds(date)
  const out: ReviewConvo[] = []
  const texts = await loadTextsDay(date)
  if (texts.threads) out.push(...textConvos(texts.threads))
  else missing.push(`texts: ${texts.error}`)
  const heard = await loadHeard(from, to)
  if (heard) out.push(...heardConvos(groupConversations(heard, personSpans(src.entries as never, src.scopes as never, from, to))))
  else missing.push("heard: the hub did not answer")
  return out
}

export async function readDayMaterial(date: string, minUseRows: number): Promise<DayMaterial> {
  const use = checkUse(liveStreamOf(date), minUseRows)
  const missing: string[] = []
  if (!use.used) return { date, use, ledger: [], convos: [], loops: [], missing, aliases: {} }

  const src = readDaySources(date, false)
  const ledger = ledgerLines(gatherDay(src))
  const chats = stripSecretsDeep(convoEntries(chatStore().getState())).map((c) => ({ id: c.id, title: convoLabel(c), lines: c.lines }))
  // Distilled before any model reads it: short aliases, no filler, runs merged, BIM's replies cut (`distill.ts`).
  const { convos, aliases } = distillConvos([...bimConvos(chats, date), ...(await passiveConvos(date, missing, src))], date)
  const loops = liveLoops()
    .filter((l) => l.status === "open")
    .slice(0, 60)
    .map((l) => `- ${l.kind}: ${l.what}${l.with ? ` (with ${l.with})` : ""}, said ${l.days} day(s), ${l.age} days old`)
  return { date, use, ledger, convos, loops, missing, aliases }
}

/** A day with no day review, for the week: the ledger and the talks the phone and hub gathered. */
export async function readPassiveDay(date: string): Promise<PassiveDay> {
  const src = readDaySources(date, false)
  const missing: string[] = []
  const { convos, aliases } = distillConvos(await passiveConvos(date, missing, src), date)
  return { date, ledger: ledgerLines(gatherDay(src)), convos, aliases }
}
