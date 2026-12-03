/**
 * lib/bim-flow/app-parts.ts — What Brain2 already has, for the chat lane
 *
 * "Thinking about a Now BIMBY if one doesn't exist" used to get "could be fun!". The chat lane
 * had no idea what the app holds. This is a short, hand-kept catalog of the BIMBIES and the
 * parts a person is likely to ask about, each with its one job and the words that point at it.
 * `appPartsFor` picks the parts a line names, so the reply can say "there isn't one yet, but
 * 'now' is already split across these four" instead of guessing.
 *
 * Keep each `job` one plain sentence, true to the code today. Add a part when a BIMBY lands.
 */

export interface AppPart {
  name: string
  /** One plain sentence: what it does today. */
  job: string
  /** Lowercase words that point at it. */
  words: string[]
  /** A single-job sub-agent (a BIMBY), as opposed to a screen or a verb. */
  bimby?: boolean
}

export const APP_PARTS: AppPart[] = [
  // "Now" lives in four places.
  { name: "Now objectives", job: "what you are trying to do inside the current timer block, ticked off as you go", words: ["now", "objective", "objectives", "current", "block"] },
  { name: "Working-now strip", job: "the Tracking strip that says which task or operation the clock is on, with Start and Stop", words: ["now", "working", "clock", "task", "current"] },
  { name: "now verb", job: "`now doing | just did | about to` in BIM chat sets the activity now, logs what just happened, and plans the next 30 minutes", words: ["now", "doing", "current"] },
  { name: "Timer BIMBY", job: "starts, shows and stops a timer block from BIM chat", words: ["timer", "now", "clock", "block", "start", "stop"], bimby: true },
  { name: "Stream BIMBY", job: "turns a run of minute-by-minute lines into a card of filings", words: ["stream", "now", "minute", "thought", "filings", "filing"], bimby: true },
  { name: "Plan BIMBY", job: "runs a short-term plan said in one breath, and reads updates against it", words: ["plan", "planning", "next", "day", "schedule"], bimby: true },
  { name: "Before BIMBY", job: "files to-dos with an event deadline, such as before someone gets home", words: ["before", "deadline", "home"], bimby: true },
  { name: "Dump BIMBY", job: "reads a long brain dump with no clocks into plans, notes and feelings", words: ["dump", "brain"], bimby: true },
  { name: "Passing BIMBY", job: "catches tracking said in passing, like hours spent on something", words: ["passing", "tracking", "hours"], bimby: true },
  { name: "Report BIMBY", job: "turns a status message that says several things into a card of tracking changes", words: ["report", "status", "tracking"], bimby: true },
  { name: "Coach BIMBY", job: "remembers who you are, your goals and today's list, and texts reminders", words: ["coach", "goals", "remind", "reminders", "remember"], bimby: true },
  { name: "Social BIMBY", job: "keeps track of friendships: a line about a person becomes person, note, birthday and plan changes", words: ["friend", "friends", "person", "people", "social"], bimby: true },
  { name: "Day Log BIMBY", job: "writes the Day Log, one detailed account of a day from every source", words: ["day", "log", "logs", "diary", "journal"], bimby: true },
  { name: "Week Log BIMBY", job: "writes a week's log from its seven Day Logs", words: ["week", "log", "logs"], bimby: true },
  { name: "Inbox BIMBY", job: "suggests where each Inbox idea goes, what it repeats, and what to clarify", words: ["inbox", "idea", "ideas", "capture"], bimby: true },
  { name: "Link BIMBY", job: "guesses what a saved link is a resource for", words: ["link", "links", "url"], bimby: true },
  { name: "Lists BIMBIES", job: "List Show finds a list and shows it; List Add files a thing on the list you name", words: ["list", "lists", "todo", "to-do"], bimby: true },
  { name: "Food BIMBY", job: "reads what was eaten, looks up nutrition, and files it on the Food book", words: ["food", "eat", "ate", "meal", "nutrition"], bimby: true },
  { name: "Finance BIMBY", job: "files money said in plain sentences, with the receipt and how it sat with you", words: ["money", "spent", "buy", "bought", "finance"], bimby: true },
  { name: "Overcome BIMBY", job: "for a task you cannot make yourself start: logs the resistance and breaks it down", words: ["resistance", "stuck", "procrastinating", "start", "overcome"], bimby: true },
  { name: "Room BIMBY", job: "puts a room cleaning checklist into Tidy", words: ["room", "clean", "cleaning", "tidy"], bimby: true },
  { name: "Wire BIMBY", job: "connects a module to a habit as a card of small steps", words: ["wire", "connect", "habit", "module"], bimby: true },
  { name: "Graph BIMBY", job: "turns what you say about an item on BIM's graph tab into proposed changes", words: ["graph"], bimby: true },
  { name: "Critic BIMBY", job: "reads your words and a finished plan, and says what does not match", words: ["critic", "check", "mismatch"], bimby: true },
  { name: "Commands BIMBY", job: "remembers how to run your programs and says the command back", words: ["command", "commands", "terminal", "run"], bimby: true },
  { name: "Flight BIMBY", job: "turns a pasted booking into a flight item and a calendar event", words: ["flight", "booking", "trip"], bimby: true },
  { name: "Onboard BIMBY", job: "the first-run walk through Brain2, and page tours", words: ["onboard", "tour", "setup"], bimby: true },
]

