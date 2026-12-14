/**
 * lib/running-self/sheet.ts — Compile a self-sheet per Me from the strongest live claims (pure)
 *
 * Code picks and orders the claims (`pickSheets`). A small model may phrase them (`phraseSheet`), but every
 * sentence it returns must name the claims it came from; a sentence that names none, names a claim code did not
 * pick, or says what you **are** (law 3) is dropped. With the model off, or nothing usable back, each claim is
 * its own sentence (`codeSentences`). Left out: closed claims (`until`), corrections, tier `private`, topics put
 * off limits, and the unsaid face (§6). See `lib/running-self/README.md`.
 */

import type { AttributeValue } from "@/lib/types"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { claimHolds, claimStrength, dayOf, identityTrait, meCircle, meRoot, readClaim, type ClaimItemLike, type SelfClaim } from "@/lib/modas/claim"
import { CLAIM_ATTR, type ClaimOrder, type Face } from "@/lib/modas/claim-type"
import { contentWords, touches } from "@/lib/correct/words"
import type { SelfSheet, SheetLeftOut, SheetSentence, WrittenBy } from "./types"

/** Claims per sheet. Enough to say a Me, few enough that a sheet stays a few KB. */
export const SHEET_MAX_CLAIMS = 12
/** Characters of sentences per sheet. */
export const SHEET_MAX_CHARS = 3000
const SENTENCE_MAX = 280

/** Code's order inside a Me: what you said first, then what the record counts, then the rest. */
const FACE_RANK: Record<Face, number> = { told: 0, lived: 1, shown: 2, charged: 4, unsaid: 9 }
const ORDER_RANK: Record<ClaimOrder, number> = { said: 0, counted: 1, inferred: 2 }

export interface PickedClaim extends SelfClaim {
  strength: number
}

export interface PickedSheet {
  me: string
  claims: PickedClaim[]
  hash: string
  leftOut: SheetLeftOut
}

type Source = { id: string; attributes?: Record<string, AttributeValue> }

const emptyLeftOut = (): SheetLeftOut => ({ closed: 0, private: 0, offLimits: 0, unsaid: 0, beyondCap: 0 })

/** The sheet key of a claim's Me: `material`, `spiritual`, or the social Me as written (`social`, `social:Ada Lovelace`). */
export function sheetMe(me: string): string {
  const root = meRoot(me)
  if (root !== "social") return root ?? "spiritual"
  const who = meCircle(me)
  return who ? `social:${who}` : "social"
}

/** Small stable hash (FNV-1a, hex). Not for secrets: it only tells a changed Me from an unchanged one. */
export function hashOf(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, "0")
}

/**
 * Every Me's picked claims, strongest first within code's order. `offTopics` are your off-limits topics as
 * written (`offLimitTopics` in `lib/correct/plan.ts`).
 */
export function pickSheets(items: readonly ClaimItemLike[], now: Date, opts: { sources?: Source[]; offTopics?: readonly string[]; max?: number } = {}): PickedSheet[] {
  const today = dayOf(now)
  const max = opts.max ?? SHEET_MAX_CLAIMS
  const topics = (opts.offTopics ?? []).map(contentWords).filter((w) => w.length)
  const byMe = new Map<string, { claims: PickedClaim[]; leftOut: SheetLeftOut }>()
  const slot = (me: string) => {
    let s = byMe.get(me)
    if (!s) byMe.set(me, (s = { claims: [], leftOut: emptyLeftOut() }))
    return s
  }
  for (const item of items) {
    const claim = readClaim(item)
    if (!claim || claim.status === "rejected" || claim.correction) continue
    const s = slot(sheetMe(claim.me))
    if (!claimHolds(claim, today)) s.leftOut.closed++
    else if (claim.tier === "private") s.leftOut.private++
    else if (topics.some((t) => touches(t, `${claim.title} ${claim.text}`))) s.leftOut.offLimits++
    // Faces are filters now (M1b) and no reader writes `face`; an old row stored as unsaid still stays off.
    else if (item.attributes?.[CLAIM_ATTR.face] === "unsaid") s.leftOut.unsaid++
    else s.claims.push({ ...claim, strength: claimStrength(claim, now, opts.sources ?? []) })
  }
  const out: PickedSheet[] = []
  for (const [me, s] of byMe) {
    // Strongest first, then held before proposed, then by face, so the cap drops the weakest.
    const ranked = [...s.claims].sort(
      (a, b) =>
        b.strength - a.strength ||
        Number(b.status === "held") - Number(a.status === "held") ||
        FACE_RANK[a.face] - FACE_RANK[b.face] ||
        a.text.localeCompare(b.text),
    )
    const kept = ranked.slice(0, max)
    s.leftOut.beyondCap = ranked.length - kept.length
    // Code's reading order: by face, then strength.
    kept.sort((a, b) => FACE_RANK[a.face] - FACE_RANK[b.face] || b.strength - a.strength || a.text.localeCompare(b.text))
    if (!kept.length && !Object.values(s.leftOut).some(Boolean)) continue
    const hash = hashOf(kept.map((c) => `${c.id}|${c.status}|${c.text}|${c.strength.toFixed(2)}`).join("\n"))
    out.push({ me, claims: kept, hash, leftOut: s.leftOut })
  }
  const rootRank = (me: string) => ({ material: 0, social: 1, spiritual: 2 })[meRoot(me) ?? "spiritual"]
  return out.sort((a, b) => rootRank(a.me) - rootRank(b.me) || a.me.localeCompare(b.me))
}

