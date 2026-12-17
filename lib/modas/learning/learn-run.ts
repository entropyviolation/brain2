/**
 * lib/modas/learning/learn-run.ts — Recall, propose, the scorecard and the stop rule, once a night (M6)
 *
 * Sleep's Replay stage calls these after the weight step and before the promote / retire review, so a sensor
 * proposed tonight is backtested the same night. The model is a function the caller may pass. With none, the
 * recall card still asks, and the only sensors proposed are the ones distill found in accepted model lines.
 * A paused night proposes nothing. No label here is evidence.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { keepPersisted } from "@/lib/persist-keep"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { addDays } from "@/lib/episodes/detect"
import { liveStreamRange } from "@/lib/stream/read"
import { useTaskStore } from "@/lib/task-store"
import { currentModas } from "@/lib/modas/moda-run"
import { SELF, selfModa } from "@/lib/modas/moda-type"
import { namesFor } from "@/lib/modas/activation/live"
import { fireAll } from "@/lib/modas/activation/activate"
import { currentActivationSettings } from "@/lib/modas/activation/settings"
import { useActivationTraceStore } from "@/lib/modas/activation/trace"
import type { ActivationRow } from "@/lib/modas/activation/types"
import { counterKey, useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { addSensor, currentSensors } from "@/lib/modas/sensors/sensor-run"
import { sensorFields, type Sensor } from "@/lib/modas/sensors/sensor-type"
import { backtestSensor } from "./backtest"
import { distillDrafts, type DistillCue } from "./distill"
import { parseRecall, pickRecall, RECALL_CARD, type SilentRow } from "./recall"
import { checkDraft, expectedGain, parseProposals, PROPOSE_CAP, rankForCard, type SensorDraft } from "./propose"
import { roundScore, sensorScore, type SensorScore } from "./scorecard"
import { proposalsShouldPause, type ScorePoint } from "./stop"

/** Days of Stream a proposal is replayed over (the plan's 120). */
const BACKTEST_DAYS = 120
const HISTORY_CAP = 60

export type RecallLabeler = (rows: readonly SilentRow[]) => Promise<unknown>
export type SensorProposer = (batch: { accepted: string[]; surprises: string[]; misses: string[] }) => Promise<unknown>

interface LearnState {
  night: string
  sample: SilentRow[]
  /** Address to the subjects a person confirmed, or `[]` for none. These are the recall set. */
  confirmed: Record<string, string[]>
  /** The model's labels. An estimate only, never evidence. */
  modelLabels: Record<string, string[]>
  history: ScorePoint[]
  /** Nights on or before this one are ignored by the stop rule (a person restarted). */
  ignoreThrough: string
  paused: boolean
  promoteYes: number
  promoteNo: number
  lastScore: SensorScore | null
  setSample: (night: string, sample: SilentRow[], modelLabels: Record<string, string[]>) => void
  confirm: (address: string, modaIds: string[]) => void
  notePromote: (yes: boolean) => void
  saveScore: (score: SensorScore, history: ScorePoint[], paused: boolean) => void
  resume: (night: string) => void
}

export const useSensorLearnStore = create<LearnState>()(
  persist(
    (set) => ({
      night: "",
      sample: [],
      confirmed: {},
      modelLabels: {},
      history: [],
      ignoreThrough: "",
      paused: false,
      promoteYes: 0,
      promoteNo: 0,
      lastScore: null,
      setSample: (night, sample, modelLabels) => set({ night, sample, modelLabels }),
      confirm: (address, modaIds) =>
        set((s) => {
          const confirmed = { ...s.confirmed, [address]: modaIds }
          const keys = Object.keys(confirmed)
          if (keys.length > 500) delete confirmed[keys[0]!]
          return { confirmed }
        }),
      notePromote: (yes) => set((s) => ({ promoteYes: s.promoteYes + (yes ? 1 : 0), promoteNo: s.promoteNo + (yes ? 0 : 1) })),
      saveScore: (lastScore, history, paused) => set({ lastScore, history, paused }),
      resume: (night) => set({ paused: false, ignoreThrough: night }),
    }),
    { name: persistKey("sensor-learn"), storage: createCogsJSONStorage(), version: 1, migrate: keepPersisted<LearnState> },
  ),
)

/** The three unlabeled rows for the card. */
export function recallCard(state: Pick<LearnState, "sample" | "confirmed"> = useSensorLearnStore.getState()): SilentRow[] {
  return state.sample.filter((r) => state.confirmed[r.address] === undefined).slice(0, RECALL_CARD)
}

