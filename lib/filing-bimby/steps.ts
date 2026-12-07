/**
 * lib/filing-bimby/steps.ts — A plan said as a sequence: what is going on now, then each next step, in order (pure)
 *
 * "<Project>: waiting for the test run to finish so I can reload and check the new screen. Then I'm going to debug
 * that. Then I'm going to do more runs, potentially with the server off. And then ask how to make it faster, review
 * them, and run it a bunch of times. So maybe <a last idea>."
 *
 * - **The project.** A short header before a colon names it. One you have gets the line as a note; a new name is
 *   proposed as a new item, so the steps have a home. No header: the steps stand alone.
 * - **Now.** A first clause that says what is going on ("waiting for …", "working on …") is the Activity now, on the
 *   project's pen, and only when a project was named.
 * - **Steps.** Every clause after it that starts a step ("then", "and then", "after that", "next", "so I can"), cut
 *   at commas where a new verb starts. "potentially with …", "because …", "making it …" stay as that step's note.
 *   "that" or "it" at the end is the step before's thing; "them" is its plural ("review them" → "Review the runs").
 *   Each is a to-do for today under the project, in the order said. A "maybe" step gets no day.
 *
 * Why (2026-12-06): a line in this shape started "more runs" as an activity now, put it on a practice streak, and
 * kept everything else as one Inbox log. Future steps are not a start, and a run is not a practice.
 */

import { file, namesUp, type Scan } from "./scan"
import { capFirst, clock12, clockSay, dayKey } from "./words"