/** The weakest order among the claims a sentence came from. */
export function weakestOrder(claims: readonly Pick<SelfClaim, "order">[]): ClaimOrder {
  return claims.reduce<ClaimOrder>((w, c) => (ORDER_RANK[c.order] > ORDER_RANK[w] ? c.order : w), "said")
}

function capChars<T extends { text: string }>(rows: T[], max = SHEET_MAX_CHARS): T[] {
  const out: T[] = []
  let used = 0
  for (const r of rows) {
    if (used + r.text.length > max) break
    out.push(r)
    used += r.text.length + 1
  }
  return out
}

const sentenceOf = (text: string) => {
  const t = text.trim().replace(/\s+/g, " ")
  return /[.!?]$/.test(t) ? t : `${t}.`
}

/** The code fallback: each claim is its own sentence, citing itself. */
export function codeSentences(picked: PickedSheet): SheetSentence[] {
  return capChars(picked.claims.map((c) => ({ text: sentenceOf(c.text).slice(0, SENTENCE_MAX), claimIds: [c.id], order: c.order })))
}

/** The ref a claim has in the prompt: `c1`, `c2`, … in code's order. */
const refOf = (i: number) => `c${i + 1}`

/**
 * Keep only sentences that cite at least one picked claim, say nothing of what you **are**, and fit. Refs may come
 * back as `c3`, `[c3]`, or the claim id itself.
 */
export function checkSheetSentences(raw: unknown, picked: PickedSheet): SheetSentence[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { sentences?: unknown }).sentences) ? (raw as { sentences: unknown[] }).sentences : []
  const byRef = new Map<string, PickedClaim>()
  picked.claims.forEach((c, i) => {
    byRef.set(refOf(i), c)
    byRef.set(c.id.toLowerCase(), c)
  })
  const out: SheetSentence[] = []
  for (const row of list) {
    if (!row || typeof row !== "object") continue
    const text = typeof (row as { text?: unknown }).text === "string" ? sentenceOf((row as { text: string }).text) : ""
    const cites = Array.isArray((row as { cites?: unknown }).cites) ? (row as { cites: unknown[] }).cites : []
    const claims = [...new Set(cites.map((c) => byRef.get(String(c).replace(/[[\]\s]/g, "").toLowerCase())).filter((c): c is PickedClaim => !!c))]
    if (text.length < 4 || text.length > SENTENCE_MAX || !claims.length) continue
    // Law 3: a phrased sentence never says what you are. A claim in your own words may (it is quoted, not phrased).
    if (identityTrait(text) && !claims.every((c) => c.order === "said")) continue
    out.push({ text, claimIds: claims.map((c) => c.id), order: weakestOrder(claims) })
  }
  return capChars(out)
}

export const SHEET_SYSTEM =
  "You phrase one part of a person's self-sheet from numbered claims about them. " +
  "Write short plain sentences in the second person (\"you\"). Each sentence must list in cites the refs (c1, c2, …) of every claim it uses, and use only what those claims say. " +
  "Keep counts, dates and contexts (\"on tour\", \"Sep–Dec\"). Never say what the person is (no \"you are a …\"): say what was seen, said, or counted. " +
  "No advice, no interpretation of meaning, no new facts. Join claims that say the same thing. At most 10 sentences."

export const SHEET_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    sentences: {
      type: "array",
      items: { type: "object", properties: { text: { type: "string" }, cites: { type: "array", items: { type: "string" } } }, required: ["text", "cites"] },
    },
  },
  required: ["sentences"],
}

