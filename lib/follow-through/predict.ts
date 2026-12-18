/**
 * lib/follow-through/predict.ts — Held predictions on steps, and how they scored (P0 and P2)
 *
 * Pure. When a step is said, Brain2 writes down how likely it is to get done, before anything happens. Later,
 * once the step has a confirmed verdict, the guess is scored. A guess is never changed after it is held.
 *
 * Rung 1 is base rates: the share of your confirmed steps that were done (or done late), first over all steps,
 * then for the step's hedge, then for its hedge and resistance band. Each level is pulled toward the one above it
 * by `SHRINK` pretend cases, so a band with three steps does not swing to 0% or 100%.
 *
 * Rung 2 is a logistic regression over counted features (`featureRow`), fit by IRLS (`fitLogit`). The learning
 * weight step (`lib/modas/learning/weights.ts`) is a shrunk rate with a cap, not this fit. A rung-2 guess is
 * written beside the base rate, with the features and the model version, and it is used only when `rungGate`
 * says it beat the base rate. Until then the base rate is the one a person sees.
 *
 * P6 adds the last check-in (four scales, or absent) and the recent thought-cluster index (or absent).
 * A missing cue is a zero with its known flag off. It is never filled in.
 *
 * Beside `pDone`, the same hold writes `pOnTime` (done inside the window, not late) and `likelyDisplacer`
 * (the word that most often took this kind of step's place). Both are counted. Neither is a new model.
 * The wider feature row adds calendar load, place, a first action before 8:00, sleep, the episode, and
 * whether the plan was said in one breath. Rung 2 still waits on the 14-day gate.
 *
 * Plan: `docs/PREDICT_AND_STEER_PLAN.md` (P0, P2, P6). Episodes: `lib/episodes/README.md` (E1 to E5).
 */
import { episodeKindOf, episodesOn, pastEpisodesNamed } from "@/lib/episodes/scopes"
import type { DayScore, Episode } from "@/lib/episodes/types"
import { sameTask } from "@/lib/overcome-bimby/pick"
import { isCheckIn } from "./check-in"
import { contentWords, overlap, splitSteps } from "./read"
import { allSteps, type Feeling, type Hedge, type Intention, type Ledger, type Scale, type Step } from "./types"

/** Bumped whenever the way `pDone` is computed changes, so scores never mix two models. */
export const PREDICT_MODEL = "base-v1"

/** Pretend cases a level borrows from the level above it. */
export const SHRINK = 4

/** A step is held only when its plan was said this recently. Older plans (mined, re-read) already know their end. */
export const HOLD_WINDOW_HOURS = 24

/** Fewer scored predictions than this and the scorecard says "not enough yet". */
export const MIN_SCORED = 10

/**
 * Rung 2. Bumped when the features or the fit change, so a held guess never meets a different weight vector.
 * `logit-v3` adds calendar, place, before 8:00, sleep, the episode, and one breath. The gate is unchanged.
 */
export const LOGIT_MODEL = "logit-v3"

/** A full booked day, or a full night, as the 1.0 of those columns. */
const FULL_MINUTES = 480

/** Cluster index is divided by this. Nights pick k from 2 to 8, so an index is 0..7. */
export const THOUGHT_CLUSTER_SPAN = 7

/** Confirmed settled steps below this and the night keeps the previous fit (or none). */
export const MIN_FIT = 40

/** Ridge on every weight except the bias, as a share of the average row. */
export const LOGIT_LAMBDA = 1

/** Newton steps. Logistic loss is convex, so this is a cap, not a schedule. */
const LOGIT_ITERS = 20

/** Scored days in the window before rung 2 may replace rung 1. */
export const GATE_DAYS = 14

/**
 * One column per class. Order is the weight order after the bias.
 * Scales are 0–1. A blank scale is 0 with its `*Known` flag at 0, so unknown is not a real zero.
 */
export const FEATURE_NAMES = [
  "hedgeMust",
  "hedgeMaybe",
  "pull",
  "pullKnown",
  "push",
  "pushKnown",
  "importance",
  "importanceKnown",
  "words",
  "overdue",
  "repeats",
  "pastDone",
  "pastKnown",
  "stepCount",
  "position",
  "morning",
  "hour",
  "weekday",
  "checkEnergy",
  "checkMood",
  "checkPull",
  "checkPush",
  "checkKnown",
  "thoughtCluster",
  "thoughtKnown",
  "calendarLoad",
  "calendarKnown",
  "place",
  "placeKnown",
  "beforeEight",
  "beforeEightKnown",
  "sleep",
  "sleepKnown",
  "inEpisode",
  "episodeKnown",
  "seasonDone",
  "seasonKnown",
  "oneBreath",
] as const

