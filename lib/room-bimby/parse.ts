/**
 * lib/room-bimby/parse.ts — The Room BIMBY's reads, pure
 *
 * A room checklist said in chat ("to do to clean kitchen: put clean dishes away, clean dishes, …") is read into
 * one room, a list of chores, and the ideas said with it. Each chore keeps its own words, cleaned of the talk
 * around them: "have to", "obv", "!!!!", "(asap but maybe after shower idk." become a title plus marks
 * (`urgent`, `later`, `note`). Ideas for getting unstuck ("try to put 30 things away", "as many as possible in
 * 5 minutes") are kept apart, because Tidy files them as stuck tasks, not chores.
 *
 * Also the asks ("what's left in the kitchen", "which rooms need sweeping", "cleaning lists") and the ticks
 * ("cleared the wooden table", "check off take out trash", "kitchen done 1, 3"). No stores, no models.
 */

import { capitalizeCloseNames } from "@/lib/close-names"

// ---------------------------------------------------------------- rooms

/** Room words people say, folded onto Tidy's default area ids. A room not here is a new area named as said. */
const ROOM_ALIASES: Record<string, string> = {
  kitchen: "kitchen",
  "living room": "living",
  livingroom: "living",
  lounge: "living",
  "family room": "living",
  den: "living",
  "front room": "living",
  bedroom: "bedroom",
  "my room": "bedroom",
  "my bedroom": "bedroom",
  bathroom: "bathroom",
  bath: "bathroom",
  restroom: "bathroom",
  entry: "entry",
  entryway: "entry",
  "front door": "entry",
  laundry: "laundry",
  "laundry room": "laundry",
}

/** Rooms that are not Tidy defaults but are said often enough to read without "clean" in front. */
const OTHER_ROOMS = ["office", "garage", "dining room", "closet", "balcony", "porch", "hallway", "hall", "basement", "attic", "patio", "yard", "car", "studio", "guest room", "pantry", "desk"]

const ROOM_WORDS = [...Object.keys(ROOM_ALIASES), ...OTHER_ROOMS].sort((a, b) => b.length - a.length)
const ROOM_ALT = ROOM_WORDS.map((w) => w.replace(/\s+/g, "\\s+")).join("|")

export function titleCase(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b([a-z])([a-z']*)/gi, (_m, a: string, b: string) => a.toUpperCase() + b.toLowerCase())
}

/** "living room" → `living`; "office" → `office`. The id a room is filed under in Tidy. */
export function roomKey(room: string): string {
  const said = room.toLowerCase().replace(/^(?:the|my)\s+(?=\w)/, (m) => (/^my\s+(?:room|bedroom)$/.test(room.toLowerCase()) ? m : "")).replace(/\s+/g, " ").trim()
  return ROOM_ALIASES[said] ?? said.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
}

export interface AreaLike {
  id: string
  name: string
}

/** The area a said room names: by alias id, then by name. Null when it is a new room. */
export function matchArea(room: string, areas: readonly AreaLike[]): AreaLike | null {
  const key = roomKey(room)
  const byId = areas.find((a) => a.id === key)
  if (byId) return byId
  const said = stemWords(room).join(" ")
  return areas.find((a) => stemWords(a.name).join(" ") === said || roomKey(a.name) === key) ?? null
}

// ---------------------------------------------------------------- words

const IRREGULAR: Record<string, string> = {
  swept: "sweep",
  took: "take",
  taken: "take",
  hung: "hang",
  put: "put",
  did: "do",
  done: "do",
  threw: "throw",
  thrown: "throw",
  made: "make",
  got: "get",
  clothes: "clothes",
  dishes: "dish",
  boxes: "box",
}

const STOP = new Set(["a", "an", "the", "my", "of", "to", "in", "on", "at", "and", "or", "all", "up", "off", "by", "with", "for", "from", "that", "this", "it", "some", "any", "i", "me"])

/** One word folded so "sweeping", "swept" and "sweep" meet, and "counters" meets "counter". */
export function stem(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z0-9]/g, "")
  if (IRREGULAR[w]) return IRREGULAR[w]!
  if (w.length > 5 && w.endsWith("ing")) return undouble(w.slice(0, -3))
  if (w.length > 4 && w.endsWith("ied")) return `${w.slice(0, -3)}y`
  if (w.length > 4 && w.endsWith("ed")) return undouble(w.slice(0, -2))
  if (w.length > 4 && /(?:sh|ch|x|ss)es$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1)
  return w
}

