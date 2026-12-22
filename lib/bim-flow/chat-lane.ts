/**
 * lib/bim-flow/chat-lane.ts — BIM Chat's `chat` lane: talk, grounded or plainly general
 *
 * A line the router calls `chat` (thinking out loud, a feeling, a general question) used to be
 * filed as a log line. Here it gets a reply and writes nothing. The lane is agent-lite: the model
 * chooses, code fetches, and the budget is fixed.
 *
 *   1. link    code. Names and topics in the line (`entity-link.ts`), words the vault has seen
 *              (`premiseCheck`), a time word. None of those: the line is not about the vault.
 *   2. pick    model, role `pick`. At most ONE tool from a closed list. Skipped when step 1 found
 *              nothing. Asked once more only when the first tool came back empty.
 *   3. fetch   code. The tool is one of the existing `runCompute` / `retrieve` reads.
 *   4. reply   model, the main model. Sees the last turns and the tool result. Past eight turns, your
 *              older lines are quoted and the long replies in the middle are left out (`lib/context-bimby/brief.ts`).
 *
 * The `web` tool (`web-lane.ts`) is offered only when the caller hands in a search, and only for a question.
 * It is the one tool that reads outside the vault: the pick model writes the query, the Mac hub searches, and
 * the reply carries its sources. Questions with a sure code cue never get here; the Web BIMBY (`web-ask.ts`) takes them.
 *
 * "General" leans on code, not on the model: a reply with no rows and no counted facts behind it is
 * always general, and the chat says so. With rows in hand the model may still say its reply did not
 * use them (general knowledge about a thing the vault happens to mention); it can only move a reply
 * toward general, never away from it. The model never writes to the vault and its words are never
 * filed. _2026-12-01:_ the reply also lists `catches` from the person's own line (a dated fact, an idea,
 * a to-do), checked by code against the line (`checkCatches`); BIM chat proposes them on a card. A line
 * about building a part of the app gets `APP PARTS` (`app-parts.ts`), so the reply says what exists. Plan: `docs/archive/BIM_CHAT_SWITCHBOARD_PLAN.md` §5.
 */

import { parseWhen, premiseCheck, runCompute } from "./compute"
import { escalate } from "./crew"
import { describeLinks, linkText, type LinkedMention } from "./entity-link"
import type { ModelCall } from "./ollama"
import { retrieve } from "./retrieve"
import type { Evidence } from "./types"
import { contentWords, type VaultSnapshot } from "./vault-search"
import { appPartsBlock } from "./app-parts"
import { briefNote, earlierBlock } from "@/lib/context-bimby/brief"
import { contextScope, WIDE_TURNS } from "@/lib/context-bimby/run"
import { freshCue, tidyQuery, webLines, type WebLines, type WebSearch } from "./web-lane"

export const CHAT_TOOLS = ["count", "last", "day", "person-days", "search", "texts-day", "none"] as const
/** A vault read, or `web`: a search outside the vault, offered only when `ChatLaneInput.web` is set. */
export type ChatTool = (typeof CHAT_TOOLS)[number] | "web"

/** Most tool reads for one line. The second is asked for only when the first found nothing. */
export const MAX_TOOL_HOPS = 2
/** Turns of the conversation the reply sees. */
export const THREAD_TURNS = 8

export interface ChatTurn {
  who: "you" | "bim"
  text: string
  /** When it was said (ISO). Absent in old callers: then the turn counts as recent. */
  at?: string
}

/** Past this, an earlier turn is another topic: "what's open near me" was answered with old to-dos (2026-12-04 review). */
export const THREAD_FRESH_MS = 30 * 60 * 1000
const POINTS_BACK = /\b(it|that|this|those|them|they|he|she|same|again|instead)\b|^(and|also|but|so|then|or)\b/i

/**
 * The earlier turns the reply may read: only recent ones, and only when the line shares a word with them or points
 * back at them ("it", "that", "also"). A cooking line got a reply about an unrelated earlier task. Pure.
 */
