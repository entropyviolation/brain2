/**
 * lib/gardener/same.ts — Two to-dos that say the same thing in different words
 *
 * Pure. "Ada passport stuff" and "help Ada with the paperwork for her passport" are one to-do. `comparePair` reads
 * the words that name the thing (verbs like "finish" and filler are weak, plurals and one typo fold together):
 * - `same`: everything the shorter one names is in the longer one, and the longer adds little. Code is sure.
 * - `maybe`: they share a telling word but each adds something. A model's yes (`judge.ts`) makes it a merge only when
 *   the two are also `close`; a small model says yes too easily to be the only judge.
 * - `no`: nothing telling in common, or each names something the other does not ("text Ada" / "text Carl").
 * Never one thing: two proper names that differ ("Museum of Art" / "Museum of Modern Art"), two steps of one
 * pipeline ("Cover — draft" / "Cover — upload"), two lines that only share a project's name.
 * `homesOf` says which project a step belongs to, so "Launch" in one project is never merged with "Launch" in another.
 */
import { wordsAlike } from "@/lib/follow-through/tidy-read"
import { contentWords } from "@/lib/follow-through/read"
import { OP_REL, isOperation } from "@/lib/operations"
import type { Task } from "@/lib/types"
import { titleOf } from "./shared"

export type PairReading = "same" | "maybe" | "no"

/** What the model said about a `maybe` pair. */
export type PairVerdict = "same" | "related" | "different"

/** Verbs and fillers that never say which thing a to-do is about. */
const WEAK = new Set(
  "make get finish start create put take set check need want have buy order help figure find look plan totally actually fully completely also back everything all both new another next now rn asap today soon include which what when where how who why he she they his her him them we us you me dont don't until before after because cause but if or not no yes please again since while mean means use thing awesome cute hella gear ass shit out way into de la el en los las del".split(" "),
)
const PEOPLE = new Set(["everyone", "everybody", "people", "ppl", "folks"])
/** Verbs that are the whole act: two to-dos that share only one of these are not the same. */
const ACT = new Set("call text email send write read watch eat drink clean tidy wash cook pay book work do go see meet tell ask reply upload download post fix sort update build design draw mockup launch refine redesign".split(" "))

const fold = (w: string) => (PEOPLE.has(w) ? "people" : w.length > 2 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)

/** Accents off, so "idées" is one word and not the scrap "id". */
const plain = (title: string) => title.normalize("NFD").replace(/\p{M}/gu, "")

/** The words that say which thing, folded. */
export function thingWordsOf(title: string): string[] {
  return [...new Set(contentWords(plain(title)).filter((w) => !WEAK.has(w)).map(fold))].filter((w) => w.length > 1 && !WEAK.has(w))
}

