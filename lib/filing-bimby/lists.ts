/**
 * lib/filing-bimby/lists.ts — The Lists lane: to-dos, errands and plans out of one line (pure)
 *
 * - A "To do:" line with several things is several to-dos. Commas, "...", "and" before a new verb ("and wrap
 *   them"), and a run-on verb ("plan the party call the venue") cut it.
 *   "them" is the thing the to-do before named, and that to-do comes first.
 * - A must said in prose ("i musttt finish my garden stuff today") is a to-do for today, flagged.
 * - "he can't log into his email account … gonna fix that" is "Fix Carl's email login".
 * - "need a new X … today" is an errand for today.
 * - A bare imperative ("Go look for birthday gifts") is a to-do, under the project an earlier line made.
 * - "plan ada spring nyc and rome 3" is one trip to-do with a step per place, and one question about the 4.
 * Each to-do is checked against the calendar (`calendar.ts`): an order for a holiday that starts before it can
 * ship is said in the reply, with a local errand offered.
 */

import { dayKey, dayNamed, daySay, holidayOf, nextHoliday, SHIP_DAYS, seasonYear, whenSaid } from "./calendar"
import { atSay, file, itemAsKnown, nameAsKnown, namesUp, personMeant, type Scan } from "./scan"
import { filedToday, findFiled, peopleToday } from "./thread"
import { capFirst, titleCase } from "./words"

/** Verbs a to-do starts with. */
const VERB = "(?:cut|make|order|book|figure|reach|call|text|buy|get|plan|pick|go|fix|finish|clean|email|pay|send|write|schedule|wrap|ship|return|look|find|try|start|set|sign|apply|print|mail|move|wash|check|update|research|shop|cancel|renew|fill|prep|cook|bake|pack|drop|grab|learn|practice|finish|organize|sort|hang|put|take|submit|upload|finalize|draft|review|export|respond|reply|answer|paint|draw|tidy|vacuum|(?:ask|remind|invite|visit|meet|drive|message|ping|tell|give|wish|thank|see)(?!\\s+(?:me|you|u|ya|us|yourself)\\b))"
/** Verbs that are rarely a noun, so one in the middle of a run-on starts a new to-do. */
const RUN_ON = /\s+(?=(?:reach|call|text|book|order|buy|cut|make|figure|plan|fix|finish|email|schedule|pick)\s+(?:out|up|a|an|the|my|some|everyone|everybody|\w+s\b))/i

const HEADER = /^(?:also\s+)?(?:to\s*-?\s*dos?|todo|tdl)\s*(?::|-|\bis\b|\blist\s*:)\s*/i

/** A short Inbox-free line that is only an order ("Go look for birthday gifts"). */
const IMPERATIVE = new RegExp(`^(?:also\\s+)?(?:gotta\\s+|have\\s+to\\s+|need\\s+to\\s+)?${VERB}\\b`, "i")

/** " also submit", " and also send": where one to-do said in prose gives way to the next. */
const ALSO_STEP = new RegExp(`\\s+(?:and\\s+)?also\\s+(?=${VERB}\\b)`, "i")
/** " and book": a new verb after "and" in a prose to-do starts the next one. */
const AND_STEP = new RegExp(`\\s+and\\s+(?=${VERB}\\b)`, "i")
/** A clause that is only a step: "submit cds", "also send it to Ada". */
const STEP_ON = new RegExp(`^(?:also\\s+)?${VERB}\\b`, "i")

const today = (scan: Scan) => dayKey(scan.ctx.now)

/** "the birthday cards" from "print Carl's birthday cards". */
function objectOf(title: string): string {
  const m = /^\w+(?:\s+(?:out|up|off))?\s+(.+)$/i.exec(title)
  const obj = (m?.[1] ?? title).replace(/^(?:a|an|the|my|some)\s+/i, "")
  return `the ${obj.replace(/^[A-Z][a-z]+'s\s+/, "")}`
}