export type FeatureName = (typeof FEATURE_NAMES)[number]
export type FeatureRow = Record<FeatureName, number>

/** One already-clustered line. The latest one at or before the plan is the thought feature. */
export interface ThoughtMark {
  at: string
  /** Cluster index from the latest night. */
  cluster: number
}

/** A location block. The place column is 1 when the block covering the plan is not the usual one. */
export interface PlaceSpan {
  day: string
  startMin: number
  endMin: number
  name: string
}

/**
 * Facts the ledger does not hold, passed in at hold and at the nightly fit.
 * A missing bag is unknown: the known flags stay off. Zero is never filled in for them.
 */
export interface PredictCues {
  /** Calendar source is on. A day missing from `minutes` is an empty day, not an unread one. */
  calendar?: { minutes: Readonly<Record<string, number>> }
  /** Location blocks. Omit when none were recorded. */
  places?: readonly PlaceSpan[]
  /** Minutes asleep by morning day, only where Health recorded a night. */
  sleepMin?: Readonly<Record<string, number>>
  /**
   * Present only when Episodes are on and a pass has run. Off, or never run, leaves the
   * episode flags at 0 so a switched-off morning is not stored as an ordinary day.
   */
  episode?: {
    episodes: readonly Episode[]
    lastLooked: string
    scores?: readonly DayScore[]
    threshold?: number
  }
  /**
   * Highest thought-cluster index in the night's book. The column is the index
   * divided by this. Absent uses `THOUGHT_CLUSTER_SPAN` (eight clusters, 0 to 1).
   */
  thoughtSpan?: number
}

export interface LogitModel {
  version: typeof LOGIT_MODEL
  /** ISO time it was fit. */
  at: string
  /** Settled steps in the fit. */
  n: number
  lambda: number
  /** Bias, then `FEATURE_NAMES`. */
  weights: number[]
}

export type PushBand = "low" | "mid" | "high" | "unknown"

export interface Prediction {
  stepId: string
  intentionId: string
  /** ISO time it was held. */
  at: string
  /** Day key of the plan. */
  day: string
  model: string
  /** Chance the step gets done (on time or late). */
  pDone: number
  /** Chance it is `done` inside the window. Late counts on `pDone` and not here. */
  pOnTime?: number
  /** The overall done share at hold time: what the model is measured against. */
  pBase: number
  /** The overall on-time share at hold time. */
  pOnTimeBase?: number
  /** What most often took this kind of step's place. Absent when that kind has no confirmed displacement. */
  likelyDisplacer?: string
  hedge: Hedge
  push: PushBand
  /** Confirmed steps the rates were counted from. */
  n: number
  /** Whether the Likely day was shown before the outcome. The guess itself is never edited. */
  shown: boolean
  /** Features at hold time. Missing on guesses held before rung 2. */
  features?: FeatureRow
  /** Rung 2's chance, from the fit that was current when this was held. Absent when no fit matched. */
  pRung2?: number
  /** `LOGIT_MODEL` when `pRung2` was written, otherwise "". */
  rung2?: string
  /** Set once, when scored. 1 done or late, 0 displaced or dropped. */
  outcome?: 0 | 1
  /** Set once, when scored. 1 `done`, 0 late, displaced, or dropped. */
  onTime?: 0 | 1
  scoredAt?: string
}

const isDone = (s: Step) => s.verdict === "done" || s.verdict === "late"
const isOnTime = (s: Step) => s.verdict === "done"
const settled = (s: Step) => s.standing === "confirmed" && s.verdict !== "open"

export function pushBand(resistance: number | undefined): PushBand {
  if (resistance === undefined) return "unknown"
  return resistance <= 1 ? "low" : resistance === 2 ? "mid" : "high"
}

/** The step's push from the latest standing feeling before it. */
export function stepPush(feelings: readonly Feeling[], stepId: string): PushBand {
  const f = feelings.filter((x) => x.phase === "before" && x.stepId === stepId && x.standing !== "rejected" && x.resistance !== undefined).at(-1)
  return pushBand(f?.resistance)
}

/** `(done + SHRINK x prior) / (n + SHRINK)`. */
const shrunk = (done: number, n: number, prior: number) => (done + SHRINK * prior) / (n + SHRINK)

export interface Rates {
  n: number
  base: number
  /** Overall share that finished inside the window. */
  onTime: number
  pDone: (hedge: Hedge, push: PushBand) => number
  pOnTime: (hedge: Hedge, push: PushBand) => number
}

