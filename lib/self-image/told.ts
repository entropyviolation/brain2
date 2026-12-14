/**
 * lib/self-image/told.ts — Told reader: a line you said about yourself becomes a told claim (pure, no model)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §6, the `told` face: the highest trust. A BIM chat line of yours is split into
 * sentences, and each sentence that starts with "I" and names a like, a dislike, a want, a value, or a habit of
 * yours is read into a `ClaimProposal`. The sentence is kept as said (`order: said`), so it may use any words.
 * Its reason is the chat line's Stream address (`message:bim:<id>`).
 *
 * Left alone: questions, requests to BIM ("I want you to…", "I want to add…"), objects that only point
 * ("I love that", "I like this"), talk about the app or BIM itself (feedback), and intentions ("I should call…"), which are open loops (S3), not claims.
 * The Me is a first guess from the kind: values and habits are spiritual, things you like or want are material,
 * a want "to be" or "to feel" something is spiritual. Correction comes with the Correct BIMBY (S4).
 */
import { questionShaped } from "@/lib/self-ask/read"
import type { ClaimKind } from "./claim-type"
import type { ClaimProposal } from "./claim"

export interface ToldRead {
  kind: ClaimKind
  me: "material" | "spiritual"
  /** The sentence as said. */
  text: string
  /** What the sentence is about: "oat milk", "being outside". */
  object: string
}

const ADV = String.raw`(?:really |truly |absolutely |honestly |genuinely |actually |kinda |kind of |sort of |just |do |so |still |deeply |very much )*`

const READERS: { kind: ClaimKind; re: RegExp }[] = [
  { kind: "dislikes", re: new RegExp(String.raw`^i ${ADV}(?:hate|dislike|loathe|can'?t stand|cannot stand|don'?t ${ADV}(?:like|love|enjoy)|do not ${ADV}(?:like|love|enjoy)|am not into)\s+(.+)$`, "i") },
  { kind: "likes", re: new RegExp(String.raw`^i ${ADV}(?:love|like|adore|enjoy|am into|am obsessed with)\s+(.+)$`, "i") },
  { kind: "wants", re: new RegExp(String.raw`^i ${ADV}(?:want|wish i had|would love|am dying for|am saving up for)\s+(.+)$`, "i") },
  { kind: "values", re: new RegExp(String.raw`^i ${ADV}(?:value|care (?:a lot |so much |deeply )?about|believe in)\s+(.+)$`, "i") },
  { kind: "values", re: /^(.+?)\s+(?:really |truly )?matters? (?:a lot |so much |most )?to me$/i },
  { kind: "values", re: /^what matters (?:most )?to me is\s+(.+)$/i },
  { kind: "pattern", re: /^i (always|usually|never|tend to|often|rarely|seldom)\s+(.+)$/i },
]

/** Requests to BIM and words that only point at something already in the chat. */
const ASKS_BIM = /^(?:you\b|to (?:add|log|track|see|know|check|find|ask|remember|make|set|save|note|put|move|delete|remove|start|stop|change|edit|be reminded|get reminded|plan|schedule|list|show|hear|talk|chat|tell|write)\b)/i
const POINTER = /^(?:it|that|this|these|those|them|you|him|her|one|so|too|to|a lot|very much|much)\b[\s.!,]*(?:a lot|so much|very much|too)?[\s.!,]*$/i
const POINTS_FIRST = /^(?:it|that|this|these|those|you)\b/i
/** Talk about the app or BIM itself is feedback, not a claim about you. */
const APP_TALK = /\b(?:brain ?2|bim|bimby|bimbies|the app|this app|the chat|chat bubbles?|the font|the ui|the interface|the click(?:ing)?|the keys?|the screen)\b/i
/** "I want the foil though": a reply inside a back-and-forth, not a standing claim. */
const REPLY_TAIL = /\b(?:though|instead|then|anyway|after all|for now|for this one)$/i
const SPIRITUAL_OBJECT = /^(?:to (?:be|become|feel|grow|learn|understand|live|stay|keep being)|being|feeling|becoming)\b/i

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!;])\s+|\n+/)
    .map((s) => s.trim().replace(/^(?:and|but|also|honestly|tbh|ok|okay|so|well|oh|lol)[,\s]+/i, "").replace(/[.!;]+$/, "").trim())
    .filter(Boolean)
}

/** One sentence, or `null` when it is not about you in a way a claim can hold. */
export function readToldSentence(sentence: string): ToldRead | null {
  const s = sentence.trim().replace(/\s+/g, " ").replace(/[’]/g, "'")
  // "What matters most to me is …" opens like a question but states a value.
  const asks = questionShaped(s) && !/^what matters (?:most )?to me is\b[^?]*$/i.test(s)
  if (s.length < 6 || s.length > 200 || asks || APP_TALK.test(s)) return null
  // Read contractions in full; the claim keeps the sentence as said.
  const plain = s.replace(/^i'?m\b/i, "i am").replace(/^i'd\b/i, "i would").replace(/^im\b/i, "i am")
  for (const { kind, re } of READERS) {
    const m = re.exec(plain)
    if (!m) continue
    const object = (kind === "pattern" ? `${m[1]} ${m[2]}` : m[1]!).trim()
    const bare = kind === "pattern" ? m[2]!.trim() : object
    if (!bare || REPLY_TAIL.test(bare) || ASKS_BIM.test(bare) || POINTER.test(bare) || POINTS_FIRST.test(bare)) return null
    if (kind === "wants" && /^(?:to )?(?:go to (?:bed|sleep)|sleep|nap|eat|pee|leave|go home)\b/i.test(bare)) return null
    const me = kind === "values" || kind === "pattern" || SPIRITUAL_OBJECT.test(bare) ? "spiritual" : "material"
    return { kind, me, text: s, object }
  }
  return null
}

/** Every told sentence in one line. */
export function readToldLine(text: string): ToldRead[] {
  if (!text.trim() || text.includes("://") || /^\s*[\w ]{1,30}:/.test(text)) return []
  return sentences(text).map(readToldSentence).filter((r): r is ToldRead => !!r)
}

export interface ToldChatLine {
  id: string
  at: string
  who: "you" | "bim"
  text: string
  waiting?: boolean
}

function dayOf(iso: string): string | undefined {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return undefined
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** Proposals from chat lines you said. The model is not asked; the code places them (`place.ts`). */
export function toldProposals(lines: readonly ToldChatLine[]): ClaimProposal[] {
  const out: ClaimProposal[] = []
  for (const line of lines) {
    if (line.who !== "you" || line.waiting) continue
    const day = dayOf(line.at)
    for (const read of readToldLine(line.text)) {
      out.push({
        text: read.text,
        me: read.me,
        face: "told",
        kind: read.kind,
        order: "said",
        by: "told",
        supportedBy: [`message:bim:${line.id}`],
        seenFirst: day,
        seenLast: day,
      })
    }
  }
  return out
}
