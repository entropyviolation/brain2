/**
 * lib/filing-bimby/types.ts — What the Filing BIMBY reads out of one line
 */

/**
 * Where a filing lands. Each lane is worked by its own reader (`tracking.ts`, `items.ts`, `lists.ts`);
 * `blocks.ts` adds Operations (time and status on an operation) and Plan (a planned block on the day).
 */
export type Lane = "tracking" | "ops" | "plan" | "items" | "lists" | "inbox"

/**
 * A structured write the card applies itself (`apply.ts`), for what no executor line can say: a to-do with a
 * day, a parent and links; an item on a named list with a note and links; a note on an item found by name;
 * an event on the calendar; an open to-do checked off. And from `blocks.ts`: a block on a Tracking view
 * (`block`), time on an operation (`work`), a planned block on the day tied to a to-do (`plan`), and an
 * operation's status (`status`).
 */
export interface FileSpec {
  as: "todo" | "item" | "note" | "event" | "close" | "block" | "work" | "plan" | "status"
  title: string
  /** The list it goes on (made when missing): "Errands", "Brain2", "Trips", "Art log", "Someday". */
  list?: string
  /** YYYY-MM-DD. A to-do's day, or an event's day. */
  due?: string
  /** The parent item's title: a step of a project ("Christmas gifts"). */
  under?: string
  /** Titles of items to link, found by name when the card is accepted. */
  links?: string[]
  /** A dated note on the item. */
  note?: string
  priority?: boolean
  /** `block`: the Tracking view ("Company", "Activity"). The pen is `title`. */
  view?: string
  /** `block`, `work`, `plan`: local clock "HH:mm". An empty `to` on `work` means still going (a live session). */
  from?: string
  to?: string
}

export interface Filing {
  lane: Lane
  /** What the card shows. */
  title: string
  /** An executor line (Tracking and Inbox), sent on accept like a typed command. */
  line?: string
  /** A structured write (Items and Lists). */
  file?: FileSpec
  /** A habit to check for today. */
  habit?: { id: string; name: string; day: string }
  /** Why BIM proposes it. */
  why: string
  /** The words it came from. */
  source: string
  /** A link back to an earlier line today ("an errand → the thing bought later"). */
  back?: string
}

export interface Choice {
  label: string
  text: string
}

/** One line read. `reply` is said first; the filings are the card. */
export interface FilingRead {
  clauses: string[]
  filings: Filing[]
  reply: string[]
  choices: Choice[]
  /** Spelling mended without comment (a one-letter typo). Kept for the evidence fold. */
  mended: [string, string][]
  /** Every step, for the trace. */
  trace: string[]
  /** The line is a question this BIMBY answered. */
  answered?: boolean
  /** The read adds something one lane alone would not: several lanes or to-dos, a link back, a date check, a shape of its own. */
  rich?: boolean
  /** The line asks who to text back: the Text-back BIMBY answers, this adds the links. */
  owed?: boolean
}

/** What the readers know besides the line. */
export interface FilingContext {
  now: Date
  /** People in the vault and close names, as spelled there ("Ada", "Carl"). */
  people: string[]
  /** Items and projects in the vault, by title. */
  items: { title: string; id?: string }[]
  habits: { id: string; name: string }[]
  /** Today's earlier lines and what was read from them, oldest first. */
  thread: ThreadEntry[]
  /** on: a model answered. down: LLM is on but no model answered. off: LLM is switched off. */
  model: "on" | "down" | "off"
  /** Operations by title, with their stage. */
  operations?: { title: string; stage?: string }[]
  /** Open to-dos by title, newest last. */
  todos?: string[]
  /** Pen names per Tracking view, by view id ("activity", "company"). */
  pens?: Record<string, string[]>
}

/** One earlier line today, kept so a later line can link back to it. */
export interface ThreadEntry {
  at: string
  text: string
  /** The card it made, when one was made. */
  planId?: string
  filings: Pick<Filing, "lane" | "title" | "file" | "line">[]
  /** People said or meant on that line. */
  people: string[]
  /** Filed by code while LLM was on but no model answered: re-read when one is back. */
  offline?: boolean
  /** Asks left open on that line ("which charger?"). */
  open?: string[]
}