/** Base rates from the person's confirmed, settled steps. With none, every guess is 0.5. */
export function baseRates(l: Ledger): Rates {
  const rows = allSteps(l)
    .filter(settled)
    .map((s) => ({ hedge: s.hedge, push: stepPush(l.feelings, s.id), done: isDone(s), onTime: isOnTime(s) }))
  const base = shrunk(rows.filter((r) => r.done).length, rows.length, 0.5)
  const onTime = shrunk(rows.filter((r) => r.onTime).length, rows.length, 0.5)
  const band = (flag: "done" | "onTime", prior: number) => (hedge: Hedge, push: PushBand) => {
    const h = rows.filter((r) => r.hedge === hedge)
    const pH = shrunk(h.filter((r) => r[flag]).length, h.length, prior)
    const hp = h.filter((r) => r.push === push)
    return shrunk(hp.filter((r) => r[flag]).length, hp.length, pH)
  }
  return { n: rows.length, base, onTime, pDone: band("done", base), pOnTime: band("onTime", onTime) }
}

/** Day key in local time. */
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

const round = (x: number) => Math.round(x * 1000) / 1000

/**
 * New predictions for open steps said in the last `HOLD_WINDOW_HOURS` that have none yet.
 * `held` is the set of step ids that already have one. `model` is last night's fit, when there is one.
 * The base-rate guess is always written. The rung-2 guess is written beside it, and never instead of it.
 */
export function holdPredictions(l: Ledger, held: ReadonlySet<string>, now: Date, model: LogitModel | null = null, thoughts: readonly ThoughtMark[] = [], cues: PredictCues = {}): Prediction[] {
  const since = now.getTime() - HOLD_WINDOW_HOURS * 3600_000
  const fresh = l.intentions.filter((i) => {
    const t = new Date(i.at).getTime()
    return Number.isFinite(t) && t >= since && t <= now.getTime() + 60_000
  })
  const todo = fresh.flatMap((i) => i.steps.filter((s) => s.verdict === "open" && s.standing !== "rejected" && !held.has(s.id)).map((s) => ({ i, s })))
  if (!todo.length) return []
  const rates = baseRates(l)
  const at = now.toISOString()
  return todo.map(({ i, s }) => {
    const push = stepPush(l.feelings, s.id)
    const features = featureRow(l, i, s, thoughts, cues)
    const p2 = model ? applyLogit(model, features) : null
    const displacer = likelyDisplacer(l, i, s)
    return {
      stepId: s.id,
      intentionId: i.id,
      at,
      day: i.day || dayKey(new Date(i.at)),
      model: PREDICT_MODEL,
      pDone: round(rates.pDone(s.hedge, push)),
      pOnTime: round(rates.pOnTime(s.hedge, push)),
      pBase: round(rates.base),
      pOnTimeBase: round(rates.onTime),
      ...(displacer ? { likelyDisplacer: displacer } : {}),
      hedge: s.hedge,
      push,
      n: rates.n,
      shown: false,
      features,
      rung2: p2 === null ? "" : model!.version,
      ...(p2 === null ? {} : { pRung2: round(p2) }),
    }
  })
}

const scale01 = (n: Scale | undefined): { v: number; known: number } => (n === undefined ? { v: 0, known: 0 } : { v: n / 4, known: 1 })

function beforeOf(feelings: readonly Feeling[], stepId: string): Feeling | undefined {
  return feelings.filter((x) => x.phase === "before" && x.stepId === stepId && x.standing !== "rejected").at(-1)
}

/** Earlier plans only, so a fit does not read a step's own future. */
function earlierSteps(l: Ledger, intention: Intention): { step: Step; at: string }[] {
  const t = new Date(intention.at).getTime()
  if (!Number.isFinite(t)) return []
  const out: { step: Step; at: string }[] = []
  for (const i of l.intentions) {
    if (i.id === intention.id) continue
    const it = new Date(i.at).getTime()
    if (!Number.isFinite(it) || it >= t) continue
    for (const s of i.steps) if (s.standing !== "rejected") out.push({ step: s, at: i.at })
  }
  return out
}

/** Latest check-in at or before the plan. A later one is not known yet. */
function lastCheckIn(feelings: readonly Feeling[], beforeIso: string): Feeling | undefined {
  const t = new Date(beforeIso).getTime()
  if (!Number.isFinite(t)) return undefined
  let best: Feeling | undefined
  let bestT = -Infinity
  for (const f of feelings) {
    if (!isCheckIn(f)) continue
    const ft = new Date(f.at).getTime()
    if (!Number.isFinite(ft) || ft > t || ft < bestT) continue
    best = f
    bestT = ft
  }
  return best
}

/** Divisor for the thought-cluster column. A book with no span still treats eight clusters as 0 to 1. */
function thoughtSpanOf(cues: PredictCues): number {
  const span = cues.thoughtSpan
  return span != null && Number.isInteger(span) && span >= 1 ? span : THOUGHT_CLUSTER_SPAN
}

