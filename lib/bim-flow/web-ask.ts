/**
 * lib/bim-flow/web-ask.ts — The Web BIMBY: one outside-world question, looked up on the web and answered
 *
 * "can you find out what time the laundromats by my house close?" is searched through the Mac hub
 * (`hubSearch` → `/api/web-search`, `web-search.mjs`). Only the query leaves the Mac. A question that leans on
 * where the person lives needs home first: with none kept, BIM asks for it once (`HOME_ASK`), keeps the answer
 * on this device (`bimchat-home`), and then runs the question it was holding.
 *
 * With LLM on, a local model answers from the pages it was given and cites them by number; it must say so when
 * the pages do not state the answer. With LLM off, or when no model answers, the reply is the best passages,
 * source by source, with no model words. The sources always go to the chat's evidence fold.
 */
"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { chatCrew } from "./chat-models"
import { ollamaCall, type ModelCall } from "./ollama"
import { contentWords } from "./vault-search"
import { cleanHome, codeQuery, freshCue, hubSearch, needsHome, parseHomeTell, pickPassages, tidyQuery, webCue, webLines, type WebSearch } from "./web-lane"

export const useHomeStore = create<{ home: string | null; setHome: (home: string | null) => void }>()(
  persist((set) => ({ home: null, setHome: (home) => set({ home }) }), { name: "bimchat-home", storage: createJSONStorage(() => localStorage) }),
)

export const HOME_ASK = "Where do you live? A neighborhood and city, or a street, is enough. Only that place goes into the web search."

/** The question held while BIM waits for home. In memory only: a reload drops it, and the person asks again. */
let holding: string | null = null

export interface WebAnswer {
  text: string
  route: string
  evidence: string[]
  /** BIM asked where home is and is holding the question. */
  askedHome?: boolean
}

/**
 * The rule both answer prompts share: "that" is the thing earlier in the chat, and their own recipe is the one to
 * answer for. The model writes `sizes` first (each of their amounts in common units), so the number it gives is worked
 * from their pot and not a generic ratio ("2 to 3 cups per 2 cups of potatoes" was the answer before this rule).
 */
const FIT_RULE = `- EARLIER IN THIS CHAT, when given, is what "that", "it" or "this" means.
- When it holds their own recipe or amounts, answer for exactly those, never with a generic ratio:
  1. In "sizes", turn each of their ingredients into cups or ounces (a 15 oz can is about 1.5 cups with its liquid;
     a smallish-medium potato is about 3/4 cup diced; an onion about 1 cup; "a splash" is 2 to 4 tablespoons).
  2. Add them up, and work the amount asked for from that total (liquid to just cover diced potatoes is about
     the same volume as the solids; a can's own liquid counts toward it).
  3. In "answer", open with one amount for their pot (a range no wider than 1 cup), naming their ingredients:
     "For your 1 cup of rice and 2 carrots (about 2 cups), use about 2 cups of water." Use their real
     ingredients and your own sums, never this example's.`

/** With the chat on hand: the work first, then the answer. */
const FIT_SCHEMA = { type: "object", properties: { sizes: { type: "string" }, answer: { type: "string" } }, required: ["sizes", "answer"] }

const ANSWER_SYSTEM = `You answer one question using only the numbered web sources given. Rules:
- Use only what the sources say. Cite them like [1] or [2].
- Opening hours: name each place with the closing time its source states for today, when it states one.
- If the sources do not state the answer, say so in one sentence and say what to check instead.
${FIT_RULE}
- When you scaled a source's ratio to their amounts, say so.
- Two to five short sentences. No preamble.`

/** The asking words themselves ("can you google"), so what is left says whether the question is about the outside world. */
const LOOKUP_WORDS = /\b(?:can|could|would|will) (?:you|u)\b|\b(?:google|search(?: up| for)?|look (?:it |that |this )?up|look online|check online|find out)\b/gi

/** "how much water", "how many cups": an amount of a thing, not a price. "how much is it", "how much does it cost" stay a price. */
const AMOUNT_OF = /\bhow (?:much|many)\b(?!\s+(?:is|are|was|does|do|did|for|money|\$|would|will|to (?:buy|rent|fly)))/gi

