/**
 * lib/modas/learning/scorecard.ts — How the sensor layer is doing (M6, pure)
 *
 * Accept rate of proposed sensors, precision of live sensors, estimated recall from the confirmed recall set,
 * model calls, and the share of rows handled with no model call. That last number is never shown without recall
 * beside it: a sensor set that suppresses reading would otherwise look like progress.
 */
export interface SensorScore {
  night: string
  /** Accepted promotions over accepted plus refused. Null with none asked. */
  acceptRate: number | null
  /** Hits over hits plus misses, across live sensors. Null with no trials. */
  precision: number | null
  /** Confirmed "should have woken" rows that a waking trace caught. Null with no confirmed misses to measure. */
  recall: number | null
  /** ± `1 / sqrt(confirmed should-wake)`, or null when recall is null. */
  recallError: number | null
  /** The model's own labels, an estimate only. Never used as the recall the stop rule reads. */
  modelRecall: number | null
  modelError: number | null
  modelCalls: number
  /** Rows with no small-model read, over rows traced. Null when nothing was traced. */
  noModelShare: number | null
  /** Rows that woke nothing, over rows traced. */
  blind: number | null
}

export interface ScoreInput {
  night: string
  promoteYes: number
  promoteNo: number
  hits: number
  misses: number
  /** Confirmed labels that name at least one subject. */
  shouldWake: number
  /** Of those, how many a trace shows as woken for one of the named subjects. */
  caught: number
  /** Model labels that name a subject, and how many of those the trace caught. An estimate only. */
  modelShould: number
  modelCaught: number
  modelCalls: number
  rows: number
  /** Rows whose trace has no small-model read. */
  noModel: number
  /** Rows that woke nothing. */
  silent: number
}

const round = (n: number): number => Math.round(n * 1000) / 1000

export function sensorScore(input: ScoreInput): SensorScore {
  const asked = input.promoteYes + input.promoteNo
  const trials = input.hits + input.misses
  const recall = input.shouldWake > 0 ? input.caught / input.shouldWake : null
  const modelRecall = input.modelShould > 0 ? input.modelCaught / input.modelShould : null
  return {
    night: input.night,
    acceptRate: asked ? input.promoteYes / asked : null,
    precision: trials ? input.hits / trials : null,
    recall,
    recallError: recall === null ? null : 1 / Math.sqrt(input.shouldWake),
    modelRecall,
    modelError: modelRecall === null ? null : 1 / Math.sqrt(input.modelShould),
    modelCalls: input.modelCalls,
    noModelShare: input.rows ? input.noModel / input.rows : null,
    blind: input.rows ? input.silent / input.rows : null,
  }
}

const pct = (n: number): string => `${Math.round(n * 1000) / 10}%`

/** One line. The no-model share is included only when recall is known. */
export function scoreLine(s: SensorScore): string {
  const bits = [
    s.acceptRate === null ? "" : `accept ${pct(s.acceptRate)}`,
    s.precision === null ? "" : `precision ${pct(s.precision)}`,
    s.recall === null
      ? s.modelRecall === null
        ? "recall not measured yet"
        : `model estimate ${pct(s.modelRecall)} ± ${pct(s.modelError ?? 0)}, unconfirmed`
      : `recall ${pct(s.recall)} ± ${pct(s.recallError ?? 0)}`,
    `${s.modelCalls} model ${s.modelCalls === 1 ? "call" : "calls"}`,
    s.recall !== null && s.noModelShare !== null ? `no model on ${pct(s.noModelShare)} of rows` : "",
    s.blind === null ? "" : `${pct(s.blind)} woke nothing`,
  ]
  return bits.filter(Boolean).join(" · ")
}

export function roundScore(s: SensorScore): SensorScore {
  const n = (x: number | null) => (x === null ? null : round(x))
  return { ...s, acceptRate: n(s.acceptRate), precision: n(s.precision), recall: n(s.recall), recallError: n(s.recallError), modelRecall: n(s.modelRecall), modelError: n(s.modelError), noModelShare: n(s.noModelShare), blind: n(s.blind) }
}
