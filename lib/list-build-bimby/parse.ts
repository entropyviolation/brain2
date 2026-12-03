/**
 * lib/list-build-bimby/parse.ts — What a build line says (pure)
 *
 * A line that makes a list, an item type, items, or an attribute. Nothing here
 * touches a store. A line this does not claim returns null, and the lanes that
 * already file it (list-add, kitchen, countdown, grammar) still can.
 */

export const MAX_BUILD_ITEMS = 40

export type AttrKind = "string" | "number" | "boolean" | "datetime"

export interface BuildAttr {
  name: string
  type: AttrKind
}

export interface BuildPlan {
  listName: string | null
  /** `create` makes the list when it is missing. `use` requires one you already have. */
  listMode: "create" | "use" | null
  typeName: string | null
  titles: string[]
  attributes: BuildAttr[]
}

export type BuildRead = { ok: true; plan: BuildPlan } | { ok: false; say: string }

const LEAD = /^(?:please\s+)?(?:can you\s+|could you\s+|would you\s+)?(?:create|make|build|set up|add|give)\b/i
const POLITE = /^(?:please\s+)?(?:can you\s+|could you\s+|would you\s+)?/i

/** Spoken type word → the attribute type the lists UI stores. */
function attrKind(word: string | undefined): AttrKind {
  const w = (word ?? "text").toLowerCase()
  if (/number|numeric/.test(w)) return "number"
  if (/yes|bool|check/.test(w)) return "boolean"
  if (/date/.test(w)) return "datetime"
  return "string"
}

function tidy(raw: string | undefined): string | null {
  const name = (raw ?? "").replace(/^["']|["']$/g, "").replace(/[.!?,;:]+$/g, "").trim()
  if (!name || name.length > 80) return null
  if (/^(?:a|an|the|it|this|that|list|item|items|me)$/i.test(name)) return null
  return name
}

/** Keep a name they capitalized. A fully lowercase word becomes a type name. */
function typeCase(name: string): string {
  if (name !== name.toLowerCase()) return name
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function body(raw: string): string {
  return raw.replace(POLITE, "")
}

const COUNT_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
}

function parseCountToken(token: string): number | null {
  const digits = /^\d{1,4}$/.test(token) ? Number(token) : COUNT_WORDS[token.toLowerCase()]
  return Number.isFinite(digits) ? digits! : null
}

/**
 * The list name, and whether this line may make the list.
 * "list" at the end of "the Books list" is the word for the list, not part of the name.
 */
function readList(raw: string): { name: string; mode: "create" | "use" } | null {
  const b = body(raw)
  const ofList = /^(?:create|make|build|set up)\s+(?:me\s+)?(?:a\s+)?list\s+of\s+(\d{1,2}|[a-z]+)\s+([A-Za-z][\w-]*)/i.exec(b)
  if (ofList) {
    const noun = ofList[2]!
    if (/^(?:items?|things?|entries?|rows?)$/i.test(noun)) return null
    const name = typeCase(noun)
    if (!tidy(name)) return null
    return { name, mode: "create" }
  }
  const created = /^(?:create|make|build|set up)\s+(?:me\s+)?(?:a\s+|an\s+|the\s+)?(?:new\s+)?list\s+(?:called|named|titled)\s+([\s\S]+)$/i.exec(b)
  if (created) {
    const name = cutName(created[1])
    return name ? { name, mode: "create" } : null
  }
  const added = /^add\s+(?:\d+\s+)?items?\s+to\s+(?:the\s+)?(?:list\s+(?:called|named)\s+)?([\s\S]+)$/i.exec(b)
  if (added) {
    const name = cutName(added[1], true)
    return name ? { name, mode: "use" } : null
  }
  const given = /^give\s+(?:the\s+)?([\s\S]+?)\s+list\s+(?:a|an)\s+/i.exec(b)
  if (given) {
    const name = tidy(given[1])
    return name ? { name, mode: "use" } : null
  }
  const things = /^add\s+items?\s+[\s\S]+?\s+to\s+(?:the\s+)?(?:list\s+)?([\s\S]+)$/i.exec(b)
  if (things) {
    const name = tidy(things[1].replace(/\s+list$/i, ""))
    return name ? { name, mode: "use" } : null
  }
  return null
}

/** Quoted name, or words up to the next clause. */
function cutName(rest: string, stripListWord = false): string | null {
  const t = rest.trim()
  const q = /^(?:"([^"]+)"|'([^']+)')/.exec(t)
  const chunk = q ? (q[1] || q[2])! : (t.split(/\s+(?:with|titled|titles|of\s+type)\b|\s+and\s+give\b|\s+give\s+each\b|\s*\(|\s*\.\s+/i)[0] ?? "")
  const named = stripListWord ? chunk.replace(/\s+list$/i, "") : chunk
  return tidy(named)
}

function readType(raw: string): string | null {
  const quoted = /(?:new\s+)?item\s+type\s+(?:(?:called|named)\s+)?(?:"([^"]+)"|'([^']+)')/i.exec(raw)
  if (quoted) {
    const name = tidy(quoted[1] || quoted[2])
    return name ? typeCase(name) : null
  }
  const plain = /(?:new\s+)?item\s+type\s+(?:(?:called|named)\s+)?([A-Za-z][\w-]*)/i.exec(raw)
  if (plain && !/^(?:called|named|with|and)$/i.test(plain[1]!)) {
    const name = tidy(plain[1])
    return name ? typeCase(name) : null
  }
  const ofType = /\bof\s+type\s+(?:"([^"]+)"|'([^']+)'|([A-Za-z][\w-]*))/i.exec(raw)
  if (ofType) {
    const name = tidy(ofType[1] || ofType[2] || ofType[3])
    return name ? typeCase(name) : null
  }
  const shortType = /(?:,\s*|\bwith\s+)type\s+(?:"([^"]+)"|'([^']+)'|([A-Za-z][\w-]+))/i.exec(raw)
  if (shortType) {
    const name = tidy(shortType[1] || shortType[2] || shortType[3])
    if (name && !/^(?:attribute|field)$/i.test(name)) return typeCase(name)
  }
  return null
}