/** True when the morning card has a sensor call, a recall row, or a pause to show. */
export function sensorMorningWaiting(calls: number): boolean {
  const s = useSensorLearnStore.getState()
  return calls > 0 || recallCard(s).length > 0 || s.paused
}

function keptAddresses(seen: Readonly<Record<string, true>>): Set<string> {
  const out = new Set<string>()
  for (const key of Object.keys(seen)) {
    const parts = key.split("|")
    if (parts.length < 3) continue
    const decision = parts.pop()
    if (decision !== "right" && decision !== "keep" && decision !== "done" && decision !== "accepted") continue
    parts.pop()
    for (const address of parts.join("|").split(",")) if (address) out.add(address)
  }
  return out
}

function rowsBack(night: string, days: number): ActivationRow[] {
  return [...liveStreamRange(addDays(night, -(days - 1)), night).values()].flat()
}

function draftId(d: SensorDraft): string {
  const raw = `${d.kind}|${d.spec}|${d.scope.join(",")}|${d.modaId}`
  let h = 0
  for (const c of raw) h = (Math.imul(31, h) + c.charCodeAt(0)) | 0
  return `sensor-proposed-${(h >>> 0).toString(36)}`
}

function asSensor(d: SensorDraft, id: string, night: string): Sensor {
  return {
    id,
    title: d.title,
    kind: d.kind,
    spec: d.spec,
    flags: d.flags,
    targets: [{ modaId: d.modaId, weight: 0.5, a: 2, b: 2 }],
    family: d.family,
    polarity: d.polarity,
    layer: d.kind === "entity" || d.kind === "source" ? "feature" : "pattern",
    scope: d.scope,
    by: "proposed",
    status: "proposed",
    version: 1,
    createdOn: night,
    machine: true,
  }
}

/** Sample silent rows, and label them when a caller passed a model. The card still asks either way. */
export async function runRecall(night: string, labeler?: RecallLabeler): Promise<{ sampled: number; modelCalls: number }> {
  const confirmed = useSensorLearnStore.getState().confirmed
  const text = new Map(rowsBack(night, 30).map((r) => [r.address, r]))
  const seen = new Set<string>()
  const silent: SilentRow[] = []
  for (const e of useActivationTraceStore.getState().entries) {
    if (e.full || seen.has(e.address) || confirmed[e.address]) continue
    const row = text.get(e.address)
    if (!row?.text.trim()) continue
    seen.add(e.address)
    silent.push({ address: e.address, source: e.source, day: e.day, text: row.text })
  }
  const sample = pickRecall(silent)
  let modelLabels: Record<string, string[]> = {}
  let modelCalls = 0
  if (labeler && sample.length) {
    try {
      const allowed = new Set(currentModas().map((m) => m.id))
      allowed.add(SELF)
      const parsed = parseRecall(await labeler(sample), new Set(sample.map((r) => r.address)), allowed)
      modelCalls = 1
      modelLabels = Object.fromEntries(parsed.map((l) => [l.address, l.modaIds]))
    } catch (e) {
      console.warn("[modas] recall", e)
    }
  }
  useSensorLearnStore.getState().setSample(night, sample, modelLabels)
  return { sampled: sample.length, modelCalls }
}

function cuesFromTrace(): DistillCue[] {
  const out: DistillCue[] = []
  for (const e of useActivationTraceStore.getState().entries) {
    for (const p of e.full?.proposals ?? []) {
      out.push({ address: e.address, source: e.source, readerId: p.readerId, kind: p.kind, text: p.text, modaId: p.modaId })
    }
  }
  return out
}

function recallHitsFor(candidate: Sensor, rows: readonly ActivationRow[], names: Readonly<Record<string, readonly string[]>>): number {
  const confirmed = useSensorLearnStore.getState().confirmed
  const selfId = selfModa(currentModas())?.id ?? SELF
  const by = new Map(rows.map((r) => [r.address, r]))
  const live: Sensor = { ...candidate, status: "live" }
  let n = 0
  for (const [address, ids] of Object.entries(confirmed)) {
    const wants = ids.some((id) => live.targets.some((t) => t.modaId === id || (t.modaId === SELF && (id === SELF || id === selfId))))
    if (!wants) continue
    const row = by.get(address)
    if (row && fireAll(row, { sensors: [live], names }).fired.has(live.id)) n += 1
  }
  return n
}

/**
 * Place at most 3 proposed sensors. Distill always offers its draft. A proposer, when passed, offers more.
 * Golden failures are dropped. A paused night places nothing.
 */
