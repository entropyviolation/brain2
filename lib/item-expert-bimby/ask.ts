/**
 * lib/item-expert-bimby/ask.ts — The Item Expert's prompt, its reply shape, and the code answer
 *
 * Pure. The model answers in one JSON shape: a short thought, the answer, and
 * the ids of the facts it used. Anything it says that is not in the facts is
 * general knowledge and must say so. With no model, `scriptAnswer` finds the
 * facts that share the most words with the question and reads them back.
 * A short question about how many times you hung out is answered in code
 * from the saved sightings and from a sighting a note names that was not saved.
 */

import type { ItemFact } from "./facts"
import { factSheet, factWords as words } from "./facts"
import { personFileProposals } from "./person-file"
import { isUpdate, PROPOSALS_SCHEMA, type ExpertProposal } from "./propose"
import { asksAboutTexts } from "./text-tools"

export interface ExpertLine {
  /** Stable id, so the Mac and the iPhone merge one thread (`thread-merge.mjs`). Older lines get one on load. */
  id?: string
  who: "you" | "expert"
  text: string
  /** Fact ids the answer used (expert lines only). */
  cites?: string[]
  /** The model's short reasoning, for the Trace. */
  thought?: string
  /** "model" or "code": who answered. */
  by?: "model" | "code"
  model?: string
  ms?: number
  at: string
  /** Changes the expert offers to write on the item (expert lines only). */
  proposals?: ExpertProposal[]
  /** The expert asked which place was meant; a bare name in the next line is the answer to this verb. */
  asked?: "mark" | "tag" | "add" | "remove" | "move"
  /** ISO time a proposal on this line was applied or dismissed. The later copy wins a merge. */
  editedAt?: string
  /** Facts that are not on the item (text-tool results), so a cite chip can still show them. */
  sources?: ItemFact[]
}

export interface ExpertReply {
  answer: string
  cites: string[]
  thought: string
  /** The model's raw proposals, checked later by `checkProposals`. */
  proposals?: unknown
  /** The day the news happened, from the E facts; checked later by `checkWhen`. */
  when?: unknown
  /** A follow-up text tool. Only `text_search` is run, and only when answer is empty. */
  tool?: string
  query?: string
}

export const EXPERT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    thought: { type: "string", maxLength: 400 },
    answer: { type: "string", maxLength: 1600 },
    cites: { type: "array", items: { type: "string" }, maxItems: 8 },
    proposals: PROPOSALS_SCHEMA,
    when: { type: "string", maxLength: 10 },
    tool: { type: "string", maxLength: 40 },
    query: { type: "string", maxLength: 80 },
  },
  required: ["thought", "answer", "cites"],
}

/** The last few turns, oldest first, for the prompt. */
export function threadText(lines: readonly ExpertLine[], keep = 6): string {
  return lines
    .slice(-keep)
    .map((l) => `${l.who === "you" ? "Person" : "Expert"}: ${l.text.length > 500 ? `${l.text.slice(0, 499)}…` : l.text}`)
    .join("\n")
}

/** Said only when the message is about where the item goes, so other turns keep their room for facts. */
const PLACES_RULE =
  "This message is about where the item belongs or what to set on it. G facts are the person's lists it could go on; L facts are lists it is on. Offer changes in `proposals`: `list_add` with ref = a G id, `list_remove` with ref = an L id, `attribute` with ref = an A id. Use text = the list's name or the new value. Offer several when several fit. Never name a list that is not a G or L fact. If none fits, `proposals` is [] and the answer asks which list, field or tag they mean."

