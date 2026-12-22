/**
 * lib/item-expert-bimby/propose.ts — What the Item Expert offers to write on the item
 *
 * Pure. When the person tells the expert news ("I sent the designs, now I only
 * need to redo the inserts…") the expert does not only say it back: it offers
 * changes as a card the person ticks and applies. The kinds:
 *
 * - `note`: a dated note. Always the person's own words, offered by code for
 *   any message that reads as news, not a question.
 * - `seen`: one time you saw this person, with its own day (`person-file.ts`).
 * - `fact`: a standing line on the person's Notes (a job, how long known).
 * - `add_step`: a new step, under a parent step when the model names one.
 * - `step_done`: tick an open step the news says is finished.
 * - `attribute`: set one attribute the item already has.
 * - `watch_folder`: a folder path in the message. File changes there become
 *   sittings on the item (`folder-watch.ts`). Found by code, never the model.
 * - `list_add`, `list_remove`, `tag_add`, `tag_remove`: where this item belongs (`places.ts`). Found by code; the
 *   model may offer a list only from the `G` and `L` facts it was shown.
 * - `link`: a relationship stated about this item (`relate.ts`). The other
 *   item is created when it does not exist yet. Found by code, never the model.
 *   `holderKey` stores the link on that other person instead ("Will lives in Greenwich").
 *
 * The model points at steps and attributes by fact id (`S4`, `A2`); this file
 * turns those into step and attribute ids and drops anything it cannot place.
 */

import type { ItemFact } from "./facts"

export type ProposalKind = "note" | "seen" | "fact" | "add_step" | "step_done" | "attribute" | "watch_folder" | "link" | "list_add" | "list_remove" | "tag_add" | "tag_remove"

export interface ExpertProposal {
  id: string
  kind: ProposalKind
  /** Note text, step words, attribute value, folder path, list name or tag. */
  text: string
  /** Step id (`step_done`; the parent for `add_step`), attribute id, list id, or relation id. */
  ref?: string
  /** What `ref` reads as: the step's words or the attribute's name. */
  label?: string
  /** A partial match: the card starts it unticked. */
  unsure?: boolean
  /** Things to know before applying ("Another copy of this is already on that list"). */
  why?: string[]
  /** Open until applied or dismissed. */
  state?: "open" | "applied" | "dismissed"
  /** A note or a sighting: the local day it is about. Editable on the card. */
  on?: string
  /** Why that day, one short line per source ("your words: …", "calendar: …"). */
  onWhy?: string[]
  /** How the day was found. */
  onBy?: "said" | "data" | "model"
  /** A sighting whose day is only a month: `on` is the 1st, and the card says so. */
  loose?: boolean
  /** A link: the other item, when it already exists. */
  otherId?: string
  /** A link: type to create when `otherId` is absent (`person`, `location`, …). */
  makeType?: string
  /** A link stored on the person another proposal makes or names, not on the open item. */
  holder?: string
  /** The proposal id of that person link. Apply reads their name from it, after edits. */
  holderKey?: string
  /** Set while applying, once that person is known. */
  holderId?: string
}

/** What the model may send in `proposals`. */
export const PROPOSALS_SCHEMA: Record<string, unknown> = {
  type: "array",
  maxItems: 8,
  items: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["add_step", "step_done", "attribute", "list_add", "list_remove"] },
      text: { type: "string", maxLength: 200 },
      ref: { type: "string", maxLength: 8 },
    },
    required: ["kind", "text", "ref"],
  },
}