/** A clause that begins a next step. */
const NEXT = /^(?:(?:and|so|but|ok(?:ay)?)\s+)*(?:then|after\s+(?:that|this)|afterwards?|next|later|finally|once\s+(?:that|it)(?:'s|\s+is)\s+done)\b/i
/** A clause cut off after "so" that is the next thing to do ("so I can reload …"). */
const SO_I_CAN = /^(?:so\s+)?(?:i\s+can|i\s+could|i\s+get\s+to)\s+/i

/** Everything before a step's verb: sequence words, who does it, and the modal. */
const LEAD =
  /^(?:(?:and|so|but|ok(?:ay)?)\s+)*(?:(?:then|after\s+(?:that|this)|afterwards?|next|later|finally|once\s+(?:that|it)(?:'s|\s+is)\s+done)\s*,?\s*)?(?:(?:and|so)\s+)?(?:(?:maybe|probably|potentially|possibly)\s+)?(?:i'?m\s+(?:going\s+to|gonna|gunna)|i\s+am\s+going\s+to|i'?ll|i\s+will|i\s+can|i\s+could|i\s+get\s+to|i\s+need\s+to|i\s+have\s+to|i\s+want\s+to|i\s+wanna|i\s+gotta|i\s+might|gonna|going\s+to|need\s+to|have\s+to|gotta|wanna|might)?\s*(?:(?:maybe|probably|potentially|possibly|also|just)\s+)*/i
const MAYBE = /\b(?:maybe|potentially|possibly|might|probably)\b/i

/** What is going on now: "waiting for …", "working on …", "in the middle of …". */
const NOW = /^(?:(?:i'?m|i\s+am|currently|rn|right\s+now|still)\s+)*(waiting\s+(?:for|on)|working\s+on|in\s+the\s+middle\s+of|finishing|running|testing|debugging|editing|building|making|writing|rendering|generating|exporting)\b\s*(.*)$/i

/** A piece that adds to the step before instead of being one. */
const ASIDE = /^(?:potentially|possibly|probably|maybe|perhaps|because|cause|cuz|since|with|without|or|if|unless|so\s+that|like|which|while|but|until|for|in\s+case|(?!(?:bring|sing|ring|string|swing|sling|fling|cling|wring|sting)\b)\w{2,}ing)\b/i
/** Words a step cannot start with: it is a statement, not a thing to do. */
const NOT_VERB = /^(?:i|i'm|im|it|it's|its|the|a|an|my|our|this|that|there|these|those|is|was|are|were|we|he|she|they|you|be|been|being|not|no|very|so|too)\b/i
/** Header words that are a command or a kind of line, not a project. */
const NOT_PROJECT = /^(?:to\s*-?\s*dos?|todo|tdl|plans?|goals?|status|update|notes?|ideas?|today|tonight|tomorrow|reminders?|questions?|also|ps|btw|fyi|thoughts?|log|inbox|brain2|bug|edit|fix|re|update)$/i

const DET = /\b(?:the|a|an|my|our|this|that|these|those|more|some|all|every|each)\b/i

export interface StepRead {
  title: string
  note?: string
  maybe: boolean
  clause: number
}

/** "foxtide merch inspo: Waiting for …" → "foxtide merch inspo". Null for a command, a clock or a long phrase. */
export function headerOf(text: string): string | null {
  const m = /^\s*([\p{L}\p{N}][\p{L}\p{N}' &+.-]{1,48}?)\s*:\s+(?=\S)/u.exec(text)
  if (!m) return null
  const h = m[1]!.trim()
  const words = h.split(/\s+/)
  if (words.length > 5 || NOT_PROJECT.test(h) || /^\d/.test(h)) return null
  return h
}

/** A step's thing, for "that" and "them" after it: "reload and check the new screen" → "the new screen". */
function thingOf(title: string): string | null {
  const m = DET.exec(title)
  if (!m || m.index === 0) return null
  const thing = title.slice(m.index).replace(/^(?:more|some|all|every|each)\s+/i, "the ")
  return thing.split(/\s+/).length <= 6 ? thing : null
}

const plural = (thing: string | null) => (thing && /s\b/i.test(thing.split(/\s+/).pop() ?? "") ? thing : null)

/** One clause's steps: cut at commas where a new verb starts; asides kept as the step's note. */
function stepsIn(body: string, clause: number, maybe: boolean, prev: StepRead[]): StepRead[] {
  const out: StepRead[] = []
  for (const raw of body.split(/\s*,\s*/)) {
    const piece = raw.replace(/^(?:and|then|and\s+then)\s+/i, "").replace(/[.!]+$/, "").trim()
    if (!piece) continue
    const last = out.at(-1)
    if (last && ASIDE.test(piece)) {
      last.note = last.note ? `${last.note}, ${piece}` : capFirst(piece)
      continue
    }
    if (NOT_VERB.test(piece) || piece.split(/\s+/).length < 2) {
      if (last) last.note = last.note ? `${last.note}, ${piece}` : capFirst(piece)
      continue
    }
    const before = [...prev, ...out]
    let title = piece
    // "debug that" → the thing of the step before; "review them" → its plural.
    const back = before.at(-1) ? thingOf(before.at(-1)!.title) : null
    if (back && /\s(?:that|it|this)$/i.test(title)) title = title.replace(/(?:that|it|this)$/i, back)
    const many = [...before].reverse().map((s) => plural(thingOf(s.title))).find(Boolean)
    if (many && /\b(?:them|those)\b/i.test(title)) title = title.replace(/\b(?:them|those)\b/i, many)
    out.push({ title: capFirst(title), maybe, clause })
  }
  return out
}

/** The whole read: a project, what is on now, and the steps in order. Null when the line is not a sequence. */
export function readSequence(scan: Scan): { project: string | null; now: string | null; steps: StepRead[] } | null {
  const clauses = scan.clauses
  if (clauses.length < 3) return null
  const header = headerOf(scan.text)
  const first = header ? clauses[0]!.replace(/^[^:]*:\s*/, "") : clauses[0]!
  const marked = clauses.slice(1).filter((c) => NEXT.test(c)).length
  // A sequence says "then" (or "after that", "next") at least twice, or once under a project header.
  if (marked < (header ? 1 : 2)) return null
  const nowM = NOW.exec(first)
  const steps: StepRead[] = []
  const startAt = nowM || header ? 1 : 0
  if (!nowM && header) steps.push(...stepsIn(first.replace(LEAD, ""), 0, MAYBE.test(first.slice(0, 20)), steps))
  for (let i = startAt; i < clauses.length; i++) {
    const c = clauses[i]!
    if (!NEXT.test(c) && !SO_I_CAN.test(c) && !(steps.length && /^(?:and\s+|so\s+)?(?:maybe|then)\b/i.test(c))) continue
    const lead = LEAD.exec(c)?.[0] ?? ""
    const body = c.slice(lead.length)
    if (!body || NOT_VERB.test(body)) continue
    steps.push(...stepsIn(body, i, MAYBE.test(lead), steps))
  }
  if (steps.length < 2) return null
  return { project: header, now: nowM ? `${nowM[1]} ${nowM[2]}`.trim() : null, steps }
}

/** Files the read: the project, the Activity now, and one to-do per step. Sets `facts.steps`. */
export function readSteps(scan: Scan): void {
  const r = readSequence(scan)
  if (!r) return
  const at = scan.ctx.now
  // The whole name only: "foxtide merch inspo" is not an item called "Merch".
  const same = (t: string) => t.trim().toLowerCase() === r.project!.toLowerCase()
  const known = r.project ? (scan.ctx.items.find((i) => same(i.title))?.title ?? scan.ctx.operations?.find((o) => same(o.title))?.title ?? null) : null
  const project = r.project ? (known ?? capFirst(r.project)) : null
  if (project) {
    const note = `Plan said at ${clockSay(at)}: ${r.now ? `${capFirst(r.now)}. ` : ""}Then ${r.steps.map((s) => `${s.title.charAt(0).toLowerCase()}${s.title.slice(1)}${s.maybe ? " (maybe)" : ""}`).join("; ")}.`
    if (known) file(scan, { lane: "items", title: `${known}: the plan as a note, ${r.steps.length} steps under it`, file: { as: "note", title: known, note }, why: `"${r.project}:" names ${known}, which you have.`, source: r.project! })
    else file(scan, { lane: "items", title: `${project}: new project, the ${r.steps.length} steps go under it`, file: { as: "item", title: project, note }, why: `"${r.project}:" heads the line, and you have no item by that name.`, source: r.project! })
  }
  if (r.now && project) {
    file(scan, { lane: "tracking", title: `Activity: ${project} from ${clockSay(at)}, ${r.now.toLowerCase()}`, line: `switch: to ${project.toLowerCase()} ${clock12(at)}`, why: `"${r.now}" is what is going on now, on ${project}.`, source: scan.clauses[0]! }, 0)
  }
  if (r.now || r.project) scan.taken.add(0)
  r.steps.forEach((s, k) => {
    const title = namesUp(scan, s.title)
    file(
      scan,
      {
        lane: "lists",
        title: `Step ${k + 1} of ${r.steps.length}: ${title}${s.maybe ? " (maybe, no day)" : ", today"}${project ? `, under ${project}` : ""}`,
        file: { as: "todo", title, ...(s.maybe ? {} : { due: dayKey(at) }), ...(project ? { under: project } : {}), ...(s.note ? { note: s.note } : {}) },
        why: k === 0 ? "The first thing said to come next." : `Said after step ${k}, so it comes after it.`,
        source: scan.clauses[s.clause]!,
      },
      s.clause,
    )
  })
  scan.facts.steps = { project, now: r.now, count: r.steps.length, first: r.steps[0]!.title, maybe: r.steps.filter((s) => s.maybe).map((s) => s.title) }
  scan.trace.push(`A sequence: ${r.steps.length} steps${project ? ` under ${project}` : ""}${r.now ? `, now ${r.now}` : ""}.`)
}