export function expertPrompt(
  title: string,
  facts: readonly ItemFact[],
  thread: readonly ExpertLine[],
  said: string,
  opts: { tools?: boolean; note?: string; places?: boolean } = {},
): { system: string; user: string } {
  const system = [
    `You are the Item Expert, a small helper that knows one item in the person's second brain: "${title}".`,
    "Answer the person's question about this item. Use the numbered facts first; they are the person's own data.",
    "Fact ids start with a letter for their section: I the item itself (dates, standing note, why, done means), P plan (priority, To Do marks, pushes, reminders, repeats, ratings), S steps (the subtask checklist; the label is the path of parent steps, [done] or [open] starts the text), D needs (what it depends on, waits on, is part of, and what waits on it), W time (estimates, sittings worked, how long it took), L lists it is on, T tags, A attributes, B body text, N dated notes (newest first), V times you saw this person (one a line, day then what happened), R resources (files and web links), K connections to other items in the graph, H edit history (newest first), O other fields, M texts (phone texts with this person).",
    "M facts are present only when this item is a person with a saved phone number or email and the question is about texts. They were counted from those numbers. If they are absent, say the texts are not connected and do not guess a count.",
    opts.tools
      ? "text_counts, text_words and text_lines have already run. Answer how many times they texted and what the two of you usually text about from the M facts. Use the person's name. Never say he, she, him, her, his or hers. Do not invent a count. Do not quote a text unless the person asked for the exact words. If you need lines containing a particular word that the sample does not show, set tool to \"text_search\" and query to that word, and set answer to \"\". Otherwise set tool to \"\" and write the answer."
      : "Set tool to \"\" and write the answer. Do not ask for a tool.",
    "Questions about what it is connected, linked or related to are answered by the K facts. Questions about steps, subtasks or what is left are answered by the S facts.",
    "A question about how many times you hung out, saw each other, or met is a count of the V facts, plus a sighting a note names that is not already one of those days. Say the number first, then one short line per time. A second note that tells the same story is not another time. Do not paste the note.",
    "If a last line says facts were left out for space, never say something is missing from the notes; say it may be in the part left out.",
    "Put the id of every fact you used in `cites` (for example A2, N1). Cite only ids that appear in the facts.",
    "If you add something from general knowledge (what a book is about, who an author is), say so plainly: \"Not in your notes:\".",
    "If the facts do not answer and you do not know, say that. Never invent the person's notes, dates, or values.",
    "Questions about what is taking long, what is stopping the person, or why it is not done are answered from the X (Holdup) facts with the open S steps and D needs. Name the measured signals (days open, last sitting, open steps, pushes, blockers written down) and the one open step that would move it most. Do not guess at feelings.",
    "When the person tells you news instead of asking (what they did, decided, or still need to do), do not repeat it back. Say in one or two sentences what it changes: what is now done and what is left, in order. Their words are filed as a note by the app, so never propose a note.",
    "With news, fill `proposals`: `step_done` with ref = the S id of an [open] step the news says is finished; `add_step` with text = a short new step (a verb first, under 8 words) for each thing still to do that no step covers, ref = the S id of a parent step or \"\"; `attribute` with ref = an A id and text = the new value, only when the news plainly sets it. Never propose a step that already exists. For a question, `proposals` is [].",
    "E facts (When) are days found in the person's own calendar, trips, places, spends, texts and day logs inside the time the news names. When there are E facts, set `when` to the YYYY-MM-DD of the E day the news most likely happened on, and name that day and the E line that shows it in one short sentence. If no E day fits, set `when` to \"\" and say the day was not found. Never pick a day that is not an E fact.",
    "A statement of how this item relates to someone or something (\"is dating\", \"lives in\", \"part of\", \"blocks\", and any other relation this vault names) is filed by the app as a link. The other item is made when it is new. Never propose that link yourself, and never say a person or an item was created or linked.",
    ...(opts.places
      ? [PLACES_RULE]
      : []),
    "You never change the item yourself. Only a card the person applies writes anything. Never say that something was changed, added, set, tagged, scheduled or made; say what the card offers, or that the change is not one you can offer.",
    "Plain sentences. No emoji. Keep it short unless asked for more.",
    "`thought` is one or two sentences on how you found the answer.",
  ].join("\n")
  const prior = threadText(thread)
  // The model reads 4,096 tokens in all (`NUM_CTX` in `lib/bim-flow/ollama.ts`); the thread and the question come out of the facts' share.
  // News needs room for proposals in the reply, so its sheet is a little shorter.
  const budget = Math.max(2500, (isUpdate(said) ? 7600 : 8600) - prior.length - said.length - (opts.places ? PLACES_RULE.length : 0))
  const user = [
    `Facts about "${title}":`,
    factSheet(facts, budget, said),
    prior ? `\nConversation so far:\n${prior}` : "",
    opts.note ? `\n${opts.note}` : "",
    `\n${isUpdate(said) ? "Person (news)" : "Person"}: ${said}`,
  ].join("\n")
  return { system, user }
}

