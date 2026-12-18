/**
 * lib/operation-bimby/read.ts — What a line to the Operation BIMBY says, read by code
 *
 * Pure. Reads the parts of a line code can be sure of, so the common tells work
 * with the model off and never depend on its guess:
 * - "all drafts done, all mockups done (unknown times)": every to-do that mirrors
 *   that stage, on every part, plus the stages before it on that part.
 * - "disc clean done": that part, through that stage.
 * - "finished up the back": a part with no stage. Code asks which stage, with tap answers.
 * - "worked on this for a few hours yesterday": a work sitting (day, minutes, rough or not).
 * - When it was done: "unknown times", "yesterday", "just now", a weekday, a date.
 * - What kind of question it is, for the code answers in `answer.ts`.
 */

import { formatLocalDateKey } from "@/lib/date-utils"
import { splitMirrorTitle, type OpPart, type OpTodo, type OpWorld } from "./world"

export type Certainty = "unknown" | "estimated" | "exact"

export interface When {
  /** Local day, or null when not known (the stamp is then the time of telling). */
  date: string | null
  certainty: Certainty
  /** The words that said it, for the reply. */
  phrase: string
}

export interface WorkSitting {
  date: string
  /** Null when no length was given: the BIMBY asks. */
  minutes: number | null
  rough: boolean
  /** The words for the day and the length, for a follow-up question. */
  phrase: string
  /** The words for the length alone ("a few hours"). */
  length: string
}

export type QuestionKind = "phase" | "next" | "left" | "money" | "time" | "status" | "other"

export interface PartAsk {
  partId: string
  part: string
  phrase: string
}

export interface Tell {
  /** To-dos to mark done, each with why. */
  done: { id: string; why: string }[]
  /** Parts whose stored stage moves up. */
  stageUps: { partId: string; stage: string }[]
  work: WorkSitting | null
  when: When
  /** Parts named done with no stage: ask which. */
  asks: PartAsk[]
  /** Clauses that say something was done that code could not place. */
  loose: string[]
  question: QuestionKind | null
}

// ---------------------------------------------------------------- words

const STOP = new Set(
  "a an the my our all of up with and or on for this that these those i we it its is are was were be been done finished finish complete completed wrapped wrap did do have has had just now also both every everything yesterday today unknown time times at in so pretty basically finally fully totally got through knocked out off to from by about as stuff things thing bit some last night morning afternoon evening".split(
    " ",
  ),
)

const plural = (w: string) => (w.length >= 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)

