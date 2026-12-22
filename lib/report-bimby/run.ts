/**
 * lib/report-bimby/run.ts — BIM chat's door to the Report BIMBY
 *
 * `tryReport` is called by `sendToBim` ahead of the router. A line that reads as a status report
 * ("started my period, took 1 ibuprofen, only 3 left, been on youtube for hours") becomes a plan in
 * `useReportStore` and a short chat line pointing at it. It writes nothing: every change waits for
 * an accept on the card. Rules only, so it works with no model; Chrome history is read from the
 * visits kept on this computer. Null leaves the line to the rest of the chat.
 */
"use client"

import { loadFileEvents } from "@/lib/bim-flow/file-activity-client"
import { snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { sleepOffsets } from "@/lib/bim-flow/text-sleep"
import { loadTexts } from "@/lib/bim-flow/texts-client"
import { formatSleepDuration, offsetToLabel, sleepMinutes } from "@/lib/sleep-log"
import { useSleepStore } from "@/lib/sleep-store"
import { buildEvidence, type Evidence } from "./evidence"
import { loadKeptVisits } from "@/lib/browser-history-store"
import type { Visit } from "@/lib/browser-history"
import { INVENTORY_QTY_ATTR, findInventoryList } from "@/lib/ingest/apply-inventory"
import { resolveName } from "@/lib/ingest/name-resolve"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { finishTold } from "@/lib/follow-through/run"
import { dayKey } from "@/lib/follow-through/read"
import { hashId, type Action, type Feeling } from "@/lib/follow-through/types"
import { liveDayPlan } from "@/lib/plan-bimby/day/store"
import { readBeats } from "./beats"
import { compareDay } from "./compare"
import { looksLikeReport, parseReport } from "./parse"
import { parseDateTime } from "./time"
import { fieldValue, type ReportPlan } from "./types"
import { buildPlan, type PlanDeps } from "./plan"
import { useReportStore } from "./store"

const TWELVE_HOURS = 12 * 60 * 60_000

export async function keptVisits(): Promise<Visit[] | null> {
  if (typeof indexedDB === "undefined") return null
  try {
    const visits = await Promise.race([loadKeptVisits(), new Promise<null>((r) => setTimeout(() => r(null), 3000))])
    return visits && visits.length ? visits : null
  } catch {
    return null
  }
}

/** Wait for a source, but never past `ms`: a slow hub must not hold up the card. */
const within = <T,>(p: Promise<T | null>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))])

/**
 * Gather every sign of life the app holds for the last days: Tracking entries (Mac and iPhone Screen
 * Time, existing blocks), BIM chat and log lines, items created, Chrome visits, and, from the hub, the
 * texts and file changes. A source that cannot be reached is named on the card, not skipped silently.
 */
export async function gatherEvidence(visits: Visit[] | null, now: Date): Promise<{ evidence: Evidence; offsets: ReturnType<typeof sleepOffsets> }> {
  const snap = snapshotFromStores()
  const history = snap.history
  const sinceMs = now.getTime() - 4 * 24 * 60 * 60_000
  const [texts, files] = await Promise.all([
    within(loadTexts({ days: 60, people: snap.people, hideHandles: snap.secretHandles }), 6000),
    within(loadFileEvents(4), 6000),
  ])
  const evidence = buildEvidence({
    visits,
    entries: (history?.entries ?? []).filter((e) => !e.date || new Date(`${e.date}T00:00:00`).getTime() >= sinceMs - 24 * 60 * 60_000),
    texts: texts ? texts.filter((r) => new Date(r.at).getTime() >= sinceMs) : null,
    files,
    feed: (history?.feed ?? []).filter((f) => new Date(f.at).getTime() >= sinceMs),
    logs: (history?.logs ?? []).filter((l) => new Date(l.at).getTime() >= sinceMs),
    items: useTaskStore
      .getState()
      .tasks.map((t) => ({ at: t.createdAt ? new Date(t.createdAt as unknown as string).getTime() : NaN, title: itemTitleOrUntitled(t) }))
      .filter((i) => Number.isFinite(i.at) && i.at >= sinceMs),
  })
  const offsets = texts ? sleepOffsets(texts, (history?.entries ?? []).filter((e) => e.scope === "activity")) : null
  return { evidence, offsets }
}

