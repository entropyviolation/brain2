/**
 * lib/cycle-bimby/run.ts — the Cycle BIMBY in BIM chat
 *
 * A plain cycle line (`readCycle`) becomes a card in the Report store with one `cycle` change per mark, so the
 * accept path is the Report BIMBY's (`applyCycleEffect` → `setCycleFlag`). A line that adds to a cycle card made in
 * the last 15 minutes ("also bleeding today") joins that card instead of starting a new one. Nothing is written
 * until accept. A bare "bleeding" is asked with keys.
 */
"use client"

import { useReportStore } from "@/lib/report-bimby/store"
import { fieldValue, type Effect, type ReportPlan } from "@/lib/report-bimby/types"
import { dayFrom, readCycle, type CycleMark } from "./read"

export const JOIN_MS = 15 * 60_000

export interface CycleReply {
  text: string
  route: string
  reportId?: string
  choices?: { label: string; text: string }[]
}

let seq = 0
const eid = () => `cycle-${Date.now().toString(36)}-${++seq}`
const dayWord = (offset: number) => (offset === 0 ? "today" : offset === -1 ? "yesterday" : "the day before yesterday")

function effectOf(mark: CycleMark, now: Date): Effect {
  const date = dayFrom(now, mark.dayOffset)
  return {
    id: eid(),
    kind: "cycle",
    title: `Cycle: mark ${mark.flag} on ${date}`,
    reasoning: [
      mark.start ? `"${mark.phrase}" says your period started ${dayWord(mark.dayOffset)}; its first day is a bleeding day.` : `"${mark.phrase}" says ${mark.flag} ${dayWord(mark.dayOffset)}.`,
      "Only that day's mark changes. The Cycle calendar works out the phase from the marks.",
    ],
    evidence: [],
    fields: [
      { key: "date", label: "Day", type: "text", value: date },
      { key: "flag", label: "Mark", type: "select", value: mark.flag, options: ["bleeding", "spotting", "ovulation"] },
    ],
    status: "pending",
  }
}

/** The newest card with a cycle change, made in the last 15 minutes. */
function recentCycleCard(now: Date): ReportPlan | null {
  const { plans, order } = useReportStore.getState()
  for (const id of [...order].reverse()) {
    const p = plans[id]
    if (!p) continue
    const age = now.getTime() - new Date(p.at).getTime()
    if (age < 0 || age > JOIN_MS) return null
    if (p.effects.some((e) => e.kind === "cycle")) return p
  }
  return null
}

export function tryCycle(text: string, now: Date): CycleReply | null {
  const read = readCycle(text)
  if (!read) return null
  const recent = recentCycleCard(now)
  if (read.kind === "ask") {
    // Right after a cycle card, a bare "bleeding today" is more of the same.
    if (!recent) {
      const day = dayWord(read.dayOffset)
      return {
        text: "Is that your period, or something else bleeding? Nothing filed yet.",
        route: "CYCLE · asked · code",
        choices: [
          { label: "Period", text: `period bleeding ${day}` },
          { label: "Something else", text: `log: ${text.trim()}` },
        ],
      }
    }
    return join(recent, [{ flag: "bleeding", dayOffset: read.dayOffset, phrase: text.trim() }], now)
  }
  if (recent && (read.follow || recent.effects.some((e) => e.kind === "cycle" && e.status === "pending"))) return join(recent, read.marks, now)
  const plan: ReportPlan = { id: `cycle-${now.getTime().toString(36)}`, text, at: now.toISOString(), trace: [`Cycle BIMBY: ${read.marks.map((m) => `${m.flag} ${dayFrom(now, m.dayOffset)}`).join(", ")}.`], effects: read.marks.map((m) => effectOf(m, now)) }
  useReportStore.getState().put(plan)
  const n = plan.effects.length
  return {
    text: `${plan.effects.map((e) => e.title.replace(/^Cycle: m/, "M")).join("; ")}. ${n === 1 ? "It's" : "They're"} on the card; nothing is saved until you accept.`,
    route: "CYCLE · card · code",
    reportId: plan.id,
  }
}

function join(plan: ReportPlan, marks: CycleMark[], now: Date): CycleReply {
  const has = (m: CycleMark) => plan.effects.some((e) => e.kind === "cycle" && fieldValue(e, "flag") === m.flag && fieldValue(e, "date") === dayFrom(now, m.dayOffset))
  const added = marks.filter((m) => !has(m)).map((m) => effectOf(m, now))
  if (added.length) useReportStore.getState().put({ ...plan, trace: [...plan.trace, `Cycle BIMBY: added ${added.map((e) => e.title).join(", ")}.`], effects: [...plan.effects, ...added] })
  return {
    text: added.length ? `Added to the card: ${added.map((e) => e.title.replace(/^Cycle: m/, "m")).join("; ")}. Nothing is saved until you accept.` : "That day is already on the card.",
    route: "CYCLE · joined · code",
    reportId: plan.id,
  }
}