/** A loose stem: drafts, drafted → draft; packaging, package → packag. */
export function stem(word: string): string {
  let w = plural(word.toLowerCase().replace(/'s$/, ""))
  if (w.endsWith("ie") && w.length > 4) w = `${w.slice(0, -2)}y`
  for (const end of ["ing", "ed", "e"]) {
    if (w.length > end.length + 2 && w.endsWith(end)) {
      w = w.slice(0, -end.length)
      break
    }
  }
  return w
}

export const tokens = (text: string): string[] => (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w))

const DONE = /\b(done|finished|finish(?:ed)? up|complete(?:d)?|wrapped(?: up)?|knocked out|got through|did)\b/i
const NOT_DONE = /\b(not|n't|never|almost|nearly|half|haven't|didn't|still need|need to|have to|should|will|going to|gonna|want to|tomorrow)\b/i
const ALL = /\b(all|every|each|both|everything)\b/i
const WHOLE = /\b(all done|completely|entirely|whole thing|fully|everything)\b/i

/** Sentences and comma parts. "and" stays inside a part, so "all drafts and mockups done" is one. */
export function clauses(said: string): string[] {
  return said
    .split(/[.;!?\n]+|,\s+|\s+then\s+|\s+also\s+/i)
    .map((c) => c.replace(/[()]/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
}

// ---------------------------------------------------------------- when

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]

function daysBack(now: Date, n: number): string {
  return formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 12))
}

export function readWhen(said: string, now = new Date()): When {
  const s = said.toLowerCase()
  const hit = (re: RegExp) => s.match(re)?.[0] ?? ""
  let m = hit(/\b(unknown times?|times? unknown|don'?t know when|not sure when|at some point|some ?time(?! today| yesterday)|whenever|no idea when)\b/)
  if (m) return { date: null, certainty: "unknown", phrase: m }
  m = hit(/\b(just now|right now|just (finished|did|wrapped|completed|got)|a minute ago|moments? ago)\b/)
  if (m) return { date: formatLocalDateKey(now), certainty: "exact", phrase: m }
  m = hit(/\b(the )?day before yesterday\b/)
  if (m) return { date: daysBack(now, 2), certainty: "estimated", phrase: m.trim() }
  m = hit(/\b(yesterday|last night)\b/)
  if (m) return { date: daysBack(now, 1), certainty: "estimated", phrase: m }
  const ago = s.match(/\b(\d+|two|three|four|five|six) days ago\b/)
  if (ago) {
    const n = Number(ago[1]) || ["", "", "two", "three", "four", "five", "six"].indexOf(ago[1]!)
    if (n > 0) return { date: daysBack(now, n), certainty: "estimated", phrase: ago[0] }
  }
  const iso = s.match(/\b(20\d\d-\d\d-\d\d)\b/)
  if (iso) return { date: iso[1]!, certainty: "estimated", phrase: iso[1]! }
  const wd = s.match(/\b(last |on )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/)
  if (wd) {
    const want = WEEKDAYS.indexOf(wd[2]!)
    let back = (now.getDay() - want + 7) % 7
    if (back === 0 && wd[1]?.trim() === "last") back = 7
    return { date: daysBack(now, back), certainty: "estimated", phrase: wd[0].trim() }
  }
  m = hit(/\b(this morning|this afternoon|this evening|today|tonight|earlier)\b/)
  if (m) return { date: formatLocalDateKey(now), certainty: "estimated", phrase: m }
  return { date: null, certainty: "unknown", phrase: "" }
}

// ---------------------------------------------------------------- work sitting

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, "a few": 3, "a couple": 2, "a couple of": 2, couple: 2, several: 4, few: 3 }
const WORKED = /\b(worked|work(ed|ing)? on|spent|put in|sat (with|on)|session|sitting|grind(ed)?|hacked)\b/i

/** "a few hours", "90 min", "an hour and a half", "all afternoon". Null when none. */
export function readDuration(said: string): { minutes: number; rough: boolean; phrase: string } | null {
  const s = said.toLowerCase()
  const allPart = s.match(/\ball (day|morning|afternoon|evening|night)\b/)
  const re = /\b(?:(about|around|like|maybe|roughly|approx(?:imately)?|~)\s+)?(a few|a couple(?: of)?|several|few|couple|half an?|an?|one|two|three|four|five|six|seven|eight|nine|ten|\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b(\s+and\s+a\s+half)?/
  const m = s.match(re)
  if (m) {
    const [phrase, hedge, count, unit, half] = m
    const hourly = /^h/.test(unit!)
    let n = count!.startsWith("half") ? 0.5 : (NUM[count!] ?? Number(count))
    if (!Number.isFinite(n) || n <= 0) return null
    if (half) n += 0.5
    const minutes = Math.round(hourly ? n * 60 : n)
    const rough = !!hedge || /few|couple|several/.test(count!)
    return { minutes, rough, phrase: phrase!.trim() }
  }
  if (allPart) {
    const minutes = { day: 360, morning: 180, afternoon: 180, evening: 180, night: 240 }[allPart[1] as "day"] ?? 180
    return { minutes, rough: true, phrase: allPart[0] }
  }
  return null
}

export function readWork(said: string, now = new Date()): WorkSitting | null {
  if (!WORKED.test(said)) return null
  const d = readDuration(said)
  const when = readWhen(said, now)
  if (!d && !when.date) return null
  return { date: when.date ?? formatLocalDateKey(now), minutes: d?.minutes ?? null, rough: d?.rough ?? false, phrase: when.phrase, length: d?.phrase ?? "" }
}

// ---------------------------------------------------------------- questions

const ASKS = /^(what|which|where|how|when|who|why|is|are|am|do|does|did|can|could|should|list|show|tell me|give me|sum|summar)/i

export function readQuestion(said: string): QuestionKind | null {
  const s = said.trim()
  const asked = /\?/.test(s) || ASKS.test(s)
  if (!asked) return null
  if (/\bphases?\b/i.test(s)) return "phase"
  // Money before time: "how much have we spent so far?" is dollars; "how much time have I spent" stays time.
  const timeWords = /\b(time|hours?|minutes?|how long|days?|worked|working|sittings?)\b/i.test(s)
  if (/\$|\b(costs?|costing|budget|money|paid|pay|paying|dollars?|bucks|expenses?|charged?|charges|fees?|price|bills?|subscriptions?|afford|monthly|burn)\b/i.test(s) && !/\b(time|hours?|minutes?)\b/i.test(s)) return "money"
  if (/\b(spent|spend|spending)\b/i.test(s) && !timeWords) return "money"
  if (/\bnext\s+(?:steps?|up|things?|moves?|tasks?|to-?dos?)\b|\bwhat(?:'s| is| are| comes)?\s+(?:the\s+)?next\b|\bwhat (?:should|do) (?:i|we) do\b|\bwhat now\b|\bup next\b|\bnext\?/i.test(s)) return "next"
  if (/\b(how (much|long|many hours)|hours|time (spent|logged|so far)|how often)\b/i.test(s)) return "time"
  if (/\b(left|remaining|open|next|to ?-?dos?|still (need|have)|outstanding|unfinished|not done)\b/i.test(s)) return "left"
  if (/\b(status|where (am i|are we|is it)|summar|sum (it )?up|progress|how('s| is) it going|overview)\b/i.test(s)) return "status"
  return "other"
}

// ---------------------------------------------------------------- done

interface StageHit {
  label: string
  exact: boolean
}

/** Stage labels this clause names. "drafts" → "drafted"; "uploads" → "upload", not "uploaded". */
export function stagesNamed(words: readonly string[], labels: readonly string[]): string[] {
  const out = new Map<string, StageHit>()
  const plain = words.map(plural)
  const stems = words.map(stem)
  const used = new Set<number>()
  // Labels of two words or more first ("package and export"): every word of the label must be there.
  for (const label of labels) {
    const lw = tokens(label)
    if (lw.length < 2) continue
    const idx = lw.map((w) => stems.indexOf(stem(w)))
    if (idx.every((i) => i >= 0)) {
      out.set(label.toLowerCase(), { label, exact: true })
      idx.forEach((i) => used.add(i))
    }
  }
  words.forEach((_, i) => {
    if (used.has(i)) return
    const singles = labels.filter((l) => tokens(l).length === 1)
    const exact = singles.filter((l) => plural(tokens(l)[0]!) === plain[i])
    const pick = exact.length ? exact : singles.filter((l) => stem(tokens(l)[0]!) === stems[i])
    for (const label of pick) out.set(label.toLowerCase(), { label, exact: !!exact.length })
  })
  return [...out.values()].map((h) => h.label)
}

/** Words that name a part, leaving out words in the operation's own name ("cds" in "Foxtide CDs"). */
function partsNamed(words: readonly string[], world: OpWorld): OpPart[] {
  const own = new Set(tokens(world.title).map(stem))
  const want = new Set(words.map(stem).filter((w) => !own.has(w)))
  return world.parts.filter((p) => tokens(p.title).some((w) => !own.has(stem(w)) && want.has(stem(w))))
}

const sameLabel = (a: string | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase()

/** Open to-dos for `part` up to and through `stage` (stages are in order). Finish steps: only that one. */
function throughStage(world: OpWorld, part: OpPart | null, stage: string): OpTodo[] {
  const open = world.todos.filter((t) => !t.done && t.stage)
  const forPart = (p: OpPart | null) => (p ? open.filter((t) => t.partId === p.id || t.part === p.title) : open.filter((t) => !t.part))
  if (!part) return open.filter((t) => sameLabel(t.stage, stage))
  const idx = part.stages.findIndex((s) => sameLabel(s, stage))
  if (idx < 0) return forPart(part).filter((t) => sameLabel(t.stage, stage))
  const upto = new Set(part.stages.slice(0, idx + 1).map((s) => s.toLowerCase()))
  return forPart(part).filter((t) => upto.has(t.stage!.toLowerCase()))
}

export function readTell(said: string, world: OpWorld, now = new Date()): Tell {
  const when = readWhen(said, now)
  const work = readWork(said, now)
  const question = readQuestion(said)
  const done = new Map<string, string>()
  const stageUps = new Map<string, string>()
  const asks: PartAsk[] = []
  const loose: string[] = []
  const labels = [...new Set([...world.parts.flatMap((p) => [...p.stages, ...p.finish]), ...world.todos.map((t) => t.stage).filter((s): s is string => !!s)])]

  const mark = (todos: OpTodo[], why: string) => {
    for (const t of todos) if (!done.has(t.id)) done.set(t.id, why)
  }
  const stageUp = (part: OpPart, stage: string) => {
    const at = part.stages.findIndex((s) => sameLabel(s, stage))
    if (at < 0) return
    const was = part.stages.findIndex((s) => sameLabel(s, stageUps.get(part.id) ?? part.current))
    if (at > was) stageUps.set(part.id, part.stages[at]!)
  }

  for (const clause of clauses(said)) {
    if (!DONE.test(clause) || NOT_DONE.test(clause)) continue
    if (/\?/.test(clause) || /^(what|which|where|how|when|who|why|is|are|am|can|could|should)\b/i.test(clause)) continue
    const words = tokens(clause)
    if (!words.length) continue
    const stages = stagesNamed(words, labels)
    const parts = partsNamed(words, world)
    const all = ALL.test(clause)

    if (stages.length) {
      const targets = parts.length ? parts : world.parts.filter((p) => p.stages.some((s) => stages.some((st) => sameLabel(s, st))))
      for (const st of stages) {
        if (!targets.length) mark(throughStage(world, null, st), `all ${st}`)
        for (const p of targets) {
          mark(throughStage(world, p, st), parts.length ? `${p.title} through ${st}` : `all ${st}`)
          stageUp(p, st)
        }
      }
      continue
    }
    if (parts.length) {
      for (const p of parts) {
        if (all || WHOLE.test(clause)) {
          const last = p.stages.at(-1)
          if (last) {
            mark(throughStage(world, p, last), `${p.title}, all of it`)
            stageUp(p, last)
          }
          for (const f of p.finish) mark(throughStage(world, p, f), `${p.title}, all of it`)
        } else if (world.todos.some((t) => !t.done && (t.partId === p.id || t.part === p.title))) {
          asks.push({ partId: p.id, part: p.title, phrase: clause })
        }
      }
      continue
    }
    // A phase by name: its open steps.
    const stems = new Set(words.map(stem))
    const phase = world.phases.find((ph) => !ph.done && tokens(ph.title).length && tokens(ph.title).every((w) => stems.has(stem(w))))
    if (phase) {
      const ids = new Set(phase.steps.filter((s) => !s.done).map((s) => s.id))
      mark(world.todos.filter((t) => ids.has(t.id)), `phase ${phase.title}`)
      continue
    }
    // A plain to-do whose name is all in the clause ("Lockup notes — fall hours" is named by "lockup notes").
    const plain = world.todos.filter((t) => {
      const name = tokens(splitMirrorTitle(t.title)?.[0] ?? t.title)
      return !t.done && !t.stage && name.length && name.every((w) => stems.has(stem(w)))
    })
    if (plain.length) mark(plain, "named")
    // Words no to-do covered ("oiled the rollers and finished the lockup notes"): the model reads the clause too.
    const covered = new Set(plain.flatMap((t) => tokens(t.title).map(stem)))
    if (!plain.length || words.some((w) => w.length >= 4 && !covered.has(stem(w)))) loose.push(clause)
  }

  return {
    done: [...done].map(([id, why]) => ({ id, why })),
    stageUps: [...stageUps].map(([partId, stage]) => ({ partId, stage })),
    work,
    when,
    asks,
    loose,
    question,
  }
}

/** Tap answers for "which stage of the back did you finish?". */
export function askChoices(world: OpWorld, ask: PartAsk, when: When): { label: string; text: string }[] {
  const part = world.parts.find((p) => p.id === ask.partId)
  if (!part) return []
  const suffix = when.certainty === "unknown" ? " (time unknown)" : when.phrase ? ` ${when.phrase}` : ""
  const open = part.stages.filter((s) => world.todos.some((t) => !t.done && (t.partId === part.id || t.part === part.title) && sameLabel(t.stage, s)))
  const out = open.slice(0, 3).map((s) => ({ label: `Through ${s}`, text: `${part.title} ${s} done${suffix}` }))
  out.push({ label: "All of it", text: `${part.title} all done${suffix}` })
  return out
}