/** "print carl birthday cards" → "Print Carl's birthday cards"; drops "my", "today". */
function tidy(scan: Scan, s: string): string {
  let t = s
    .replace(/\b(?:today|tonight|tn+|real\s+quick|asap|rn|now|first)\b/gi, "")
    .replace(/\s+(?:too|also|as\s+well)\s*$/i, "")
    .replace(/\bmy\s+/gi, "")
    .replace(/\s+/g, " ")
    .replace(/[\s,.;!?-]+$/, "")
    .trim()
  t = namesUp(scan, t)
  // A name before a noun is whose it is: "Carl birthday cards" → "Carl's birthday cards".
  // Not before a small word ("Call Carl also the printer", "Text Carl back"), and not after a verb that
  // hands something to a person ("Send Carl the photos", "Buy Ada flowers"): there the name is who.
  for (const p of scan.people) {
    const first = p.split(/\s+/)[0]!
    t = t.replace(new RegExp(`(\\b\\w+\\s+)?\\b${first}\\s+([a-z][a-z']*)`, "g"), (all, before: string | undefined, next: string) =>
      NOT_OWNED.test(next) || (before && GIVE.test(before.trim())) ? all : `${before ?? ""}${first}'s ${next}`,
    )
  }
  return capFirst(t)
}

/** Words after a name that are never the thing the name owns: joins, places in time, the next step. */
const NOT_OWNED = /^(?:and|or|but|nor|so|yet|also|too|then|plus|with|without|to|for|from|at|in|on|by|about|re|of|off|into|onto|over|after|before|until|till|since|during|because|if|when|while|once|whether|than|that|what|who|how|why|where|which|is|was|are|were|will|would|can|could|should|has|had|have|does|did|do|the|a|an|this|that|these|those|some|any|back|again|later|soon|now|today|tonight|tomorrow|yesterday|asap|first|next|still|just|already|home|up|out|down|ok|okay|[a-z]+ly)$/i

/** Verbs whose name after them is the person (who gets it, who is helped or met), never an owner. */
const GIVE = /^(?:send|give|show|hand|lend|owe|pay|tell|teach|bring|buy|text|email|mail|ask|remind|help|wish|thank|meet|see|visit|invite|drive)$/i

/** One "To do:" payload cut into to-dos. */
export function splitTodoList(payload: string): string[] {
  const out: string[] = []
  for (const part of payload.split(/\s*(?:,|;|\.{2,}|\n|\s-\s)\s*/)) {
    if (!part.trim()) continue
    // "X and make Y": a new verb after "and" is a new to-do.
    const andCut = part.split(new RegExp(`\\s+and\\s+(?=${VERB}\\b)`, "i"))
    for (const a of andCut) {
      // "order a lamp and other amazon stuff": the same verb, another thing.
      const verb = /^(order|buy|get|book|pick up|grab)\s+/i.exec(a)
      const other = verb ? a.split(/\s+and\s+(?=(?:other|some|more|the)\b)/i) : [a]
      for (const [i, o] of other.entries()) {
        const withVerb = i > 0 && verb ? `${verb[1]} ${o}` : o
        for (const r of withVerb.split(RUN_ON)) if (r.trim()) out.push(r.trim())
      }
    }
  }
  return out
}

interface Todo {
  title: string
  due?: string
  list?: string
  under?: string
  links?: string[]
  note?: string
  priority?: boolean
  why: string
  source: string
}

function pushTodo(scan: Scan, t: Todo, clause?: number): void {
  file(scan, { lane: "lists", title: `To-do: ${t.title}${t.due === today(scan) ? ", today" : t.due ? `, ${daySay(new Date(`${t.due}T12:00`))}` : ""}${t.priority ? " (priority)" : ""}`, file: { as: "todo", title: t.title, ...(t.due ? { due: t.due } : {}), ...(t.list ? { list: t.list } : {}), ...(t.under ? { under: t.under } : {}), ...(t.links?.length ? { links: t.links } : {}), ...(t.note ? { note: t.note } : {}), ...(t.priority ? { priority: true } : {}) }, why: t.why, source: t.source }, clause)
}

