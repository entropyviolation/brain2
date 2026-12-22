/**
 * lib/item-show-bimby/read.ts — Whether a BIM line asks to open one item's card (pure)
 *
 * "can you pull up the item card for Brain2? the concept of brain2? Brain2 a computer project among many other things"
 * is a request to open that item, not a question about what BIM can do.
 */

export interface ItemAsk {
  /** Titles the line names, best first. */
  names: string[]
  /** A built-in type id when the line says one ("computer project" → `computer-project`). */
  typeId?: string
  /**
   * The line is clearly about an item card (or a named type / "the concept of").
   * Without this, the lane only takes the line when a name is already an item's exact title.
   */
  must: boolean
  /** The line asks for a page ("the brain2 operations page"), not the item popup. */
  page?: boolean
}

const LEAD = /^(?:(?:hey|hi|ok(?:ay)?|so|also|and|but|wait|quick question|question)\b[\s,:-]*)*(?:bim\b[\s,:-]*)?/i

const OPEN =
  /^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:pull up|bring up|open|show(?: me)?|get(?: me)?|see|find)\b/i
/** "Show Ada from the graph" still opens the card. "Summarize Ada from the graph" is a summary (`lib/record-summary/`). */
const GRAPH = /\s*\b(?:from|on|in)\s+(?:the\s+|my\s+)?(?:memory\s+)?graph\b/i

const CARD = /\b(?:item cards?|item popups?|item details?|detail cards?)\b/i
const CONCEPT = /\b(?:the )?concept of\b/i
/** "the brain2 operations page": a page to go to. 2026-12-06: "page" was read as part of the name. */
const PAGE = /\b(?:page|view|screen|tab|workspace|dashboard|detail view)\b/i

const TYPE_PHRASES: { re: RegExp; id: string }[] = [
  { re: /\bcomputer[-\s]?projects?\b/i, id: "computer-project" },
  { re: /\boperations?\b/i, id: "operation" },
  { re: /\bnotes?\b/i, id: "note" },
  { re: /\bbooks?\b/i, id: "book" },
  { re: /\bfilms?\b/i, id: "film" },
]

const NAME_FILLER = new Set(
  `the a an my your this that those these item items card cards popup popups detail details concept concepts called named titled for among many other things stuff thing please can you could would pull up bring open show get see find and or whatever`.split(
    " ",
  ),
)

function cleanName(raw: string): string {
  return raw
    .replace(/[?"“”]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    // "Pull up the Sea-Glass merch operation." kept the stop: the miss said "called Sea-Glass merch.." (2026-12-09).
    .replace(/[.!,;:]+$/, "")
    .trim()
}

function addName(names: string[], raw: string): void {
  const n = cleanName(raw)
    .split(" ")
    .filter((w) => w && !NAME_FILLER.has(w.toLowerCase()))
    .join(" ")
  if (n.length >= 2 && !names.some((had) => had.toLowerCase() === n.toLowerCase())) names.push(n)
}

/** Read one line, or null when it is not asking to open an item. */
export function readItemAsk(raw: string): ItemAsk | null {
  const text = raw.replace(/\r\n/g, "\n").trim().replace(LEAD, "").replace(/\s+/g, " ")
  if (!text || text.length > 400) return null
  if (/\n/.test(text)) return null
  // A list to show belongs to list-show ("pull up my shopping list").
  if (/\blists?\b/i.test(text) && !CARD.test(text)) return null
  const opened = OPEN.test(text)
  const card = CARD.test(text)
  // "the concept of X" opens X only with an open word or a card, or as the whole line ("the concept of brain2?").
  // Inside an idea sentence it is a thought, not a request (2026-12-21): "I love the concept of a slow morning, idea
  // for a ritual" opened a card.
  const concept = CONCEPT.test(text) && (opened || card || /^(?:the\s+)?concept of\s+[^.?!,;]{1,60}[?.!]*$/i.test(text))
  const type = TYPE_PHRASES.find((p) => p.re.test(text))
  const page = PAGE.test(text)
  const graph = GRAPH.test(text)
  if (!opened && !card && !concept) return null

  const names: string[] = []
  const forName = /\b(?:item card|item popup|item detail|card|item|project)\s+for\s+([^?.,;]+)/i.exec(text)
  if (forName) addName(names, forName[1]!)
  const ofName = /\bconcept of\s+([^?.,;]+)/i.exec(text)
  if (ofName) addName(names, ofName[1]!)
  const called = /\b(?:called|named|titled)\s+([^?.,;]+)/i.exec(text)
  if (called) addName(names, called[1]!)
  for (const m of text.matchAll(/["“]([^"”]{2,80})["”]/g)) {
    const quoted = m[1]!
    if (!TYPE_PHRASES.some((p) => p.re.test(quoted))) addName(names, quoted)
  }

  let rest = text
  if (opened) rest = rest.replace(OPEN, " ")
  rest = rest.replace(CARD, " ").replace(CONCEPT, " ").replace(GRAPH, " ")
  if (page) rest = rest.replace(new RegExp(PAGE.source, "gi"), " ")
  for (const p of TYPE_PHRASES) rest = rest.replace(p.re, " ")
  addName(names, rest)

  if (!names.length) return null
  return {
    names,
    ...(type ? { typeId: type.id } : {}),
    must: card || concept || graph || !!type || /\b(?:pull up|bring up)\b/i.test(text),
    ...(page ? { page: true } : {}),
  }
}