export function threadFor(turns: ChatTurn[], text: string, now: Date): ChatTurn[] {
  // "what did you say earlier about sleep?" reaches past the half hour: the whole chat, up to `WIDE_TURNS`.
  if (contextScope(text) === "wide") return turns.slice(-WIDE_TURNS)
  const fresh = turns.filter((t) => !t.at || now.getTime() - new Date(t.at).getTime() <= THREAD_FRESH_MS)
  if (!fresh.length) return []
  if (POINTS_BACK.test(text)) return fresh
  const mine = new Set(contentWords(text))
  return fresh.some((t) => contentWords(t.text).some((w) => mine.has(w))) ? fresh : []
}

/**
 * "Noted, …" with nothing saved was the chat lane's habit: a promo code, a candy order and a song got a nice
 * sentence and no record (2026-12-04 review). The chat lane files nothing, so a lead that claims a save is cut.
 */
export function dropSaveClaim(reply: string): string {
  const cut = reply.replace(/^\s*(?:(?:ok(?:ay)?|got it|sure)[,!.]?\s+)?(?:noted|i'?ve noted (?:that|it)|i'?ll (?:note|remember|keep) (?:that|it)|saved|logged|filed|i'?ve (?:saved|logged|filed) (?:that|it))\b(?:\s*(?:that|it|down))?[\s,.:!—-]*/i, "")
  if (cut === reply || !cut.trim()) return reply
  return cut.charAt(0).toUpperCase() + cut.slice(1)
}

export interface ChatGround {
  mentions: LinkedMention[]
  /** Content words of the line the vault has seen somewhere. */
  known: string[]
  /** A linked person's name, as the vault spells it. */
  person?: string
  /** True when the line names a time ("yesterday", "this week"). */
  timed: boolean
  /** True when the line speaks of the person themself ("I", "my"). */
  self: boolean
}

/** Step 1, in code: what in this line could be looked up. */
/** The generic "I" of a how-to: "how do I", "how can we", "how would you". */
const HOW_TO = /\bhow (?:do|does|can|could|should|would|to) (?:i|we|you|one)\b/gi

export function groundLine(snap: VaultSnapshot, text: string, now: Date): ChatGround {
  const mentions = linkText(snap, text).filter((m) => m.status !== "nil")
  const person = mentions.find((m) => m.status === "linked" && m.best?.sub === "person")?.best?.label
  return {
    mentions,
    known: premiseCheck(snap, contentWords(text)).known,
    ...(person ? { person } : {}),
    timed: !!parseWhen(text, now),
    // "How do I convert Celsius?" is a how-to, not about the person: that "I" is anyone (`HOW_TO`).
    self: /\b(i|i'm|im|i've|ive|i'd|i'll|my|me|mine|myself|we|our|us)\b/i.test(text.replace(HOW_TO, " ")),
  }
}

/**
 * True when nothing in the line points at the vault: no "I" or "my", no time word, no known name
 * or topic, no word the vault has seen. "What temp for garlic confit?" in a vault with no garlic.
 * Such a question skips the Ask flow, which could only say "I don't know".
 */
export function looksGeneral(g: ChatGround): boolean {
  return !g.self && !g.timed && g.mentions.length === 0 && g.known.length === 0
}

const PICK_SYSTEM =
  "You choose ONE lookup for BIM, the assistant inside a person's own tracking app, before it replies to their chat line. " +
  "Pick the single tool whose result would make the reply truer, or none. " +
  "count: how often or how long the subject was tracked in a time span. " +
  "last: when the subject was last tracked. " +
  "day: everything tracked today. " +
  "person-days: what happened on days a named person was around. " +
  "search: their messages, logs, notes and item titles that mention the subject. " +
  "texts-day: today's phone texts. " +
  "none: the line needs no lookup (a feeling, an opinion, small talk, general knowledge). "
const PICK_SUBJECT = "subject is one to three words taken from the line, the thing to look up; empty for day, texts-day and none. JSON only."
const PICK_WEB =
  "web: search the internet, only when the answer depends on the outside world right now or on a named place or business " +
  "(what is nearby, a price, news, a score, a release date). Not for their own data, and not for general knowledge you already have. " +
  "For web, subject is a short search query, three to eight plain keywords from the line; add the HOME place only for 'near me'; " +
  "do not add a year or words the line does not need; never put a person's name in it. " +
  "For the other tools, "

const pickSystem = (web: boolean) => PICK_SYSTEM + (web ? PICK_WEB : "") + PICK_SUBJECT

const pickSchema = (web: boolean) => ({
  type: "object",
  properties: {
    tool: { type: "string", enum: web ? [...CHAT_TOOLS, "web"] : [...CHAT_TOOLS] },
    subject: { type: "string", maxLength: web ? 70 : 40 },
    why: { type: "string", maxLength: 80 },
  },
  required: ["tool", "subject", "why"],
})

const REPLY_SYSTEM =
  "You are BIM, the assistant inside one person's own tracking app. You are plain, direct and honest, like a sharp friend who knows the app's code. " +
  "Never flatter, never cheerlead, no exclamation marks, never call anything fun or exciting, and do not use their name to sound warm. " +
  "A line often says several things at once (something that happened, an idea, a question to you); PARTS lists them: answer every part, in the order said, " +
  "a thing that happened in a few words, naming no one and nothing their line does not name, " +
  "in two to six short plain sentences; a one-part line gets one to three. Keep the thread of EARLIER IN THIS CHAT. " +
  "ABOUT THEM, when given, is what they told you about themselves, their goals and today's list, and a Reviewer block when one is there. " +
  "Lines marked told or not so are their answers. A reading, and a line marked suspected, are not something they told you. Use it only where it bears, never inventing beyond it. " +
  "FACTS and ROWS, when given, are counted by code from their own data: use them for anything you say about their life, and say nothing about their life that is not there. " +
  "With no FACTS or ROWS you know nothing about their tracked data: answer from general knowledge, or just respond to what they said, and do not pretend to know their data. " +
  "When they share a feeling, acknowledge it plainly first; do not lecture, and give at most one small suggestion. " +
  "APP PARTS, when given, is what the app already has. When they think about building something, say first whether it exists (NOT BUILT says it does not: then say \"there isn't one yet\"); " +
  "then name each listed part it would draw on, with its job in a few words, say what its one job would be, and where it would overlap a part that exists. " +
  "This part of the reply may take three or four sentences. Do not invent parts that are not listed. " +
  "ABOUT BIM, when they ask about you: you are built to catch what they say and file it (Tracking, Lists, Inbox, Day Logs) and to answer from their data, more than to chat. " +
  "Say that honestly, without praising yourself; if they want to just talk, they can say 'just talk' and you will stop proposing filings in this chat. " +
  "catches: things worth keeping from THEIR line, never from your reply: a dated fact about them or a person (note), an idea for later (idea), a thing to do (todo). " +
  "Each text is short and in their words, third person for others, with no time in it; source is the exact words of THEIR line it came from. " +
  "Something that happened to them or a named person is a note; a thought about making or trying something is an idea. " +
  "Questions to you, greetings and small talk are not catches; a line that only asks or chats has none. " +
  "Never say you logged, saved or filed anything: catches wait on a card for them to accept; you may say they are on the card. " +
  "Refer to people by name. Never use he, she, him, her, his or hers for anyone. " +
  "PERSON PAGE, when given, is what they saved about a person they named (who that person is to them, when they met, facts): it is their data, use it, and never contradict it or ask them which person they mean when there is one page. " +
  "basis is data only when the reply states something taken from FACTS, ROWS or PERSON PAGE; otherwise general. "
const REPLY_WEB =
  "WEB RESULTS, when given, were fetched from the internet just now for this line: use them for facts about the outside world, " +
  "name what they name, and say plainly what they do not state rather than guessing. With WEB RESULTS you may use up to five short sentences. " +
  "basis is web when the reply states something taken from WEB RESULTS. " +
  "If the web search failed, say you could not search the web just now, then answer from general knowledge if you can. "
const REPLY_END = "No lists, no headings, no emoji. JSON only."

export const CATCH_KINDS = ["note", "idea", "todo"] as const
export type CatchKind = (typeof CATCH_KINDS)[number]
/** Most catches one line may propose. */
export const MAX_CATCHES = 3

const replySchema = (web: boolean, catching: boolean) => ({
  type: "object",
  properties: {
    reply: { type: "string", maxLength: web ? 900 : 800 },
    basis: { type: "string", enum: web ? ["data", "web", "general"] : ["data", "general"] },
    ...(catching
      ? {
          catches: {
            type: "array",
            maxItems: MAX_CATCHES,
            items: {
              type: "object",
              properties: { kind: { type: "string", enum: [...CATCH_KINDS] }, text: { type: "string", maxLength: 140 }, source: { type: "string", maxLength: 200 } },
              required: ["kind", "text", "source"],
            },
          },
        }
      : {}),
  },
  required: catching ? ["reply", "basis", "catches"] : ["reply", "basis"],
})

/** Something worth keeping from the person's line, proposed on a card. The model's own words are never a catch. */
export interface ChatCatch {
  kind: CatchKind
  /** Short, in their words. */
  text: string
  /** The words of their line it came from, as checked. */
  source: string
}

/** The line's sentences, in order: what the reply answers one by one. */
export function lineParts(text: string): string[] {
  return (text.match(/[^.!?\n]+[.!?]*/g) ?? []).map((p) => p.trim()).filter((p) => /[a-z]/i.test(p))
}

const MAYBE = /\b(think|thinking|maybe|might|if|wonder|wondering|should|could|would|idea)\b/i

/**
 * Code's backstop for the one catch the model most often misses: a plain statement that names a known
 * person ("carl is getting ready for bed"). Not a question, not a maybe. Kept as a note in their words.
 */
export function personNotes(text: string, g: ChatGround, have: ChatCatch[]): ChatCatch[] {
  // Ambiguous is fine here: two Carls are still a person, and the note keeps the name as said.
  const people = g.mentions.filter((m) => (m.status === "linked" || m.status === "ambiguous") && m.best?.sub === "person").map((m) => m.text.toLowerCase())
  if (!people.length) return []
  const out: ChatCatch[] = []
  for (const part of lineParts(text)) {
    const low = part.toLowerCase()
    if (/\?$/.test(part) || MAYBE.test(part) || !people.some((p) => low.includes(p))) continue
    if (have.some((c) => low.includes(c.source.toLowerCase()) || c.source.toLowerCase().includes(low.replace(/[.!]+$/, "")))) continue
    const said = part.replace(/[.!]+$/, "")
    out.push({ kind: "note", text: `${said[0]!.toUpperCase()}${said.slice(1)}`, source: said })
  }
  return out
}

const withPersonNotes = (have: ChatCatch[], text: string, g: ChatGround) => [...personNotes(text, g, have), ...have].slice(0, MAX_CATCHES)

/** "just talk" or "stop filing" earlier in this chat: talk only, no catches, until "start filing" / "catch again". */
const TALK_ON = /\b(just talk|stop filing|talk mode|no filing|don'?t file)\b/i
const TALK_OFF = /\b(start filing|catch again|file again|filing on|back to filing)\b/i
export function talkOnly(turns: ChatTurn[], text: string): boolean {
  for (const said of [text, ...turns.filter((t) => t.who === "you").map((t) => t.text).reverse()]) {
    if (TALK_OFF.test(said)) return false
    if (TALK_ON.test(said)) return true
  }
  return false
}

const stem = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "")
/**
 * Code checks the model's catches against the line: a known kind, a text, no question, and a source
 * whose words are nearly all in the line (a catch the line did not say is dropped). Repeats once.
 */
export function checkCatches(raw: unknown, line: string): ChatCatch[] {
  if (!Array.isArray(raw)) return []
  const said = new Set(line.split(/\s+/).map(stem).filter(Boolean))
  const seen = new Set<string>()
  const kept: ChatCatch[] = []
  for (const c of raw as { kind?: unknown; text?: unknown; source?: unknown }[]) {
    const kind = c?.kind as CatchKind
    const text = String(c?.text ?? "").trim().replace(/[.\s]+$/, "")
    const source = String(c?.source ?? "").trim()
    if (!(CATCH_KINDS as readonly string[]).includes(kind) || !text || !source) continue
    if (/\?/.test(source) || /\?$/.test(text)) continue
    const words = source.split(/\s+/).map(stem).filter(Boolean)
    if (!words.length || words.filter((w) => said.has(w)).length / words.length < 0.8) continue
    const key = `${kind}:${text.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    kept.push({ kind, text: text.slice(0, 140), source })
    if (kept.length >= MAX_CATCHES) break
  }
  return kept
}

type RawPick = { tool?: string; subject?: string; why?: string }
const isTool = (x: unknown, web = false): x is ChatTool => typeof x === "string" && ((CHAT_TOOLS as readonly string[]).includes(x) || (web && x === "web"))

/** Step 3, in code: run one tool with the existing reads. `none` reads nothing. */
export async function runChatTool(snap: VaultSnapshot, tool: ChatTool, subject: string, text: string, g: ChatGround, now: Date): Promise<Evidence | null> {
  const terms = contentWords(subject)
  switch (tool) {
    case "none":
    case "web":
      // `web` reads outside the vault; `runChatLane` runs it through the search it was handed.
      return null
    case "count":
      return runCompute(snap, { fn: "minutes", limit: 6 }, { terms, now, text })
    case "last":
      return runCompute(snap, { fn: "days-since", limit: 4 }, { terms, now, text })
    case "day":
      return retrieve(snap, { kind: "day" }, { terms: [], now })
    case "texts-day":
      return retrieve(snap, { kind: "texts", days: 1, limit: 12 }, { terms: [], now })
    case "search":
      return retrieve(snap, { kind: "text", days: 90, limit: 8 }, { terms, now })
    case "person-days":
      return retrieve(snap, { kind: "overlap", days: 90, limit: 8 }, { terms, ...(g.person ? { person: g.person } : {}), now })
  }
}

export interface ChatHop {
  tool: ChatTool
  subject: string
  /** Rows found, before any cap. */
  found: number
}

export interface ChatLaneReply {
  text: string
  /** True when no row or counted fact stands behind the reply, or the model said it did not use them. */
  general: boolean
  hops: ChatHop[]
  /** Counted facts, then rows, as the chat's evidence fold shows them. */
  evidence: string[]
  /** Every model asked, in order. */
  models: string[]
  calls: number
  /** Set when the reply stands on a web search: the query that left the Mac. The sources are in `evidence`. */
  web?: { query: string }
  /** What the line said worth keeping, checked against it. BIM chat proposes them on a card; nothing is filed here. */
  catches: ChatCatch[]
}

export interface ChatLaneInput {
  text: string
  /** Earlier turns, oldest first. Only the last `THREAD_TURNS` are read. */
  turns?: ChatTurn[]
  now: Date
  snap: VaultSnapshot
  call: ModelCall
  /** The crew's `pick` rungs. Empty: no tool is picked and the reply is general. */
  pick: string[]
  /** The model that writes the reply. */
  main: string
  /** What BIM knows about the person: the self-sheet (`lib/running-self/`, `selfSheetContext`) when there is one, else their notes (`lib/coach-bimby/context.ts` `aboutBlock`); then goals and today's list; then the Reviewer block (`reviewerAbout`). */
  about?: string
  /** A web search the pick model may choose for a question. Absent: the lane reads the vault only. `home` is where the person lives. */
  web?: { search: WebSearch; home?: string }
  /** How long to talk and how much to ask back: the TALK dial's words for the model (`lib/bim-talk/talk.ts`). */
  talk?: { say: string; room: number }
}

const hasData = (e: Evidence | null): e is Evidence => !!e && e.total > 0

/** The person pages of the people the line names (`personPage` in `store-snapshot.ts`), at most two. */
export function personPages(snap: VaultSnapshot, g: ChatGround): { name: string; lines: string[] }[] {
  const ids = [...new Set(g.mentions.filter((m) => m.best?.sub === "person").map((m) => m.best!.id))]
  return ids
    .map((id) => snap.people?.find((p) => p.id === id))
    .filter((p): p is NonNullable<VaultSnapshot["people"]>[number] => !!p?.page?.length)
    .slice(0, 2)
    .map((p) => ({ name: p.title, lines: p.page! }))
}

/** Run the lane for one line. Throws when the reply model fails; the caller files the line as before. */
export async function runChatLane(input: ChatLaneInput): Promise<ChatLaneReply> {
  const { text, now, snap, call } = input
  const g = groundLine(snap, text, now)
  const models: string[] = []
  const hops: ChatHop[] = []
  let calls = 0
  let found: Evidence | null = null
  // The web is offered for a question only: a feeling or a remark is never sent to a search engine.
  const web = input.web && /\?\s*$/.test(text.trim()) ? input.web : undefined
  let webTry: { query: string; got: WebLines | null } | null = null

  // Nothing in the line points at the vault: no vault tool can help, so no model is asked to pick one,
  // unless the web is on hand and the question may be about the world right now (`freshCue`: a price, a score, "the latest").
  // Plain general knowledge ("what is the boiling point of nitrogen?") is still one call and no search.
  const canLook = input.pick.length > 0 && (!looksGeneral(g) || (!!web && freshCue(text)))
  for (let hop = 0; canLook && hop < MAX_TOOL_HOPS; hop++) {
    const tried = hops.map((h) => `${h.tool}${h.subject ? ` "${h.subject}"` : ""} found nothing`).join("; ")
    const user = [
      ...describeLinks(g.mentions).map((l) => `KNOWN ${l}`),
      g.known.length ? `WORDS THEIR DATA HAS SEEN: ${g.known.slice(0, 8).join(", ")}` : "",
      tried ? `ALREADY TRIED: ${tried}. Pick a different tool or subject, or none.` : "",
      web?.home ? `HOME: ${web.home}` : "",
      web ? `TODAY: ${now.toDateString()}` : "",
      `LINE: ${text}`,
    ].filter(Boolean).join("\n")
    const { out, hops: asked } = await escalate<RawPick>(call, input.pick, { system: pickSystem(!!web), user, schema: pickSchema(!!web), maxTokens: 80 }, (r) => (isTool(r.tool, !!web) ? null : "tool off the list"))
    calls += asked.length
    models.push(...asked.map((h) => h.model))
    const tool: ChatTool = out && isTool(out.tool, !!web) ? out.tool : "none"
    if (tool === "none") break
    const said = String(out?.subject ?? "").trim()
    const subject = tool === "web" ? tidyQuery(said, web?.home) : said.slice(0, 40)
    // The same read twice finds the same nothing.
    if (hops.some((h) => h.tool === tool && h.subject === subject)) break
    if (tool === "web") {
      if (!subject) break
      const hit = await web!.search(subject).catch(() => null)
      webTry = { query: hit?.query ?? subject, got: hit?.results.length ? webLines(hit, text) : null }
      hops.push({ tool, subject, found: hit?.results.length ?? 0 })
      if (webTry.got) break
      continue
    }
    const result = await runChatTool(snap, tool, subject, text, g, now)
    hops.push({ tool, subject, found: result?.total ?? 0 })
    if (hasData(result)) {
      found = result
      break
    }
  }

  const turns = threadFor(input.turns ?? [], text, now).slice(contextScope(text) === "wide" ? -WIDE_TURNS : -THREAD_TURNS)
  // Past the recent window, your older lines stay as quotes and the long replies in the middle are left out.
  const earlier = earlierBlock(turns)
  const pages = personPages(snap, g)
  const searched = webTry as { query: string; got: WebLines | null } | null
  const webGot = searched?.got ?? null
  // "just talk" earlier in the chat holds however old it is, so it reads every turn, not only the fresh thread.
  const catching = !talkOnly(input.turns ?? [], text)
  const app = appPartsBlock(text)
  const parts = lineParts(text)
  const user = [
    input.about ? `ABOUT THEM:\n${input.about.slice(0, 3200)}` : "",
    earlier.block,
    ...pages.map((p) => `PERSON PAGE for ${p.name}:\n${p.lines.join("\n")}`),
    found ? `FACTS (counted by code):\n${found.facts.join("\n") || "(none)"}` : "",
    found?.rows.length ? `ROWS:\n${found.rows.slice(0, 8).map((r) => `${r.when} · ${r.source} · ${r.text}`).join("\n")}` : "",
    !found ? `No FACTS or ROWS: you know nothing about their tracked data for this reply${input.about ? " beyond ABOUT THEM" : ""}${pages.length ? " and the PERSON PAGE" : ""}.` : "",
    webGot ? `WEB RESULTS (searched just now for "${searched!.query}"):\n${webGot.lines.join("\n")}` : "",
    searched && !webGot ? "The web search failed or found nothing." : "",
    app,
    catching ? "" : "They asked you to just talk in this chat: catches is not asked for, and do not mention filing.",
    `TODAY: ${now.toDateString()}`,
    parts.length > 1 ? `PARTS:\n${parts.map((p, i) => `${i + 1}. ${p}`).join("\n")}` : "",
    `THEM: ${text}`,
  ].filter(Boolean).join("\n\n")
  const out = (await call({
    model: input.main,
    system: REPLY_SYSTEM + (searched ? REPLY_WEB : "") + (input.talk?.say ?? "") + REPLY_END,
    user,
    schema: replySchema(!!searched, catching),
    // Room for five sentences inside JSON: at 360 a longer web answer was cut off mid-string. Catches need their own room.
    maxTokens: (searched ? 520 : 380) + (catching ? 160 : 0) + (input.talk?.room ?? 0),
    temperature: searched ? 0.2 : 0.5,
  })) as { reply?: string; basis?: string; catches?: unknown }
  calls += 1
  models.push(input.main)
  const reply = dropSaveClaim(String(out?.reply ?? "").trim())
  if (!reply) throw new Error("the chat lane gave no reply")

  const pageLines = pages.flatMap((p) => p.lines.map((l) => `${p.name} · person page · ${l}`))
  const grounded = (!!found || pageLines.length > 0) && out.basis !== "general"
  // Like data, the web can only be claimed with results in hand; the model may still say it did not use them.
  const fromWeb = !!webGot && out.basis !== "general" && out.basis !== "data"
  return {
    text: reply,
    general: !grounded && !fromWeb,
    hops,
    evidence: [
      ...(briefNote(earlier) ? [briefNote(earlier)] : []),
      ...(grounded ? pageLines.slice(0, 6) : []),
      ...(found && grounded ? [...found.facts, ...found.rows.slice(0, 8).map((r) => `${r.when} · ${r.source} · ${r.text}`)].slice(0, 12) : []),
      ...(fromWeb ? webGot!.sources : []),
    ],
    models,
    calls,
    ...(fromWeb ? { web: { query: searched!.query } } : {}),
    catches: catching ? withPersonNotes(checkCatches(out.catches, text), text, g) : [],
  }
}