/** The hub's reason in plain words, with the fix when it is a missing key. */
export function whyBlocked(error: string): string {
  if (/bot check/i.test(error)) return "DuckDuckGo blocked the Mac hub with its bot check, and no Brave or Tavily key is set. Add BRAIN2_BRAVE_SEARCH_KEY or BRAIN2_TAVILY_KEY to .env.local"
  return `the search failed: ${error}`
}

const GENERAL_SYSTEM = `The web search could not run. Answer the question from general knowledge (cooking, how-to, how things work).
${FIT_RULE}
- Give a usable number or range and one concrete tip ("enough to just cover the potatoes", never "adjust to taste"). Two to four short sentences. No preamble, no sources, no [1].
- If the answer depends on something that changes (hours, prices, news) or you do not know it, return an empty answer.`

/** The model's own answer when the search could not run. "" when it would not say. */
async function generalAnswer(q: string, turns: WebTurn[], now: Date, call: ModelCall, model: string): Promise<string> {
  const earlier = chatBlock(turns)
  const out = (await call({ ...(model ? { model } : {}), system: GENERAL_SYSTEM, user: `${earlier}TODAY: ${now.toDateString()}\nQUESTION: ${q}`, schema: earlier ? FIT_SCHEMA : ANSWER_SCHEMA, maxTokens: earlier ? 480 : 300 })) as { answer?: string }
  return String(out?.answer ?? "").trim()
}

/** One earlier line of the chat, oldest first. */
export interface WebTurn {
  who: "you" | "bim"
  text: string
}

/** The line points back at the chat ("how much broth to put in that?", "is it safe?"): the search needs what it means. */
const POINTS_BACK = /\b(?:that|this|it|them|those|these|one|the same)\b(?!\s+(?:is|are|was|were)\b)/i

/** Words that are never what "that" means. */
const NOT_SUBJECT = new Set(["recently", "ate", "eat", "eaten", "made", "make", "noted", "recipe", "was", "were", "what", "smallish", "medium", "small", "large", "splish", "splash", "two", "one", "can", "cans", "cup", "cups", "bit", "some", "know", "dont", "see", "secrets", "notes"])

/** A BIM line that answered nothing: a failed search, an "I don't know", a general guess. Never what "that" means. */
const NON_ANSWER = /^(?:I could not search the web|I don't know|The web search failed|Error:)|Secrets are off|not a web source/

/**
 * The chat lines that say what the question is about, oldest first: failed replies and the same question asked
 * again are dropped, so "can you google …?" asked four times still sees the recipe BIM gave before them.
 */
export function chatContext(turns: WebTurn[], q: string, keep = 6): WebTurn[] {
  const same = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ")
  const asked = same(q)
  return turns.filter((t) => (t.who === "bim" ? !NON_ANSWER.test(t.text) : same(t.text) !== asked)).slice(-keep)
}

const chatBlock = (turns: WebTurn[]) => (turns.length ? `EARLIER IN THIS CHAT:\n${turns.map((t) => `${t.who === "you" ? "THEM" : "BIM"}: ${t.text.slice(0, 400)}`).join("\n")}\n\n` : "")

/** The asking part of a run-on line: "no water? can you google how much …?" searches only the last question. */
export function askingPart(q: string): string {
  const parts = q.split(/(?<=\?)\s+/).map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return q
  const asking = [...parts].reverse().find((p) => webCue(p) || /^(?:how|what|when|where|which|who|why|is|are|do|does|can|could)\b/i.test(p))
  return asking ?? q
}

/** Without a model: the subject of the last exchange, in its own words ("soup corn yukon gold potatoes cream"). */
function subjectOf(turns: WebTurn[]): string {
  const last = turns.slice(-2)
  const words = last.flatMap((t) => contentWords(t.text)).filter((w) => !NOT_SUBJECT.has(w) && !/\d/.test(w))
  return [...new Set(words)].slice(0, 6).join(" ")
}

const REWRITE_SYSTEM = `Write one web search query for the LAST line of a chat. The earlier lines say what "that", "it" or
"this" means: put that thing in by name (a dish by its main ingredients, a product by its name). Drop the person's own
amounts and anything about them. Eight words at most. Return {"query": "..."}.`

const REWRITE_SCHEMA = { type: "object", properties: { query: { type: "string" } }, required: ["query"] }

/** The query for a line, made whole from the chat when it points back. A model writes it when one is on hand. */
async function wholeQuery(q: string, turns: WebTurn[], home: string | undefined, call: ModelCall | null, model: string): Promise<string> {
  const asking = askingPart(q)
  const plain = codeQuery(asking, home)
  if (!turns.length || !POINTS_BACK.test(asking)) return plain
  if (call) {
    try {
      const out = (await call({ ...(model ? { model } : {}), system: REWRITE_SYSTEM, user: `${turns.map((t) => `${t.who === "you" ? "THEM" : "BIM"}: ${t.text.slice(0, 300)}`).join("\n")}\nLAST: ${q}`, schema: REWRITE_SCHEMA, maxTokens: 40, temperature: 0 })) as { query?: string }
      const written = tidyQuery(String(out?.query ?? ""), home)
      if (written.split(" ").length >= 2) return written
    } catch {
      /* the code query below */
    }
  }
  const subject = subjectOf(turns)
  if (!subject) return plain
  return `${plain.replace(/\s*\b(?:in|to|for|with|on|into|about)?\s*\b(?:that|this|it|them|those|these)\b\s*/i, " ").trim()} ${subject}`.replace(/\s+/g, " ").slice(0, 160)
}

const ANSWER_SCHEMA = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] }

