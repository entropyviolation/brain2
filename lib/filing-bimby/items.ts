/**
 * lib/filing-bimby/items.ts — The Items lane: people, projects, products, and Brain2 ideas and bugs (pure)
 *
 * - A project the line names with a must gets a dated note ("must finish 2026-12-04").
 * - "Enjoying this new bim ios interface" is a positive note on Brain2, tied to the build in use.
 * - "got this new X thing to try" is a product to try, tied to the shop on the trail; if an errand
 *   from earlier today is still open ("need a new charger"), BIM asks whether this closes it.
 * - Brain2 talk becomes ideas and bugs. An idea that matches an item you already have (the home server
 *   plan) is a note on it, never a second item. Ideas said together are linked.
 */

import { atSay, file, itemAsKnown, namesUp, type Scan } from "./scan"
import { findFiled } from "./thread"
import { capFirst, dayKey } from "./words"

interface Concept {
  id: string
  test: RegExp
  title: string
  kind: "idea" | "bug"
  /** Items you may already have that this joins instead. */
  joins?: RegExp
  links?: string[]
  note?: string
}

/** Brain2's own words for its own parts. A clause that says one of these is an idea or bug about it. */
const CONCEPTS: Concept[] = [
  { id: "server", test: /\b(?:ollama|model|llm)\s+server\b.*\b(?:on\s+all\s+the\s+time|always\s+on|24\/7|running\s+all\s+the\s+time)|\b(?:host|run)\s+the\s+(?:ollama\s+)?server\b|\balways[-\s]on\b.*\bserver\b/i, title: "Always-on Ollama server", kind: "idea", joins: /\b(?:mac\s+mini|home\s+server|always[-\s]on|oracle\s+relay)\b/i },
  { id: "self-improve", test: /\b(?:llms?|models?)\b.*\b(?:improve|refine|better)\b.*\b(?:code|pipelines?|routing|detection|offline)\b|\bself[-\s]improving\b/i, title: "LLMs improve the offline routing and extraction code", kind: "idea", note: "So the app keeps getting better even when no model is on. Learn signals from your own data first.", links: ["Always-on Ollama server"] },
  { id: "multi-user", test: /\banyone\s+can\s+use\s+it\b|\bnot\s+just\s+me\b|\bother\s+people\s+(?:can\s+)?use\b|\bmulti[-\s]?user\b/i, title: "Multi-user: anyone can use it", kind: "idea", links: ["LLMs improve the offline routing and extraction code"] },
  { id: "fan-out", test: /\bfan[-\s]?out\b.*\b(?:whenever|always|every|used)\b/i, title: "Always fan out multi-part lines", kind: "idea" },
  { id: "sliders", test: /\b(?:sliders?|switch(?:es)?|dials?|toggles?)\b.*\b(?:himself|itself|bim|its\s+own)\b|\b(?:bim|it)\b.*\badd\s+(?:its\s+own\s+)?(?:sliders?|switch(?:es)?)\b/i, title: "BIM can add its own sliders and switches", kind: "idea", links: ["Always fan out multi-part lines"] },
  { id: "dial", test: /\blog\b.*\b(?:vs\.?|versus|or|towards?)\b.*\bchat\b/i, title: "Log ↔ chat dial", kind: "idea", note: "Default: file quietly, talk when you ask something or when something is urgent.", links: ["BIM can add its own sliders and switches"] },
  { id: "spell-click", test: /\b(?:spell\s*check|spellcheck|click\s+(?:noise|sound))\b.*\b(?:not\s+(?:going|working)|broken|gone|fail)/i, title: "BIM iOS: spellcheck and click sound fail when the Mac is off", kind: "bug", links: ["Always-on Ollama server"] },
]

const WISH = /\b(?:how\s+can|should|want|wanna|kinda\s+want|would\s+be\s+(?:really\s+)?cool|make\s+sure|needs?\s+to|able\s+to|how\s+can\s+i|thinking\s+about)\b/i

/** Where a link to another concept lands: the item made for it today, or the item it joined. */
function linkTarget(scan: Scan, title: string, found: Set<string>): string | null {
  const concept = CONCEPTS.find((x) => x.title === title)
  const joined = concept?.joins ? scan.ctx.items.find((it) => concept.joins!.test(it.title)) : undefined
  if (joined) return joined.title
  if (concept && found.has(concept.id)) return title
  if (scan.ctx.items.some((it) => it.title === title)) return title
  return findFiled(scan.ctx.thread, new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)) ? title : null
}

