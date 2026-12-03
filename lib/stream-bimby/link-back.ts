/**
 * lib/stream-bimby/link-back.ts — A link sent after a Stream card joins that card's filings
 *
 * "really love the ylang ylang reed thing i got from target …" became a card of filings. Hours later,
 * "https://www.target.com/p/glass-reed-diffuser-jasmine-and-ylang-ylang-… this is the product" was a new
 * row on Inbox → Links, cut off from the notes it was about. Now the link goes onto the card instead:
 *
 * - The card is the newest Stream card (`stream_…`) from the last `LINK_BACK_MS`.
 * - The link's words are the page title (peeked on this Mac), the words in its path, and the shop's name
 *   (`target`). A waiting filing that shares one of them gets the title and the link added to its line,
 *   before its time, so the note that is filed says what the thing is ("Jasmine and Ylang Ylang").
 * - A filing already accepted or rejected is left alone. When no waiting filing shares a word but the note
 *   points back ("this is the product", or nothing), the link is added to the card as one new note.
 * - A bare link that shares nothing with the card, and says nothing back, is left for Links as before.
 *
 * Nothing is filed here: the card still waits for Accept.
 */

import { pathWords, words } from "@/lib/link-bimby/context"
import { peekLink } from "@/lib/link-bimby/peek"
import { useReportStore } from "@/lib/report-bimby/store"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { fieldValue } from "@/lib/report-bimby/types"
import { linkHost, parseLinkMessage } from "@/lib/saved-links"

/** A link this long after the card is about something else. */
export const LINK_BACK_MS = 12 * 60 * 60 * 1000

/** "this is the product", "here it is", "that's the one", "the link", "found it". */
const BACK_REF =
  /^(?:(?:this|that|here|it)(?:'s|\s+is|\s+was)?\s+(?:is\s+)?(?:the\s+|it\b|one\b)|(?:the\s+)?(?:product|link|item|one)\b|found\s+it|link\s+for\b)/i

export function pointsBack(note: string): boolean {
  const n = note.trim()
  return n === "" || BACK_REF.test(n)
}

/** The page title without trade marks and shop suffixes, or the path read as words. */
export function linkTitle(url: string, peeked?: string | null): string {
  const t = (peeked ?? "").replace(/[™®©]/g, "").replace(/\s*[|:–-]\s*(?:Target|Amazon\.com|Walmart\.com|Etsy)\s*$/i, "").replace(/\s+/g, " ").trim()
  if (t) return t
  return pathWords(url)
}

/** The shop's own name: `target` for www.target.com. */
function shopWord(url: string): string {
  return linkHost(url).split(".").slice(-2, -1)[0] ?? ""
}

/** Every word the link says about itself. */
export function linkWords(url: string, title: string): Set<string> {
  return new Set(words(`${title} ${pathWords(url)} ${shopWord(url)}`))
}

/** The words a waiting filing shares with the link. */
export function sharedWords(line: string, link: Set<string>): string[] {
  return [...new Set(words(line).filter((w) => link.has(w)))]
}

/** The line with ` — <title> <url>` put before its ` at HH:MM`, or at the end. */
export function withLink(line: string, title: string, url: string): string {
  if (line.includes(url)) return line
  const add = ` — ${title ? `${title} ` : ""}${url}`
  const m = / at \d{2}:\d{2}(?: est)?$/.exec(line)
  return m ? `${line.slice(0, m.index)}${add}${m[0]}` : `${line}${add}`
}

export type LinkBack = { plan: ReportPlan; touched: string[]; added: boolean }

/**
 * Pure. The card with the link on every waiting filing that shares a word with it, or with one new note
 * when none does and the note points back. Null when the link has nothing to do with the card.
 */
export function attachLink(plan: ReportPlan, url: string, title: string, note: string, now: Date): LinkBack | null {
  const link = linkWords(url, title)
  const at = now.toTimeString().slice(0, 5)
  const touched: string[] = []
  const effects: Effect[] = plan.effects.map((e) => {
    if (e.kind !== "line" || e.status !== "pending") return e
    const line = fieldValue(e, "line")
    const shared = sharedWords(line, link)
    if (!shared.length) return e
    touched.push(e.id)
    return {
      ...e,
      fields: e.fields.map((f) => (f.key === "line" ? { ...f, value: withLink(f.value, title, url) } : f)),
      reasoning: [...e.reasoning, `You sent the link at ${at}; it shares ${shared.map((w) => `“${w}”`).join(", ")} with this line.`],
      evidence: [...e.evidence, `Link: ${title || url}`],
    }
  })
  if (touched.length) {
    return { plan: { ...plan, effects, trace: [...plan.trace, `Link sent at ${at} added to ${touched.length} waiting filing${touched.length === 1 ? "" : "s"}: ${url}`] }, touched, added: false }
  }
  if (!pointsBack(note)) return null
  const id = `${plan.id}-link${plan.effects.length}`
  const said = note.trim() ? `${note.trim()} ` : ""
  const added: Effect = {
    id,
    kind: "line",
    title: `Notes: ${title || url}`.slice(0, 80),
    reasoning: [`You sent this link at ${at}, after this card. No waiting filing shares its words, so it is one note of its own.`],
    evidence: [`Link: ${title || url}`],
    fields: [{ key: "line", label: "Line BIM files", type: "text", value: `note: ${said}— ${title ? `${title} ` : ""}${url}` }],
    status: "pending",
  }
  return { plan: { ...plan, effects: [...plan.effects, added], trace: [...plan.trace, `Link sent at ${at} added as a new note: ${url}`] }, touched: [id], added: true }
}

/** The newest Stream card still young enough for a link to be about it. */
export function newestStreamCard(plans: Record<string, ReportPlan>, order: string[], now: Date): ReportPlan | null {
  for (let i = order.length - 1; i >= 0; i--) {
    const plan = plans[order[i]!]
    if (!plan || !plan.id.startsWith("stream_")) continue
    const age = now.getTime() - Date.parse(plan.at)
    return age >= 0 && age <= LINK_BACK_MS ? plan : null
  }
  return null
}

/**
 * The chat door. Null leaves the line for the next lane (a plain link goes to Links). `peek` is for tests;
 * the app asks this Mac for the page title, and without it the path's words stand in.
 */
export async function tryLinkBack(
  text: string,
  now: Date,
  opts: { peek?: (url: string) => Promise<{ title: string } | null> } = {},
): Promise<{ text: string; route: string } | null> {
  const parsed = parseLinkMessage(text)
  // A Spotify link is a song for the week or month (`apply-period-song.ts`), never a note's link.
  if (!parsed || parsed.link.kind === "spotify") return null
  const store = useReportStore.getState()
  const card = newestStreamCard(store.plans, store.order, now)
  if (!card) return null
  const url = parsed.link.url
  const peeked = await (opts.peek ?? ((u: string) => peekLink(u)))(url).catch(() => null)
  const title = linkTitle(url, peeked?.title)
  const back = attachLink(card, url, title, parsed.note, now)
  if (!back) return null
  store.put(back.plan)
  const what = title ? `It is the ${title}.` : "I could not read the page, so the link goes in as it is."
  const where = back.added
    ? "Nothing waiting on the card above shares its words, so it is a new note at the end of that card."
    : `Added it to ${back.touched.length} waiting filing${back.touched.length === 1 ? "" : "s"} on the card above, so each filed note names it.`
  return { text: `${what} ${where} Nothing is filed until you accept.`, route: `STREAM · link onto card · ${peeked ? "page read" : "path read"} · code` }
}