/** A line that is worth a web search: it asks (a "?" or "find out / look up") and it is about the outside world. */
export function looksLikeWebQuestion(text: string): boolean {
  const t = text.trim()
  return t.length >= 8 && t.length <= 400 && webCue(t) && (/\?\s*$/.test(t) || /\b(?:find out|look (?:it |that |this )?up|google|search)\b/i.test(t))
}

/** The hub search for this device: same origin on the Mac, the synced hub on the iPhone. */
export async function phoneSearch(): Promise<WebSearch> {
  try {
    const { isPhoneWebStorage } = await import("@/lib/phone-device")
    if (!isPhoneWebStorage()) return hubSearch
    const { phoneHubRoute } = await import("@/lib/phone-window")
    const hub = await phoneHubRoute()
    return hub.url ? (q) => hubSearch(q, { base: hub.url, headers: hub.headers }) : async () => null
  } catch {
    return hubSearch
  }
}

/** Without a model: the passages that bear on the question, per source. */
function codeAnswer(found: NonNullable<Awaited<ReturnType<WebSearch>>>, question: string): string {
  const clock = /\b(?:hours|open|close|closing|opens|closes)\b/i.test(question)
  const byUrl = new Map(found.pages.map((p) => [p.url, p.text]))
  const rows = found.results.slice(0, 4).map((r, i) => {
    const page = byUrl.get(r.url)
    const said = (page ? pickPassages(page, `${found.query} ${question}`, { clock, cap: 260 }) : "") || r.snippet.slice(0, 200)
    return `[${i + 1}] ${r.title}${said ? `: ${said}` : ""}`
  })
  return [`What the web says for "${found.query}" (no model read it; these are the passages that match):`, ...rows].join("\n")
}

export interface AskOpts {
  llm: boolean
  /** Tests pass their own; default the hub (or the phone's hub). */
  search?: WebSearch
  /** Tests pass their own; default the crew's main model. Null: no model. */
  call?: ModelCall | null
  model?: string
  /** Earlier lines of the chat, oldest first: what "that" in the question means, and the amounts to fit the answer to. */
  turns?: WebTurn[]
}