/** Ties a to-do to its holiday and warns when an order cannot come in time. */
function checkDate(scan: Scan, t: Todo): (() => void) | null {
  const holiday = holidayOf(t.title)
  if (!holiday) return null
  const near = nextHoliday(holiday, scan.ctx.now)
  if (!near) return null
  const name = holiday === "Christmas Day" ? "Christmas" : holiday
  t.note = `For ${name} ${near.day.getFullYear()}, which ${whenSaid(near)}.`
  scan.trace.push(`Date check: ${name} ${whenSaid(near)}.`)
  if (/^order\b/i.test(t.title) && near.inDays < SHIP_DAYS) {
    t.priority = true
    const thing = t.title.replace(/^order\s+/i, "")
    scan.facts.late = `${name} ${whenSaid(near)}, so ${/amazon/i.test(t.title) ? "an order" : `an Amazon ${thing.replace(/^(?:a|an)\s+/i, "")}`} won't come in time. Want to pick one up locally instead?`
    scan.choices.push({ label: "Pick one up today", text: `to do today: pick up ${thing} locally` })
    return () => file(scan, { lane: "lists", title: `Errand option: pick up ${thing} locally, today`, file: { as: "todo", title: `Pick up ${thing} locally`, due: today(scan), list: "Errands", priority: true, links: [t.title] }, why: `${name} ${whenSaid(near)}; shipping takes about ${SHIP_DAYS} days.`, source: t.source })
  }
  return null
}

/** The to-dos of a "To do:" line. */
function readHeader(scan: Scan): boolean {
  const m = HEADER.exec(scan.text.trim())
  if (!m) return false
  const payload = scan.text.trim().slice(m[0].length)
  // "plan ada spring nyc and rome 3" is one trip plan, read below.
  if (readTripPlan(scan, payload)) return true
  const parts = splitTodoList(payload)
  const todos: Todo[] = []
  for (const p of parts) {
    const prev = todos[todos.length - 1]
    let title = tidy(scan, p)
    let under: string | undefined
    let links: string[] | undefined
    if (/\b(?:them|it)\b/i.test(title) && prev) {
      title = title.replace(/\bthem\b|\bit\b/i, objectOf(prev.title))
      under = prev.under
      links = [prev.title]
    }
    todos.push({ title, why: `One of ${parts.length} things on your "To do:" line.`, source: p, ...(under ? { under } : {}), ...(links ? { links } : {}) })
  }
  scan.facts.todoCount = todos.length
  for (const t of todos) {
    const lower = t.title.toLowerCase()
    // A thing made for a person is a small project with a step per to-do.
    const forPerson = scan.people.find((p) => new RegExp(`\\b${p.split(/\s+/)[0]}'s\\b`).test(t.title))
    if (forPerson && /^(?:cut|make|print|write|draw|paint|build|sew|knit)\b/i.test(t.title)) {
      const project = t.title.replace(/^\w+(?:\s+out)?\s+/i, "").replace(/'s\b/, "")
      t.under = project
      file(scan, { lane: "items", title: `Project: ${project} (maybe a gift), linked to ${forPerson}`, file: { as: "item", title: project, list: "Projects", links: [forPerson], note: "Maybe a gift." }, why: `A thing you are making with ${forPerson}'s name on it.`, source: t.source })
      for (const o of todos) if (o.links?.includes(t.title)) o.under = project
    }
    // "figure out christmas gifts", "plan holiday gifts", "sort out birthday gifts": a project with a row per person.
    const gifts = /^(?:figure\s+out|plan|sort\s+out|think\s+about|work\s+out)\s+(?:the\s+|my\s+)?(christmas|holiday|hanukkah|birthday)\s+gifts\b/i.exec(t.title)
    if (gifts) {
      const year = scan.ctx.now.getFullYear()
      const occasion = titleCase(gifts[1]!)
      const project = `${occasion} gifts`
      file(scan, { lane: "items", title: `Project: ${project}, one row per person, for ${occasion} ${year}`, file: { as: "item", title: project, list: "Projects", note: `For ${occasion} ${year}.` }, why: "Gifts for several people are a project with a row each.", source: t.source })
      for (const p of peopleToday(scan.ctx.thread).length ? peopleToday(scan.ctx.thread) : scan.people) {
        file(scan, { lane: "items", title: `Gift row: ${p}`, file: { as: "item", title: `Gift for ${p}`, under: project, links: [p] }, why: `${p} is someone you mention most today.`, source: t.source })
      }
      t.under = project
    }
    if (/^order\b.*\bamazon\b/i.test(lower)) {
      t.list = "Amazon cart"
      t.title = t.title.replace(/\bamazon stuff\b/i, "Amazon stuff")
    }
    if (/^book flights?\b/i.test(t.title)) {
      const trip = findFiled(scan.ctx.thread, /\btrip\b/i, ["item"])
      if (trip?.file) t.links = [...(t.links ?? []), trip.file.title]
    }
    if (/^reach out to (?:everyone|everybody|people|friends)\b/i.test(t.title)) {
      scan.choices.push({ label: "Holiday plans", text: "reach out to everyone is about holiday plans" }, { label: "Texting people back", text: "who have I not texted back" })
    }
    const errand = checkDate(scan, t)
    pushTodo(scan, t)
    errand?.()
  }
  scan.clauses.forEach((_, i) => scan.taken.add(i))
  return true
}

/** "plan ada spring nyc and rome 3": one trip plan with a person, a season, places, and a number to ask about. */
function readTripPlan(scan: Scan, payload: string): boolean {
  const m = /^plan\s+(?:a\s+)?(?:trip\s+(?:with\s+)?)?([a-z]+)\s+(spring|summer|fall|autumn|winter)\s+(.+?)(?:\s+(\d+))?\s*$/i.exec(payload.trim())
  if (!m) return false
  const person = nameAsKnown(scan, m[1]!)
  const season = m[2]!.toLowerCase()
  const places = m[3]!.split(/\s*(?:,|\band\b|\+|&)\s*/).map((p) => titleCase(p.trim())).filter(Boolean)
  const n = m[4]
  const year = seasonYear(season, scan.ctx.now)
  const trip = `${capFirst(season)} ${year} trip`
  const title = `Plan ${season} trip with ${person}`
  file(scan, { lane: "lists", title: `To-do: ${title}`, file: { as: "todo", title, links: [person, trip] }, why: "A plan with a person, a season and places is one trip to plan.", source: payload })
  for (const p of places) file(scan, { lane: "lists", title: `Step: ${p}`, file: { as: "item", title: p, under: title, links: [trip] }, why: `A place on the ${season} trip.`, source: payload })
  file(scan, { lane: "items", title: `Trip: ${trip}, with ${person}`, file: { as: "item", title: trip, list: "Trips", links: [person], note: `Places: ${places.join(", ")}.` }, why: `${capFirst(season)} after ${scan.ctx.now.toLocaleDateString("en-US", { month: "long" })} is ${year}.`, source: payload })
  for (const p of places) file(scan, { lane: "items", title: `Place: ${p}`, file: { as: "item", title: p, list: "Places", links: [trip] }, why: "A place you plan to go.", source: payload })
  const ask = n ? ` (${n} = ${n} people? ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(n) - 1] ?? "a month"}?)` : ""
  scan.facts.plannedTrip = { say: `Plan ${person}'s ${season} trip: ${places.join(" + ")}${ask}.` }
  if (n) scan.choices.push({ label: `${n} people`, text: `the ${season} trip is for ${n} people` }, ...(Number(n) <= 12 ? [{ label: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(n) - 1]!, text: `the ${season} trip is in ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(n) - 1]}` }] : []))
  scan.trace.push(`Trip plan: ${person}, ${season} ${year}, ${places.join(" + ")}${n ? `, and a "${n}" to ask about` : ""}.`)
  scan.clauses.forEach((_, i) => scan.taken.add(i))
  return true
}