export async function runPropose(night: string, now: Date, proposer?: SensorProposer): Promise<{ proposed: number; modelCalls: number }> {
  if (useSensorLearnStore.getState().paused) return { proposed: 0, modelCalls: 0 }
  const drafts: SensorDraft[] = distillDrafts(cuesFromTrace(), keptAddresses(useSensorCountsStore.getState().seen))
  let modelCalls = 0
  if (proposer) {
    try {
      const learn = useSensorLearnStore.getState()
      const misses = Object.entries(learn.confirmed)
        .filter(([, ids]) => ids.length)
        .map(([address]) => learn.sample.find((r) => r.address === address)?.text ?? "")
        .filter(Boolean)
      const extra = parseProposals(await proposer({ accepted: [], surprises: learn.sample.map((r) => r.text), misses }))
      modelCalls = 1
      for (const d of extra) drafts.push(d)
    } catch (e) {
      console.warn("[modas] propose", e)
    }
  }
  const sensors = currentSensors()
  const have = new Set(sensors.map((s) => `${s.kind}\n${s.spec}`))
  const fresh: SensorDraft[] = []
  for (const d of drafts) {
    const ok = checkDraft(d)
    if (ok && !have.has(`${ok.kind}\n${ok.spec}`)) fresh.push(ok)
  }
  if (!fresh.length) return { proposed: 0, modelCalls }
  const rows = rowsBack(night, BACKTEST_DAYS)
  const modas = currentModas()
  const settings = currentActivationSettings()
  const names = namesFor(useTaskStore.getState().tasks, modas, sensors)
  const labels = new Map()
  const ranked = rankForCard(
    fresh.slice(0, 8).map((d) => {
      const id = draftId(d)
      const candidate = asSensor(d, id, night)
      const bt = backtestSensor({ candidate, rows, sensors, modas, settings, names, labels })
      const gain = expectedGain(bt.precision, bt.changed, recallHitsFor(candidate, rows, names))
      return { d, id, gain, golden: bt.golden.length }
    }),
    PROPOSE_CAP,
  )
  let proposed = 0
  for (const { d, id } of ranked) {
    const attributes = sensorFields({
      kind: d.kind,
      spec: d.spec,
      flags: d.flags,
      targets: [{ modaId: d.modaId }],
      family: d.family,
      polarity: d.polarity,
      scope: d.scope,
      by: "proposed",
      status: "proposed",
      createdOn: night,
      machine: true,
    })
    if (addSensor(id, d.title, attributes, now)) proposed += 1
  }
  return { proposed, modelCalls }
}

function caught(labels: Record<string, string[]>, woken: ReadonlyMap<string, ReadonlySet<string>>): { should: number; hit: number } {
  let should = 0
  let hit = 0
  for (const [address, ids] of Object.entries(labels)) {
    if (!ids.length) continue
    should += 1
    if (ids.some((id) => woken.get(address)?.has(id))) hit += 1
  }
  return { should, hit }
}

/** Record tonight's score and pause proposals when the last 30 comparable nights improved on neither number. */
export function runSensorScore(night: string, modelCalls: number): SensorScore {
  const sensors = currentSensors()
  const counts = useSensorCountsStore.getState().counts
  let hits = 0
  let misses = 0
  for (const s of sensors) {
    if (s.status !== "live") continue
    for (const t of s.targets) {
      const c = counts[counterKey(s.id, t.modaId, s.version)]
      if (!c) continue
      hits += c.hits
      misses += c.misses
    }
  }
  const entries = useActivationTraceStore.getState().entries
  const woken = new Map(entries.filter((e) => e.full).map((e) => [e.address, new Set(e.full!.woken)]))
  const learn = useSensorLearnStore.getState()
  const yes = caught(learn.confirmed, woken)
  const model = caught(learn.modelLabels, woken)
  const rows = entries.length
  const silent = entries.filter((e) => !e.full).length
  const noModel = entries.filter((e) => !e.full?.escalated.length).length
  const score = roundScore(
    sensorScore({
      night,
      promoteYes: learn.promoteYes,
      promoteNo: learn.promoteNo,
      hits,
      misses,
      shouldWake: yes.should,
      caught: yes.hit,
      modelShould: model.should,
      modelCaught: model.hit,
      modelCalls,
      rows,
      noModel,
      silent,
    }),
  )
  const history = [...learn.history.filter((h) => h.night !== night), { night, precision: score.precision, recall: score.recall }].slice(-HISTORY_CAP)
  const comparable = history.filter((h) => !learn.ignoreThrough || h.night > learn.ignoreThrough)
  const paused = learn.paused || proposalsShouldPause(comparable)
  learn.saveScore(score, history, paused)
  return score
}