export function storeDeps(visits: Visit[] | null, extra: Partial<PlanDeps> = {}): PlanDeps {
  return {
    visits,
    existingSleep: (date) => {
      const n = useSleepStore.getState().nights[date]
      if (!n || (n.sleptMin === undefined && n.wokeMin === undefined)) return null
      const mins = sleepMinutes(n)
      return `${n.sleptMin !== undefined ? offsetToLabel(n.sleptMin) : "?"} to ${n.wokeMin !== undefined ? offsetToLabel(n.wokeMin) : "?"}${mins !== null ? ` (${formatSleepDuration(mins)})` : ""}`
    },
    ...extra,
    inventory: (name) => {
      const list = findInventoryList()
      if (!list) return null
      const items = useTaskStore.getState().tasks.filter((t) => t.lists?.includes(list.id))
      const hit = resolveName(name, items.map((i) => ({ id: i.id, name: itemTitleOrUntitled(i) })))
      if (hit.status !== "match") return null
      const item = items.find((i) => i.id === hit.candidate.id)!
      const qty = Number(item.attributes?.[INVENTORY_QTY_ATTR])
      return { name: itemTitleOrUntitled(item), qty: Number.isFinite(qty) && qty >= 0 ? qty : 1 }
    },
    lastTrackedEnd: (beforeMs) => {
      let best: number | null = null
      for (const e of useTimeTrackingStore.getState().entries) {
        if (e.scopeId !== "activity" || e.kind === "instant" || e.endMin <= e.startMin) continue
        const [y, m, d] = e.date.split("-").map(Number)
        const end = new Date(y!, m! - 1, d!).getTime() + e.endMin * 60_000
        if (end <= beforeMs && end > beforeMs - TWELVE_HOURS && (best === null || end > best)) best = end
      }
      return best
    },
    companyPen: (person) => {
      const scope = useTimeTrackingStore.getState().scopes.find((s) => s.id === "company")
      if (!scope) return null
      const want = person.toLowerCase()
      const pen = scope.pens.find((p) => p.name.trim().toLowerCase() === want || p.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0] === want)
      return pen ? { view: scope.name, pen: pen.name } : null
    },
    matchPen: (label) => {
      const scope = useTimeTrackingStore.getState().scopes.find((s) => s.id === "activity")
      if (!scope) return null
      const hit = resolveName(label, scope.pens.map((p) => ({ id: p.id, name: p.name })))
      return hit.status === "match" ? hit.candidate.name : null
    },
  }
}

export interface ReportReply {
  text: string
  reportId: string
  route: string
}

export async function tryReport(text: string, now: Date): Promise<ReportReply | null> {
  if (!looksLikeReport(text)) return null
  const started = Date.now()
  const visits = await keptVisits()
  const parsed = parseReport(text)
  // Only a report that places something in time needs the wide search: a night, or an activity.
  const wide = !!parsed.wake || !!parsed.bed || parsed.segments.length > 0 ? await gatherEvidence(visits, now).catch(() => null) : null
  let plan = buildPlan(text, parsed, now, storeDeps(visits, wide ? { evidence: wide.evidence, sleepOffsets: wide.offsets } : {}))
  if (!plan.effects.length) return null
  const held = holdAgainstPlans(plan, text, now)
  plan = held.plan
  useReportStore.getState().put(plan)
  const n = plan.effects.length
  return {
    text: [`I read that as ${n} change${n === 1 ? "" : "s"}. Nothing is saved yet: open each one to see why, edit it, then accept or reject.`, ...held.lines].join("\n"),
    reportId: plan.id,
    route: `REPORT · rules · ${((Date.now() - started) / 1000).toFixed(1)}s`,
  }
}