/** The model's JSON, checked. Unknown ids are dropped, not fatal. With tools on, a search call may leave the answer empty. */
export function checkReply(raw: unknown, facts: readonly ItemFact[], opts: { tools?: boolean } = {}): { ok: true; value: ExpertReply } | { ok: false; why: string } {
  if (!raw || typeof raw !== "object") return { ok: false, why: "not an object" }
  const r = raw as Record<string, unknown>
  const answer = typeof r.answer === "string" ? r.answer.trim() : ""
  const tool = typeof r.tool === "string" ? r.tool.trim() : ""
  const query = typeof r.query === "string" ? r.query.trim() : ""
  const searching = opts.tools && tool === "text_search" && query.length > 0
  if (!answer && !searching) return { ok: false, why: "empty answer" }
  const known = new Set(facts.map((f) => f.id))
  const cites = Array.isArray(r.cites) ? [...new Set(r.cites.filter((c): c is string => typeof c === "string").map((c) => c.trim().toUpperCase()))].filter((c) => known.has(c)) : []
  return { ok: true, value: { answer, cites, thought: typeof r.thought === "string" ? r.thought.trim() : "", proposals: r.proposals, when: r.when, ...(searching ? { tool, query } : {}) } }
}

const STALL_ASK = /(stop|stuck|slow|taking|so long|block|hold|procrastinat|putting.*off|behind|delay|overdue)/i
const OPEN_ASK = /(unfinished|open step|steps? (are |is )?(left|open|remaining)|incomplete|not done)/i
const HANG_ASK = /\b(hung out|hang(?:ing)? out|hangouts?|seen each other|saw each other|met up|been together|(?:have|did) (?:i|we) (?:see|seen|saw|met|meet))\b/i
const COUNT_ASK = /\b(how many|how often)\b/i
const LAST_ASK = /\b(last time|when did we last|most recently)\b/i

export interface SightOpts {
  /** This item is a person, so "none" is a real answer. */
  person?: boolean
  /** Clock for a month named in a note ("in May"). */
  now?: Date
}

/** "count" or "last" for a short question about times together. Longer questions stay with the model. */
export function sightQuestion(said: string): "count" | "last" | null {
  const t = said.trim()
  if (t.length > 180 || (t.match(/\?/g) ?? []).length > 1) return null
  if (!HANG_ASK.test(t)) return null
  if (LAST_ASK.test(t)) return "last"
  if (COUNT_ASK.test(t)) return "count"
  return null
}

interface Together {
  day: string
  text: string
  cite?: string
}

function near(a: string, b: string): boolean {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  if (x === y) return true
  const n = 18
  return (x.length >= n && y.includes(x.slice(0, n))) || (y.length >= n && x.includes(y.slice(0, n)))
}

/** Saved sightings, then any a note names that is not already one of those days. The same note twice counts once. */
function timesTogether(facts: readonly ItemFact[], now: Date): Together[] {
  const saved: Together[] = facts
    .filter((f) => f.section === "Seen")
    .map((f) => ({ day: /^\d{4}-\d{2}-\d{2}$/.test(f.label) ? f.label : "", text: f.text, cite: f.id }))
  const seenNote = new Set<string>()
  const extra: Together[] = []
  for (const f of facts) {
    if (f.section !== "Notes" || f.text === "(empty)") continue
    const body = f.text.trim()
    if (seenNote.has(body)) continue
    seenNote.add(body)
    for (const p of personFileProposals(body, now)) {
      if (p.kind !== "seen") continue
      const row = { day: p.on ?? "", text: p.text, cite: f.id }
      const have = saved.some((s) => (s.day && row.day && s.day === row.day) || near(s.text, row.text)) || extra.some((s) => (s.day && row.day && s.day === row.day) || near(s.text, row.text))
      if (!have) extra.push(row)
    }
  }
  return [...saved, ...extra].sort((a, b) => (a.day || "9999-99-99").localeCompare(b.day || "9999-99-99") || a.text.localeCompare(b.text))
}

/** "2026-07-04" → "Jul 4, 2026". */
const niceDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
const sentence = (text: string) => `${text.trim().replace(/[.!\s]+$/, "")}.`

/** One time together as a sentence: "On Jul 4, 2026: there on 4th of July." */
function togetherLine(row: Together): string {
  return row.day ? `On ${niceDay(row.day)}: ${sentence(row.text)}` : `On a day not saved: ${sentence(row.text)}`
}

/**
 * The number of times you saw this person, from the Saved sightings and from
 * notes. Null when this is not that question, or when the item is not a person
 * and nothing was found.
 */