/** Latest cluster index at or before the plan. Absent when none qualifies. */
function recentCluster(marks: readonly ThoughtMark[], beforeIso: string): number | undefined {
  const t = new Date(beforeIso).getTime()
  if (!Number.isFinite(t)) return undefined
  let best: number | undefined
  let bestT = -Infinity
  for (const m of marks) {
    if (!Number.isInteger(m.cluster) || m.cluster < 0) continue
    const mt = new Date(m.at).getTime()
    if (!Number.isFinite(mt) || mt > t || mt < bestT) continue
    best = m.cluster
    bestT = mt
  }
  return best
}

/**
 * The plan was one sentence that splits into these steps. A list assembled afterwards does not.
 * Mined and edited plans fail the word overlap, so they are not one breath.
 */
export function saidInOneBreath(intention: Intention): boolean {
  const said = intention.said.trim()
  if (!said || !intention.steps.length) return false
  const parts = splitSteps(said)
  if (parts.length !== intention.steps.length) return false
  const used = new Set<number>()
  return intention.steps.every((step) => {
    const i = parts.findIndex((p, k) => !used.has(k) && (overlap(p.what, step.what) >= 0.5 || overlap(step.what, p.what) >= 0.5))
    if (i < 0) return false
    used.add(i)
    return true
  })
}

/** Folded actions `contentWords` already maps ("scrolling" → scroll). A name stays a name. */
const FOLDED_ACTION = new Set(["eat", "drink", "call", "watch", "tidy", "walk", "scroll", "stretch", "wake", "email", "text", "read", "shower", "cook"])
const ASIDE = new Set(["ended", "ending", "instead", "around", "actually", "started", "kept"])

function displacerWord(by: string): string | undefined {
  const words = contentWords(by).filter((w) => !ASIDE.has(w))
  return words.find((w) => FOLDED_ACTION.has(w)) ?? words[0]
}

/**
 * What most often replaced an earlier step of this kind: scroll, tidy, or a name they said.
 * `sameTask` is the kind. One case is enough to name it. A tie keeps the word that sorts first.
 */
export function likelyDisplacer(l: Ledger, intention: Intention, step: Step): string | undefined {
  const tally = new Map<string, number>()
  for (const { step: prior } of earlierSteps(l, intention)) {
    if (!settled(prior) || prior.verdict !== "displaced" || !prior.displacedBy) continue
    if (!sameTask(step.what, prior.what)) continue
    const word = displacerWord(prior.displacedBy)
    if (!word) continue
    tally.set(word, (tally.get(word) ?? 0) + 1)
  }
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return ranked[0]?.[0]
}

const cap01 = (minutes: number) => Math.min(Math.max(minutes, 0), FULL_MINUTES) / FULL_MINUTES

function earlyFeature(l: Ledger, intention: Intention): { beforeEight: number; beforeEightKnown: number } {
  const t = new Date(intention.at).getTime()
  if (!Number.isFinite(t)) return { beforeEight: 0, beforeEightKnown: 0 }
  const prior = l.actions.filter((a) => a.day === intention.day && new Date(a.at).getTime() < t)
  if (!prior.length) return { beforeEight: 0, beforeEightKnown: 0 }
  const first = prior.reduce((a, b) => (new Date(a.at).getTime() <= new Date(b.at).getTime() ? a : b))
  return { beforeEight: new Date(first.at).getHours() < 8 ? 1 : 0, beforeEightKnown: 1 }
}

const episodeCounts = (e: Episode) => e.status !== "nothing"

function placeFeature(places: readonly PlaceSpan[] | undefined, day: string, at: Date): { place: number; placeKnown: number } {
  if (!places?.length || !Number.isFinite(at.getTime())) return { place: 0, placeKnown: 0 }
  const minute = at.getHours() * 60 + at.getMinutes()
  const covering = places.filter((p) => p.day === day && p.startMin <= minute && minute < Math.max(p.endMin, p.startMin + 1))
  const here = covering.sort((a, b) => b.startMin - a.startMin)[0]
  if (!here?.name) return { place: 0, placeKnown: 0 }
  const minutes = new Map<string, number>()
  for (const p of places) {
    if (p.day >= day || !p.name) continue
    minutes.set(p.name, (minutes.get(p.name) ?? 0) + Math.max(0, p.endMin - p.startMin))
  }
  let usual = ""
  let best = -1
  for (const [name, n] of minutes) {
    if (n > best || (n === best && name < usual)) {
      best = n
      usual = name
    }
  }
  if (!usual) return { place: 0, placeKnown: 1 }
  return { place: here.name === usual ? 0 : 1, placeKnown: 1 }
}

