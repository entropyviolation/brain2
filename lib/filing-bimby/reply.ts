/**
 * lib/filing-bimby/reply.ts — The short reply said before the card (pure)
 *
 * It answers first, then says the one or two things that matter, then asks at most one question. It never
 * lists the filings: the card does. Built from the facts the lane readers found (`Facts`).
 */

import { daySay } from "./calendar"
import { ordinal } from "./meds"
import { clockSay } from "./words"
import type { Scan } from "./scan"

export type TalkDial = "log" | "balanced" | "chat"

export function replyFor(scan: Scan, dial: TalkDial = "balanced"): string[] {
  const f = scan.facts
  const out: string[] = []
  if (f.answer) out.push(...f.answer)
  // "Morning." only for a wake this morning or early afternoon: never a 12:30 AM one, nor yesterday's
  // ("woke up at 2pm" said after midnight).
  const wokeAt = f.wake?.to.getHours()
  const wakeToday = f.wake ? f.wake.to.toDateString() === scan.ctx.now.toDateString() : false
  if ((f.wake && wakeToday && wokeAt! >= 4 && wokeAt! < 15) || (!f.wake && f.ask && /\bget\s+up\b/i.test(f.ask))) out.push("Morning.")
  if (f.yesterday) out.push(`Kept on yesterday: ${f.yesterday[0]!.toLowerCase()}${f.yesterday.slice(1)}.`)
  if (f.asked) out.push(`${f.asked.what} is on today's to-dos, as ${f.asked.who}'s ask.`)
  if (f.span) out.push(`${cap(f.span.activity)} from now, about ${f.span.mins} min${f.span.open ? " or longer" : ""}${f.span.with ? `, with ${f.span.with}` : ""}.`)
  if (f.pulled) out.push(`${f.pulled.what} up to now, from about ${clockSay(f.pulled.from)}.`)
  if (f.slipped) out.push(`${f.slipped.what} moves to about ${clockSay(f.slipped.from)}.`)
  if (f.dose) out.push(`${f.dose.name} logged${f.dose.nth ? `, your ${ordinal(f.dose.nth)} today` : ""}.`)
  if (f.here?.length && !f.company) out.push(`${f.here.join(" and ")} with you from ${clockSay(scan.ctx.now)}.`)
  if (f.company) out.push(`${f.company.who} until ${clockSay(f.company.to)}${f.away ? ", then on your own" : ""}.`)
  if (f.working) out.push(`${f.working.what} from ${clockSay(f.working.from)}, still going.${f.working.operation ? "" : ` It's not an operation yet; accepting makes it one so the time counts.`}`)
  if (f.planned) out.push(`Next: ${f.planned.what}, about ${clockSay(f.planned.from)}.`)
  if (f.status) out.push(`${f.status.operation}: ${f.status.text[0]!.toLowerCase()}${f.status.text.slice(1).replace(/\.$/, "")}.`)
  if (f.steps) {
    const st = f.steps
    const head = st.project ? `${st.project}: ` : ""
    const now = st.now ? `${st.now.toLowerCase()} now. ` : ""
    const maybe = st.maybe.length ? ` ${st.maybe.join(", ")} ${st.maybe.length === 1 ? "is a maybe" : "are maybes"}, so no day.` : ""
    out.push(`${head}${now}Then ${st.count} steps in order, first ${st.first.charAt(0).toLowerCase()}${st.first.slice(1)}.${maybe}`.replace(/^./, (c) => c.toUpperCase()))
  }
  if (f.must && f.fixFirst) out.push(`${f.must} is the day's must. ${f.fixFirst} is first, as a quick fix. Want a ${f.must} block after it?`)
  else if (f.must) out.push(`${f.must} is the day's must.`)
  if (f.start) {
    const must = [...scan.ctx.thread].reverse().flatMap((e) => e.filings).find((x) => x.file?.as === "todo" && x.file.priority && !/^Fix\b/.test(x.file.title))
    const then = must?.file ? must.file.title.replace(/^(?:Finish|Do)\s+/i, "").replace(/\s+stuff$/i, "") : null
    out.push(f.start.first && then ? `${cap(f.start.activity.replace(/ practice$/, ""))} first, then ${then}. Got it.` : `${cap(f.start.activity)} from now. Got it.`)
  }
  if (f.need) out.push(`Added a ${f.need} to today's errands.${scan.choices.some((c) => c.label.startsWith("Vape")) ? ` Which ${f.need}?` : ""}`)
  if (f.todoCount && f.todoCount > 1) out.push(`Split it into ${f.todoCount} to-dos.${f.late ? ` ${f.late}` : ""}`)
  else if (f.late) out.push(f.late)
  if (f.trip) out.push(`Started a ${f.trip.title.replace(/\s+\d{4}$/, "").toLowerCase()} idea: ${f.trip.want}.${f.trip.linked ? ` It's linked to '${f.trip.linked}'.` : ""} Got dates or a budget?`)
  if (f.plannedTrip) out.push(f.plannedTrip.say)
  if (f.did) out.push("Nice. Want to add a photo of it?")
  if (f.under && !f.event) out.push(`Added under ${f.under}. Today, or this weekend?`)
  if (f.event) out.push(`${daySay(f.event.day)}: ${f.event.title}. Shopping goes on ${daySay(f.event.day).split(" ")[0]} before it. Want a list?`)
  if (f.bug) {
    const offMac = /\bmac is off\b/i.test(f.bug) || /\bcomputer\s+is\s+off\b/i.test(scan.text)
    out.push(`Logged as a bug.${offMac ? " If spellcheck and the click sound go through the Mac, that's why: the computer is off. I'll check when it's back." : ""}`)
  }
  if (f.dial) out.push("Made a 'log ↔ chat' dial idea. I'd default to filing quietly and talk when you ask something or when something's urgent.")
  else if (f.ideas?.length && !f.answer?.length && !f.bug) out.push(`Kept ${f.ideas.length === 1 ? "a Brain2 idea" : `${f.ideas.length} Brain2 ideas`}: ${f.ideas.join("; ")}.`)
  for (const b of f.backs ?? []) if (/\?$/.test(b)) out.push(b)
  if (f.ask) out.push(f.ask)
  const todos = scan.filings.filter((x) => x.file?.as === "todo").map((x) => x.file!.title)
  if (!out.length && todos.length) out.push(todos.length === 1 ? `Added a to-do: ${todos[0]}.` : `Added ${todos.length} to-dos: ${todos.join("; ")}.`)
  if (!out.length) {
    const n = scan.filings.length
    out.push(n ? `Filed ${n} thing${n === 1 ? "" : "s"} on the card.` : "")
  }
  if (dial === "log") return [out.find((l) => /\?$/.test(l)) ?? `Filed ${scan.filings.length}.`]
  return out.filter(Boolean)
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)
