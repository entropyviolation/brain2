/**
 * lib/recap-bimby/types.ts — The Recap BIMBY's shapes
 *
 * A recap is everything Brain2 holds about one day, said back in BIM chat, with a short ref on every row
 * (E12 for a ledger row, H3 for a habit, T2 for a To Do) so a correction can name it. A correction is read
 * into `RecapOp`s, each checked in code, then proposed as a Report card (`lib/report-bimby/`). Pure types.
 */

import type { DaySources, Evidence } from "@/lib/day-log-bimby/types"

/** One daily habit on the day. */
export interface RecapHabit {
  ref: string
  id: string
  name: string
  kind: "yesno" | "goal" | "text"
  met: boolean
  value?: number
  goal?: number
  unit?: string
  text?: string
  missed?: boolean
  reason?: string
}

/** One To Do that was planned for the day or finished on it. */
export interface RecapTodo {
  ref: string
  id: string
  title: string
  done: boolean
  /** ISO, when it was finished. */
  doneAt?: string
  /** Why it is on this day: scheduled, a deadline, or only finished then. */
  why: "scheduled" | "deadline" | "finished"
}

/** A view and its pens, so a correction can name a pen ("it was cooking, not cleaning"). */
export interface RecapScope {
  id: string
  name: string
  pens: { id: string; name: string }[]
}

export interface RecapSources {
  day: DaySources
  habits: Omit<RecapHabit, "ref">[]
  todos: Omit<RecapTodo, "ref">[]
  /** The Day Log's short brief, when one was written by the model. */
  brief?: string
}

export interface Recap {
  date: string
  /** Every ledger row, numbered as the Day Log numbers it (E1…). */
  evidence: Evidence[]
  habits: RecapHabit[]
  todos: RecapTodo[]
  scopes: RecapScope[]
  brief?: string
  /** Where the day went, named from the map (`places.ts`). Absent on a recap kept from before. */
  places?: RecapPlaces
}

/** One change a correction asks for, before code checks it. */
export type RecapOp =
  | { op: "move"; ref: string; startMin?: number; endMin?: number; /** A new pen too, when a relabel was merged in. */ pen?: string; words: string }
  | { op: "delete"; ref: string; words: string }
  | { op: "relabel"; ref: string; pen: string; words: string }
  | { op: "add"; view: string; pen: string; startMin: number; endMin: number; words: string }
  | { op: "habit"; ref: string; done: boolean; value?: number; words: string }
  | { op: "todo"; ref: string; done: boolean; atMin?: number; words: string }
  | { op: "intake"; what: string; class: "food" | "drink" | "drug"; words: string; /** Pills, when a dose. Empty means it was not said. */ count?: number; /** The count was not in the words. */ assumed?: boolean; /** Minute of the day, when a stop in the tracking matches. */ minute?: number; /** Why that minute. */ placed?: string }
  | { op: "supply"; what: string; /** Added to the inventory count. */ delta: number; words: string; /** The number was not in the words. */ assumed?: boolean }
  | { op: "note"; words: string; /** A day other than the recap's, when the words belong there. */ date?: string; /** Why this stays words, when the usual reason would be wrong. */ why?: string }

/** A question back, with tap answers. Each answer is a full correction line, so tapping it is exact. */
export interface RecapQuestion {
  text: string
  choices: { label: string; text: string }[]
}

export interface RecapReading {
  ops: RecapOp[]
  questions: RecapQuestion[]
  /** How it was read: "code" or the model's name. */
  by: string
  /** A plain reading of a told day, said before the card. */
  summary?: string
}

/** A place said in plain words: "Sports Arena Shopping Center", where "by The Habit Burger Grill, Midway District". */
export interface PlaceName {
  name: string
  where?: string
}

/** One stop of the day: a stay at one place (merged across its rows), or a leg between two. */
export interface RecapStop {
  kind: "stay" | "leg"
  /** Every ledger row it stands for (E-numbers). */
  refs: number[]
  startMin: number
  /** Absent on an arrival with no leave time. */
  endMin?: number
  /** The place, a key of `RecapPlaces.places`. Empty on a leg. */
  key: string
  /** The row's pen name, as the phone or the person left it. */
  pen: string
  from?: string
  to?: string
  /** A leg with no coordinates: its own words ("from A to B"). */
  said?: string
}

export interface RecapPlaces {
  stops: RecapStop[]
  places: Record<string, PlaceName & { spot?: { lat: number; lng: number }; home?: boolean; penNamed?: boolean; address?: string }>
  /** Phone pings ("moved ±N m"), left out of the text. */
  pings: number[]
}