function episodeFeatures(l: Ledger, intention: Intention, cue: PredictCues["episode"]): Pick<FeatureRow, "inEpisode" | "episodeKnown" | "seasonDone" | "seasonKnown"> {
  const blank = { inEpisode: 0, episodeKnown: 0, seasonDone: 0, seasonKnown: 0 }
  if (!cue?.lastLooked) return blank
  const cover = episodesOn(intention.day, cue.episodes, { lastLooked: cue.lastLooked, scores: cue.scores, threshold: cue.threshold })
  const current = [...cover].sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0))[0]
  if (!current) return { ...blank, episodeKnown: 1 }
  const named = current.name ? pastEpisodesNamed(current.name, cue.episodes, intention.day).filter((e) => e.id !== current.id) : []
  const pool = named.length >= 2 ? named : cue.episodes.filter((e) => episodeCounts(e) && episodeKindOf(e) === episodeKindOf(current))
  const t = new Date(intention.at).getTime()
  let n = 0
  let done = 0
  for (const i of l.intentions) {
    const it = new Date(i.at).getTime()
    if (!Number.isFinite(it) || !Number.isFinite(t) || it >= t) continue
    if (!pool.some((e) => e.from <= i.day && i.day <= e.to)) continue
    for (const s of i.steps) {
      if (!settled(s)) continue
      n += 1
      if (isDone(s)) done += 1
    }
  }
  return { inEpisode: 1, episodeKnown: 1, seasonDone: n ? done / n : 0, seasonKnown: n ? 1 : 0 }
}

/**
 * The feature row for one step, counted from the ledger, the thought marks, and the cues passed in.
 * Every value is a class (hedge, hour, minutes booked, away from the usual place), never a fact from one life.
 * A missing check-in, cluster, calendar, place, sleep, or episode is 0 with its known flag at 0.
 */
export function featureRow(l: Ledger, intention: Intention, step: Step, thoughts: readonly ThoughtMark[] = [], cues: PredictCues = {}): FeatureRow {
  const felt = beforeOf(l.feelings, step.id)
  const pull = scale01(felt?.excitement)
  const push = scale01(felt?.resistance)
  const importance = scale01(felt?.importance)
  const at = new Date(intention.at)
  const valid = Number.isFinite(at.getTime())
  const hour = valid ? at.getHours() : 0
  const prior = earlierSteps(l, intention).filter((p) => sameTask(step.what, p.step.what))
  const settledPrior = prior.filter((p) => settled(p.step))
  const hanging = prior.filter((p) => p.step.verdict === "open" || step.repeats.includes(p.step.id))
  let overdue = 0
  if (hanging.length && valid) {
    const oldest = Math.min(...hanging.map((p) => new Date(p.at).getTime()))
    const days = (at.getTime() - oldest) / 86400_000
    overdue = Math.min(Math.max(days, 0), 14) / 14
  }
  const nSteps = intention.steps.length
  const check = lastCheckIn(l.feelings, intention.at)
    const cluster = recentCluster(thoughts, intention.at)
    const thoughtSpan = thoughtSpanOf(cues)
  const early = earlyFeature(l, intention)
  const where = placeFeature(cues.places, intention.day, at)
  const season = episodeFeatures(l, intention, cues.episode)
  const sleepMin = cues.sleepMin?.[intention.day]
  return {
    hedgeMust: step.hedge === "must" ? 1 : 0,
    hedgeMaybe: step.hedge === "maybe" ? 1 : 0,
    pull: pull.v,
    pullKnown: pull.known,
    push: push.v,
    pushKnown: push.known,
    importance: importance.v,
    importanceKnown: importance.known,
    words: Math.min(contentWords(step.what).length, 6) / 6,
    overdue,
    repeats: Math.min(prior.length, 8) / 8,
    pastDone: settledPrior.length ? settledPrior.filter((p) => isDone(p.step)).length / settledPrior.length : 0,
    pastKnown: settledPrior.length ? 1 : 0,
    stepCount: Math.min(nSteps, 12) / 12,
    position: nSteps <= 1 ? 0 : Math.min(Math.max(step.order, 0), nSteps - 1) / (nSteps - 1),
    morning: valid && hour < 12 ? 1 : 0,
    hour: valid ? hour / 23 : 0,
    weekday: valid ? at.getDay() / 6 : 0,
    checkEnergy: check ? check.energy! / 4 : 0,
    checkMood: check ? check.mood! / 4 : 0,
    checkPull: check ? check.excitement! / 4 : 0,
    checkPush: check ? check.resistance! / 4 : 0,
    checkKnown: check ? 1 : 0,
    thoughtCluster: cluster === undefined ? 0 : Math.min(cluster, thoughtSpan) / thoughtSpan,
    thoughtKnown: cluster === undefined ? 0 : 1,
    calendarLoad: cues.calendar ? cap01(cues.calendar.minutes[intention.day] ?? 0) : 0,
    calendarKnown: cues.calendar ? 1 : 0,
    place: where.place,
    placeKnown: where.placeKnown,
    beforeEight: early.beforeEight,
    beforeEightKnown: early.beforeEightKnown,
    sleep: sleepMin === undefined ? 0 : cap01(sleepMin),
    sleepKnown: sleepMin === undefined ? 0 : 1,
    inEpisode: season.inEpisode,
    episodeKnown: season.episodeKnown,
    seasonDone: season.seasonDone,
    seasonKnown: season.seasonKnown,
    oneBreath: saidInOneBreath(intention) ? 1 : 0,
  }
}

