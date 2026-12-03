/**
 * lib/habit-helper/purge.ts — "delete all existing habits", read in code, asked twice
 *
 * A bulk delete is the one thing the Habits BIMBY does that cannot be taken back, so it is never a model's
 * call and never a row to Accept. `readPurge` reads the request (no model): every habit, the built-in ones
 * (the stock rows from `getDefaultHabits`, `task-*` ids), the ones never completed, or both filters at once
 * ("delete all built-in habits I never completed"). `pickPurge` lists the habits it hits, across every
 * frequency. The BIMBY then asks "are you sure?" with the names and the count; only a plain yes
 * (`isPurgeYes`) within `PURGE_TTL_MS` deletes, through `applyPurge` in `accept.ts`. Anything else keeps them.
 * Pure: no stores.
 */

import { isHabitGoalMet } from "@/lib/habit-utils"
import type { TaskCompletion, WeeklyData, WeeklyTask } from "@/lib/types"

export interface PurgeAsk {
  /** Only the stock habits Brain2 started with. */
  builtIn: boolean
  /** Only habits with no cell ever completed or met. */
  neverDone: boolean
}

/** A delete that was asked about and waits for a yes. */
export interface PendingPurge extends PurgeAsk {
  ids: string[]
  /** ISO time it was asked. */
  at: string
  /** Asked from BIM chat, so BIM chat hands the yes or no back here. */
  fromBim?: boolean
}

/** A yes older than this does not delete: the question is asked again. */
export const PURGE_TTL_MS = 15 * 60 * 1000

const VERB = String.raw`(?:delete|remove|erase|wipe(?:\s+out)?|clear(?:\s+out)?|trash|get\s+rid\s+of|purge|nuke)`
/** "delete all existing habits", "remove every built-in habit", "wipe my habits", "delete the habits i have never completed". */
const PURGE = new RegExp(
  String.raw`^\s*(?:(?:please|pls|can\s+you|could\s+you|i\s+want\s+(?:you\s+)?to|i'?d\s+like\s+to|let'?s|go\s+ahead\s+and)\s+)*${VERB}\s+(?:(?:all|every|each|of|the|my|existing|current|old|built[\s-]?in|default|stock|starter|preset|original|daily|weekly|monthly|seasonal)\s+)*habits?\b`,
  "i",
)
/** Plural or "all/every" must be said: "delete the drink water habit" is not a bulk delete. */
const BULK = /\b(all|every|each)\b|\bhabits\b/i
/** These are about cells, not the habits themselves ("clear all habits for today"). */
const CELLS = /\b(today|tonight|yesterday|this\s+(morning|week|month)|cells?|checks?|check\s*marks?|marks?|completions?|progress\s+only)\b/i
const BUILT_IN = /\b(built[\s-]?in|default|stock|starter|preset|seeded|original|came\s+with)\b/i
const NEVER = /\bnever\b[^.?!]*\b(complet|done|did|do\b|finish|check|met|hit|used)|\b(unused|uncompleted|never[\s-]used)\b|\bnot\s+(?:ever\s+)?(?:once\s+)?(?:been\s+)?(completed|done|finished)\b|\bhave(?:n'?t| not)\s+(?:ever\s+)?(completed|done|finished)\b/i

/** The request, or null when the words are not a bulk habit delete. */
export function readPurge(text: string): PurgeAsk | null {
  const t = text.replace(/[‘’]/g, "'").replace(/^[\s"'“”]+|[\s"'“”]+$/g, "")
  const m = PURGE.exec(t)
  if (!m || !BULK.test(m[0])) return null
  if (CELLS.test(t)) return null
  return { builtIn: BUILT_IN.test(t), neverDone: NEVER.test(t) }
}

const YES = /^\s*(?:yes|yeah|yep|yup|y|sure|confirm(?:ed)?|i'?m\s+sure|i\s+am\s+sure|do\s+it|go\s+ahead|delete\s+(?:them|it|all|those)|yes[,.!]?\s+(?:delete|do\s+it|i'?m\s+sure|go\s+ahead|please))\b[\s\S]*$/i
const NOT = /\b(no|not|don'?t|do\s+not|never|wait|stop|cancel|hold\s+on|keep)\b|n't\b/i

/** A plain yes to the "are you sure?" question. "yes but wait", "no", "keep them" are not. */
export function isPurgeYes(text: string): boolean {
  return YES.test(text) && !NOT.test(text.replace(/^\s*(?:yes|yeah|yep|yup|y|sure)\b[,.!]?/i, ""))
}

/** "no", "cancel", "keep them", "never mind". */
export function isPurgeNo(text: string): boolean {
  return /^\s*(?:no|nope|nah|n|cancel|stop|wait|keep(?:\s+them)?|never\s*mind|nvm|don'?t|do\s+not)\b/i.test(text)
}

export interface PurgeData {
  tasks: WeeklyTask[]
  /** Every bucket of cells: daily, weekly, monthly, seasonal. */
  buckets: WeeklyData[]
  /** Ids of the habits Brain2 started with. */
  builtInIds: ReadonlySet<string>
}

function everDone(task: WeeklyTask, buckets: WeeklyData[]): boolean {
  for (const data of buckets) {
    for (const row of Object.values(data ?? {})) {
      const c = row?.[task.id] as TaskCompletion | undefined
      if (!c) continue
      if (c.completed === true) return true
      try {
        if (isHabitGoalMet(task, c)) return true
      } catch {}
    }
  }
  return false
}

/** The habits the request hits, every frequency, in list order. */
export function pickPurge(ask: PurgeAsk, data: PurgeData): WeeklyTask[] {
  return data.tasks.filter((t) => (!ask.builtIn || data.builtInIds.has(t.id)) && (!ask.neverDone || !everDone(t, data.buckets)))
}

/** "every habit", "the built-in habits", "the habits never completed", "the built-in habits never completed". */
export function purgeLabel(ask: PurgeAsk): string {
  if (!ask.builtIn && !ask.neverDone) return "every habit"
  return `the ${ask.builtIn ? "built-in " : ""}habits${ask.neverDone ? " never completed" : ""}`
}

/** The "are you sure?" line. */
export function purgeQuestion(ask: PurgeAsk, names: string[]): string {
  const shown = names.slice(0, 12)
  const rest = names.length - shown.length
  const n = names.length
  return (
    `This deletes ${purgeLabel(ask)}: ${n} ${n === 1 ? "habit" : "habits"}, with every cell, note, reason and streak ${n === 1 ? "it holds" : "they hold"}.\n` +
    `${shown.map((x) => `• ${x}`).join("\n")}${rest ? `\n…and ${rest} more.` : ""}\n` +
    "It cannot be undone. Are you sure? Say “yes, delete them” to go ahead, or “no” to keep them."
  )
}