export function sightReply(title: string, facts: readonly ItemFact[], said: string, opts: SightOpts = {}): ExpertReply | null {
  const kind = sightQuestion(said)
  if (!kind) return null
  const times = timesTogether(facts, opts.now ?? new Date())
  if (!times.length && !opts.person) return null
  const cites = [...new Set(times.map((t) => t.cite).filter((id): id is string => !!id))]
  const thought = "Counted each saved sighting once, and a sighting a note names that was not saved. A note that only retells those days counts once."
  if (!times.length) return { answer: `No times with ${title} are written down.`, cites, thought }
  // Plain sentences, not "2026-07-04: …" field rows (2026-12-21).
  if (kind === "last") {
    const dated = [...times].filter((t) => t.day).sort((a, b) => b.day.localeCompare(a.day))
    const latest = dated[0]
    const undated = times.filter((t) => !t.day)
    if (!latest) return { answer: `No day is saved for any time with ${title}. ${times.map(togetherLine).join(" ")}`, cites, thought }
    const more = undated.length ? ` Also saved with no day: ${undated.map((t) => sentence(t.text)).join(" ")}` : ""
    return { answer: `The last time you saw ${title} was ${niceDay(latest.day)}: ${sentence(latest.text)}${more}`, cites, thought }
  }
  const n = times.length
  return { answer: `You saw ${title} ${n === 1 ? "once" : `${n} times`}.\n${times.map(togetherLine).join("\n")}`, cites, thought }
}

const LAST_TEXT_ASK = /\b(?:last|latest|most recent)\s+(?:text|message|msg)\b|\bwhen did (?:\w+\s+){0,3}(?:last\s+)?(?:text|message)\b/i
const WHO_ASK = /^\s*(?:(?:so|ok(?:ay)?|wait|hey)[,\s]+)*who(?:'s|s| is| was| are)\b/i

/** "who is Ada?", "who's this?": about the item itself, not "who is the author?". */
function asksWhoItIs(title: string, said: string): boolean {
  if (!WHO_ASK.test(said)) return false
  const rest = said.replace(WHO_ASK, "").replace(/[?.!]/g, "").trim().toLowerCase()
  if (!rest || /^(?:this|that|they|them|he|she|it)\b/.test(rest)) return true
  const name = new Set(words(title))
  return words(rest).some((w) => name.has(w))
}

/** The newest text line in the Texts facts, said as a sentence. Null when no line or "Last text" is there. */
function lastText(title: string, texts: readonly ItemFact[]): ExpertReply | null {
  const rows = texts
    .map((f) => ({ f, m: /^(\d{4}-\d{2}-\d{2}(?:[ T][\d:]+)?)\s+from\s+(.+)$/.exec(f.label) }))
    .filter((r): r is { f: ItemFact; m: RegExpExecArray } => !!r.m)
    .sort((a, b) => b.m[1]!.localeCompare(a.m[1]!))
  const top = rows[0]
  if (top) {
    const from = top.m[2] === "you" ? `You sent the last text to ${title}` : `The last text was from ${title}`
    return { answer: `${from}, on ${niceDay(top.m[1]!.slice(0, 10))}: "${top.f.text.trim()}"`, cites: [top.f.id], thought: "Read from the text lines the text tools pulled." }
  }
  const count = texts.find((f) => f.label === "Count")
  const said = count && /Last text from [^:]+: ([^.]+)\./.exec(count.text)
  if (count && said) return { answer: `The last text from ${title} was ${said[1]!.trim()}.`, cites: [count.id], thought: "Read from the text count." }
  return null
}

/**
 * "Who is Ada?" in a few sentences: what the item is, the lists it is on, what its attributes say, and the last
 * time you saw them. _2026-12-21:_ this was a "Title: … / Type: … / List: …" field dump.
 */
function whoSentences(title: string, facts: readonly ItemFact[]): ExpertReply | null {
  const used: ItemFact[] = []
  const take = (f: ItemFact | undefined) => (f ? (used.push(f), f.text.replace(/\s*\[[^\]]*\]$/, "").trim()) : "")
  const type = take(facts.find((f) => f.section === "Item" && f.label === "Type"))
  const lists = facts.filter((f) => f.section === "Lists" && f.label === "List").slice(0, 3).map((f) => take(f).replace(/\s*\(added [^)]*\)/, ""))
  const attrs = facts.filter((f) => f.section === "Attributes" && f.text !== "(empty)").slice(0, 4)
  const seen = facts.filter((f) => f.section === "Seen" && /^\d{4}-\d{2}-\d{2}$/.test(f.label)).sort((a, b) => b.label.localeCompare(a.label))[0]
  const out: string[] = []
  const article = (w: string) => (/^[aeiou]/i.test(w) ? "an" : "a")
  if (type) out.push(`${title} is ${article(type)} ${type.toLowerCase()} in your vault${lists.length ? `, on ${lists.join(", ")}` : ""}.`)
  else if (lists.length) out.push(`${title} is on ${lists.join(", ")}.`)
  if (attrs.length) out.push(`${attrs.map((f) => `${used.push(f) && f.label} is ${f.text.trim().replace(/[.\s]+$/, "")}`).join("; ")}.`.replace(/^./, (c) => c.toUpperCase()))
  if (seen) (used.push(seen), out.push(`You last saw ${title} on ${niceDay(seen.label)}.`))
  if (!out.length) return null
  return { answer: out.join(" "), cites: used.map((f) => f.id), thought: "Said from the item's type, lists, attributes and sightings." }
}