export function sheetPrompt(picked: PickedSheet): string {
  const lines = picked.claims.map((c, i) => {
    const seen = c.seenFirst || c.seenLast ? ` seen ${c.seenFirst ?? "?"}..${c.seenLast ?? "?"}` : ""
    const index = c.index && c.index !== "always" ? ` in "${c.index}"` : ""
    return `${refOf(i)} (${c.face}, ${c.order}, ${c.kind}${index}${seen}): ${c.text}`
  })
  return `ME: ${picked.me}\nCLAIMS:\n${lines.join("\n")}`
}

/** One small model call for one Me. Null when the call failed or nothing it said survived the check. */
export async function phraseSheet(picked: PickedSheet, call: ModelCall): Promise<SheetSentence[] | null> {
  if (!picked.claims.length) return null
  try {
    const raw = await call({ system: SHEET_SYSTEM, user: sheetPrompt(picked), schema: SHEET_SCHEMA, maxTokens: 700 })
    const kept = checkSheetSentences(raw, picked)
    return kept.length ? kept : null
  } catch {
    return null
  }
}

export function makeSheet(picked: PickedSheet, day: string, now: Date, sentences: SheetSentence[], by: WrittenBy, model?: string): SelfSheet {
  return {
    me: picked.me,
    day,
    builtAt: now.toISOString(),
    by,
    ...(model ? { model } : {}),
    machine: true,
    sentences,
    claimIds: picked.claims.map((c) => c.id),
    hash: picked.hash,
    leftOut: picked.leftOut,
  }
}

/**
 * Compile every Me. A Me whose hash matches its last sheet keeps that sheet (no call). A changed Me gets one model
 * call when `call` is given, else code sentences. Me's that left the board are dropped.
 */
export async function compileSheets(
  picked: readonly PickedSheet[],
  previous: Readonly<Record<string, SelfSheet>>,
  day: string,
  now: Date,
  model?: { call: ModelCall; model?: string } | null,
): Promise<{ sheets: Record<string, SelfSheet>; calls: number; changed: string[] }> {
  const sheets: Record<string, SelfSheet> = {}
  const changed: string[] = []
  let calls = 0
  for (const p of picked) {
    const was = previous[p.me]
    // Unchanged, and already as good as it can be tonight: keep it. A code sheet is re-phrased once a model is on.
    if (was && was.hash === p.hash && (was.by === "model" || !model)) {
      sheets[p.me] = { ...was, day, leftOut: p.leftOut }
      continue
    }
    changed.push(p.me)
    let sentences: SheetSentence[] | null = null
    if (model && p.claims.length) {
      calls++
      sentences = await phraseSheet(p, model.call)
    }
    sheets[p.me] = sentences ? makeSheet(p, day, now, sentences, "model", model?.model) : makeSheet(p, day, now, codeSentences(p), "code")
  }
  return { sheets, calls, changed }
}

/** Does a sheet's Me answer to `me`? Exact key, the root (`social` reads every social sheet), or a circle's name. */
export function sheetMatches(sheetKey: string, me: string): boolean {
  const want = me.trim().toLowerCase()
  if (!want) return true
  const key = sheetKey.toLowerCase()
  if (key === want || meRoot(key) === want) return true
  const who = meCircle(sheetKey)?.toLowerCase()
  const wantWho = want.startsWith("social:") ? want.slice(7).trim() : want
  return !!who && (who === wantWho || who.includes(wantWho))
}

const ME_TITLE = (me: string) => {
  const root = meRoot(me)
  if (root === "social") return `Social · ${meCircle(me) ?? "everyone"}`
  return root === "material" ? "Material" : "Spiritual"
}

/**
 * The sheets as prompt lines for a BIMBY, marked as machine-written so the model treats them as a summary, not
 * as evidence. Empty string when there is nothing to say.
 */
export function sheetContextText(sheets: readonly SelfSheet[], opts: { me?: string; maxChars?: number } = {}): string {
  const max = opts.maxChars ?? 2400
  const keep = sheets.filter((s) => s.sentences.length && (!opts.me || sheetMatches(s.me, opts.me)))
  if (!keep.length) return ""
  const head = `SELF-SHEET (compiled by Brain2 from your self-claims on ${keep[0]!.day}; a summary, not evidence):`
  const parts: string[] = [head]
  let used = head.length
  for (const s of keep) {
    const block = `${ME_TITLE(s.me)}: ${s.sentences.map((x) => x.text).join(" ")}`
    if (used + block.length + 1 > max) {
      const room = max - used - 2
      if (room > 40) parts.push(`${block.slice(0, room - 1)}…`)
      break
    }
    parts.push(block)
    used += block.length + 1
  }
  return parts.join("\n")
}

/** "material", "social:Ada Lovelace" → a heading for the lab view and replies. */
export const sheetTitle = ME_TITLE
