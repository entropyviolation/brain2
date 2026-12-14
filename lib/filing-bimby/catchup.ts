/**
 * lib/filing-bimby/catchup.ts — A check-in later in the day: what pulled you off the plan, what slipped, what is
 * still on, and "what else was I gonna do?" answered from today's own lines (pure)
 *
 * - **Pulled in.** "couldn't stop working on merch", "got sucked into X", "kept working on X" is time on X up to
 *   now. X is found as an operation, an Activity pen or an item. It starts when the last thing planned today was
 *   due to end ("cleaning, about 45 min" said at 2:24 → about 3:09); one key says it ran the whole time instead.
 * - **Slipped.** "haven't started painting yet", "didn't get to X" finds today's to-do and its block on the plan.
 *   A block whose start has passed moves to the next quarter hour, after anything said to come first.
 * - **Still on.** "still need to change and start painting": a step that is already a to-do is not made twice;
 *   a new one is a to-do for today, before the slipped thing. "change" said alone is changing clothes.
 * - **What else.** "what else was I gonna do?", "what's left?", "what was I supposed to do today?" lists today's
 *   to-dos said on earlier lines that this line did not name, and asks about an activity planned today that no
 *   later line said happened.
 *
 * Why (2026-12-09): the line "Damn, I couldn't stop working on merch, so I haven't started painting yet. Still need
 * to change and start painting. What else was I gonna do?" was answered with a saved Terminal command.
 */

import { matchTodos } from "./done"
import { file, type Scan } from "./scan"
import { filedToday } from "./thread"
import { capFirst, clock12, clockSay, dayKey, hhmm, quarterUp } from "./words"

const PULLED = /\b(?:couldn'?t|could\s+not|can'?t)\s+stop\s+(?:working\s+on|doing|making|playing|editing|messing\s+with)\s+(?:the\s+|my\s+)?(.+?)(?=,|\s+so\b|\s+and\b|\s+but\b|$)|\b(?:got|been|was)\s+(?:sucked|pulled)\s+into\s+(?:the\s+|my\s+)?(.+?)(?=,|\s+so\b|\s+and\b|$)|\bkept\s+(?:working\s+on|doing|making)\s+(?:the\s+|my\s+)?(.+?)(?=,|\s+so\b|\s+and\b|$)/i
const SLIPPED = /\b(?:haven'?t|have\s+not|didn'?t|did\s+not|never)\s+(?:started|start|gotten\s+to|got\s+to|get\s+to|begun|done|did)\s+(?:on\s+)?(?:the\s+|my\s+)?(.+?)(?:\s+yet)?(?=,|\.|\s+so\b|\s+and\b|$)/i
const STILL = /\b(?:still\s+(?:need|have|gotta|got)\s+to|still\s+gotta|still\s+have\s+to|still\s+need\s+to)\s+(.+)$/i
const WHAT_ELSE = /\bwhat\s+(?:else\s+)?(?:was|were|am)\s+i\s+(?:gonna|going\s+to|supposed\s+to|meant\s+to|planning\s+to)\s+do\b|\bwhat(?:'s|\s+is)\s+(?:left|next|still\s+on)\b|\bwhat\s+else\s+(?:is\s+)?(?:on|left)\b|\bwhat\s+(?:did|do)\s+i\s+(?:plan|have)\s+(?:for\s+)?today\b/i

interface Planned {
  title: string
  at: Date
  /** A span said with it ("about 45 min"). */
  mins?: number
  kind: "activity" | "todo" | "plan"
  from?: string
  to?: string
}

/** What today's earlier lines planned: activities with their span, to-dos, plan blocks. */
function plannedToday(scan: Scan): Planned[] {
  const day = dayKey(scan.ctx.now)
  const out: Planned[] = []
  for (const { entry, filing } of filedToday(scan.ctx.thread)) {
    if (dayKey(new Date(entry.at)) !== day) continue
    const at = new Date(entry.at)
    const act = /^switch: to (.+?) \d{1,2}:\d{2}[ap]m$/.exec(filing.line ?? "")
    if (act) out.push({ title: act[1]!, at, kind: "activity", ...(/about (\d+) min/.exec(filing.title) ? { mins: Number(/about (\d+) min/.exec(filing.title)![1]) } : {}) })
    if (filing.file?.as === "todo" && (!filing.file.due || filing.file.due === day)) out.push({ title: filing.file.title, at, kind: "todo" })
    if (filing.file?.as === "plan") out.push({ title: filing.file.title, at, kind: "plan", ...(filing.file.from ? { from: filing.file.from } : {}), ...(filing.file.to ? { to: filing.file.to } : {}) })
  }
  return out
}

const clockOn = (now: Date, hm: string) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(hm.slice(0, 2)), Number(hm.slice(3, 5)))

