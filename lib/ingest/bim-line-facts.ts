/**
 * lib/ingest/bim-line-facts.ts — Typed facts about a BIM reply, so code never reads the route label
 *
 * The route label ("KITCHEN · recipe · q3 30b · 4.2s") is for people: the thought chip and the Thought popup.
 * Code asks `lineFacts(line)` instead. A reply made since 2026-12-09 carries `facts` (stamped by `sendToBim` when the
 * turn closes, with the lane that took it from the lane runner). An older saved line has only its label, so its facts
 * are read from the label here, once, at read time. Nothing on disk is rewritten.
 *
 * Today `area`, `detail`, `modelFailed` and `slowestMs` are still read from the label, in this one file. **Planned:**
 * each lane sets them itself, and this parser is kept only for old lines (`docs/BIM_PIPELINE_PLAN.md` step 2).
 */

/** Bump when a field changes meaning. A line with an older `v` is read again from its label. */
export const LINE_FACTS_V = 1

export type LineFacts = {
  v: typeof LINE_FACTS_V
  /** The chat lane that took the turn (`bim-lanes.ts` `ChatLaneId`). Unset on old lines and on prep stages (setup, card reply). */
  lane?: string
  /**
   * The label's leading word, as written: `KITCHEN`, `ASK`, `DAY`. A joined head ("CORRECT+BUILD", "LIST ADD") gives
   * its first word, as the old `^(CORRECT)` tests read it. Empty when the line had no label or it starts lower case.
   */
  area: string
  /** The label's whole first part, as written: `CORRECT+BUILD`, `LIST ADD`, `KITCHEN`. */
  head: string
  /** Everything after the label's first "·", as written: `recipe · q3 30b · 4.2s` in "KITCHEN · recipe · q3 30b · 4.2s". */
  detail?: string
  /** An Ask or chat model run that failed or timed out, even when code found rows. */
  modelFailed?: "ask" | "chat"
  /** The longest stage time the label names, in ms ("ASK · q2.5 14b · 20.3s" → 20300). */
  slowestMs?: number
}

/** What a line stores: a lane may set only some facts; the rest are read from the label. */
export type StoredFacts = Partial<Omit<LineFacts, "v">> & { v: number }
type Labelled = { route?: string; facts?: StoredFacts }

const SECONDS = /(\d+(?:\.\d+)?)s\b/g

/** Facts read from a route label alone. The only place code parses a label. */
export function factsFromRoute(route: string | undefined): LineFacts {
  const label = String(route ?? "")
  const cut = label.indexOf("·")
  const head = (cut < 0 ? label : label.slice(0, cut)).trim()
  const area = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*/.exec(label)?.[0] ?? ""
  const detail = cut < 0 ? undefined : label.slice(cut + 1).trim() || undefined
  const failed = /\b(ask|chat) failed\b/.exec(route ?? "")?.[1] as LineFacts["modelFailed"] | undefined
  let slowest = 0
  for (const m of String(route ?? "").matchAll(SECONDS)) slowest = Math.max(slowest, Math.round(Number(m[1]) * 1000))
  return { v: LINE_FACTS_V, area, head, ...(detail ? { detail } : {}), ...(failed ? { modelFailed: failed } : {}), ...(slowest ? { slowestMs: slowest } : {}) }
}

/**
 * A line's facts: the ones it carries, else read from its label. Facts a lane set on the line win over the label.
 * A live line's label can still change before the turn closes, so label-read fields are read fresh until then.
 */
export function lineFacts(line: Labelled): LineFacts {
  const own = line.facts?.v === LINE_FACTS_V ? line.facts : undefined
  const read = factsFromRoute(line.route)
  return own ? { ...read, ...own, v: LINE_FACTS_V } : read
}

/** True when the line's area is one of these (`inArea(line, "KITCHEN", "RECAP")`). */
export function inArea(line: Labelled, ...areas: string[]): boolean {
  const area = lineFacts(line).area
  return !!area && areas.includes(area)
}

/** The facts a closing turn stamps on its reply: the label's facts plus what code knows (the lane). */
export function stampFacts<T extends Labelled>(line: T, known: Partial<Omit<LineFacts, "v">> = {}): T & { facts: LineFacts } {
  // Stamped once, when the turn closes, so the label is final.
  return { ...line, facts: { ...lineFacts(line), ...known } }
}