/** Look one question up and answer it. Asks for home first when the question needs it and none is kept. */
export async function answerWeb(question: string, now: Date, opts: AskOpts): Promise<WebAnswer> {
  const t0 = Date.now()
  const q = question.trim()
  const home = useHomeStore.getState().home
  if (needsHome(q) && !home) {
    holding = q
    return { text: HOME_ASK, route: "WEB · home · code", evidence: [], askedHome: true }
  }
  const turns = chatContext(opts.turns ?? [], q)
  let call: ModelCall | null = null
  let model = opts.model ?? ""
  if (opts.llm && opts.call !== null) {
    if (opts.call) call = opts.call
    else {
      const crew = await chatCrew().catch(() => null)
      if (crew) {
        model = crew.main
        call = ollamaCall(crew.main, AbortSignal.timeout(120_000))
      }
    }
  }
  const query = await wholeQuery(q, turns, home ?? undefined, call, model)
  const search = opts.search ?? (await phoneSearch())
  const found = await search(query)
  const secs = () => ((Date.now() - t0) / 1000).toFixed(1)
  if (!found || !found.results.length) {
    const why = !found ? "the Mac hub did not answer" : found.error ? whyBlocked(found.error) : "no results"
    // No search, but a question a model knows the shape of ("how much broth for a potato soup?") still gets an answer,
    // marked as general knowledge. Anything that changes (hours, prices, near home) is never guessed.
    if (call && !needsHome(q) && !freshCue(askingPart(q).replace(AMOUNT_OF, " ")) && !webCue(askingPart(q).replace(LOOKUP_WORDS, " "))) {
      const general = await generalAnswer(q, turns, now, call, model).catch(() => "")
      if (general) return { text: `${general}\n\n(General cooking and how-to knowledge from the local model, not a web source: the search for "${query}" did not run, ${why}.)`, route: `WEB · none → model ${model || "local"} · general · ${secs()}s`, evidence: [`searched the web: ${query}`, `search failed: ${found?.error ?? why}`] }
    }
    return { text: `I could not search the web for "${query}" just now (${why}). Ask again in a bit, or look it up directly.`, route: `WEB · none · ${secs()}s`, evidence: [`searched the web: ${query}`, ...(found?.error ? [`search failed: ${found.error}`] : [])] }
  }
  const { lines, sources } = webLines(found, q)
  const earlier = POINTS_BACK.test(askingPart(q)) ? chatBlock(turns) : ""
  const hours = /\b(?:hours|open|opens|close|closes|closing)\b/i.test(q) ? " Hours change; the sources are in the fold." : " The sources are in the fold."
  if (call) {
    try {
      const out = (await call({ ...(model ? { model } : {}), system: ANSWER_SYSTEM, user: `${earlier}TODAY: ${now.toDateString()}, ${now.toTimeString().slice(0, 5)}\nQUESTION: ${q}\n\nSOURCES:\n${lines.join("\n")}`, schema: earlier ? FIT_SCHEMA : ANSWER_SCHEMA, maxTokens: earlier ? 520 : 260 })) as { answer?: string }
      const answer = String(out?.answer ?? "").trim()
      if (answer) return { text: `${answer}\n\n(From a web search for "${query}".${hours})`, route: `WEB · model ${model || "local"} · ${secs()}s`, evidence: sources }
    } catch {
      /* fall through to the passages */
    }
  }
  return { text: codeAnswer(found, q), route: `WEB · passages · code · ${secs()}s`, evidence: sources }
}

/**
 * The line right after `HOME_ASK`: keep it as home and run the held question. Also keeps "I live in …" said any
 * time. Null when this line is not about home.
 */
export async function takeHome(text: string, now: Date, opts: AskOpts & { lastBim?: string }): Promise<WebAnswer | null> {
  const told = parseHomeTell(text)
  const answering = holding && opts.lastBim?.trim() === HOME_ASK && !/\?\s*$/.test(text) && text.trim().length <= 140
  if (!told && !answering) return null
  if (/^(skip|no|nah|not now|pass|never ?mind)$/i.test(text.trim())) {
    holding = null
    return { text: "Okay, I will not look it up.", route: "WEB · home · code", evidence: [] }
  }
  const home = told ?? cleanHome(text)
  useHomeStore.getState().setHome(home)
  const question = holding
  holding = null
  if (!question) return { text: `Kept: home is ${home}. A question about places near you will search near there. Say "I live in …" to change it.`, route: "WEB · home · code", evidence: [] }
  const answer = await answerWeb(question, now, opts)
  return { ...answer, text: `Kept: home is ${home}.\n\n${answer.text}` }
}

/** Tests only. */
export function resetWebAsk(): void {
  holding = null
}