/** The thing "merch" means: an operation, an Activity pen, an item, else the words. */
function thingNamed(scan: Scan, words: string): string {
  const clean = words.replace(/\b(?:stuff|things?|all\s+day|again|today|for\s+hours)\b/gi, "").trim()
  for (const pool of [(scan.ctx.operations ?? []).map((o) => o.title), scan.ctx.pens?.activity ?? [], scan.ctx.items.map((i) => i.title)]) {
    const hit = matchTodos(clean, pool)[0]
    if (hit) return hit
  }
  return clean
}

export function readCatchup(scan: Scan): void {
  const now = scan.ctx.now
  const plans = plannedToday(scan)
  const todos = [...new Set([...plans.filter((p) => p.kind === "todo").map((p) => p.title), ...(scan.ctx.todos ?? [])])]
  const named = new Set<string>()
  let slipped: { title: string; said: string; block?: Planned } | null = null
  const before: string[] = []

  scan.clauses.forEach((c, i) => {
    // Pulled in.
    const pulled = PULLED.exec(c)
    if (pulled) {
      const thing = thingNamed(scan, (pulled[1] ?? pulled[2] ?? pulled[3])!)
      const lastAct = [...plans].reverse().find((p) => p.kind === "activity")
      const plannedEnd = lastAct?.mins ? new Date(lastAct.at.getTime() + lastAct.mins * 60_000) : null
      const from = plannedEnd && plannedEnd < now ? plannedEnd : lastAct && lastAct.at < now ? lastAct.at : new Date(now.getTime() - 60 * 60_000)
      const act = thing.toLowerCase()
      file(scan, { lane: "tracking", title: `Activity: ${thing}, about ${clockSay(from)}–${clockSay(now)}${lastAct && plannedEnd ? `, after ${lastAct.title}` : ""} (start inferred)`, line: `track: ${act} ${clock12(from)}-${clock12(now)} est`, why: `"${pulled[0].trim()}": time on ${thing} up to now${plannedEnd ? `; ${lastAct!.title} was said at ${clockSay(lastAct!.at)} for about ${lastAct!.mins} min, so ${thing} likely came after` : ""}.`, source: c }, i)
      file(scan, { lane: "tracking", title: `Mood: hyperfocused on ${thing}`, line: `note: mood: hyperfocused on ${act}, lost track of time at ${clock12(now)}`, why: `"${/\b(?:couldn'?t|could\s+not|can'?t)\s+stop\b|\bsucked\s+into\b|\bkept\b/i.exec(c)?.[0] ?? "couldn't stop"}".`, source: c })
      if (lastAct && plannedEnd) scan.choices.push({ label: `No ${lastAct.title}, ${thing} since ${clockSay(lastAct.at)}`, text: `track: ${act} ${clock12(lastAct.at)}-${clock12(now)} est` })
      scan.facts.pulled = { what: thing, from }
      named.add(thing.toLowerCase())
    }
    // Slipped.
    const slip = SLIPPED.exec(c)
    if (slip && !slipped) {
      const what = slip[1]!.replace(/\s+yet$/i, "").trim()
      const hit = matchTodos(what, todos)[0] ?? matchTodos(what.replace(/ing\b/, ""), todos)[0]
      const block = [...plans].reverse().find((p) => p.kind === "plan" && matchTodos(what, [p.title]).length)
      slipped = { title: hit ?? capFirst(what), said: what, ...(block ? { block } : {}) }
      named.add(slipped.title.toLowerCase())
      if (hit) for (const t of matchTodos(what, todos)) named.add(t.toLowerCase())
      scan.explained.add(i)
      scan.taken.add(i)
    }
    // Still on.
    const still = STILL.exec(c)
    if (still) {
      for (const raw of still[1]!.replace(/[.!?]+$/, "").split(/\s*(?:,|\band\b|\bthen\b)\s*/i).filter(Boolean)) {
        const step = raw.replace(/^(?:to\s+|go\s+)/i, "").trim()
        const have = matchTodos(step.replace(/^(?:start|begin|do|finish|go)\s+/i, ""), todos)
        if (have.length) {
          for (const h of have) named.add(h.toLowerCase())
          continue
        }
        if (slipped && matchTodos(step.replace(/^(?:start|begin|do|go)\s+/i, ""), [slipped.title]).length) continue
        // "change" alone, with a garment worn earlier or a messy thing ahead: changing clothes.
        const title = /^change$/i.test(step) ? "Change clothes" : capFirst(step)
        before.push(title)
        file(scan, { lane: "lists", title: `To-do: ${title}, today${slipped ? `, before ${slipped.title}` : ""}`, file: { as: "todo", title, due: dayKey(now), ...(slipped ? { links: [slipped.title] } : {}) }, why: `"still need to ${step}"${/^change$/i.test(step) ? ': "change" said alone is changing clothes' : ""}${slipped ? `, said before ${slipped.title.toLowerCase()}` : ""}.`, source: c }, i)
      }
      scan.explained.add(i)
      scan.taken.add(i)
    }
  })

  if (slipped) {
    const s = slipped as { title: string; said: string; block?: Planned }
    const was = s.block?.from ? clockOn(now, s.block.from) : null
    const len = s.block?.from && s.block.to ? (clockOn(now, s.block.to).getTime() - clockOn(now, s.block.from).getTime()) / 60_000 : 60
    const from = quarterUp(new Date(now.getTime() + before.length * 15 * 60_000))
    const to = new Date(from.getTime() + len * 60_000)
    if (!was || was < now) {
      file(scan, { lane: "plan", title: `${s.block?.title ?? s.title}: moved to about ${clockSay(from)}–${clockSay(to)}${was ? ` (was ${clockSay(was)})` : ""}`, file: { as: "plan", title: s.block?.title ?? s.title, due: dayKey(now), from: hhmm(from), to: hhmm(to), under: s.block?.title ?? s.title, note: `Moved at ${clockSay(now)}: not started yet.${before.length ? ` After: ${before.join(", ").toLowerCase()}.` : ""}` }, why: `"not started yet"${was ? `, and its ${clockSay(was)} start has passed` : ""}${before.length ? `; ${before.join(", ").toLowerCase()} first` : ""}.`, source: s.title })
    }
    scan.facts.slipped = { what: capFirst(s.said), from }
  }

  if (scan.clauses.some((c) => WHAT_ELSE.test(c))) {
    const left = todos.filter((t) => plans.some((p) => p.kind === "todo" && p.title === t) && !named.has(t.toLowerCase()) && !matchTodos(t, [...named]).length)
    // An activity planned today with no later line saying it happened: asked, once.
    const pulledFrom = scan.facts.pulled?.from
    const unsure = [...plans].reverse().find((p) => p.kind === "activity" && !named.has(p.title.toLowerCase()) && p.mins && pulledFrom && p.at < pulledFrom)
    const answer = left.length ? `Still on for today: ${left.join("; ")}.` : "Nothing else said for today on this device."
    scan.facts.answer = [...(scan.facts.answer ?? []), answer]
    if (unsure) {
      scan.facts.ask = `Did the ${unsure.title} happen?`
      scan.choices.push({ label: `Yes, ${unsure.title}`, text: `track: ${unsure.title} ${clock12(unsure.at)}-${clock12(new Date(unsure.at.getTime() + unsure.mins! * 60_000))} est` }, { label: "Skipped it", text: `note: skipped ${unsure.title} at ${clock12(now)}` })
    }
    scan.trace.push(`What else: ${left.length} to-do${left.length === 1 ? "" : "s"} said today and not named here.`)
    scan.clauses.forEach((c, i) => WHAT_ELSE.test(c) && scan.taken.add(i))
  }
}