function undouble(w: string): string {
  // mopped → mopp → mop; organized → organiz → organize is left as organiz, which still meets "organize" below.
  if (/([bdgmnprt])\1$/.test(w)) return w.slice(0, -1)
  return w
}

/** Content words, stemmed. "organize"/"organized" both fold to "organiz". */
export function stemWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
    .map((w) => stem(w).replace(/e$/, ""))
    .filter(Boolean)
}

/** How much of `chore` the words in `said` cover, 0–1. */
export function coverage(said: string, chore: string): number {
  const have = new Set(stemWords(said))
  const want = [...new Set(stemWords(chore))]
  if (!want.length) return 0
  return want.filter((w) => have.has(w)).length / want.length
}

// ---------------------------------------------------------------- the checklist

export interface RoomChore {
  title: string
  /** asap, "!!!", "first", "most important". */
  urgent: boolean
  /** "at some point", "eventually", "not today". */
  later: boolean
  /** What was said beside it: "maybe after shower", "got the kit", "multiple times". */
  note?: string
}

export interface RoomIdea {
  /** As Tidy's stuck list takes it: `{n}` stands in for the count or the minutes. */
  title: string
  kind: "repeat" | "timed"
  n?: number
}

export interface RoomList {
  /** The room as said ("living room"). */
  room: string
  chores: RoomChore[]
  ideas: RoomIdea[]
}

const LEADS = [
  // "to do to clean living room:", "todo for cleaning the kitchen -", "things to do to tidy my bedroom:"
  String.raw`(?:(?:my|the)\s+)?(?:to[\s-]?do(?:\s+list)?|todo(?:\s+list)?|things\s+to\s+do|list|checklist|chores?)\s+(?:to|for)\s+(?:(?:deep[\s-]?)?clean(?:ing)?|tid(?:y|ying)|organiz(?:e|ing)|reset(?:ting)?)\s+(?:up\s+)?(?:the\s+|my\s+)?([a-z][a-z' ]{1,30}?)`,
  // "clean kitchen:", "to clean living room:", "cleaning the living room list:", "tidy bedroom to do:"
  String.raw`(?:to\s+|gotta\s+|need\s+to\s+)?(?:(?:deep[\s-]?)?clean(?:ing)?|tid(?:y|ying))\s+(?:up\s+)?(?:the\s+|my\s+)?([a-z][a-z' ]{1,30}?)(?:\s+(?:to[\s-]?do|todo|list|checklist|chores))?`,
  // "kitchen to do:", "living room cleaning list:", "bathroom chores:" — the room must be a room word here.
  String.raw`(?:the\s+|my\s+)?(${ROOM_ALT})\s+(?:cleaning\s+)?(?:to[\s-]?do(?:\s+list)?|todo|list|checklist|chores)`,
  // "cleaning list for the bathroom:", "chores for kitchen:"
  String.raw`(?:cleaning|chores?)\s+(?:list\s+|to[\s-]?do\s+)?(?:for\s+)?(?:the\s+|my\s+)?(${ROOM_ALT})`,
]
const HEADERS = LEADS.map((lead) => new RegExp(String.raw`^\s*${lead}\s*(?::|\s[-–—]\s|\n)\s*([\s\S]+)$`, "i"))

/** "idea for kitchen:", "ideas:", "idea -" — what follows is a way to start, not a chore. */
const IDEA_MARK = /\b(?:an?\s+)?ideas?(?:\s+(?:for|in)\s+(?:the\s+)?[a-z ]{2,20}?)?\s*:\s*/gi

function cleanPunct(s: string): string {
  return s.replace(/\s+/g, " ").replace(/^[\s,;.\-–—•*]+|[\s,;]+$/g, "").trim()
}

/**
 * The body cut into pieces: first at sentence ends (". " before a capital) and at an idea mark, then at commas,
 * semicolons and new lines outside parentheses. An open "(" that never closes runs to the end of its sentence.
 */