/** "each episode item" / "each Episode", only once an attribute was actually asked for. */
function readEachType(raw: string): string | null {
  const m = /\beach\s+([A-Za-z][\w-]*)\s+(?:items?\b|(?:a|an)\s+(?:text|string|number|numeric|yes|boolean|checkbox|date))/i.exec(raw)
  if (!m) return null
  if (/^(?:the|this|that|item|list|one|new|a|an)$/i.test(m[1]!)) return null
  const name = tidy(m[1])
  return name ? typeCase(name) : null
}

function readCount(raw: string): number | null {
  const withN = /(?:with|add)\s+(\d{1,4})\s+items?\b/i.exec(raw)
  if (withN) return Number(withN[1])
  const ofN = /^(?:create|make|build|set up)\s+(?:me\s+)?(?:a\s+)?list\s+of\s+(\d{1,2}|[a-z]+)\s+[A-Za-z]/i.exec(body(raw))
  if (ofN) return parseCountToken(ofN[1]!)
  return null
}

function pushAttr(out: BuildAttr[], kind: string | undefined, rawName: string | undefined): void {
  const name = tidy(rawName)
  if (!name || out.some((a) => a.name.toLowerCase() === name.toLowerCase())) return
  out.push({ name, type: attrKind(kind) })
}

function readAttributes(raw: string): BuildAttr[] {
  const out: BuildAttr[] = []
  const called = /(?:a|an)\s+(?:(text|string|words|note|number|numeric|yes\/no|yes or no|boolean|checkbox|date\/time|date time|datetime|date)\s+)?(?:type\s+)?attributes?\s+called\s+(?:"([^"]+)"|'([^']+)'|([A-Za-z][\w ]*?))(?=\s*(?:,|and\b|\.|$))/gi
  let m: RegExpExecArray | null
  while ((m = called.exec(raw))) {
    pushAttr(out, m[1], m[2] || m[3] || m[4])
    if (out.length >= 12) break
  }
  const fieldKind =
    "(?:(text|string|words|note|number|numeric|yes\\/no|yes or no|boolean|checkbox|date\\/time|date time|datetime|date)\\s+)?(?:type\\s+)?(?:field|attribute)s?\\s+(?:called\\s+)?"
  const fieldName = '(?:"([^"]+)"|\'([^\']+)\'|([A-Za-z][\\w ]*?))(?=\\s*(?:,|and\\b|\\.|$))'
  const withArticle = new RegExp(`(?:a|an)\\s+${fieldKind}${fieldName}`, "gi")
  const afterComma = new RegExp(`,\\s*(?:a\\s+)?${fieldKind}${fieldName}`, "gi")
  for (const re of [withArticle, afterComma]) {
    while ((m = re.exec(raw))) {
      pushAttr(out, m[1], m[2] || m[3] || m[4])
      if (out.length >= 12) break
    }
    if (out.length >= 12) break
  }
  return out
}

