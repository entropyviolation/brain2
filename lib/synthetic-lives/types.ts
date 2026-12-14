/**
 * lib/synthetic-lives/types.ts — A synthetic person: the truth about them, and the life that shows it (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §23, "Synthetic lives". Demo fiction shows the code runs, not that claims are true. A
 * persona here has a known ground truth (what they like, want, value, do; the loops they open and how each ends; one
 * forecast; one life change) and a script that makes it show up across Stream sources over 120 days. The harness
 * (`harness.ts`) runs the built readers over those rows and scores how much of the truth comes back.
 *
 * Days are numbered from the window's first day (0) to today (`TODAY_INDEX`). A day past today is the future: only
 * calendar events live there.
 */
import type { ClaimKind } from "@/lib/self-image/claim-type"
import type { LoopKind } from "@/lib/open-loops/kinds"

/** Where a scripted line goes. `chat`: said to BIM. `sent` / `received`: a phone text with `with`. */
export type LineSource = "chat" | "sent" | "received"

/** One scripted line: `[day, text]`, or `[day, text, "sent" | "received", person]`. Minutes are drawn by the seed. */
export type Said = [day: number, text: string] | [day: number, text: string, source: "sent" | "received", person: string]

/** How a true claim shows in the life. Only `told` and `calendar` have readers today. */
export type Shows = "told" | "calendar" | "block" | "spend"

/** Something true about the person. */
export interface TruthClaim {
  id: string
  kind: ClaimKind
  /** `material`, `spiritual`, or `social:<who>`. */
  me: string
  /** Words a recovered claim must touch (two thirds of them, `lib/correct/words.ts`). */
  topic: string
  shows: Shows
  /** Day it stopped holding: the life change, or a want that was met. */
  until?: number
}

/** How a loop really ended. `dropped`: never closed and went quiet (forgotten, or a wonder let go). */
export type LoopFate = "closed" | "open" | "dropped"

export interface TruthLoop {
  id: string
  kind: LoopKind
  /** The thing, in plain words; matched by word overlap. */
  what: string
  with?: string
  fate: LoopFate
}

/** The persona's one scored forecast. The lines that say and settle it are in `said`. */
export interface TruthForecast {
  what: string
  confidence: number
  came: "right" | "wrong"
}

/** The life change: on `day` the person says `said`, which closes the claim `claimId` (a **changed** correction). */
export interface LifeChange {
  day: number
  said: string
  claimId: string
}

/** A thing done again and again: a calendar event, a time block on a pen, or a spend. */
export interface Routine {
  source: "calendar" | "block" | "spend"
  /** Event title, pen name, or what the money went on. */
  title: string
  /** Weekdays it falls on, 0 Sunday … 6 Saturday. */
  weekdays: number[]
  /** Minute of the day it starts. */
  min: number
  /** Minutes it lasts (calendar and block). */
  dur?: number
  /** Cents (spend). */
  cents?: number
  /** Every n-th matching week (2 = fortnightly). */
  everyWeeks?: number
  from?: number
  until?: number
  /** Share of days skipped, drawn by the seed. */
  skip?: number
}

/** A one-off: a calendar event (past or a plan), a block with a note, a spend, or a To Do. */
export type OneOff =
  | { source: "calendar"; day: number; title: string; min?: number }
  | { source: "block"; day: number; title: string; pen: string; min?: number }
  | { source: "spend"; day: number; on: string; cents: number }
  | { source: "todo"; made: number; title: string; done?: number }

export interface Persona {
  id: string
  name: string
  seed: number
  /** People I Know, for the calendar reader. */
  people: string[]
  claims: TruthClaim[]
  loops: TruthLoop[]
  forecast: TruthForecast
  change: LifeChange
  said: Said[]
  routines: Routine[]
  oneOffs: OneOff[]
  /** Filler lines a day, on average, drawn from `NOISE`. */
  chatter: number
  /** People who send and get filler texts. */
  textsWith: string[]
}

/** The window: 120 days, day 0 to day 119, read at 21:00 on day 119. */
export const WINDOW_START = "2026-08-04"
export const TODAY_INDEX = 119
export const NOW_MINUTE = 21 * 60