export function splitPieces(body: string): Array<{ text: string; idea: boolean }> {
  const out: Array<{ text: string; idea: boolean }> = []
  const marked = body.replace(IDEA_MARK, "\u0001")
  // A full stop before a lowercase word ends a sentence too ("… carl helps. repair grout"), unless it closes a
  // short form ("obv. multiple times", "misc. boxes").
  const sentences = marked.split(/(?<=[.!?])\s+(?=[A-Z])|(?<!\b(?:obv|misc|etc|approx|vs|e\.g|i\.e|no|st|min|mins|hr|hrs|pos|lb|lbs|oz)\.)(?<=[a-z0-9)]\.)\s+(?=[a-z])|\u0001/)
  // Which sentences began with an idea mark.
  let cursor = 0
  for (const sentence of sentences) {
    const at = marked.indexOf(sentence, cursor)
    const idea = at > 0 && marked[at - 1] === "\u0001"
    cursor = at + sentence.length
    let depth = 0
    let cur = ""
    for (const ch of sentence) {
      if (ch === "(") depth += 1
      if (ch === ")") depth = Math.max(0, depth - 1)
      if (depth === 0 && (ch === "," || ch === ";" || ch === "\n")) {
        out.push({ text: cur, idea })
        cur = ""
        continue
      }
      cur += ch
    }
    out.push({ text: cur, idea })
  }
  return out.map((p) => ({ ...p, text: cleanPunct(p.text.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, "")) })).filter((p) => p.text)
}

const DEFER = /\b(?:at\s+some\s+point|eventually|someday|some\s+day|(?:maybe\s+)?not\s+today|another\s+day|later\s+on|later\s+this\s+week|when\s+i\s+can)\b/i
const URGENT = /\b(?:asap|a\.s\.a\.p|first|right\s+away|urgent(?:ly)?|most\s+important|priority)\b|!{2,}/i
const FILLER = /\s*\b(?:obv(?:iously)?\.?|idk|lol|lmao|tbh|ugh|pls|please|like)\b\.?/gi
const REPEAT = /\b(?:many|multiple|several|a\s+few|a\s+couple(?:\s+of)?|lots\s+of|\d+|two|three)\s+times\b|\btwice\b|\bx\s?\d\b/i
const HEDGE = /\b(?:to\s+whatever\s+extent\s+(?:possible|i\s+can)|as\s+much\s+as\s+(?:possible|i\s+can)|amap|as\s+best\s+(?:as\s+)?i\s+can)\b/i
const LEAD_WORDS = /^(?:(?:i\s+)?(?:will\s+)?(?:have|need|got|gotta|must|should|want)\s+to\s+|gotta\s+|need\s+to\s+|must\s+|also\s+|then\s+|and\s+|finally\s+|definitely\s+)+/i

/** Past participles a passive chore is said with ("the trash area will have to be cleaned"). */
const PARTICIPLE: Record<string, string> = { swept: "sweep", done: "do", taken: "take", hung: "hang", put: "put", thrown: "throw", made: "make" }

function baseVerb(participle: string): string {
  const p = participle.toLowerCase()
  if (PARTICIPLE[p]) return PARTICIPLE[p]!
  if (p.endsWith("ied")) return `${p.slice(0, -3)}y`
  if (/(?:iz|at|ov|ip|ag|ur|ang|ud|ac)ed$/.test(p)) return p.slice(0, -1)
  if (/([bdgmnprt])\1ed$/.test(p)) return p.slice(0, -3)
  if (p.endsWith("ed")) return p.slice(0, -2)
  return p
}

/** "the trash area will have to be actually cleaned …" → "clean the trash area …". Anything else as said. */
function unpassive(text: string): string {
  const m = /^(.+?)\s+(?:will\s+)?(?:have|has|needs?|got)\s+to\s+(?:be|get)\s+(?:actually\s+|really\s+|properly\s+|fully\s+)?([a-z]+(?:ed|en)|swept|done|put|hung)\b(.*)$/i.exec(text)
  if (!m) return text
  return `${baseVerb(m[2]!)} ${m[1]!.trim().replace(/^the\b/i, "the")}${m[3] ?? ""}`
}

/** Verbs that take the thing before them when said alone ("partially collapse" after "clean wooden table"). */
const TAKES_OBJECT = new Set(["collapse", "fold", "move", "wipe", "clean", "clear", "organize", "sort", "empty", "dust", "flip", "polish", "disinfect", "scrub", "vacuum"])
const ADVERB = /^(?:partially|fully|completely|quickly|properly|really|half|then|also)$/i

function objectOf(title: string): string | null {
  const words = title.split(" ")
  if (words.length < 2) return null
  const rest = words.slice(1).join(" ").replace(/\s+(?:surfaces?|area|top|off)$/i, "").replace(/^(?:off|up|out|away)\s+/i, "")
  return rest || null
}