/** What the card proposes, as follow-through actions: blocks, the night, food and drinks. */
function actionsOf(plan: ReportPlan): { action: Action; effectId: string }[] {
  const out: { action: Action; effectId: string }[] = []
  const add = (effectId: string, what: string, startMs: number, endMs: number | null, kind: Action["kind"], said: string) => {
    if (!what || Number.isNaN(startMs)) return
    const start = new Date(startMs)
    const hhmm = `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`
    const day = dayKey(start)
    out.push({ effectId, action: { id: hashId("ac", day, hhmm, what.toLowerCase()), day, at: start.toISOString(), ...(endMs !== null && !Number.isNaN(endMs) ? { end: new Date(endMs).toISOString() } : {}), what, kind, said, source: "report", asked: [] } })
  }
  for (const e of plan.effects) {
    if (e.kind === "timeblock") add(e.id, fieldValue(e, "label"), parseDateTime(fieldValue(e, "start")), parseDateTime(fieldValue(e, "end")), "activity", e.reasoning[0] ?? e.title)
    else if (e.kind === "sleep") add(e.id, "Sleep", parseDateTime(fieldValue(e, "bed")), parseDateTime(fieldValue(e, "wake")), "activity", e.title)
    else if (e.kind === "intake" && fieldValue(e, "at")) add(e.id, fieldValue(e, "what"), parseDateTime(fieldValue(e, "at")), null, fieldValue(e, "class") === "drink" ? "drink" : fieldValue(e, "class") === "food" ? "food" : "count", e.title)
  }
  return out
}

/**
 * Hold the told day against the day's plans and intentions: link what was done to the steps it
 * fulfils (LINK on the card), keep how a meal sat (FEEL), and say what was followed through, what is
 * not done yet, and what was done instead. Any failure leaves the plan as it was.
 */
function holdAgainstPlans(plan: ReportPlan, text: string, now: Date): { plan: ReportPlan; lines: string[] } {
  try {
    const told = actionsOf(plan)
    if (!told.length) return { plan, lines: [] }
    const feelings: Feeling[] = []
    for (const b of readBeats(text)) {
      if (b.kind !== "meal" || b.satisfaction === undefined) continue
      const meal = told.find((t) => t.action.kind === "food") ?? told.find((t) => /eat/i.test(t.action.what))
      if (!meal) continue
      feelings.push({ id: hashId("fe", meal.action.id, b.phrase), at: now.toISOString(), day: meal.action.day, phase: "after", actionId: meal.action.id, satisfaction: b.satisfaction, words: b.phrase, by: "said", standing: "proposed" })
    }
    const { effects, ledger, actionIds } = finishTold(plan.id, told.map((t) => t.action), feelings, now)
    const today = dayKey(now)
    const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
    const steps = ledger.intentions
      .filter((i) => i.day === today || (i.day === yesterday && i.steps.some((s) => s.verdict === "open")))
      .flatMap((i) =>
        i.steps.map((s) => {
          const a = s.actionId ? ledger.actions.find((x) => x.id === s.actionId) : undefined
          return { what: s.what, hedge: s.hedge, verdict: s.verdict, plannedAt: i.at, ...(a ? { doneWhat: a.what, doneAt: a.at } : {}), ...(s.displacedBy ? { displacedBy: s.displacedBy } : {}) }
        }),
      )
    const live = liveDayPlan(now)
    const rows = (live?.items ?? []).filter((it) => !it.stepId).map((it) => ({ title: it.title, ...(it.doneAt ? { doneAt: it.doneAt } : {}) }))
    const toldActions = ledger.actions.filter((a) => actionIds.has(a.id)).map((a) => ({ what: a.what, at: a.at, ...(a.end ? { end: a.end } : {}), linked: !!a.stepId }))
    const cmp = compareDay(steps, rows, toldActions)
    const trace = [`Held against your plans: ${steps.length} step${steps.length === 1 ? "" : "s"} in the follow-through ledger, ${rows.length} unfiled day plan row${rows.length === 1 ? "" : "s"}. ${effects.filter((e) => e.kind === "verdict").length} link${effects.filter((e) => e.kind === "verdict").length === 1 ? "" : "s"} proposed.`, ...cmp.lines]
    return { plan: { ...plan, trace: [...plan.trace, ...trace], effects: [...plan.effects, ...effects] }, lines: cmp.lines }
  } catch {
    return { plan, lines: [] }
  }
}