const ASKS = /^(what|whats|what's|why|how|when|where|who|which|is|are|am|do|does|did|can|could|should|would|will|was|were|has|have|sum|summ|tell|list|show|explain|give|remind|find)\b/i

/** True when the message reads as news to file, not a question to answer. */
export function isUpdate(said: string): boolean {
  const t = said.trim()
  if (t.length < 40) return false
  if (/\?\s*$/.test(t)) return false
  if (ASKS.test(t)) return false
  return true
}

/** POSIX folder paths in a message: quoted ones may hold spaces, bare ones may not. */
export function folderPaths(said: string): string[] {
  const out: string[] = []
  // The body may hold an apostrophe ("other’s MacBook"): a quote only closes before a space, the end, or punctuation.
  const quoted = /['"‘“`]((?:~|\/)[^\n]+?)['"’”`](?=\s|$|[.,;:!?)])/g
  for (const m of said.matchAll(quoted)) out.push(m[1]!.trim())
  const rest = said.replace(quoted, " ")
  for (const m of rest.matchAll(/(?:^|\s)((?:~|\/Users|\/Volumes)\/[^\s'"]+)/g)) out.push(m[1]!.replace(/[.,;:!?)]+$/, ""))
  return [...new Set(out.map((p) => p.replace(/\/+$/, "")).filter((p) => p.length > 2))]
}

let seq = 0
export const proposalId = () => `xp-${Date.now().toString(36)}-${(seq++).toString(36)}`

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

/** Proposals code makes from the message alone: the note and any folder. */
export function codeProposals(said: string, watched: readonly string[] = []): ExpertProposal[] {
  const out: ExpertProposal[] = []
  if (isUpdate(said)) out.push({ id: proposalId(), kind: "note", text: said.trim(), state: "open" })
  const have = new Set(watched.map((p) => p.replace(/\/+$/, "")))
  for (const path of folderPaths(said)) if (!have.has(path)) out.push({ id: proposalId(), kind: "watch_folder", text: path, state: "open" })
  return out
}

/** The model's proposals, placed on real steps and attributes. Anything that does not fit is dropped. */
export function checkProposals(raw: unknown, facts: readonly ItemFact[]): ExpertProposal[] {
  if (!Array.isArray(raw)) return []
  const byId = new Map(facts.map((f) => [f.id, f]))
  const stepWords = new Set(facts.filter((f) => f.section === "Steps" && f.ref).map((f) => norm(f.text.replace(/^\[(done|open)\]\s*/, "").split(" — ")[0]!)))
  const out: ExpertProposal[] = []
  const seen = new Set<string>()
  for (const r of raw.slice(0, 8)) {
    if (!r || typeof r !== "object") continue
    const { kind, text, ref } = r as { kind?: unknown; text?: unknown; ref?: unknown }
    const words = typeof text === "string" ? text.trim() : ""
    const fact = typeof ref === "string" ? byId.get(ref.trim().toUpperCase()) : undefined
    if (kind === "add_step") {
      if (!words || stepWords.has(norm(words)) || seen.has(`add:${norm(words)}`)) continue
      seen.add(`add:${norm(words)}`)
      const parent = fact?.section === "Steps" && fact.ref ? fact : undefined
      out.push({ id: proposalId(), kind: "add_step", text: words, ...(parent ? { ref: parent.ref, label: stepLabel(parent) } : {}), state: "open" })
    } else if (kind === "step_done") {
      if (!fact || fact.section !== "Steps" || !fact.ref || !fact.text.startsWith("[open]") || seen.has(`done:${fact.ref}`)) continue
      seen.add(`done:${fact.ref}`)
      out.push({ id: proposalId(), kind: "step_done", text: stepLabel(fact), ref: fact.ref, label: stepLabel(fact), state: "open" })
    } else if (kind === "attribute") {
      if (!words || !fact || fact.section !== "Attributes" || !fact.ref || seen.has(`attr:${fact.ref}`)) continue
      if (norm(fact.text) === norm(words)) continue
      seen.add(`attr:${fact.ref}`)
      out.push({ id: proposalId(), kind: "attribute", text: words, ref: fact.ref, label: fact.label, state: "open" })
    } else if (kind === "list_add" || kind === "list_remove") {
      // Only a list the model was shown: one it could go on (G), or one it is on (L).
      if (!fact?.ref || fact.section !== (kind === "list_add" ? "Places" : "Lists") || seen.has(`${kind}:${fact.ref}`)) continue
      seen.add(`${kind}:${fact.ref}`)
      out.push({ id: proposalId(), kind, text: kind === "list_add" ? fact.label : fact.text.replace(/ \(added [^)]*\)| \[[^\]]*\]$/g, ""), ref: fact.ref, state: "open" })
    }
  }
  return out
}

function stepLabel(f: ItemFact): string {
  return f.text.replace(/^\[(done|open)\]\s*/, "").split(" — ")[0]!.trim()
}

/** A one-line read of a proposal, for the card and the Trace. */
export function proposalLine(p: ExpertProposal): string {
  switch (p.kind) {
    case "note":
      return p.on ? `Add a note with your words, about ${p.on}` : "Add a dated note with your words"
    case "seen":
      return p.on ? `Saw them on ${p.on}${p.loose ? " (month only, the 1st)" : ""}: ${p.text}` : `Saw them — set the day: ${p.text}`
    case "fact":
      return `Standing note: ${p.text}`
    case "add_step":
      return p.label ? `Add step under "${p.label}": ${p.text}` : `Add step: ${p.text}`
    case "step_done":
      return `Mark done: ${p.text}`
    case "attribute":
      return p.text ? `Set ${p.label ?? "attribute"} to ${p.text}` : `Clear ${p.label ?? "attribute"}`
    case "list_add":
      return `Add to list: ${p.text}`
    case "list_remove":
      return `Take off list: ${p.text}`
    case "tag_add":
      return `Add tag: ${p.text}`
    case "tag_remove":
      return `Remove tag: ${p.text}`
    case "watch_folder":
      return `Count changes in this folder as work: ${p.text}`
    case "link": {
      const made = p.makeType ? ` · new ${p.makeType === "location" ? "place" : p.makeType.replace(/-/g, " ")}` : ""
      const on = p.holder ? `on ${p.holder} · ` : ""
      return `Link · ${on}${p.label ?? "related"}${made}: ${p.text}`
    }
  }
}

// ---------------------------------------------------------------- the reply may only say what the card does

/** A message that tells the expert to change the item ("make it a to-do due Dec 6 and add the tag advance"). */
const COMMAND = /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:make|add|set|change|mark|tag|untag|move|rename|schedule|put|turn|convert|give|remove|delete|clear|due|label|attach|link|file)\b/i
/** A sentence that says a write already happened. The expert never writes; only an applied card does. */
const CLAIM =
  /\b(?:is|are)\s+now\b|\bnow\s+(?:has|have|a|an|due|tagged|set|marked|on)\b|\bI(?:'ve|\s+have)?\s+(?:added|set|changed|updated|marked|made|tagged|moved|created|removed|scheduled|renamed|converted|turned|put|filed|attached|linked|deleted|cleared)\b|\b(?:has|have)\s+been\s+(?:added|set|changed|updated|marked|made|tagged|moved|created|removed|scheduled|renamed|converted|filed|attached|linked|deleted|cleared)\b|\bhas\s+the\s+tag\b|\b(?:done|all\s+set)[.!]?\s*$/i
/** A sentence that says a person or an item was created or linked. The card does that, on Apply. */
const LINK_CLAIM = /\b(?:created|linked)\b|\bI(?:'ve|\s+have)?\s+(?:made|added)\b|\bhas been (?:created|made|linked)\b/i

/**
 * The answer, made honest. When the person asked for a change and the answer says the change was made, the
 * claim is cut and replaced with what is true: nothing changed yet, and what the card can write (or that it
 * cannot). Answers to questions and to news pass as they are.
 */
export function honestAnswer(said: string, answer: string, proposals: readonly ExpertProposal[]): { text: string; fixed: boolean } {
  const commanded = COMMAND.test(said.trim())
  const linking = proposals.some((p) => p.kind === "link")
  if (!commanded && !linking) return { text: answer, fixed: false }
  const drop = (s: string) => (commanded && CLAIM.test(s)) || (linking && LINK_CLAIM.test(s))
  const sentences = answer.split(/(?<=[.!?])\s+/)
  const kept = sentences.filter((s) => !drop(s))
  if (kept.length === sentences.length) return { text: answer, fixed: false }
  const writes = proposals.filter((p) => p.kind !== "note")
  const truth = writes.length
    ? `I have not changed the item yet. The card below can write: ${writes.map(proposalLine).join("; ")}. Nothing is saved until you press Apply.`
    : "I have not changed the item. I can file a note, a step, a step tick, an attribute it already has, a list, a tag, or a link to another item. That change is not on the card."
  return { text: [truth, ...kept].join(" ").trim(), fixed: true }
}
