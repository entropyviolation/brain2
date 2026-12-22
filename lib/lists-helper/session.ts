/**
 * lib/lists-helper/session.ts — The Lists BIMBY's conversation (pure state machine over a Port)
 *
 * One line in, replies out. It holds the list you are working in, the one plan waiting for your yes, the paste
 * just read (so "which of these" can follow), and a duplicate review in progress. Nothing is written until a plan is approved ("yes", or "yes 137"
 * when it touches more than 25 items) or a duplicate is merged on purpose. A merge you click is its own approval.
 * Undo keeps the last five. A line code misses can come back with a `SoftRead` (`soft-parse.ts`): the same tools and
 * the same approval, under "I read this as …". Plan: `components/Lab/ListsHelper/README.md`.
 */

import { LISTS_HELPER_HREF, listsHelperBlueprint } from "@/lib/agents/adapters/lists-helper"
import { infoText, isInfoRequest } from "@/lib/agents/info"
import { applyPlan, undoPlan } from "./apply"
import { bookListWords, isWhichAsk } from "./books"
import { parseIntent, swapName } from "./parse"
import { closest, titleOf } from "./resolve"
import { allItemsFolder, isAllItemsId, listLabel, membersOf, pickableLists } from "./membership"
import { runTool, TOOLS } from "./tools"
import { closestByWords, type SoftRead } from "./soft-parse"
import { helpWording } from "./tool-forms"
import { toolSpec } from "./tools"
import { describeCall, traceOf, type TraceLine } from "./trace"
import type { FilledForm } from "./form-call"
import { CONFIRM_COUNT_ABOVE, type Candidate, type DupGroup, type Plan, type Port, type ToolCall, type ToolName, type ToolResult, type Undo } from "./types"

export interface Choice {
  label: string
  text: string
  tone?: "go" | "stop" | "plain"
  /** Put `text` in the box to finish by hand, instead of sending it. */
  fill?: boolean
  /** A second small key on this choice that opens its detail (items, folder) without picking it. */
  peek?: string
}

/** The one key every question carries, so no question is a dead end. */
export const CANCEL: Choice = { label: "Cancel", text: "cancel", tone: "stop" }

export interface DupCard {
  group: DupGroup
  index: number
  total: number
  items: { id: string; title: string; type: string; lists: string[]; created: string; filled: number }[]
}

export type Reply =
  | { kind: "say"; text: string; choices?: Choice[] }
  | { kind: "answer"; text: string; rows?: string[]; candidates?: Candidate[]; choices?: Choice[] }
  | { kind: "plan"; plan: Plan; confirm: string; choices: Choice[] }
  | { kind: "dup"; card: DupCard; choices: Choice[] }
  | { kind: "result"; text: string; undoable: boolean }
  | { kind: "help" }
  | { kind: "trace"; lines: TraceLine[] }

/** A line a soft parse read: its words and the form, so an accepted reading can be kept. */
export interface SoftLine {
  line: string
  tool: ToolName
  form: FilledForm
}

/** What the person said of a soft reading: `ok` keeps the wording, otherwise it is forgotten (`taught.ts`). */
export type Verdict = SoftLine & { ok: boolean }

export interface Session {
  listId?: string
  /** The soft reading on screen, until it is accepted, cancelled, or another request comes. */
  soft?: SoftLine
  pending?: { call: ToolCall; plan: Plan }
  /** The last pasted set of things, so "which of these" can follow without the text, even while a plan waits. */
  slate?: { books: Extract<ToolCall, { tool: "add-books" }>["books"]; listId?: string; listWords?: string }
  review?: { groups: DupGroup[]; i: number; merged: number; dismissed: number; skipped: number }
  undo: Undo[]
  /**
   * Set when a name could not be pinned down. "Other…" (`search <kind>s`) reads the next line as words to search
   * that kind by; `line` is the request to finish with the pick (null: just look up the id).
   */
  lost?: { noun: string; line: string | null; words?: string; searching?: boolean }
  /** The last question that offered things to pick from, so a peek at one can step back to all of them. */
  ask?: Extract<Reply, { kind: "say" | "answer" }>
}

export const newSession = (): Session => ({ undo: [] })

