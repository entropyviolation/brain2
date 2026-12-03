/**
 * lib/today-bimby/types.ts — Shapes for the Today BIMBY
 *
 * "What is overall the plan for today?" is answered from what Brain2 already holds (`TodaySources`), then a few
 * questions about the day are asked one at a time (`TodaySession`). The answers become a day plan card through
 * the Plan BIMBY's Today pipeline. README: `lib/today-bimby/README.md`.
 */

export interface TodayTodo {
  id: string
  title: string
  /** Marked Required for today on To Do. */
  required: boolean
  /** Marked Prioritized for today on To Do. */
  prioritized: boolean
}

export interface TodayEvent {
  title: string
  /** Local `YYYY-MM-DD`. */
  date: string
  /** Local `HH:mm`; absent for all day. */
  start?: string
  holiday: boolean
}

export interface TodayPlanItem {
  title: string
  tier: "must" | "important" | "rest"
  done: boolean
}

/** Everything the brief reads. Gathered from the stores by `gather.ts`; plain data so the brief is testable. */
export interface TodaySources {
  todos: TodayTodo[]
  doneToday: number
  overdue: string[]
  /** "Taxes (in 3 days)". */
  dueSoon: string[]
  /** Today's calendar events and holidays. */
  events: TodayEvent[]
  /** The next 7 days, events and holidays. */
  upcoming: TodayEvent[]
  /** The live day plan card, when one was made today. */
  plan?: { items: TodayPlanItem[]; filed: boolean; from?: string; until: string }
  /** Today's Plan log, newest first. */
  planLog: string[]
  weekPlan?: string
  monthPlan?: string
  /** From last night's ritual and this morning's. */
  matters: string
  wakeReminder: string
  focusGoals: string[]
  /** Plans said in chat today that still have open steps (the follow-through ledger). */
  intentions: { said: string; open: string[] }[]
}

export type TodayAskKey = "musts" | "adds" | "fixed" | "hours" | "matters" | "energy" | "dread"

/** A thing for the plan, said in answers or taken from To Do. */
export interface TodayThing {
  title: string
  tier: "must" | "important" | "rest"
  /** The To Do task it is, when it came from there. */
  taskId?: string
  minutes?: number
  note?: string
  /** Why it has this tier, in a short clause. */
  reason: string
  resistance?: number
}

/** One conversation about today. Kept in `localStorage` `bimchat-today` so a reload does not lose it. */
export interface TodaySession {
  id: string
  /** Local `YYYY-MM-DD` the session is for. */
  day: string
  /** ISO. */
  at: string
  /** To Do as shown, in the shown order: numbers in answers point here. */
  todos: TodayTodo[]
  /** True when a day plan card was already live: the session only collects additions. */
  hadPlan: boolean
  queue: TodayAskKey[]
  asking?: TodayAskKey
  /** The exact question text, so only the line right after it is read as its answer. */
  askedText?: string
  /** To Do ids said to be musts / important. Undefined until answered. */
  musts?: string[]
  important?: string[]
  adds: TodayThing[]
  fixed: TodayThing[]
  from?: string
  until?: string
  matters?: string
  /** 0 empty … 4 full. */
  energy?: number
  dread: string[]
  /** Every answer as typed, in order. */
  said: string[]
  closed?: boolean
}