/** The words of `title` as they were typed, for the reason line ("video", not its folded form). */
function asTyped(title: string, shared: readonly string[]): string[] {
  const raw = title.split(/[^\p{L}\p{N}'’]+/u).filter(Boolean)
  const want = new Set(shared)
  return [...new Set(raw.filter((w) => thingWordsOf(w).some((x) => want.has(x))).map((w) => w.toLowerCase()))]
}

const numbersOf = (title: string) => (title.match(/\d+/g) ?? []).sort().join(",")
/** "a, b, c and d", "a; b": several to-dos in one line. Merging one of them into it would lose the line. */
const compound = (title: string) => title.split(/;|\n/).filter((p) => thingWordsOf(p).length).length > 1 || title.split(/,|\band\b/i).filter((p) => thingWordsOf(p).length).length > 2

/** A proper name: two or more telling words, every one with a capital, not a line in all capitals. */
function properName(title: string): boolean {
  const words = title.split(/[^\p{L}\p{N}'’]+/u).filter((w) => thingWordsOf(w).length)
  return words.length >= 2 && title !== title.toUpperCase() && words.every((w) => /^\p{Lu}/u.test(w))
}

/** "Cover — draft" → ["cover", "draft"]. */
function stage(title: string): [string, string] | null {
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title.trim())
  return m ? [m[1]!.toLowerCase().trim(), m[2]!.toLowerCase().trim()] : null
}

export interface PairRead {
  reading: PairReading
  /** Folded words both say. */
  shared: string[]
  /** How many of those name a thing, not an act ("text", "fix") or an everyday word. */
  telling: number
  /** A `maybe` near enough that a model's yes is believed. */
  close: boolean
}

interface Read {
  title: string
  words: string[]
}

function compareRead(a: Read, b: Read, common: ReadonlySet<string>, projects: readonly ReadonlySet<string>[]): PairRead {
  const [small, large] = a.words.length <= b.words.length ? [a.words, b.words] : [b.words, a.words]
  const shared = small.filter((w) => large.includes(w))
  const no: PairRead = { reading: "no", shared, telling: 0, close: false }
  const telling = shared.filter((w) => !ACT.has(w) && !common.has(w))
  if (!shared.length || (!telling.length && shared.length < 2)) return no
  // Both are about one project; that alone does not make them one to-do.
  if (projects.some((p) => shared.every((w) => p.has(w)) || p.has(shared.join("")))) return no
  const na = numbersOf(a.title)
  const nb = numbersOf(b.title)
  if (na && nb && na !== nb) return no
  const sa = stage(a.title)
  const sb = stage(b.title)
  if (sa && sb && sa[0] === sb[0] && sa[1] !== sb[1]) return no
  const onlySmall = small.length - shared.length
  const extra = large.length - shared.length
  if ((onlySmall || extra) && properName(a.title) && properName(b.title)) return no
  const several = compound(a.title) || compound(b.title)
  if (onlySmall === 0 && shared.length >= 2 && extra <= 2 && !several) return { reading: "same", shared, telling: telling.length, close: true }
  return { reading: shared.length / small.length >= 0.5 ? "maybe" : "no", shared, telling: telling.length, close: !several && shared.length >= 2 && onlySmall <= 1 && extra <= 3 }
}

export function comparePair(a: string, b: string, common: ReadonlySet<string> = new Set(), projects: readonly string[] = []): PairRead {
  const words = sameSpelling([thingWordsOf(a), thingWordsOf(b)])
  return compareRead({ title: a, words: words[0]! }, { title: b, words: words[1]! }, common, projects.map((p) => new Set(thingWordsOf(p))))
}

/** One spelling per word across every title, so "chrsitmas" and "christmas" compare as one word. */
function sameSpelling(titles: readonly string[][]): string[][] {
  const count = new Map<string, number>()
  for (const words of titles) for (const w of words) count.set(w, (count.get(w) ?? 0) + 1)
  // The commoner spelling wins; only words that start alike are compared.
  const by = new Map<string, string[]>()
  const to = new Map<string, string>()
  for (const [w] of [...count].sort((x, y) => y[1] - x[1])) {
    const row = by.get(w[0]!) ?? by.set(w[0]!, []).get(w[0]!)!
    const kept = w.length < 5 ? undefined : row.find((k) => wordsAlike(k, w))
    if (kept) to.set(w, kept)
    else row.push(w)
  }
  return titles.map((words) => [...new Set(words.map((w) => to.get(w) ?? w))])
}

/** Item id → ids of the projects or parents it is a step of. */
export function homesOf(tasks: readonly Task[]): Map<string, Set<string>> {
  const homes = new Map<string, Set<string>>()
  const add = (child: string, parent: string) => (homes.get(child) ?? homes.set(child, new Set()).get(child)!).add(parent)
  for (const t of tasks) {
    if (t.stepOf) add(t.id, String(t.stepOf))
    if (t.parentTaskId) add(t.id, t.parentTaskId)
    for (const l of t.links ?? []) {
      if (l.relation === OP_REL.hasPhase || l.relation === OP_REL.hasPart) add(l.targetId, t.id)
      if (l.relation === OP_REL.phaseOf || l.relation === OP_REL.partOf) add(t.id, l.targetId)
    }
  }
  return homes
}

/** Steps of two different projects, or an item and its own parent: never one thing. */
export function apart(a: string, b: string, homes: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  const ha = homes.get(a)
  const hb = homes.get(b)
  if (ha?.has(b) || hb?.has(a)) return true
  return !!ha?.size && !!hb?.size && ![...ha].some((x) => hb.has(x))
}

/** A plain open to-do a rewording can be merged into. Projects, logs and typed records are left alone. */
export function isPlainTodo(t: Task): boolean {
  return t.type === "task" && !isOperation(t) && !t.completed && !t.secret && !t.loggedAction && !t.isRepeated && !t.stepOf && !t.parentTaskId
}

export interface Reworded {
  a: Task
  b: Task
  /** What both say, as you typed it. */
  shared: string[]
  reading: "same" | "maybe"
  telling: number
  close: boolean
}

/** The key a model verdict is kept under. An edited title is a new question. */
export function pairKey(a: Task, b: Task): string {
  return [a, b].map((t) => `${t.id}~${titleOf(t).toLowerCase().trim()}`).sort().join("|")
}

const madeAt = (t: Task) => (t.createdAt ? new Date(t.createdAt).getTime() || 0 : 0)

/** Every pair of open to-dos that may be one to-do said twice: surest first, then the ones you said lately. */
export function rewordedPairs(tasks: readonly Task[]): Reworded[] {
  const todos = tasks.filter(isPlainTodo)
  const spelled = sameSpelling(todos.map((t) => thingWordsOf(titleOf(t))))
  const open = todos.map((t, i) => ({ t, title: titleOf(t), words: spelled[i]! }))
  const projects = tasks.filter((t) => isOperation(t)).map((t) => new Set(thingWordsOf(titleOf(t)))).filter((p) => p.size)
  // Only to-dos that share a word can match, so walk the words instead of every pair.
  const holding = new Map<string, number[]>()
  open.forEach((o, i) => o.words.forEach((w) => (holding.get(w) ?? holding.set(w, []).get(w)!).push(i)))
  const cap = Math.max(6, Math.round(open.length * 0.03))
  const common = new Set([...holding].filter(([, at]) => at.length > cap).map(([w]) => w))
  const homes = homesOf(tasks)
  const seen = new Set<number>()
  const out: Reworded[] = []
  for (const [w, at] of holding) {
    if (common.has(w)) continue
    for (let x = 0; x < at.length; x++) for (let y = x + 1; y < at.length; y++) {
      const key = at[x]! * open.length + at[y]!
      if (seen.has(key)) continue
      seen.add(key)
      const a = open[at[x]!]!
      const b = open[at[y]!]!
      if (a.title.toLowerCase().trim() === b.title.toLowerCase().trim()) continue
      const { reading, shared, telling, close } = compareRead(a, b, common, projects)
      if (reading === "no" || apart(a.t.id, b.t.id, homes)) continue
      out.push({ a: a.t, b: b.t, shared: asTyped(a.title, shared).length ? asTyped(a.title, shared) : shared, reading, telling, close })
    }
  }
  const newest = (p: Reworded) => Math.max(madeAt(p.a), madeAt(p.b))
  return out.sort((x, y) => Number(y.reading === "same") - Number(x.reading === "same") || Number(y.close) - Number(x.close) || newest(y) - newest(x))
}