/** "episode 1 - episode 10" or "episode 1-10". `big` and `back` are refusals. */
function expandRange(clause: string): string[] | "big" | "back" | null {
  const s = clause.trim()
  const long = /^(.+?)\s+(\d+)\s*(?:-|–|—|\bto\b|\bthrough\b|\bthru\b)\s+(.+?)\s+(\d+)$/i.exec(s)
  if (long && long[1]!.trim().toLowerCase() === long[3]!.trim().toLowerCase()) {
    return span(long[1]!.trim(), Number(long[2]), Number(long[4]))
  }
  const short = /^(.+?)\s+(\d+)\s*(?:-|–|—)\s*(\d+)$/i.exec(s)
  if (short) return span(short[1]!.trim(), Number(short[2]), Number(short[3]))
  return null
}

function span(prefix: string, from: number, to: number): string[] | "big" | "back" {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return "back"
  if (to < from) return "back"
  if (to - from + 1 > MAX_BUILD_ITEMS) return "big"
  const titles: string[] = []
  for (let n = from; n <= to; n++) titles.push(`${prefix} ${n}`)
  return titles
}

function splitTitles(clause: string): string[] {
  return clause
    .split(/\s*,\s*|\s+\band\b\s+/i)
    .map((p) => tidy(p.replace(/^(?:and|&)\s+/i, "")))
    .filter((p): p is string => !!p)
}

function titlesClause(raw: string): string | null {
  const titled = /(?:temporary\s+titles?|titles?|titled)\s+([\s\S]+)$/i.exec(raw)
  if (titled) {
    return titled[1]!.split(/\s*\.\s*(?:give|add)\b|\s+(?:give|add)\s+(?:each|a|an|the)\b/i)[0]!.replace(/[.]+\s*$/, "").trim()
  }
  const withItems = /\bwith\s+items?\s+([A-Za-z"'][\s\S]+)$/i.exec(raw)
  if (withItems) {
    return withItems[1]!.split(/\s*\.\s*(?:give|add)\b|\s+(?:give|add)\s+(?:each|a|an|the)\b/i)[0]!.replace(/[.]+\s*$/, "").trim()
  }
  const added = /^add\s+items?\s+([\s\S]+?)\s+to\s+/i.exec(body(raw))
  if (added && !/^\d/.test(added[1]!.trim())) return added[1]!.trim()
  return null
}

function readTitles(raw: string, count: number | null, typeName: string | null): string[] | "big" | "back" {
  const clause = titlesClause(raw)
  if (clause) {
    const range = expandRange(clause)
    if (range) return range
    const parts = splitTitles(clause)
    if (parts.length > MAX_BUILD_ITEMS) return "big"
    if (parts.length) return parts
  }
  if (count == null) return []
  const word = (typeName ?? "item").toLowerCase()
  return Array.from({ length: count }, (_, i) => `${word} ${i + 1}`)
}

/**
 * The build this line asks for, a refusal when it asks for more than we will
 * add at once, or null when it is not a build.
 */
export function readBuild(text: string): BuildRead | null {
  const raw = text.trim().replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ")
  if (!raw || raw.length > 2000 || !LEAD.test(raw)) return null
  if (/^(?:what|how|when|why|who|where|which)\b/i.test(raw)) return null
  if (/^add\s+(?:this|that|it|these|those|them)\b/i.test(body(raw))) return null

  const list = readList(raw)
  const attributes = readAttributes(raw)
  const typeName = readType(raw) ?? (attributes.length ? readEachType(raw) : null)
  const count = readCount(raw)
  if (count != null && (count < 1 || count > MAX_BUILD_ITEMS)) {
    return { ok: false, say: `I can add up to ${MAX_BUILD_ITEMS} items in one line. Say a smaller number.` }
  }
  const titles = readTitles(raw, count, typeName)
  if (titles === "big") return { ok: false, say: `I can add up to ${MAX_BUILD_ITEMS} items in one line. Say a smaller number.` }
  if (titles === "back") return { ok: false, say: "That title range runs backward. Put the smaller number first." }

  const creatingType = /^(?:create|make|build|set up)\b/i.test(body(raw)) && /\bitem\s+type\b/i.test(raw)
  const namedType =
    !!typeName &&
    (attributes.length > 0 ||
      creatingType ||
      /\bitem\s+type\b|\bof\s+type\b/i.test(raw) ||
      /(?:,\s*|\bwith\s+)type\s+(?:"[^"]+"|'[^']+'|[A-Za-z])/i.test(raw))
  const namedList = !!list && (list.mode === "create" || titles.length > 0 || attributes.length > 0 || count != null)
  if (!namedList && !namedType) return null

  return {
    ok: true,
    plan: {
      listName: list?.name ?? null,
      listMode: list?.mode ?? null,
      typeName: namedType ? typeName : null,
      titles,
      attributes,
    },
  }
}