/** The line talks about building or finding a part of the app: "a now bimby", "is there a module for …". */
const ABOUT_APP = /\b(bimby|bimbies|module|feature|brain2|app|build|building|make an?|create|creating|exists?|already have)\b/i

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[a-z][a-z-]*/g) ?? [])

/**
 * The parts a line names, for the reply's APP PARTS block. Empty unless the line is about the app.
 * With no part named, the BIMBY names alone, so "is there a BIMBY for X?" can be answered "no".
 */
export function appPartsFor(text: string, max = 6): AppPart[] {
  if (!ABOUT_APP.test(text)) return []
  const words = wordsOf(text)
  const hit = APP_PARTS.map((p) => ({ p, n: p.words.filter((w) => words.has(w)).length + (words.has(p.name.toLowerCase().split(" ")[0]) ? 1 : 0) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((x) => x.p)
  return hit
}

/**
 * "a now bimby", "a \"now\" BIMBY": the BIMBIES a line names that are not built, by code. The model
 * once read the `now` verb as a Now BIMBY that "already exists"; this says plainly that it does not.
 */
export function unbuiltBimbies(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\b["'“”‘’]?([a-z][a-z-]*)["'“”‘’]?\s+bimby\b/gi)) {
    const word = m[1]!.toLowerCase()
    if (["a", "an", "the", "this", "that", "my", "new", "one", "another"].includes(word)) continue
    const known = APP_PARTS.some((p) => p.bimby && p.name.toLowerCase().split(/\s+/)[0]!.replace(/s$/, "") === word.replace(/s$/, ""))
    const name = `${word[0]!.toUpperCase()}${word.slice(1)} BIMBY`
    if (!known && !out.includes(name)) out.push(name)
  }
  return out
}

/** The block the reply model reads. */
export function appPartsBlock(text: string): string {
  if (!ABOUT_APP.test(text)) return ""
  const parts = appPartsFor(text)
  const names = APP_PARTS.filter((p) => p.bimby).map((p) => p.name).join(", ")
  const unbuilt = unbuiltBimbies(text)
  return [
    "APP PARTS (what Brain2 already has; a BIMBY is a small sub-agent with exactly one job; a verb is a word typed in BIM chat, not a BIMBY):",
    ...parts.map((p) => `- ${p.name}${p.bimby ? "" : p.name.endsWith("verb") ? "" : " (a screen part, not a BIMBY)"}: ${p.job}`),
    `All BIMBIES today: ${names}.`,
    ...unbuilt.map((n) => `NOT BUILT: there is no ${n}. The parts above are what it would draw on.`),
  ].join("\n")
}