function sentenceCase(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text
}

/** One chore from one piece: the title in your words, plus the marks around it. */
export function readChore(piece: string, prev?: RoomChore): RoomChore | null {
  const notes: string[] = []
  let urgent = URGENT.test(piece)
  let later = false
  // Parentheses, closed or not, hold talk about the chore.
  let text = piece.replace(/\(([^)]*)\)?/g, (_m, inner: string) => {
    notes.push(inner)
    return " "
  })
  text = text.replace(/!+/g, " ")
  // "X but maybe not today but eventually" — the chore is X; the rest is said about it.
  const but = /\s+but\s+/i.exec(text)
  if (but && but.index > 0) {
    notes.push(text.slice(but.index + but[0].length))
    text = text.slice(0, but.index)
  }
  const hedge = HEDGE.exec(text)
  if (hedge) {
    notes.push(hedge[0])
    text = text.replace(HEDGE, " ")
  }
  const repeat = REPEAT.exec(text)
  if (repeat) {
    notes.push(repeat[0])
    text = text.replace(REPEAT, " ")
  }
  if (DEFER.test(text)) {
    later = true
    text = text.replace(DEFER, " ")
  }
  text = text.replace(FILLER, " ").replace(/\b(?:asap|a\.s\.a\.p)\b/gi, " ")
  text = cleanPunct(text).replace(/[.]+$/, "")
  text = unpassive(text.replace(LEAD_WORDS, ""))
  text = text.replace(LEAD_WORDS, "").replace(/\s+/g, " ").trim()
  if (!text || !/[a-z]/i.test(text)) return null

  // Notes: urgency and deferral read out of them, the rest kept as said.
  const kept: string[] = []
  for (const raw of notes) {
    for (const bit of raw.split(/\s+but\s+|;|\s*\.\s+/i)) {
      let b = bit
      if (URGENT.test(b)) urgent = true
      if (DEFER.test(b)) later = true
      b = b.replace(URGENT, " ").replace(DEFER, " ").replace(FILLER, " ").replace(/^\s*(?:maybe|and|or|but|obv)\s*$/i, "")
      b = cleanPunct(b).replace(/[.]+$/, "")
      if (b && /[a-z]/i.test(b) && !/^(?:maybe|but|and|or|hopefully)$/i.test(b)) kept.push(b)
    }
  }

  // "partially collapse" said right after "clean wooden table surface" collapses the wooden table.
  const words = text.split(" ")
  const verbAt = ADVERB.test(words[0] ?? "") ? 1 : 0
  const verb = (words[verbAt] ?? "").toLowerCase()
  if (prev && words.length === verbAt + 1 && TAKES_OBJECT.has(verb)) {
    const obj = objectOf(prev.title)
    if (obj) text = `${text} the ${obj.replace(/^the\s+/i, "")}`
  }

  const note = capitalizeCloseNames(kept.join("; "))
  return { title: sentenceCase(text), urgent, later, ...(note ? { note: sentenceCase(note) } : {}) }
}

/**
 * An idea for getting going, as Tidy's stuck list takes it. "try to put 30 things away" → repeat "Put {n} things
 * away" (30); "put as many things as pos in 5 minutes away" → timed, 5 minutes. Null when the piece is a chore.
 */
export function readIdea(piece: string): RoomIdea | null {
  let text = cleanPunct(piece.replace(/\([^)]*\)?/g, " ").replace(FILLER, " "))
    .replace(/^(?:or\s+|and\s+|maybe\s+)+/i, "")
    .replace(/^(?:try\s+(?:to\s+)?|attempt\s+to\s+)/i, "")
    .replace(/\bas\s+pos(?:s|sible)?\b/gi, "as possible")
    .replace(/[.]+$/, "")
  if (!text) return null
  const minutes = /\b(?:in|for)\s+(\d{1,3})\s*(?:min(?:ute)?s?|m)\b/i.exec(text)
  if (minutes) {
    const n = Number(minutes[1])
    text = text.replace(minutes[0], `${minutes[0].split(/\s+/)[0]} {n} minutes`)
    return { title: sentenceCase(text), kind: "timed", n }
  }
  const count = /\b(\d{1,3})\s+(?=(?:things|items|pieces|objects|dishes|clothes|pieces\s+of))/i.exec(text)
  if (count) {
    const n = Number(count[1])
    return { title: sentenceCase(text.replace(count[0], "{n} ")), kind: "repeat", n }
  }
  if (/\bas\s+many\b/i.test(text)) return { title: sentenceCase(text), kind: "repeat" }
  return null
}

