/**
 * lib/tracking-helper/fill-run.ts — BIM chat's door to fill a day's Activity gaps from the record
 *
 * `tryFillDay` is called from `sendToBim`. A line that asks to fill tracking timeblocks from
 * location, logs, chat, Screen Time and the rest becomes a Report card of Activity proposals.
 * Nothing is written until Accept. Code only; the map names places when it can (5 s).
 */
"use client"

import { loadFileEvents } from "@/lib/bim-flow/file-activity-client"
import { clock, gatherDay } from "@/lib/day-log-bimby/gather"
import { namePlaces, placeStops } from "@/lib/recap-bimby/places"
import { dayWords } from "@/lib/recap-bimby/render"
import { readRecapSources } from "@/lib/recap-bimby/sources"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { readFillAsk } from "./fill-ask"
import { fillDay, planFill, type FillDayInput } from "./fill-day"
import type { HistoryRow } from "./types"

const HISTORY_DAYS = 180
const FILE_MS = 6000

const within = <T,>(p: Promise<T | null>, ms: number): Promise<T | null> =>
  Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))])

function historyRows(before: string): HistoryRow[] {
  const floor = (() => {
    const [y, m, d] = before.split("-").map(Number)
    const t = new Date(y!, m! - 1, d!)
    t.setDate(t.getDate() - HISTORY_DAYS)
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`
  })()
  const names = new Map<string, string>()
  for (const s of useTimeTrackingStore.getState().scopes) {
    for (const p of s.pens) names.set(`${s.id}:${p.id}`, p.name)
  }
  const out: HistoryRow[] = []
  for (const e of useTimeTrackingStore.getState().entries) {
    if (e.date < floor || e.date >= before) continue
    if (e.scopeId !== "activity" && e.scopeId !== "location") continue
    if (e.kind === "instant" || e.endMin <= e.startMin) continue
    out.push({ date: e.date, scopeId: e.scopeId, pen: names.get(`${e.scopeId}:${e.penId}`) ?? e.penId, startMin: e.startMin, endMin: e.endMin })
  }
  return out
}

export interface FillReply {
  text: string
  route: string
  reportId?: string
}

export async function tryFillDay(
  text: string,
  now: Date,
  read: (date: string) => ReturnType<typeof readRecapSources> = readRecapSources,
  extra: { files?: FillDayInput["files"]; history?: HistoryRow[]; namePlaces?: boolean } = {},
): Promise<FillReply | null> {
  const date = readFillAsk(text, now)
  if (!date) return null
  const src = read(date)
  const evidence = gatherDay(src.day)
  const places = extra.namePlaces === false ? placeStops(evidence) : await namePlaces(placeStops(evidence))
  const files = extra.files !== undefined ? extra.files : await within(loadFileEvents(4), FILE_MS)
  const input: FillDayInput = {
    date,
    evidence,
    scopes: src.day.scopes.map((s) => ({ id: s.id, name: s.name, pens: s.pens.map((p) => ({ id: p.id, name: p.name })) })),
    places,
    files,
    history: extra.history ?? historyRows(date),
    now,
  }
  const result = fillDay(input)
  const plan = planFill(text, result, now)
  if (plan.effects.length) useReportStore.getState().put(plan)
  const named = dayWords(date, now)
  const listed = result.blocks.map((b) => `• ${b.activity} ${clock(b.startMin)}–${clock(b.endMin)}`).join("\n")
  const left = result.leftover.length ? `\nStill untracked (no strong signal): ${result.leftover.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(", ")}.` : ""
  if (!plan.effects.length) {
    return {
      text: `I read every source I have for ${named} (location, Screen Time, BIM chat, logs, calls, files) and found nothing strong enough to name an untracked stretch. Silence is not evidence. ${result.trace[0] ?? ""}${left}`,
      route: `FILL · ${date} · 0 blocks · code`,
    }
  }
  return {
    text: `Proposed ${plan.effects.length} Activity block${plan.effects.length === 1 ? "" : "s"} for ${named} from location, Screen Time, logs, chat and the rest. Notes on each card say what the data showed. Nothing is saved until you Accept.\n${listed}${left}`,
    route: `FILL · ${date} · ${plan.effects.length} blocks · code`,
    reportId: plan.id,
  }
}