/** Bias column, then `FEATURE_NAMES`. */
export function featureVector(row: FeatureRow): number[] {
  return [1, ...FEATURE_NAMES.map((n) => row[n])]
}

const sigmoid = (z: number) => (z > 20 ? 1 : z < -20 ? 0 : 1 / (1 + Math.exp(-z)))

/** `1 / (1 + exp(-w·x))`. `x` includes the leading 1. */
export function logitP(weights: readonly number[], x: readonly number[]): number {
  let z = 0
  for (let j = 0; j < weights.length; j++) z += weights[j]! * (x[j] ?? 0)
  return sigmoid(z)
}

/** Rung 2's chance for this row, or null when the fit is a different version or width. */
export function applyLogit(model: LogitModel, row: FeatureRow): number | null {
  const x = featureVector(row)
  if (model.version !== LOGIT_MODEL || model.weights.length !== x.length) return null
  const p = logitP(model.weights, x)
  return Number.isFinite(p) ? p : null
}

/**
 * IRLS for logistic regression. `X` rows include a leading 1. Ridge `lambda` is added to every
 * diagonal except the bias, after the Hessian is averaged over rows. Returns null when the solve fails.
 */
export function fitLogit(X: readonly (readonly number[])[], y: readonly number[], opts?: { lambda?: number; iters?: number }): number[] | null {
  const n = X.length
  if (!n || X[0]!.length === 0 || y.length !== n) return null
  const d = X[0]!.length
  const lambda = opts?.lambda ?? LOGIT_LAMBDA
  const iters = opts?.iters ?? LOGIT_ITERS
  const w = new Array<number>(d).fill(0)
  for (let iter = 0; iter < iters; iter++) {
    const H = Array.from({ length: d }, () => new Array<number>(d).fill(0))
    const g = new Array<number>(d).fill(0)
    for (let i = 0; i < n; i++) {
      const p = logitP(w, X[i]!)
      const wi = Math.max(p * (1 - p), 1e-4)
      const err = p - y[i]!
      for (let j = 0; j < d; j++) {
        g[j] += err * X[i]![j]!
        for (let k = 0; k < d; k++) H[j]![k] += wi * X[i]![j]! * X[i]![k]!
      }
    }
    for (let j = 0; j < d; j++) {
      g[j] /= n
      for (let k = 0; k < d; k++) H[j]![k] /= n
      if (j > 0) {
        H[j]![j] += lambda
        g[j] += lambda * w[j]!
      }
    }
    const dw = solve(H, g)
    if (!dw) return w.every((v) => Number.isFinite(v)) ? w : null
    for (let j = 0; j < d; j++) {
      const next = Math.max(-20, Math.min(20, w[j]! - dw[j]!))
      if (!Number.isFinite(next)) return null
      w[j] = next
    }
  }
  return w
}

/** Gaussian elimination with partial pivot. Null when a column has no pivot. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]!])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[pivot]![col]!)) pivot = r
    if (Math.abs(M[pivot]![col]!) < 1e-10) return null
    const tmp = M[col]!
    M[col] = M[pivot]!
    M[pivot] = tmp
    const div = M[col]![col]!
    for (let j = col; j <= n; j++) M[col]![j] /= div
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = M[r]![col]!
      if (f === 0) continue
      for (let j = col; j <= n; j++) M[r]![j] -= f * M[col]![j]!
    }
  }
  return M.map((row) => row[n]!)
}

const round4 = (x: number) => Math.round(x * 10000) / 10000

/** Fit rung 2 on confirmed settled steps. Null when there are fewer than `MIN_FIT`. */
export function fitRegression(l: Ledger, now: Date, thoughts: readonly ThoughtMark[] = [], cues: PredictCues = {}): LogitModel | null {
  const rows: { x: number[]; y: number }[] = []
  for (const i of l.intentions) {
    for (const s of i.steps) {
      if (!settled(s)) continue
      rows.push({ x: featureVector(featureRow(l, i, s, thoughts, cues)), y: isDone(s) ? 1 : 0 })
    }
  }
  if (rows.length < MIN_FIT) return null
  const weights = fitLogit(rows.map((r) => r.x), rows.map((r) => r.y))
  if (!weights) return null
  return { version: LOGIT_MODEL, at: now.toISOString(), n: rows.length, lambda: LOGIT_LAMBDA, weights: weights.map(round4) }
}