const YES = /^(yes|y|yep|yeah|confirm|approve|apply|do it|go ahead|go|ok|okay|sure)\b/i
const NO = /^(no|n|nope|cancel|never mind|nevermind|stop|abort|don'?t)\b/i

function card(port: Port, review: NonNullable<Session["review"]>): DupCard {
  const w = port.world()
  const group = review.groups[review.i]!
  return {
    group,
    index: review.i + 1,
    total: review.groups.length,
    items: group.ids.map((id) => {
      const t = w.tasks.find((x) => x.id === id)!
      return {
        id,
        title: titleOf(t),
        type: w.types.find((x) => String(x.id) === String(t.type ?? "item"))?.name ?? String(t.type ?? "item"),
        // A folder's All Items pool is named for its folder ("Books · All Items"); smart lists and unknown ids stay out.
        lists: (t.lists ?? []).filter((l) => isAllItemsId(l) || !/^__/.test(l)).map((l) => listLabel(w, l)).filter((n) => !/^__/.test(n)),
        created: new Date(t.createdAt).toISOString().slice(0, 10),
        filled: Object.keys(t.attributes ?? {}).length,
      }
    }),
  }
}

const REVIEW_CHOICES: Choice[] = [
  { label: "Merge", text: "merge", tone: "go" },
  { label: "Not duplicates", text: "dismiss", tone: "plain" },
  { label: "Skip", text: "skip", tone: "plain" },
  { label: "Stop", text: "stop", tone: "stop" },
]

function nextCard(port: Port, s: Session): Reply[] {
  const r = s.review!
  // A group is stale if an item vanished or the group is now under two items.
  const w = port.world()
  while (r.i < r.groups.length && r.groups[r.i]!.ids.some((id) => !w.tasks.some((t) => t.id === id))) r.i++
  if (r.i >= r.groups.length) {
    const sum = `That's all of them. Merged ${r.merged}, marked ${r.dismissed} as not duplicates, skipped ${r.skipped}.`
    s.review = undefined
    return [{ kind: "say", text: sum }]
  }
  return [{ kind: "dup", card: card(port, r), choices: REVIEW_CHOICES }]
}

function planReply(plan: Plan): Reply {
  const confirm = plan.total > CONFIRM_COUNT_ABOVE ? `yes ${plan.total}` : "yes"
  return {
    kind: "plan",
    plan,
    confirm,
    choices: [
      { label: plan.total > CONFIRM_COUNT_ABOVE ? `Yes, ${plan.total}` : "Yes, do it", text: confirm, tone: "go" },
      { label: "Cancel", text: "cancel", tone: "stop" },
    ],
  }
}

/** Keys for "Did you mean …?": each puts one wording in the box to finish. Nothing is sent. */
const guessChoices = (tools: ToolName[]): Choice[] => tools.map((n) => ({ label: toolSpec(n).label, text: helpWording(n), fill: true }))

/**
 * One line in; the new session and the replies. The input session is not mutated. `read` is `none` when code found
 * no shape: the caller may then run `softParse` and call `step` again from the same `prev` with its answer.
 */
export function step(prev: Session, text: string, port: Port, soft?: SoftRead): { session: Session; replies: Reply[]; read?: string; verdict?: Verdict } {
  const s: Session = { ...prev, undo: [...prev.undo], review: prev.review ? { ...prev.review } : undefined }
  const t = text.trim()
  const lower = t.toLowerCase()
  const replies: Reply[] = []
  // What a new request was read as: the tool's name, or the intent kind ("none", "error", "help", …). Unset for
  // a yes, a pick or a cancel. The chat logs it as one BIMBY turn row (`lib/agents/bimby-misses.ts`).
  let read: string | undefined
  let verdict: Verdict | undefined
  const done = () => ({ session: s, replies, ...(read ? { read } : {}), ...(verdict ? { verdict } : {}) })
  const judge = (ok: boolean) => {
    if (s.soft) verdict = { ...s.soft, ok }
    s.soft = undefined
  }

  // 1. A plan is waiting for yes or no.
  if (s.pending) {
    const { call, plan } = s.pending
    const needN = plan.total > CONFIRM_COUNT_ABOVE
    if (NO.test(lower)) {
      s.pending = undefined
      judge(false)
      replies.push({ kind: "say", text: "Cancelled. Nothing was changed." })
      return done()
    }
    if (YES.test(lower)) {
      const typed = /\b(\d+)\b/.exec(lower)?.[1]
      if (needN && Number(typed) !== plan.total) {
        replies.push({ kind: "say", text: `That touches ${plan.total} items. Type "yes ${plan.total}" to confirm, or cancel.`, choices: planReply(plan).kind === "plan" ? (planReply(plan) as Extract<Reply, { kind: "plan" }>).choices : undefined })
        return done()
      }
      s.pending = undefined
      const out = applyPlan(port, call, plan)
      if (!out.ok) replies.push({ kind: "say", text: out.reason })
      else {
        s.undo = [...s.undo, out.undo].slice(-5)
        judge(true)
        replies.push({ kind: "result", text: out.done, undoable: true })
      }
      return done()
    }
    // "Which of these would I enjoy?" answers from the paste and leaves the plan waiting.
    if (isWhichAsk(t)) {
      const intent = parseIntent(port.world(), t, { listId: s.listId, now: port.now(), slate: s.slate })
      if (intent.kind === "tool" && intent.call.tool === "which-of") {
        const res = runTool(port.world(), intent.call, { now: port.now(), isDismissed: port.isDismissed })
        const text = res.kind === "answer" || res.kind === "error" ? res.text : "I couldn't rank those."
        replies.push({ kind: "answer", text: `${text}\n\nThe plan is still waiting.` })
        return done()
      }
    }
    // Anything else drops the plan and is read as a new request.
    s.pending = undefined
    replies.push({ kind: "say", text: "I dropped that plan without changing anything." })
  }

  // 2. A duplicate review is open.
  if (s.review) {
    const r = s.review
    const group = r.groups[r.i]
    if (group && /^(merge|yes|y|merge them|do it)\b/.test(lower)) {
      judge(true)
      const res = runTool(port.world(), { tool: "merge-items", ids: group.ids }, { now: port.now() })
      if (res.kind !== "plan") {
        replies.push({ kind: "say", text: res.kind === "error" ? res.text : "Those can't be merged any more." })
        r.skipped++
      } else {
        const out = applyPlan(port, { tool: "merge-items", ids: group.ids }, res.plan)
        if (out.ok) {
          s.undo = [...s.undo, out.undo].slice(-5)
          r.merged++
          replies.push({ kind: "result", text: out.done, undoable: true })
        } else {
          r.skipped++
          replies.push({ kind: "say", text: out.reason })
        }
      }
      r.i++
      replies.push(...nextCard(port, s))
      return done()
    }
    if (group && /^(dismiss|not (a )?dup\w*|no|n|not duplicates|keep both|separate)\b/.test(lower)) {
      judge(true)
      port.dismiss(group.key)
      r.dismissed++
      r.i++
      replies.push({ kind: "say", text: "Okay. I won't suggest those two together again." })
      replies.push(...nextCard(port, s))
      return done()
    }
    if (group && /^(skip|next|later|pass)\b/.test(lower)) {
      r.skipped++
      r.i++
      replies.push(...nextCard(port, s))
      return done()
    }
    if (/^(stop|done|quit|exit|enough|cancel)\b/.test(lower)) {
      replies.push({ kind: "say", text: `Stopped. Merged ${r.merged}, marked ${r.dismissed} as not duplicates, ${r.groups.length - r.i} not yet looked at.` })
      s.review = undefined
      return done()
    }
    if (!/^undo\b/.test(lower)) {
      replies.push({ kind: "say", text: "Merge, not duplicates, skip, or stop?", choices: REVIEW_CHOICES })
      return done()
    }
  }

  // An answer read by the soft parse: right keeps the wording, cancel forgets it.
  if (s.soft && /^(?:that'?s right|right|yes|correct)[.!]?$/.test(lower)) {
    judge(true)
    replies.push({ kind: "say", text: "Good. I'll read those words that way from now on." })
    return done()
  }

  // An interrupted change the person chose to keep.
  if (/^keep( it| them)?( as is)?$/.test(lower)) {
    replies.push({ kind: "say", text: 'Okay, left as it is. "undo" still puts the old values back if you change your mind.' })
    return done()
  }

  // A peek: look at one of the offered lists before picking it.
  const peek = /^peek list (\S+)$/i.exec(t)
  if (peek) return peekReplies(port, s, peek[1]!, t, replies)
  if (/^back to (the )?choices$/i.test(t) && s.ask) {
    replies.push(s.ask)
    return done()
  }

  // A search opened by "Other…": the next line is words to search by, not a request.
  const search = /^search(?:\s+(?:for\s+)?(?:the\s+)?(list|folder|item type|type)s?)?(?:\s*[:\-]\s*|\s+)?(.*)$/i.exec(t)
  if (s.lost?.searching && !search && !/^(cancel|never mind|nevermind|stop|no)\b/i.test(lower)) {
    return searchReplies(port, s, t, replies)
  }
  if (s.lost?.searching && /^(cancel|never mind|nevermind|stop|no)\b/i.test(lower)) {
    s.lost = undefined
    replies.push({ kind: "say", text: "Okay, never mind." })
    return done()
  }
  // Cancel with nothing waiting: drop whatever question is open.
  if (/^(cancel|never mind|nevermind)\b/i.test(lower) && !search) {
    s.lost = undefined
    s.ask = undefined
    judge(false)
    replies.push({ kind: "say", text: "Okay, cancelled. Nothing was changed." })
    return done()
  }
  if (search && (search[1] || s.lost)) {
    const noun = search[1] ? (/type/i.test(search[1]) ? "item type" : search[1].toLowerCase()) : s.lost!.noun
    s.lost = { noun, line: s.lost?.noun === noun ? s.lost.line : null, words: s.lost?.noun === noun ? s.lost.words : undefined, searching: true }
    if (search[2]?.trim()) return searchReplies(port, s, search[2].trim(), replies)
    replies.push({ kind: "say", text: `Type a few words of the ${noun}'s name and I'll search every ${noun}. "cancel" to stop.` })
    return done()
  }

  // 3. A new request. "info" is answered from the Blueprint and changes nothing.
  if (isInfoRequest(t)) {
    replies.push({ kind: "say", text: infoText(listsHelperBlueprint(), { href: LISTS_HELPER_HREF }) })
    return done()
  }
  s.soft = undefined
  const got = soft?.read
  const intent = got?.intent ?? parseIntent(port.world(), t, { listId: s.listId, now: port.now() })
  read = intent.kind === "tool" ? intent.call.tool : intent.kind
  const world = port.world()
  const trace = (result?: ToolResult, outcome?: string) => replies.push({ kind: "trace", lines: traceOf(world, t, intent, result, outcome, soft?.trace) })
  const edit: Choice = { label: "Edit", text: t, fill: true }
  switch (intent.kind) {
    case "help":
      trace(undefined, "Showing the tools.")
      replies.push({ kind: "help" })
      return done()
    case "none":
      trace(undefined, "Asked what was meant.")
      {
        const near = guessChoices(soft?.guesses ?? closestByWords(t))
        replies.push({
          kind: "say",
          text: near.length ? "I didn't catch that. Did you mean one of these? A key puts a wording in the box for you to change." : "I didn't catch a list or item job in that.",
          choices: [...near, { label: "Help", text: "help" }, CANCEL],
        })
      }
      return done()
    case "error":
      trace(undefined, `Stopped: ${intent.text}${intent.suggest?.length ? ` (${intent.suggest.length} wordings offered)` : ""}`)
      s.lost = intent.other ? { noun: intent.other.noun, line: intent.other.line, words: intent.other.words } : undefined
      {
        const reply: Extract<Reply, { kind: "say" }> = {
          kind: "say",
          text: got ? `I read this as "${toolSpec(got.tool).label}", with a question. ${intent.text}` : intent.text,
          choices: [...(intent.suggest ?? []), ...(got ? [edit] : []), ...(intent.other ? [{ label: "Other…", text: `search ${intent.other.noun}s` }] : []), CANCEL],
        }
        s.ask = intent.suggest?.some((c) => c.peek) ? reply : undefined
        replies.push(reply)
      }
      return done()
    case "focus":
      trace(undefined, intent.listId ? `Working list is now "${intent.name}".` : "Working list cleared.")
      s.listId = intent.listId ?? undefined
      replies.push({ kind: "say", text: intent.listId ? `Working in "${intent.name}". "add ..." goes there now.` : "No list in focus." })
      return done()
    case "undo": {
      const last = s.undo.pop()
      replies.push(last ? { kind: "result", text: undoPlan(port, last), undoable: false } : { kind: "say", text: "Nothing to undo." })
      return done()
    }
    case "tool": {
      // A count or duplicates search about another scope ends the old focus, so the next count is not read in it.
      const call = intent.call
      if (call.tool === "add-books" || call.tool === "which-of") {
        s.slate = { books: call.books, listId: call.listId, ...(bookListWords(t) ? { listWords: bookListWords(t) } : s.slate?.listWords ? { listWords: s.slate.listWords } : {}) }
      }
      if (s.listId && (call.tool === "find-items" || call.tool === "find-duplicates") && call.listId !== s.listId) {
        const was = listLabel(world, s.listId)
        s.listId = undefined
        replies.push({ kind: "say", text: `Left "${was ?? "the list"}". No list in focus.` })
      }
      const res = runTool(port.world(), intent.call, { now: port.now(), isDismissed: port.isDismissed })
      trace(res, res.kind === "error" ? `Tool refused: ${res.text}` : res.kind === "answer" ? "Answered. Nothing to approve." : res.kind === "plan" ? `Plan ready: ${res.plan.total} item(s) touched. Waiting for your yes.` : `${res.groups.length} group(s) found.`)
      if (got) {
        if (res.kind !== "error") s.soft = { line: t, tool: got.tool, form: got.form }
        const slots = describeCall(world, call).join("; ")
        replies.push({ kind: "say", text: `I read this as "${toolSpec(got.tool).label}"${slots ? `: ${slots}` : ""}.${got.via === "taught" ? " You accepted these words before." : ""}` })
      }
      if (res.kind === "error") replies.push({ kind: "say", text: res.text, ...(got ? { choices: [edit, CANCEL] } : {}) })
      else if (res.kind === "answer") {
        const keep: Choice[] = got ? [...(got.via === "model" ? [{ label: "That's right", text: "that's right", tone: "go" as const }] : []), edit, { ...CANCEL, label: "Not that" }] : []
        const unread = got && intent.notes?.length ? ` I left out: ${intent.notes.join("; ")}.` : ""
        const choices = keep.length ? keep : res.candidates?.length ? [CANCEL] : undefined
        const reply: Extract<Reply, { kind: "answer" }> = { kind: "answer", text: `${res.text}${unread}`, rows: res.rows, candidates: res.candidates, ...(choices ? { choices } : {}) }
        s.ask = res.candidates?.some((c) => c.peek) ? reply : undefined
        replies.push(reply)
      }
      else if (res.kind === "plan") {
        if (intent.notes?.length) res.plan.warnings = [...res.plan.warnings, `Not read, so not done: ${intent.notes.map((n) => `"${n.slice(0, 120)}"`).join("; ")}`]
        s.pending = { call: intent.call, plan: res.plan }
        const reply = planReply(res.plan) as Extract<Reply, { kind: "plan" }>
        replies.push(got ? { ...reply, choices: [reply.choices[0]!, edit, ...reply.choices.slice(1)] } : reply)
      } else {
        if (!res.groups.length) {
          replies.push({ kind: "say", text: `No duplicates among ${res.scope}.` })
        } else {
          s.review = { groups: res.groups, i: 0, merged: 0, dismissed: 0, skipped: 0 }
          replies.push({ kind: "say", text: `${res.groups.length} possible ${res.groups.length === 1 ? "duplicate" : "duplicates"} among ${res.scope}. One at a time:` })
          replies.push(...nextCard(port, s))
        }
      }
      return done()
    }
  }
}

/** A list laid open before it is picked: where it is filed, what is on it, and keys to take it, go back, or cancel. */
function peekReplies(port: Port, s: Session, listId: string, line: string, replies: Reply[]): { session: Session; replies: Reply[] } {
  const w = port.world()
  const list = w.lists.find((l) => l.id === listId)
  if (!list) {
    replies.push({ kind: "say", text: "That list is gone.", choices: [CANCEL] })
    return { session: s, replies }
  }
  const items = membersOf(w, list.id).filter((t) => !t.stepOf)
  const byType = new Map<string, number>()
  for (const t of items) {
    const name = w.types.find((x) => String(x.id) === String(t.type ?? "item"))?.name ?? String(t.type ?? "item")
    byType.set(name, (byType.get(name) ?? 0) + 1)
  }
  const folder = w.folders?.find((f) => f.listIds.includes(list.id))?.name ?? allItemsFolder(w, list.id)?.name
  const done = items.filter((t) => t.completed).length
  const rows = [
    `${folder ? `In folder "${folder}"` : "Not in a folder"} · made ${new Date(list.createdAt).toISOString().slice(0, 10)} · id ${list.id}`,
    `Item types: ${[...byType].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, c]) => `${n} ${c}`).join(", ") || "none"}${done ? ` · ${done} finished` : ""}`,
    ...items.slice(0, 8).map(titleOf),
    ...(items.length > 8 ? [`… and ${items.length - 8} more`] : []),
  ]
  // The line the person would have sent by clicking this one.
  const use = [...(s.ask?.kind === "say" ? s.ask.choices ?? [] : []), ...(s.ask?.kind === "answer" ? s.ask.candidates ?? [] : [])].find((c) => c.peek === line)
  const choices: Choice[] = [
    ...(use?.text ? [{ label: "Pick this one", text: use.text, tone: "go" as const }] : []),
    ...(s.ask ? [{ label: "Back to the choices", text: "back to the choices" }] : []),
    CANCEL,
  ]
  replies.push({ kind: "answer", text: `"${listLabel(w, list.id)}" has ${items.length} ${items.length === 1 ? "item" : "items"}:`, rows, choices })
  return { session: s, replies }
}

/** The names of one kind of thing, for the "Other…" search. */
function poolOf(port: Port, noun: string): { id: string; name: string; detail?: string }[] {
  const w = port.world()
  if (noun === "folder") return (w.folders ?? []).map((f) => ({ id: f.id, name: f.name, detail: `${f.listIds.length} lists` }))
  if (noun === "item type") return w.types.map((t) => ({ id: String(t.id), name: t.name }))
  return pickableLists(w).map((l) => ({ ...l, detail: w.folders?.find((f) => f.listIds.includes(l.id))?.name }))
}

/** Search a kind by the words just typed; each hit is a key that finishes the request that was stuck. */
function searchReplies(port: Port, s: Session, words: string, replies: Reply[]): { session: Session; replies: Reply[] } {
  const lost = s.lost!
  const pool = poolOf(port, lost.noun)
  const needle = words.toLowerCase().replace(/["“”]/g, "").trim()
  // A plain substring finds most; the fuzzy ranking catches word order and stray punctuation.
  const sub = pool.filter((r) => r.name.toLowerCase().includes(needle))
  const hits = [...sub, ...closest(pool, words, 10).filter((r) => !sub.includes(r))].slice(0, 10)
  const again: Choice = { label: "Search again", text: `search ${lost.noun}s` }
  if (!hits.length) {
    replies.push({ kind: "say", text: `Nothing called like "${words}". Try other words.`, choices: [again, { label: "Never mind", text: "cancel", tone: "stop" }] })
    return { session: s, replies }
  }
  s.lost = { ...lost, searching: false }
  if (lost.line === null) {
    replies.push({
      kind: "answer",
      text: `${hits.length} ${hits.length === 1 ? "match" : "matches"} for "${words}". Click the one you mean:`,
      candidates: [
        ...hits.map((r) => ({ id: r.id, label: r.name, detail: r.detail, text: `what is the ${lost.noun} id for ${r.id}`, ...(lost.noun === "list" ? { peek: `peek list ${r.id}` } : {}) })),
        { id: "other", label: "Other…", detail: "search again", text: `search ${lost.noun}s`, other: true },
      ],
      choices: [CANCEL],
    })
    return { session: s, replies }
  }
  const choices = hits.flatMap((r) => {
    const text = swapName(lost.line!, lost.words ?? "", pool.filter((x) => x.name === r.name).length > 1 ? r.id : r.name)
    return text ? [{ label: r.detail ? `${r.name} · ${r.detail}` : r.name, text, ...(lost.noun === "list" ? { peek: `peek list ${r.id}` } : {}) }] : []
  })
  const reply: Extract<Reply, { kind: "say" }> = { kind: "say", text: `${hits.length} ${hits.length === 1 ? "match" : "matches"} for "${words}". Which one?`, choices: [...choices, { label: "Other…", text: `search ${lost.noun}s` }, CANCEL] }
  s.ask = choices.some((c) => c.peek) ? reply : undefined
  replies.push(reply)
  return { session: s, replies }
}

export const HELP_TOOLS = TOOLS