function readBrain2(scan: Scan): void {
  const found = new Set<string>()
  scan.clauses.forEach((c, i) => {
    for (const k of CONCEPTS) {
      if (found.has(k.id) || !k.test.test(c)) continue
      if (k.kind === "idea" && !WISH.test(c) && !WISH.test(scan.clauses[i - 1] ?? "")) continue
      found.add(k.id)
      const joins = k.joins ? scan.ctx.items.find((it) => k.joins!.test(it.title)) : undefined
      if (joins) {
        file(scan, { lane: "items", title: `${joins.title}: joins it ("${k.title}"), no duplicate`, file: { as: "note", title: joins.title, note: `${k.title}: ${capFirst(namesUp(scan, c))}.` }, why: `You already have "${joins.title}".`, source: c }, i)
      } else {
        const links = (k.links ?? []).map((l) => linkTarget(scan, l, found)).filter((l): l is string => !!l)
        file(scan, { lane: "items", title: `Brain2 ${k.kind}: ${k.title}${links.length ? `, linked to ${links.map((l) => `"${l}"`).join(", ")}` : ""}`, file: { as: "item", title: k.title, list: k.kind === "bug" ? "Brain2 bugs" : "Brain2", note: [k.note, `You said: ${capFirst(namesUp(scan, c))}`].filter(Boolean).join(" "), ...(links.length ? { links } : {}) }, why: k.kind === "bug" ? "A part of Brain2 that is not working." : "A wish for Brain2.", source: c }, i)
      }
      if (k.id === "dial") scan.facts.dial = true
      if (k.kind === "bug") scan.facts.bug = k.title
      else scan.facts.ideas = [...(scan.facts.ideas ?? []), k.title]
    }
  })
  // Multi-user links to the first sign of it: someone else's login trouble today.
  if (found.has("multi-user")) {
    const login = findFiled(scan.ctx.thread, /\blogin\b/i, ["todo"])
    const f = scan.filings.find((x) => x.file?.title === "Multi-user: anyone can use it")
    if (login?.file && f?.file) {
      f.file.links = [...(f.file.links ?? []), login.file.title]
      f.title += `, and to "${login.file.title}" (your first multi-user signal)`
    }
  }
  // Enjoying the build in use.
  const enjoy = /\benjoying\s+(?:this\s+|the\s+)?(?:new\s+)?(.+?)(?:\)|$)/i.exec(scan.text)
  if (enjoy && /\b(?:bim|brain2|app|ios|interface|screen)\b/i.test(enjoy[1]!)) {
    const what = namesUp(scan, enjoy[1]!.replace(/\binterface\b/i, "screen"))
    file(scan, { lane: "items", title: `Brain2, ${what}: note "Enjoying it"`, file: { as: "note", title: "Brain2", list: "Projects", note: `${capFirst(what)}: enjoying it (${dayKey(scan.ctx.now)}). A positive signal on the build in use.` }, why: "A good word about the app is a signal tied to this build.", source: enjoy[0] })
  }
}

/** A project the line names with a must: a dated note. */
function readProjects(scan: Scan): void {
  if (!scan.facts.must) return
  const known = itemAsKnown(scan, scan.facts.must) ?? scan.ctx.items.find((i) => new RegExp(`\\b${i.title}\\b`, "i").test(scan.text))?.title
  if (!known) return
  file(scan, { lane: "items", title: `${known}: note "must finish ${dayKey(scan.ctx.now)}". Its open tasks come up.`, file: { as: "note", title: known, note: `Must finish ${dayKey(scan.ctx.now)}.` }, why: `${known} is a project you have, named with a must.`, source: scan.facts.must })
  // The person with the trouble gets a note too.
  const login = scan.filings.find((f) => f.file?.as === "todo" && /\blogin\b/i.test(f.file.title))
  const who = login?.file?.links?.find((l) => scan.people.includes(l))
  if (who) file(scan, { lane: "items", title: `${who}: note "can't log into Brain2", linked to his account`, file: { as: "note", title: who, note: `Couldn't log into Brain2 on ${dayKey(scan.ctx.now)}.`, links: ["Brain2"] }, why: "The login trouble is theirs.", source: login!.file!.title })
}

/** "got this new X thing to try after hearing people in line ask about it". */
function readProduct(scan: Scan): void {
  scan.clauses.forEach((c, i) => {
    const m = /\bgot\s+(?:this|a|some)\s+(?:new\s+)?([a-z0-9]+)\s+(?:thing|product|stuff|one)\s+to\s+try\b/i.exec(c) ?? /\bgot\s+(?:this|a|some)\s+new\s+([a-z0-9]+(?:\s+[a-z0-9]+)?)\s+to\s+try\b/i.exec(c)
    if (!m) return
    const what = m[1]!.toUpperCase().length <= 5 ? m[1]!.toUpperCase() : capFirst(m[1]!)
    const trail = scan.filings.filter((f) => f.line?.startsWith("transit: ")).map((f) => f.line!.replace(/^transit: /, "").replace(/\s+at\s+.*$/, ""))
    const cannabis = /\b(?:thc|thcv|cbd|cbn|cart|edible|preroll|pre-roll|flower|indica|sativa)\b/i.test(c)
    const shop = trail.find((p) => (cannabis ? /\b(?:greens?|dispensary|cannabis|farms?|collective)\b/i : /./).test(p))
    const heard = /\bhearing\s+(.+?)\s+(?:asking|talking)\s+about\s+it\s+(?:in\s+line)?/i.exec(c) ? "You heard people in line asking about it." : ""
    const title = `${what} product${shop ? ` (${shop})` : ""}`
    file(scan, { lane: "items", title: `New item: ${title}, to try. Rate it later.`, file: { as: "item", title, list: "To try", note: [heard, "To try; rate it later."].filter(Boolean).join(" "), ...(shop ? { links: [shop] } : {}) }, why: '"to try" is a thing to try and rate.', source: c }, i)
    // An errand for something like it, still open from earlier today.
    const errand = findFiled(scan.ctx.thread, /^Get a new\b/i, ["todo"])
    // An open errand from earlier today may be what was just got. Asked, never assumed: "No" keeps it open.
    if (errand?.file) {
      const thing = errand.file.title.replace(/^Get a new\s+/i, "")
      file(scan, { lane: "lists", title: `Close "${errand.file.title}" (${atSay(errand.entry.at)})? Is the ${what} thing the ${thing}?`, file: { as: "close", title: errand.file.title, note: `Got: ${title}.` }, why: `You needed a ${thing} today and just got a ${what} product.`, source: c, back: errand.file.title })
      scan.choices.push({ label: "Yes, mark it got", text: `done: ${errand.file.title}` }, { label: `No, still need a ${thing}`, text: `still need a ${thing}` })
      scan.facts.backs = [...(scan.facts.backs ?? []), `Is the ${what} thing the ${thing}? Mark it got?`]
    }
  })
}

export function readItems(scan: Scan): void {
  readProduct(scan)
  readBrain2(scan)
  readProjects(scan)
}