/** True for a piece said in an idea's sentence that is still an idea ("or …", "try …", a count, minutes). */
function stillIdea(piece: string): boolean {
  return /^(?:or|try|maybe|attempt)\b/i.test(piece) || /\b\d+\s+(?:things|items|min(?:ute)?s?)\b|\bas\s+many\b/i.test(piece)
}

/** The whole checklist, or null when the line is not one. */
export function readRoomList(text: string): RoomList | null {
  for (const header of HEADERS) {
    const m = header.exec(text)
    if (!m) continue
    const room = m[1]!.trim().replace(/\s+/g, " ")
    // "clean up: …", "clean it:" and a run of words that is not a place are not rooms.
    if (!room || /^(?:up|it|this|that|out|stuff|everything|house)$/i.test(room) || room.split(" ").length > 3) continue
    const pieces = splitPieces(m[2]!)
    const chores: RoomChore[] = []
    const ideas: RoomIdea[] = []
    let inIdea = false
    let lastIdeaSentence = false
    for (const p of pieces) {
      if (p.idea !== lastIdeaSentence) inIdea = p.idea
      lastIdeaSentence = p.idea
      if (inIdea && stillIdea(p.text)) {
        const idea = readIdea(p.text)
        if (idea) {
          ideas.push(idea)
          continue
        }
      }
      inIdea = false
      const chore = readChore(p.text, chores[chores.length - 1])
      if (chore) chores.push(chore)
    }
    if (chores.length + ideas.length < 2) continue
    return { room, chores, ideas }
  }
  return null
}

// ---------------------------------------------------------------- asks

export type RoomAsk = { kind: "room"; room: string } | { kind: "all" } | { kind: "search"; query: string }

const ROOM_OR_FREE = String.raw`(?:the\s+|my\s+)?(${ROOM_ALT})`