/** Each weight, by name. This is the "Show the math" line for rung 2. */
export function regressionMath(model: LogitModel): string {
  const names = ["bias", ...FEATURE_NAMES]
  const parts = names.slice(0, model.weights.length).map((name, i) => `${name} ${round(model.weights[i] ?? 0)}`)
  return `Logit ${model.version}, ${model.n} steps, ridge ${model.lambda}: ${parts.join(", ")}.`
}

/** Mean squared error. 0.25 is always saying 0.5. */
export function brierScore(guesses: readonly number[], outcomes: readonly number[]): number {
  const n = Math.min(guesses.length, outcomes.length)
  if (!n) return 0
  let s = 0
  for (let i = 0; i < n; i++) s += (guesses[i]! - outcomes[i]!) ** 2
  return s / n
}

export interface RungGate {
  /** Which rung a surface may show. */
  use: "base" | "logit"
  met: boolean
  /** `none` no rung-2 guess scored, `short` under 14 days, `loses` it did not beat rung 1, `wins` it did. */
  why: "none" | "short" | "loses" | "wins"
  /** Distinct local days in the window. */
  days: number
  brier1: number | null
  brier2: number | null
  brierCoin: number
}

/** The chance a surface may say. Rung 2 only after the gate says it won. */
export function shownP(p: Pick<Prediction, "pDone" | "pRung2">, use: RungGate["use"]): number {
  return use === "logit" && typeof p.pRung2 === "number" ? p.pRung2 : p.pDone
}

/**
 * Rung 2 replaces rung 1 only when, over the last `GATE_DAYS`, its Brier is lower on the guesses
 * both rungs held. A shorter history stays on rung 1.
 */
export function rungGate(preds: readonly Prediction[], now = new Date()): RungGate {
  const start = now.getTime() - GATE_DAYS * 86400_000
  const end = now.getTime() + 60_000
  const window = preds.filter((p) => {
    if (p.outcome === undefined || typeof p.pRung2 !== "number" || !p.scoredAt) return false
    const t = new Date(p.scoredAt).getTime()
    return Number.isFinite(t) && t >= start && t <= end
  })
  const days = new Set(window.map((p) => dayKey(new Date(p.scoredAt!))))
  const coin = 0.25
  if (!window.length) return { use: "base", met: false, why: "none", days: 0, brier1: null, brier2: null, brierCoin: coin }
  const outcomes = window.map((p) => p.outcome!)
  const brier1 = brierScore(window.map((p) => p.pDone), outcomes)
  const brier2 = brierScore(window.map((p) => p.pRung2!), outcomes)
  if (days.size < GATE_DAYS) return { use: "base", met: false, why: "short", days: days.size, brier1, brier2, brierCoin: coin }
  if (brier2 < brier1) return { use: "logit", met: true, why: "wins", days: days.size, brier1, brier2, brierCoin: coin }
  return { use: "base", met: false, why: "loses", days: days.size, brier1, brier2, brierCoin: coin }
}

/** Outcomes for held predictions whose step now has a confirmed verdict. Returns only the ones that changed. */
export function scorePredictions(preds: readonly Prediction[], l: Ledger, now: Date): Prediction[] {
  const steps = new Map(allSteps(l).map((s) => [s.id, s]))
  const at = now.toISOString()
  const out: Prediction[] = []
  for (const p of preds) {
    if (p.outcome !== undefined) continue
    const s = steps.get(p.stepId)
    if (!s || !settled(s)) continue
    out.push({ ...p, outcome: isDone(s) ? 1 : 0, onTime: isOnTime(s) ? 1 : 0, scoredAt: at })
  }
  return out
}

export interface CalibrationBin {
  /** Lower edge of the bin, 0, 0.2, 0.4, 0.6, 0.8. */
  from: number
  n: number
  /** Mean guess in the bin. */
  said: number
  /** Share that happened. */
  happened: number
}