/** Code answer: the facts that share the most words with the question, or a short summary. */
export function scriptAnswer(title: string, facts: readonly ItemFact[], said: string, opts: SightOpts = {}): ExpertReply {
  const sight = sightReply(title, facts, said, opts)
  if (sight) return sight
  const texts = facts.filter((f) => f.section === "Texts")
  const last = LAST_TEXT_ASK.test(said) ? lastText(title, texts) : null
  if (last) return last
  if (texts.length && asksAboutTexts(said)) {
    // "how many times" wants the count, said as sentences; the word list only when asked what you text about.
    const count = COUNT_ASK.test(said) && !/\babout\b/i.test(said)
    const told = texts.filter((f) => f.label === "Count" || (!count && f.label === "Often") || f.label === "Texts" || f.label === "Search")
    const use = told.length ? told : texts.slice(0, 2)
    return { answer: use.map((f) => f.text).join(" "), cites: use.map((f) => f.id), thought: "The local model is off, so this is what the text tools counted." }
  }
  if (asksWhoItIs(title, said)) {
    const who = whoSentences(title, facts)
    if (who) return who
  }
  const stall = facts.filter((f) => f.section === "Holdup")
  if (stall.length && STALL_ASK.test(said)) {
    return {
      answer: stall.map((f) => `${f.label}: ${f.text}`).join("\n"),
      cites: stall.map((f) => f.id),
      thought: "The local model is off, so these are the measured holdup signals.",
    }
  }
  const steps = facts.find((f) => f.label === "All steps")
  if (steps && OPEN_ASK.test(said)) return { answer: steps.text, cites: [steps.id], thought: "The local model is off, so this is the step summary." }
  const q = new Set(words(said))
  const scored = facts
    .map((f) => ({ f, n: words(`${f.section} ${f.label} ${f.text}`).filter((w) => q.has(w)).length }))
    .filter((s) => s.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 5)
  if (scored.length) {
    const hits = scored.map((s) => s.f)
    return {
      answer: hits.map((f) => `${f.label}: ${f.text}`).join("\n"),
      cites: hits.map((f) => f.id),
      thought: "The local model is off, so these are the facts that share words with your question.",
    }
  }
  const set = facts.filter((f) => f.section === "Attributes" && f.text !== "(empty)").slice(0, 6)
  const head = [...facts.filter((f) => f.section === "Item" || f.section === "Lists").slice(0, 4), ...facts.filter((f) => f.label === "All steps")]
  const pick = [...head, ...set]
  return {
    answer: [`Here is what I have on ${title}:`, ...pick.map((f) => `${f.label}: ${f.text}`)].join("\n"),
    cites: pick.map((f) => f.id),
    thought: "The local model is off and no fact matched your words, so this is the item at a glance.",
  }
}

/** Questions to start with, from what the item has. */
export function starterQuestions(facts: readonly ItemFact[]): string[] {
  const has = (s: string) => facts.some((f) => f.section === s && f.text !== "(empty)")
  const out = ["Sum up everything about this item."]
  if (has("Steps")) out.push("What steps are still open?")
  if (has("Holdup")) out.push("What is holding this up?")
  if (has("Attributes")) out.push("What do the attributes say?")
  if (has("Notes")) out.push("What have I noted about it?")
  if (has("Seen")) out.splice(1, 0, "How many times have we hung out?")
  if (has("Links")) out.push("What is it connected to?")
  if (has("History")) out.push("What changed lately?")
  if (facts.some((f) => /phone/i.test(f.label) && f.text !== "(empty)" && (f.text.match(/\d/g) ?? []).length >= 7)) {
    out.splice(1, 0, "How many times have they texted me in the last year, and what do we usually text about?")
  }
  out.push("What should I do with it next?")
  const counted = out.filter((q) => q.startsWith("How many times")).length
  return out.slice(0, 4 + counted)
}