/** "what's left in the kitchen", "kitchen list?", "which rooms need sweeping", "cleaning lists". */
export function readRoomAsk(text: string): RoomAsk | null {
  const t = text.trim().replace(/[?.!]+$/, "").trim()
  if (/^(?:(?:show|read|what(?:'s|\s+is|\s+are)?)\s+)?(?:(?:me|my|the)\s+)?(?:all\s+(?:the\s+|my\s+)?)?(?:cleaning\s+(?:lists?|to[\s-]?dos?)|rooms?\s+(?:lists?|to[\s-]?dos?)|chores?\s+by\s+room|whole\s+house(?:\s+list)?|what\s+rooms?\s+(?:need|still\s+need)\s+(?:cleaning|work|doing))$/i.test(t)) {
    return { kind: "all" }
  }
  if (/^(?:what|which)\s+rooms?\s+(?:need|still\s+need|have\s+left)(?:\s+(?:cleaning|work|doing))?$/i.test(t)) return { kind: "all" }
  const search =
    /^(?:which|what)\s+rooms?\s+(?:need|still\s+need|have|need\s+me\s+to)\s+(.{2,40})$/i.exec(t) ??
    /^where\s+(?:do|else\s+do|should)\s+i\s+(?:still\s+)?(?:need|have)\s+to\s+(.{2,40})$/i.exec(t) ??
    // "find" alone is too common ("find real tweezers"): it needs chores or rooms said.
    /^(?:find|search)\s+(?:chores?|rooms?)\s+(?:for|with|about|that\s+say)\s+(.{2,40})$/i.exec(t) ??
    /^(?:find|search(?:\s+for)?)\s+(.{2,40}?)\s+(?:in|across)\s+(?:all\s+)?(?:the\s+|my\s+)?(?:rooms?|house|chores|cleaning\s+lists?)$/i.exec(t) ??
    /^(?:any|which)\s+chores?\s+(?:with|about|for)\s+(.{2,40})$/i.exec(t)
  if (search) {
    const query = search[1]!.replace(/^(?:to\s+)?/, "").trim()
    if (query && !/^(?:cleaning|work|doing)$/i.test(query)) return { kind: "search", query }
  }
  const room =
    new RegExp(String.raw`^(?:what(?:'s|\s+is)\s+)?(?:left\s+|still\s+)?(?:on|in|for)\s+${ROOM_OR_FREE}(?:\s+(?:list|to[\s-]?do|checklist|chores))?$`, "i").exec(t) ??
    new RegExp(String.raw`^(?:what(?:'s|\s+is)\s+)?(?:left|still\s+left|still\s+to\s+do)\s+(?:on|in|for)\s+${ROOM_OR_FREE}(?:\s+(?:list|to[\s-]?do|checklist))?$`, "i").exec(t) ??
    new RegExp(String.raw`^(?:what(?:'s|\s+is)\s+on\s+|show\s+(?:me\s+)?|read\s+)?${ROOM_OR_FREE}\s+(?:cleaning\s+)?(?:list|to[\s-]?do|todo|checklist|chores)$`, "i").exec(t) ??
    new RegExp(String.raw`^what\s+(?:do|else\s+do)\s+i\s+(?:still\s+)?(?:need|have)\s+to\s+(?:do|clean)\s+(?:in|for)\s+${ROOM_OR_FREE}$`, "i").exec(t) ??
    new RegExp(String.raw`^how(?:'s|\s+is|\s+far\s+along\s+is)\s+${ROOM_OR_FREE}(?:\s+(?:going|coming\s+along|list))?$`, "i").exec(t)
  if (room) return { kind: "room", room: room[1]! }
  return null
}

// ---------------------------------------------------------------- ticks

export type RoomTick = { kind: "numbers"; room?: string; numbers: number[] } | { kind: "words"; room?: string; parts: string[] }

const PAST = /^(?:i\s+)?(?:just\s+)?(?:cleared|cleaned|swept|wiped|washed|sorted|gathered|moved|hung|put|took|organized|organised|emptied|dusted|vacuumed|mopped|scrubbed|folded|collapsed|fixed|repaired|did|tidied)\b/i

function roomPrefix(text: string): { room?: string; rest: string } {
  const m = new RegExp(String.raw`^\s*${ROOM_OR_FREE}\s*(?::|[-–—])?\s*`, "i").exec(text)
  if (m && m.index === 0 && /:|[-–—]|\bdone\b/i.test(text.slice(m[0].length - 2, m[0].length + 6))) return { room: m[1], rest: text.slice(m[0].length) }
  return { rest: text }
}

function numbersIn(text: string): number[] | null {
  const t = text.replace(/\b(?:and|&)\b/gi, ",").replace(/#/g, "")
  if (!/^[\d,\s]+$/.test(t)) return null
  const ns = t.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n > 0)
  return ns.length ? ns : null
}

/**
 * A line that says chores are done. Numbers ("done 1, 3", "kitchen: 2 done") point at the last list BIM showed.
 * Words need a done word or a past-tense chore verb ("cleared the wooden table"); the run decides whether the
 * words name a chore closely enough to tick it.
 */
export function readRoomTick(text: string): RoomTick | null {
  const raw = text.trim().replace(/[.!]+$/, "")
  if (/\?$/.test(raw) || raw.length > 240) return null
  const { room, rest } = roomPrefix(raw)
  // "Done with shower", "finished putting dishes away …" are activity stops, the grammar lane's, unless a room is said.
  if (!room && /^(?:i\s+)?(?:just\s+)?(?:done\s+(?:with\s+|[a-z]+ing\b)|finished\b)/i.test(rest)) return null
  const done = /^(?:done|did|finished|checked\s+off|check\s+off|cross\s+off|crossed\s+off|tick\s+off|ticked\s+off|mark(?:ed)?(?:\s+as)?\s+done)\s*:?\s*(.+)$/i.exec(rest) ?? /^(.+?)\s*(?:[-–—:]\s*)?(?:done|finished|checked\s+off|crossed\s+off)$/i.exec(rest)
  if (done) {
    const body = done[1]!.trim()
    const numbers = numbersIn(body)
    if (numbers) return { kind: "numbers", ...(room ? { room } : {}), numbers }
    return { kind: "words", ...(room ? { room } : {}), parts: splitDone(body) }
  }
  if (PAST.test(rest)) return { kind: "words", ...(room ? { room } : {}), parts: splitDone(rest) }
  return null
}

function splitDone(body: string): string[] {
  return body
    .split(/\s*(?:,|;|\band\s+(?:also\s+)?(?=[a-z]+(?:ed|ept|ook|ut|ung|id)\b)|\bthen\b|\balso\b)\s*/i)
    .map((s) => s.replace(/^(?:i\s+)?(?:just\s+)?(?:finished\s+)?(?:with\s+)?/i, "").trim())
    .filter((s) => s.length > 1)
}
