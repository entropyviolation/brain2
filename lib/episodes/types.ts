/**
 * lib/episodes/types.ts — Episodes: runs of days that differ from the days around them (pure types)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §7, "Episodes: where contexts come from". Code finds them each night from the Stream
 * (`lib/episodes/detect.ts`). An Episode is a proposal until the person says a word: Name, Merge, or Nothing
 * (`lib/episodes/word.ts`). A model may propose a name only when none was given, and only as a proposal.
 */

/** The Stream signals a day is read on. Each is read only when its source was live that day (law 12). */
export const EPISODE_SIGNALS = ["wake", "bed", "sleep", "places", "spend", "people", "pens"] as const
export type EpisodeSignal = (typeof EPISODE_SIGNALS)[number]

/** What an Episode looks like, by rule. A suggestion, never a label on you; your word replaces it. */
export const EPISODE_KINDS = ["trip", "sick", "crunch", "holiday", "change"] as const
export type EpisodeKind = (typeof EPISODE_KINDS)[number]

/** One day's signals. A missing value means the source was not live: unknown, never "did not". */
export interface DaySignals {
  day: string
  /** Wake minute from local midnight. */
  wake?: number
  /** Bed minute; after-midnight beds count past 1440 so 01:00 reads 1500. */
  bed?: number
  /** Minutes asleep. */
  sleep?: number
  /** Minutes per place (Location blocks). */
  places?: Map<string, number>
  /** Cents spent. Read only on a day spend rows came in. */
  spend?: number
  /** People texted or met (texts, calendar). */
  people?: Set<string>
  /** Minutes per pen, sleep, places and sensors left out. */
  pens?: Map<string, number>
}

/** How far one signal on one day sits from the days around it. Scores are robust z, capped at `SCORE_CAP`. */
export interface SignalScore {
  signal: EpisodeSignal
  score: number
  /** Signed, in the signal's unit: minutes later, cents more, share of new places. */
  delta: number
  /** The place, person, or pen behind the score, when one stands out. */
  note?: string
}

export interface DayScore {
  day: string
  /** Live signals with their scores. Fewer than `MIN_LIVE_SIGNALS` makes the day dark. */
  signals: SignalScore[]
  /** Mean of live signal scores; 0 on a dark day. */
  score: number
  /** Too few live signals to say anything: a dead phone, a source off. Never part of an Episode's evidence. */
  dark: boolean
}

/** A signal that marked an Episode, with a line you can read. */
export interface EpisodeMark {
  signal: EpisodeSignal
  /** Marked days (score at or over `MARK_SCORE`) out of the Episode's live days. */
  days: number
  /** Mean signed delta over the live days. */
  delta: number
  /** "wake 1h40 later on 4 of 5 days". */
  line: string
}

export type EpisodeStatus = "proposed" | "named" | "nothing"

export interface Episode {
  /** Stable while the run grows: `ep:<first day>`. A merge keeps the earliest id. */
  id: string
  from: string
  to: string
  /** Days in the span, dark days included. */
  days: number
  /** Dark days inside the span (bridged, not evidence). */
  darkDays: number
  /** Mean day score over live days. */
  score: number
  peak: number
  marks: EpisodeMark[]
  /** What rules say it looks like. */
  suggestedKind: EpisodeKind
  status: EpisodeStatus
  /** Your name for it (told). */
  name?: string
  /** Your kind for it, when you set one with the name. */
  kind?: EpisodeKind
  /** A name a model or code proposed, shown greyed until you say it. Never set when `name` is. */
  proposedName?: string
  proposedNameBy?: "model" | "code"
  /** Ids of the proposals a merge joined. */
  mergedFrom?: string[]
}

/** Your word on an Episode. Told: it is kept, replayed over each night's proposals, and teaches the threshold. */
export type EpisodeWord =
  | { at: string; word: "name"; from: string; to: string; score: number; name: string; kind?: EpisodeKind }
  | { at: string; word: "nothing"; from: string; to: string; score: number }
  | { at: string; word: "merge"; spans: { from: string; to: string }[]; score: number }

export interface EpisodeOptions {
  /** Days on each side read as "the days around". */
  window?: number
  /** A day joins a run at or over this mean score. Learned from your word (`learnThreshold`). */
  threshold?: number
  /** Fewest marked days in a run. */
  minDays?: number
  /** Largest gap (dark or unmarked days) bridged inside a run. */
  bridge?: number
}

export const DEFAULT_WINDOW = 28
export const DEFAULT_THRESHOLD = 1.5
export const DEFAULT_MIN_DAYS = 2
export const DEFAULT_BRIDGE = 1
export const SCORE_CAP = 4
/** A signal scoring at or over this on a day marks that day. */
export const MARK_SCORE = 2
/** A day needs this many live signals, or it is dark. */
export const MIN_LIVE_SIGNALS = 2