export interface Scorecard {
  model: string
  scored: number
  /** Held, not scored yet. */
  waiting: number
  /** Mean squared error of `pDone`. Lower is better; 0.25 is a coin. */
  brier: number | null
  /** The same for `pBase`, the overall rate. */
  brierBase: number | null
  /** Always saying 0.5. */
  brierCoin: number
  /** Brier of `pRung2` over scored guesses that carried one. Null when none have been scored. */
  brierRung2: number | null
  /** Brier of `pOnTime` over scored guesses that carried one. Null when none have. */
  brierOnTime: number | null
  /** Brier of the overall on-time rate held beside those guesses. */
  brierOnTimeBase: number | null
  /** Calibration of `pOnTime`, same bins as `bins`. */
  onTimeBins: CalibrationBin[]
  /** Which rung a person may be shown. `logit` only when `gateMet`. */
  use: "base" | "logit"
  gateMet: boolean
  gateWhy: RungGate["why"]
  /** Distinct local days in the 14-day gate window. */
  gateDays: number
  bins: CalibrationBin[]
  ready: boolean
  line: string
}

const sq = (x: number) => x * x
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

function calibration(rows: readonly { p: number; y: number }[]): CalibrationBin[] {
  return [0, 0.2, 0.4, 0.6, 0.8].map((from) => {
    const inBin = rows.filter((row) => row.p >= from && (from === 0.8 ? row.p <= 1 : row.p < from + 0.2))
    return { from, n: inBin.length, said: inBin.length ? round(mean(inBin.map((row) => row.p))) : 0, happened: inBin.length ? round(mean(inBin.map((row) => row.y))) : 0 }
  })
}

/** How the held predictions of one model did. The line names rung 2 only after it has won the gate. */
export function scorecard(preds: readonly Prediction[], model = PREDICT_MODEL, now = new Date()): Scorecard {
  const mine = preds.filter((p) => p.model === model)
  const done = mine.filter((p): p is Prediction & { outcome: 0 | 1 } => p.outcome !== undefined)
  const waiting = mine.length - done.length
  const gate = rungGate(mine, now)
  const dual = done.filter((p): p is Prediction & { outcome: 0 | 1; pRung2: number } => typeof p.pRung2 === "number")
  const brierRung2 = dual.length ? round(brierScore(dual.map((p) => p.pRung2), dual.map((p) => p.outcome))) : null
  const timed = done.filter((p): p is Prediction & { outcome: 0 | 1; pOnTime: number; onTime: 0 | 1 } => typeof p.pOnTime === "number" && (p.onTime === 0 || p.onTime === 1))
  const brierOnTime = timed.length ? round(brierScore(timed.map((p) => p.pOnTime), timed.map((p) => p.onTime))) : null
  const timedBase = timed.filter((p): p is Prediction & { outcome: 0 | 1; pOnTime: number; onTime: 0 | 1; pOnTimeBase: number } => typeof p.pOnTimeBase === "number")
  const brierOnTimeBase = timedBase.length ? round(brierScore(timedBase.map((p) => p.pOnTimeBase), timedBase.map((p) => p.onTime))) : null
  const onTimeNote = brierOnTime === null ? "" : ` On time Brier ${brierOnTime.toFixed(3)}${brierOnTimeBase === null ? "" : ` (overall on-time rate ${brierOnTimeBase.toFixed(3)})`}.`
  const gateFields = { brierRung2, use: gate.use, gateMet: gate.met, gateWhy: gate.why, gateDays: gate.days, brierOnTime, brierOnTimeBase }
  const say = (line: string) => (gate.met && gate.brier2 !== null ? `${line} Regression rung is in use, Brier ${round(gate.brier2).toFixed(3)}.` : line)
  const bins = calibration(done.map((p) => ({ p: p.pDone, y: p.outcome })))
  const onTimeBins = calibration(timed.map((p) => ({ p: p.pOnTime, y: p.onTime })))
  if (!done.length) {
    return { model, scored: 0, waiting, brier: null, brierBase: null, brierCoin: 0.25, bins, onTimeBins, ready: false, line: say(`Predictions: none scored yet, ${waiting} waiting.${onTimeNote}`), ...gateFields }
  }
  const brier = round(mean(done.map((p) => sq(p.pDone - p.outcome))))
  const brierBase = round(mean(done.map((p) => sq(p.pBase - p.outcome))))
  const ready = done.length >= MIN_SCORED
  const line = ready
    ? `Predictions: ${done.length} scored, Brier ${brier.toFixed(3)} (overall rate ${brierBase.toFixed(3)}, coin 0.250). ${brier < brierBase ? "Base rates beat the overall rate." : "Base rates do not beat the overall rate yet."}${onTimeNote}`
    : `Predictions: not enough yet, ${done.length} of ${MIN_SCORED} scored, ${waiting} waiting.${onTimeNote}`
  return { model, scored: done.length, waiting, brier, brierBase, brierCoin: 0.25, bins, onTimeBins, ready, line: say(line), ...gateFields }
}