/** A must, a fix, a need, a maybe, said in prose. */
function readProse(scan: Scan): void {
  let mustAt = -2
  scan.clauses.forEach((c, i) => {
    // A clause another reader already explained ("have to take off my jacket" is wearing it, "take another
    // addy" is a medicine) is not a to-do too (2026-12-09).
    if (scan.explained.has(i)) return
    // "i must finish the garden stuff today", "have to figure out the insurance".
    const must = new RegExp(`\\b(must|have\\s+to|need\\s+to|got\\s+to)\\s+(${VERB}(?:\\s+out|\\s+up)?)\\s+(.+)$`, "i").exec(c)
    if (must && !/\b(?:add|log)\b/i.test(must[3]!)) {
      const strong = /must/i.test(must[1]!) || scan.push >= 2
      // "make the mockups and submit also submit cds": a bare "also" before a verb starts the next to-do.
      const [first, ...more] = andSteps(must[3]!)
      const title = tidy(scan, `${must[2]} ${first}`)
      const due = /\b(?:today|tonight|tn+)\b/i.test(c) || strong ? today(scan) : undefined
      const known = itemAsKnown(scan, must[3]!.replace(/\b(?:my|stuff|today)\b/gi, "").trim())
      if (strong) scan.facts.must = known ?? title.replace(/^\w+\s+/, "")
      pushTodo(scan, { title, ...(due ? { due } : {}), ...(strong ? { priority: true } : {}), ...(known ? { links: [known] } : {}), why: strong ? `"${must[1]}" said hard: the day's priority.` : `"${must[1]} ${must[2]}" is a to-do.`, source: c }, i)
      for (const step of more) {
        const t = tidy(scan, step)
        const trip = bookedTrip(scan, t)
        pushTodo(scan, { title: trip ? t.replace(new RegExp(`\\b${trip.word}\\b`, "i"), trip.word[0]!.toUpperCase() + trip.word.slice(1)) : t, ...(due ? { due } : {}), ...(trip ? { links: [trip.item] } : {}), why: `"${step.split(/\s+/)[0]}" after a to-do is another to-do${trip ? `, for ${trip.item}` : ""}.`, source: c }, i)
      }
      mustAt = i
      return
    }
    // "need to make the mockups and also submit cds": the clause cut at "and also" is the next to-do.
    if (mustAt === i - 1 && STEP_ON.test(c) && c.split(/\s+/).length >= 2 && c.split(/\s+/).length <= 14) {
      const prev = scan.filings.filter((f) => f.lane === "lists" && f.file?.as === "todo").at(-1)?.file
      pushTodo(scan, { title: tidy(scan, c.replace(/^also\s+/i, "")), ...(prev?.due ? { due: prev.due } : {}), why: "A bare step right after a to-do is another to-do.", source: c }, i)
      mustAt = i
      return
    }
    // "maybe get a new phone plan?"
    const maybe = /^(?:also\s+)?maybe\s+(?:get|apply\s+for|try|look\s+into)\s+(.+?)\??$/i.exec(c)
    if (maybe) {
      pushTodo(scan, { title: `Look into ${maybe[1]}`, why: '"maybe get …" is a thing to look into, not a question to answer.', source: c }, i)
      return
    }
    // "gonna fix that" after "she can't log into her X account".
    if (/\b(?:gonna|going\s+to|will|about\s+to)\s+fix\s+(?:that|it|this)\b/i.test(c)) {
      const problem = problemBefore(scan, i)
      if (problem) {
        scan.facts.fixFirst = problem.say
        pushTodo(scan, { title: `Fix ${problem.what}`, due: today(scan), priority: true, links: problem.links, why: `"fix that" points at: ${problem.source}`, source: `${problem.source} … ${c}` }, i)
        scan.taken.add(problem.at)
      }
      return
    }
    // "need new batteries asap", "need a new lamp so bad"
    const need = /\bneed\s+(?:a\s+)?(new\s+)?([a-z]+(?:\s+[a-z]+)?)\s+(?:really|so|super|bad|asap|like|today|tn)\b/i.exec(c) ?? /^(?:i\s+)?need\s+(?:a\s+)?(new\s+)?([a-z]+)\s*$/i.exec(c)
    if (need && !/^(?:to|some|more)$/i.test(need[2]!)) {
      const thing = need[2]!.replace(/\s+(?:really|like)$/i, "")
      scan.facts.need = thing
      const todayToo = /\b(?:today|tonight|tn+)\b/i.test(scan.text)
      pushTodo(scan, { title: `Get a ${need[1] ? "new " : ""}${thing}`, list: "Errands", ...(todayToo ? { due: today(scan) } : {}), why: `"need a ${need[1] ?? ""}${thing}"${todayToo ? ' and "today"' : ""}: an errand.`, source: c }, i)
      if (!scan.ctx.items.some((it) => new RegExp(`\\b${thing}\\b`, "i").test(it.title))) {
        scan.choices.push({ label: `Vape ${thing}`, text: `the ${thing} is a vape ${thing}` }, { label: `Shopping ${thing}`, text: `the ${thing} is a shopping ${thing}` }, { label: "Other", text: `the ${thing} is ` })
      }
    }
  })
}

