/**
 * lib/filing-bimby/day-card.ts — One short card at the end of the day, from today's lines (pure)
 *
 * "day card", "end of day", "wrap up the day": the timeline rebuilt from the Tracking filings (blanks named),
 * the to-dos by urgency, the Brain2 ideas and bugs under one roadmap, the new items, and one question about
 * the day's must.
 */

import type { ThreadEntry } from "./types"
import { atSay } from "./scan"

export const DAY_CARD_ASK = /^(?:(?:the\s+)?day\s+card|end\s+of\s+(?:the\s+)?day|wrap\s+up\s+(?:the\s+|my\s+)?day|how\s+did\s+today\s+go)\??$/i

/** A clock in a line ("at 1:22pm est", "1:44pm") as minutes after midnight. */
function clockOf(line: string): number | null {
  const m = /\b(\d{1,2}):(\d{2})(am|pm)\b/i.exec(line)
  if (!m) return null
  const h = (Number(m[1]) % 12) + (m[3]!.toLowerCase() === "pm" ? 12 : 0)
  return h * 60 + Number(m[2])
}

const hm = (min: number) => `${Math.floor(min / 60) % 12 || 12}:${String(min % 60).padStart(2, "0")} ${min >= 720 ? "PM" : "AM"}`

export function dayCard(thread: ThreadEntry[], now: Date): { text: string; choices: { label: string; text: string }[] } | null {
  if (!thread.length) return null
  const rows = thread.flatMap((e) => e.filings.map((f) => ({ e, f })))
  // Timeline: what was done or where you were, by clock.
  const times = rows
    .filter(({ f }) => f.lane === "tracking" && f.line && /^(?:log: |switch: to |transit: |track: |intake drug: )/.test(f.line))
    .map(({ f }) => {
      // A filled blank ("track: guitar practice 1:44pm-2:29pm est") is that activity up to its end.
      const span = /^track: (.+?) (\d{1,2}:\d{2}[ap]m)-(\d{1,2}:\d{2}[ap]m)/i.exec(f.line!)
      if (span) return { at: clockOf(span[2]!), end: clockOf(span[3]!) ?? undefined, what: `${span[1]} until about ${hm(clockOf(span[3]!) ?? 0)} (est., to confirm)` }
      return { at: clockOf(f.line!), what: f.title.replace(/\.\s.*$/, "").replace(/,? about \d{1,2}:\d{2} [AP]M/, "").replace(/ from \d{1,2}:\d{2} [AP]M$/, "") }
    })
    .filter((r): r is { at: number; end?: number; what: string } => r.at !== null)
    .sort((a, b) => a.at - b.at)
  const lines: string[] = []
  if (times.length) {
    lines.push(`TIMELINE ${hm(times[0]!.at)} to now`)
    let last = times[0]!.at
    for (const t of times) {
      if (t.at - last >= 75) lines.push(`  ${hm(last)}–${hm(t.at)}: blank. Tap to fill.`)
      lines.push(`  ${hm(t.at)} ${t.what}`)
      last = Math.max(last, t.end ?? t.at)
    }
    const nowMin = now.getHours() * 60 + now.getMinutes()
    if (nowMin - last >= 75) lines.push(`  ${hm(last)}–${hm(nowMin)}: blank. Tap to fill.`)
  }
  const todos = rows.filter(({ f }) => f.file?.as === "todo").map(({ f }) => f.file!)
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  const urgent = todos.filter((t) => t.priority)
  const dated = todos.filter((t) => !t.priority && t.due)
  const rest = todos.filter((t) => !t.priority && !t.due)
  if (todos.length) {
    lines.push("", `${todos.length} TO-DOS`)
    if (urgent.length) lines.push(`  Now: ${urgent.map((t) => t.title).join("; ")}`)
    if (dated.length) lines.push(`  Dated: ${dated.map((t) => `${t.title}${t.due === today ? " (today)" : ` (${t.due})`}`).join("; ")}`)
    if (rest.length) lines.push(`  Soon: ${rest.map((t) => t.title).join("; ")}`)
  }
  const brain2 = rows.filter(({ f }) => f.file && /^Brain2(?: bugs)?$/.test(f.file.list ?? "")).map(({ f }) => `${f.file!.list === "Brain2 bugs" ? "bug" : "idea"}: ${f.file!.title}`)
  const joined = rows.filter(({ f }) => f.file?.as === "note" && /\bjoins it\b/.test(f.title)).map(({ f }) => `joined: ${f.file!.title}`)
  if (brain2.length + joined.length) lines.push("", `BRAIN2 ROADMAP (${brain2.length + joined.length})`, ...[...brain2, ...joined].map((b) => `  ${b}`))
  const made = rows.filter(({ f }) => (f.file?.as === "event" || (f.file?.as === "item" && f.file.list && !/^(?:Brain2|Brain2 bugs|Places|Projects|Shopping lists)$/.test(f.file.list)))).map(({ f }) => f.file!.title)
  if (made.length) lines.push("", `NEW ITEMS: ${[...new Set(made)].join(", ")}`)
  const must = [...rows].reverse().find(({ f }) => f.file?.as === "todo" && f.file.priority && /^Finish\b/i.test(f.file.title))
  const choices: { label: string; text: string }[] = []
  if (must) {
    const said = must.f.file!.title.replace(/^Finish\s+/i, "").replace(/\s+stuff$/i, "")
    const what = said[0]!.toUpperCase() + said.slice(1)
    lines.push("", `${what} was the day's must (${atSay(must.e.at)}). Is it done?`)
    choices.push({ label: `Yes, ${what} is done`, text: `done: ${must.f.file!.title}` }, { label: "Not yet", text: `${must.f.file!.title} tomorrow` })
  }
  return { text: lines.join("\n"), choices }
}
