/**
 * lib/today-bimby/brief.ts — The answer to "what is the plan for today?", in code
 *
 * Pure. Reads `TodaySources` and the clock into a few short blocks: the date and what is special about it, the
 * moon, the calendar, what you said matters, To Do, the plan card or plan log, and open intentions. Each block
 * appears only when it has something; an empty day says so in one line.
 */

import { lunarOccasion, moonGlance } from "@/lib/lunar"
import type { TodaySources, TodayEvent } from "./types"

const DAY_MS = 86_400_000

const clock12 = (hhmm: string): string => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number]
  const suffix = h >= 12 ? "pm" : "am"
  const hour = h % 12 === 0 ? 12 : h % 12
  return m ? `${hour}:${String(m).padStart(2, "0")}${suffix}` : `${hour}${suffix}`
}

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

function dayName(iso: string, now: Date): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number]
  const date = new Date(y, m - 1, d)
  const days = Math.round((date.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / DAY_MS)
  if (days === 1) return "tomorrow"
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
}

/** What is special about the date itself: holidays, the turn of a month, week or year. */
export function dateLines(now: Date, events: readonly TodayEvent[], upcoming: readonly TodayEvent[]): string[] {
  const head = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
  const marks: string[] = []
  const holidays = events.filter((e) => e.holiday).map((e) => e.title)
  if (holidays.length) marks.push(holidays.join(" and "))
  const month = now.toLocaleDateString("en-US", { month: "long" })
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  if (now.getMonth() === 0 && now.getDate() === 1) marks.push(`the first day of ${now.getFullYear()}`)
  else if (now.getDate() === 1) marks.push(`the first day of ${month}`)
  else if (now.getDate() === last) marks.push(`the last day of ${month}`)
  if (now.getDay() === 1) marks.push("the start of the week")
  if (now.getDay() === 0 || now.getDay() === 6) marks.push("a weekend day")
  const yearEnd = new Date(now.getFullYear(), 11, 31)
  const left = Math.round((yearEnd.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / DAY_MS) + 1
  const lines = [`Today is ${head}${marks.length ? `, ${marks.join(", ")}` : ""}.${left <= 31 ? ` ${left} day${left === 1 ? "" : "s"} left in ${now.getFullYear()}.` : ""}`]
  const soon = upcoming.filter((e) => e.holiday && e.date > isoOf(now))
  if (soon.length) lines.push(`Coming up: ${soon.slice(0, 3).map((e) => `${e.title} ${dayName(e.date, now)}`).join(", ")}.`)
  return lines
}

/** One line on the moon: phase, how lit, and the next full or new moon. */
export function moonLine(now: Date): string {
  const occasion = lunarOccasion(now)
  const g = moonGlance(now)
  const pct = Math.round(g.illumination * 100)
  if (occasion) return `Moon: ${occasion === "full" ? "full moon" : "new moon"} today, about ${pct}% lit.`
  return `Moon: ${g.label.toLowerCase()}, about ${pct}% lit and ${g.waxing ? "growing" : "shrinking"}; ${g.untilPhrase.toLowerCase()}.`
}

const quote = (s: string, max = 160) => {
  const t = s.replace(/\s+/g, " ").trim()
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`
}

/** The whole brief. Blocks are separated by a blank line; the question goes after it. */
export function composeBrief(src: TodaySources, now: Date): string {
  const blocks: string[] = []
  blocks.push([...dateLines(now, src.events, src.upcoming), moonLine(now)].join("\n"))

  const timed = src.events.filter((e) => !e.holiday)
  blocks.push(
    timed.length
      ? `On the calendar today:\n${timed.map((e) => `- ${e.start ? `${clock12(e.start)} ` : "all day: "}${e.title}`).join("\n")}`
      : "Nothing on the calendar today.",
  )
  const later = src.upcoming.filter((e) => !e.holiday && e.date > isoOf(now)).slice(0, 3)
  if (later.length) blocks[blocks.length - 1] += `\nLater this week: ${later.map((e) => `${e.title} ${dayName(e.date, now)}${e.start ? ` ${clock12(e.start)}` : ""}`).join(", ")}.`

  const intent: string[] = []
  if (src.matters) intent.push(`You said what matters most today: ${quote(src.matters)}`)
  if (src.focusGoals.length) intent.push(`Goals in focus: ${src.focusGoals.join(", ")}.`)
  if (src.wakeReminder) intent.push(`Your note for this morning: ${quote(src.wakeReminder)}`)
  if (src.monthPlan) intent.push(`This month's plan: ${quote(src.monthPlan)}`)
  if (src.weekPlan) intent.push(`This week's plan: ${quote(src.weekPlan)}`)
  if (intent.length) blocks.push(intent.join("\n"))

  if (src.plan) {
    const p = src.plan
    const open = p.items.filter((i) => !i.done)
    const count = (t: string) => open.filter((i) => i.tier === t).length
    const weights = [count("must") ? `${count("must")} must` : "", count("important") ? `${count("important")} important` : "", count("rest") ? `${count("rest")} if time` : ""].filter(Boolean).join(", ")
    blocks.push(
      `You already have a plan card for today: ${p.items.length} thing${p.items.length === 1 ? "" : "s"}, ${p.items.length - open.length} done${weights ? `, ${weights} left` : ""}, ${p.from ? `from ${clock12(p.from)} ` : ""}until ${clock12(p.until)}. ${p.filed ? "It is on To Do." : "It is not filed to To Do yet."}\n${open.slice(0, 8).map((i) => `- ${i.title}${i.tier === "rest" ? "" : ` (${i.tier})`}`).join("\n")}`,
    )
  } else if (src.planLog.length) {
    blocks.push(`Today's plan log, newest: ${quote(src.planLog[0]!, 240)}${src.planLog.length > 1 ? ` (and ${src.planLog.length - 1} earlier)` : ""}`)
  }

  if (src.todos.length) {
    const lines = src.todos.map((t, i) => `${i + 1}. ${t.title}${t.required ? " (required)" : t.prioritized ? " (priority)" : ""}`)
    blocks.push(`To Do today: ${src.todos.length} open${src.doneToday ? `, ${src.doneToday} done` : ""}.\n${lines.join("\n")}`)
  } else {
    blocks.push(src.doneToday ? `To Do today: nothing open, ${src.doneToday} done.` : "Nothing is on To Do for today yet.")
  }
  const due: string[] = []
  if (src.overdue.length) due.push(`Overdue: ${src.overdue.slice(0, 4).join(", ")}${src.overdue.length > 4 ? ` and ${src.overdue.length - 4} more` : ""}.`)
  if (src.dueSoon.length) due.push(`Due within a week: ${src.dueSoon.slice(0, 4).join(", ")}.`)
  if (due.length) blocks.push(due.join("\n"))

  if (src.intentions.length) {
    blocks.push(`Said earlier today and not done yet:\n${src.intentions.slice(0, 4).map((i) => `- ${i.open.join(", ")}`).join("\n")}`)
  }
  return blocks.join("\n\n")
}