/** "to texts and book the trip" → ["to texts", "book the trip"]; "the mockups and submit also submit cds" → ["the mockups and submit", "submit cds"]. */
function andSteps(rest: string): string[] {
  const out: string[] = []
  for (const piece of rest.split(ALSO_STEP)) {
    const parts = piece.split(AND_STEP)
    out.push(parts[0]!)
    // A lone verb after "and" ("and submit") is a stumble, not a step: it stays where it was said.
    for (const p of parts.slice(1)) {
      if (p.trim().split(/\s+/).length < 2) out[out.length - 1] += ` and ${p}`
      else out.push(p)
    }
  }
  return out
}

/** "Book arkansas" → the trip item it is for ("Arkansas trip"), by a word of four letters or more. */
function bookedTrip(scan: Scan, title: string): { item: string; word: string } | null {
  const m = /^book\s+(?:a\s+|the\s+|my\s+)?(?:trip\s+to\s+|flights?\s+to\s+)?([a-z][a-z'-]{3,})\b/i.exec(title)
  if (!m || /^(?:flights?|hotel|tickets?|trip|appointment|table|room|car)$/i.test(m[1]!)) return null
  const word = m[1]!.toLowerCase()
  const item = scan.ctx.items.find((it) => new RegExp(`\\b${word}\\b`, "i").test(it.title))?.title
  return item ? { item, word } : null
}

interface Problem {
  what: string
  say: string
  source: string
  at: number
  links: string[]
}

/** The trouble a "fix that" points at: "she can't log into her X account", "the printer is broken". */
function problemBefore(scan: Scan, i: number): Problem | null {
  for (let j = i; j >= 0; j--) {
    const c = scan.clauses[j]!
    const login = /\b(he|she|they|i|[a-z]+)\s+(?:can'?t|cannot|can not|couldn'?t)\s+log\s*(?:in)?(?:to|\s+into|\s+in\s+to)?\s+(?:his|her|their|my|the)?\s*([a-z0-9]+)\s+account\b/i.exec(c)
    if (login) {
      const who = /^(?:he|she|they)$/i.test(login[1]!) ? personMeant(scan, j) : /^i$/i.test(login[1]!) ? null : nameAsKnown(scan, login[1]!)
      const app = namesUp(scan, login[2]!)
      const what = who ? `${who}'s ${app} login` : `${app} login`
      return { what, say: `${who ? `${who}'s` : "The"} login`, source: c, at: j, links: [...(who ? [who] : []), app] }
    }
    const broken = /^(?:the\s+)?(.+?)\s+(?:is|isn'?t|are|aren'?t)\s+(?:broken|not\s+working|down|working)\b/i.exec(c)
    if (broken && j < i) return { what: namesUp(scan, broken[1]!), say: capFirst(namesUp(scan, broken[1]!)), source: c, at: j, links: [] }
  }
  return null
}

/** "Go look for birthday gifts", "Go shopping for a holiday dinner with someone's family on a weekday". */
function readImperative(scan: Scan): void {
  const line = scan.text.trim().replace(/[.!]+$/, "")
  if (!IMPERATIVE.test(line) || line.split(/\s+/).length > 16 || /\b(?:i|i'm|we)\b/i.test(line.replace(/^also\s+/i, ""))) return
  let body = line.replace(/^also\s+/i, "")
  const when = dayNamed(body, scan.ctx.now)
  // "with carl family thursday": an event with that person's family, on that day.
  const withFam = /\s+with\s+([a-z]+)(?:'s)?\s+(family|parents|fam)\b/i.exec(body)
  const person = withFam ? nameAsKnown(scan, withFam[1]!) : null
  body = body
    .replace(/\s+with\s+[a-z]+(?:'s)?\s+(?:family|parents|fam)\b/i, "")
    .replace(/\s+(?:on\s+)?(?:next\s+|this\s+)?(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\b/i, "")
    .replace(/\s+(?:today|tonight|tomorrow)\b/i, "")
  let title = tidy(scan, body).replace(/^Go shopping for\s+/i, "Shop for ")
  const due = when ? dayKey(when.day) : undefined
  const event = /\bfor\s+(.+?\b(?:dinner|lunch|brunch|party|potluck|bbq|game night))\b/i.exec(title)
  // An earlier project this belongs under: "christmas gifts" made at 3:22.
  const project = findFiled(scan.ctx.thread, /^(?:christmas|holiday|birthday)\s+gifts$/i, ["item"]) ?? findFiled(scan.ctx.thread, /\bgifts$/i, ["item"])
  const under = /\bgifts?\b/i.test(title) && project?.file ? project.file.title : undefined
  if (under) {
    scan.facts.under = under
    scan.facts.backs = [...(scan.facts.backs ?? []), `under ${under} (${atSay(project!.entry.at)})`]
  }
  pushTodo(scan, { title, ...(due ? { due } : {}), ...(under ? { under } : {}), why: `A line that starts with "${body.split(/\s+/)[0]}" is a to-do${due ? `, on ${daySay(when!.day)}` : ""}.`, source: scan.text }, 0)
  if (!due && under) scan.choices.push({ label: "Today", text: `${title} today` }, { label: "This weekend", text: `${title} this weekend` })
  if (event && person && when) {
    const what = capFirst(namesUp(scan, event[1]!))
    const evTitle = `${what} with ${person}'s family`
    scan.facts.event = { title: evTitle, day: when.day }
    const holiday = holidayOf(what)
    file(scan, { lane: "items", title: `Event: ${evTitle}, ${daySay(when.day)}`, file: { as: "event", title: evTitle, due: dayKey(when.day), links: [person], ...(holiday ? { note: `${holiday} ${when.day.getFullYear()}.` } : {}) }, why: `"${when.word}" is ${daySay(when.day)}.`, source: scan.text })
    const listName = `${what} shopping`
    file(scan, { lane: "lists", title: `List: ${listName}`, file: { as: "item", title: listName, list: "Shopping lists", links: [title] }, why: "Shopping for a meal starts a shopping list.", source: scan.text })
    // An earlier to-do tied to the same holiday (an order, a pickup) joins the list as the thing to get.
    const same = holiday ? filedToday(scan.ctx.thread).filter(({ filing }) => filing.file?.as === "todo" && /^(?:order|buy|get|pick up)\b/i.test(filing.file.title) && holidayOf(filing.file.title) === holiday).map(({ entry, filing }) => ({ ...filing, entry }))[0] : null
    if (same?.file) {
      const thing = capFirst(same.file.title.replace(/^(?:order|buy|get|pick up)\s+(?:a|an|the|some)?\s*/i, "").replace(/\s+locally$/i, ""))
      file(scan, { lane: "lists", title: `On it: ${thing} (from your ${atSay(same.entry.at)} to-do)`, file: { as: "item", title: thing, under: listName, links: [same.file.title] }, why: `That to-do is for ${holiday} too.`, source: same.file.title })
      scan.facts.backs = [...(scan.facts.backs ?? []), `${thing.toLowerCase()} joins the shopping list`]
    }
    scan.choices.push({ label: "Make the list", text: `list: ${listName}` })
  }
}

/** "Summer trip: somewhere cold": an item with what it needs, before "book flights". */
function readItemColon(scan: Scan): void {
  const m = /^([a-z][a-z' ]{2,30}?)\s*:\s*(.+)$/i.exec(scan.text.trim())
  if (!m || HEADER.test(scan.text)) return
  const name = m[1]!.trim()
  const want = m[2]!.trim()
  if (!/\b(?:trip|vacation|getaway|holiday)\b/i.test(name)) return
  const season = /\b(spring|summer|fall|autumn|winter)\b/i.exec(name)?.[1]
  const year = season ? seasonYear(season, scan.ctx.now) : scan.ctx.now.getFullYear()
  const title = `${capFirst(name)} ${year}`
  const flights = findFiled(scan.ctx.thread, /^book flights?\b/i, ["todo"])
  file(scan, { lane: "items", title: `Trip: ${title}, needs "${want}"`, file: { as: "item", title, list: "Trips", note: `Requirement: ${want}.`, links: flights?.file ? [flights.file.title] : [] }, why: '"X: Y" is an item and what it needs, not a thought.', source: scan.text }, 0)
  if (/\b(?:somewhere|someplace|anywhere|idk)\b/i.test(want)) {
    file(scan, { lane: "lists", title: `To-do: Pick a ${name.toLowerCase()} place (before Book flights)`, file: { as: "todo", title: `Pick a ${name.toLowerCase()} place`, links: [title, ...(flights?.file ? [flights.file.title] : [])] }, why: "The place is not picked yet, and flights need it.", source: scan.text })
  }
  scan.facts.trip = { title, want, ...(flights?.file ? { linked: flights.file.title } : {}) }
  if (flights) scan.facts.backs = [...(scan.facts.backs ?? []), `linked to "${flights.file!.title}" (${atSay(flights.entry.at)})`]
}

export function readLists(scan: Scan): void {
  if (readHeader(scan)) return
  readItemColon(scan)
  readProse(scan)
  if (!scan.filings.some((f) => f.lane === "lists")) readImperative(scan)
}
