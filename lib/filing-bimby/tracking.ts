/**
 * lib/filing-bimby/tracking.ts — The Tracking lane: times inferred, not just stamped (pure)
 *
 * Every filing here is an executor line, so it lands where a typed command would.
 * - "got up a while ago" is a wake time 12–27 minutes before the line, marked est.
 * - "carl gave me 1 tylenol" is a drug intake, one tablet, from that person. Never money.
 * - "gonna prac piano rn first" starts piano practice now; a habit with that name is checked for today.
 * - "did a little sketch in the car" is drawing a few minutes back, in the car.
 * - "went to A and then B prior … was in C … back in the car" is a
 *   trail of places, oldest first, spread over the hour before the line.
 * - Mood is read from force and a few words; company from people present.
 * - A blank of over an hour after an open activity is offered as its end, with what came next to pick.
 */

import { readBlocks } from "./blocks"
import { doseOfDay, drugIn, ordinal, saysAnother } from "./meds"
import { file, namesUp, personMeant, type Scan } from "./scan"
import { filedToday } from "./thread"
import { clock12, clockSaid, clockSay, dayKey, minutesBefore, titleCase } from "./words"

const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, half: 0.5 }

const est = (d: Date) => `${clock12(d)} est`

function readWake(scan: Scan): void {
  scan.clauses.forEach((c, i) => {
    const m = /\b(?:woke|got)\s+up\b(?:\s+(a\s+(?:bit|lil\s+bit|little\s+bit|little\s+while|while)|just\s+now|(\d+)\s*(min|mins|minutes|hours?|hrs?))\s+ago)?/i.exec(c)
    if (!m) return
    const now = scan.ctx.now
    // "woke up at about noon": the clock said, not a guess.
    const atSaid = m[1] ? null : /\b(?:woke|got)\s+up\s+(?:at\s+(?:about\s+|around\s+|like\s+|~\s*)?|about\s+|around\s+)((?:noon|midday|\d{1,2}(?::\d{2})?\s*(?:am|pm)?))(?!\s*(?:min|hour|hr))/i.exec(c)
    const said = atSaid ? clockSaid(/^\d{1,2}$/.test(atSaid[1]!.trim()) ? `${atSaid[1]!.trim()}:00` : atSaid[1]!, now, "past") : null
    if (said && said.getTime() <= now.getTime()) {
      scan.facts.wake = { from: said, to: said, said: true }
      file(scan, { lane: "tracking", title: `Wake: about ${clockSay(said)}, as you said. Closes last night's sleep.`, line: `log: woke up at ${est(said)}`, why: `"${atSaid![0]}": the time you gave.`, source: c }, i)
      return
    }
    let from = minutesBefore(now, 27)
    let to = minutesBefore(now, 12)
    if (m[2]) {
      const n = Number(m[2]) * (/^h/i.test(m[3]!) ? 60 : 1)
      from = minutesBefore(now, n + 7)
      to = minutesBefore(now, Math.max(0, n - 7))
    } else if (/just/i.test(m[1] ?? "")) {
      from = minutesBefore(now, 10)
      to = now
    } else if (/while/i.test(m[1] ?? "")) {
      from = minutesBefore(now, 60)
      to = minutesBefore(now, 30)
    }
    const mid = new Date((from.getTime() + to.getTime()) / 2)
    scan.facts.wake = { from, to }
    file(scan, { lane: "tracking", title: `Wake: about ${clockSay(from)}–${clockSay(to)} (inferred). Closes last night's sleep.`, line: `log: woke up at ${est(mid)}`, why: `"${m[0]}" said at ${clockSay(now)}: about ${Math.round((now.getTime() - to.getTime()) / 60_000)}–${Math.round((now.getTime() - from.getTime()) / 60_000)} minutes before.`, source: c }, i)
  })
}

function readDrug(scan: Scan): void {
  scan.clauses.forEach((c, i) => {
    const drug = drugIn(c)
    if (!drug) return
    const n = /\b(\d+(?:\.\d+)?|a|an|one|two|three|half)\s+(?:of\s+)?(?:my\s+|an?\s+)?(?:\w+\s+)?$/i.exec(c.slice(0, drug.index))
    const count = n ? (COUNT[n[1]!.toLowerCase()] ?? Number(n[1])) : 1
    const giver = /\b([a-z]+)\s+(?:gave|handed|gives|brought|woke)\s+me\b/i.exec(c)
    const from = giver ? (/^(?:he|she|they)$/i.test(giver[1]!) ? personMeant(scan, i) : scan.people.find((p) => p.toLowerCase().startsWith(giver[1]!.toLowerCase())) ?? titleCase(giver[1]!)) : null
    const name = drug.name
    // "(2 total today)" right after it says which dose of the day this is; that clause is part of the intake.
    const next = scan.clauses[i + 1]
    const nextDose = next && /^\(?\s*\d\s*(?:total|in\s+total|so\s+far)?\s*(?:today)?\s*\)?$|^(?:that'?s\s+)?\d\s+(?:total|today)/i.test(next) ? doseOfDay(next) : null
    const dose = doseOfDay(c.slice(drug.index)) ?? nextDose ?? (saysAnother(c) ? 2 : null)
    if (nextDose) scan.taken.add(i + 1)
    // "woke me with an adderall" after "woke up at noon": taken at the wake, not at the line.
    const wake = scan.facts.wake
    const at = wake?.said && /\bwoke\s+me\b/i.test(c) ? wake.to : minutesBefore(scan.ctx.now, 2)
    const nth = dose ? `, your ${ordinal(dose)}${nextDose || doseOfDay(c.slice(drug.index)) ? "" : " (at least)"} today` : ""
    file(scan, { lane: "tracking", title: `Substance: ${name}, ${count} tablet${count === 1 ? "" : "s"}${nth}, dose unknown${from ? `, given by ${from}` : ""}, about ${clockSay(at)}. A record to compare with focus later.`, line: `intake drug: ${name.toLowerCase()} ${count} tablet${count === 1 ? "" : "s"}${from ? ` from ${from}` : ""} at ${est(at)}`, why: drug.slang ? `"${drug.word}" after a taking word is ${name}, not a person${dose ? `; ${nextDose ? `"${next}"` : "\"another\""} makes it dose ${dose} today` : ""}.` : `"${drug.word}" is a medicine; "${n?.[1] ?? "1"}" is how many, not money.`, source: c }, i)
    if (from) file(scan, { lane: "items", title: `${from}: note "gave you ${name} today"`, file: { as: "note", title: from, note: `Gave you ${count} ${name} on ${dayKey(scan.ctx.now)}.` }, why: `${from} is in People I Know.`, source: c })
  })
}

/** "gonna practice piano now", "about to start cleaning". */
function readStart(scan: Scan): void {
  scan.clauses.forEach((c, i) => {
    const m = /\b(?:gonna|going\s+to|about\s+to|bout\s+to|finna)\s+(?:go\s+)?(practice|play|start|do)\s+(?:some\s+|my\s+|the\s+)?([a-z]+(?:\s+[a-z]+)?)\s*(?:now|right\s+now)?\s*(first)?\b/i.exec(c)
    if (!m || /\b(?:later|tomorrow|tonight)\b/i.test(c)) return
    // A step said for after something else ("then I'm going to do more runs") is not a start now (2026-12-06).
    if (scan.taken.has(i) || /\b(?:then|after\s+(?:that|this)|afterwards?|next|once|eventually|potentially|maybe)\b/i.test(c.slice(0, m.index))) return
    const thing = m[2]!.replace(/\s+(?:now|first)$/i, "").toLowerCase()
    const activity = m[1]!.toLowerCase() === "practice" ? `${thing} practice` : m[1]!.toLowerCase() === "play" ? `playing ${thing}` : thing
    const first = !!m[3] || /\bfirst\b/i.test(c)
    scan.facts.start = { activity, first }
    file(scan, { lane: "tracking", title: `Activity: ${activity} from ${clockSay(scan.ctx.now)}. End stays open until your next line.`, line: `switch: to ${activity} ${clock12(scan.ctx.now)}`, why: `"${m[0].trim()}" starts it now.`, source: c }, i)
    // Only practice keeps a streak: "do more runs" or "start the dishes" is not a practice session.
    if (m[1]!.toLowerCase() === "practice") file(scan, { lane: "items", title: `${titleCase(thing)}: this session counts toward your practice streak`, file: { as: "note", title: titleCase(thing), list: "Activities", note: `Practice session from ${clockSay(scan.ctx.now)}.` }, why: "A practice session is kept on the activity's item.", source: c })
    const habit = scan.ctx.habits.find((h) => new RegExp(`\\b${thing.split(/\s+/)[0]}\\b`, "i").test(h.name))
    if (habit) file(scan, { lane: "lists", title: `Habit: ${habit.name}, checked for today`, habit: { id: habit.id, name: habit.name, day: dayKey(scan.ctx.now) }, why: `"${habit.name}" is a habit and you are doing it now.`, source: c })
  })
}

/** "made a quick sketch on the bus", "drew a little in the car". */
function readDid(scan: Scan): void {
  scan.clauses.forEach((c, i) => {
    const m = /\b(?:did|made|drew|doodled|painted|sketched)\s+(?:a\s+)?(?:little\s+|lil\s+|quick\s+|small\s+)?(doodle|drawing|sketch|painting|collage|poem|song|beat)\b(?:\s+in\s+(?:the\s+)?([a-z]+))?/i.exec(c)
    if (!m) return
    const at = minutesBefore(scan.ctx.now, 4)
    const kind = m[1]!.toLowerCase()
    const activity = /doodle|drawing|sketch/.test(kind) ? "drawing" : /painting|collage/.test(kind) ? "painting" : "making music"
    const where = m[2]?.toLowerCase()
    scan.facts.did = kind
    file(scan, { lane: "tracking", title: `Activity: ${activity}, about ${clockSay(at)}${where ? `, in the ${where}` : ""}`, line: `log: ${activity} (${kind})${where ? ` in the ${where}` : ""} at ${est(at)}`, why: `"${m[0]}" is done, a few minutes before the line.`, source: c }, i)
    if (where === "car") {
      const company = filedToday(scan.ctx.thread).map((f) => f.filing.line ?? "").filter((l) => l.startsWith("switch: company ")).map((l) => l.replace(/^switch: company /, "").replace(/\s+\d{1,2}:\d{2}[ap]m$/, "")).pop()
      file(scan, { lane: "tracking", title: `Place: the car, so you're out${company ? `, probably with ${company}` : ""}`, line: `transit: the car at ${est(at)}`, why: '"in the car" means out of the house.', source: c })
    }
    const creative = /\bcreative\b/i.test(scan.text)
    file(scan, { lane: "items", title: `Creative work: ${titleCase(kind)} ${dayKey(scan.ctx.now)}, in your art log${creative ? ". Counts toward creativity" : ""}`, file: { as: "item", title: `${titleCase(kind)} ${dayKey(scan.ctx.now)}`, list: "Art log", note: `${creative ? "Something creative. " : ""}${where ? `Made in the ${where}.` : ""}`.trim() }, why: "A thing you made is a creative work.", source: c })
  })
}

/** A trail of places: "went to the bank and then the pharmacy prior", "X was in the corner market". */
function readTrail(scan: Scan): void {
  const stops: { name: string; at: number }[] = []
  let now: string | null = null
  scan.clauses.forEach((c, i) => {
    const wasIn = /\b(?:was|were)\s+(?:in|at)\s+((?:[a-z]+\s+){0,3}?(?:outlet|market|store|mart|greens|target|costco|walmart|staples|cvs|walgreens|ralphs|vons|sprouts|trader\s+joe'?s|whole\s+foods|mall|pharmacy|dispensary))\b/i.exec(c)
    if (wasIn) {
      now = titleCase(wasIn[1]!.trim().replace(/^the\s+/i, ""))
      scan.taken.add(i)
    }
    const went = /\bwent\s+to\s+(.+?)(?:\s+prior|\s+before(?:\s+that)?|\s*$)/i.exec(c)
    if (went) {
      const names = went[1]!.split(/\s*(?:,|\band\s+then\b|\bthen\b|\band\b)\s*/).map((s) => titleCase(s.replace(/^(?:the)\s+/i, "").trim())).filter(Boolean)
      // "… prior": told backwards, from the newest.
      const back = /\b(?:prior|before)\b/i.test(c)
      for (const [k, n] of (back ? [...names].reverse() : names).entries()) stops.push({ name: n, at: k })
      scan.taken.add(i)
    }
  })
  if (!stops.length && !now) return
  const order = [...stops.map((s) => s.name), ...(now && !stops.some((s) => s.name === now) ? [now] : [])]
  const backToCar = /\bback\s+to\s+the\s+car\b/i.test(scan.text)
  const n = order.length
  const span = 60
  order.forEach((place, k) => {
    const at = minutesBefore(scan.ctx.now, span - Math.round((k * span) / Math.max(1, n)) )
    file(scan, { lane: "tracking", title: `Place: ${place}, about ${clockSay(at)}`, line: `transit: ${place} at ${est(at)}`, why: `Stop ${k + 1} of ${n}${/prior/i.test(scan.text) ? ', read backwards from "prior"' : ""}.`, source: place })
  })
  if (backToCar) file(scan, { lane: "tracking", title: `Place: back to the car, about ${clockSay(minutesBefore(scan.ctx.now, 3))}`, line: `transit: the car at ${est(minutesBefore(scan.ctx.now, 3))}`, why: '"got back to the car".', source: "back to the car" })
  if (/\b(?:taking\s+forever|took\s+forever|waited|waiting)\b/i.test(scan.text)) {
    file(scan, { lane: "tracking", title: "Mood: some waiting-in-the-car impatience", line: `note: mood: impatient, waiting in the car at ${clock12(scan.ctx.now)}`, why: '"taking forever".', source: "taking forever" })
  }
  scan.trace.push(`Trail: ${order.join(" → ")}${backToCar ? " → car" : ""}.`)
}

/** "love my outfit today, the blue jacket", "wearing a long skirt". */
function readOutfit(scan: Scan): void {
  scan.clauses.forEach((c, i) => {
    if (!/\b(?:outfit|wearing|dress|skirt|jacket|jeans|top)\b/i.test(c) || !/\b(?:outfit|wearing|like\s+my|today)\b/i.test(scan.text)) return
    const garment = /\b(dress|skirt|jacket|jeans|top|sweater|coat|jumpsuit)\b/i.exec(c)
    if (!garment) return
    const color = /\b(black|white|red|blue|green|pink|grey|gray|brown|navy|cream|purple)\b/i.exec(c)?.[1]?.toLowerCase()
    const length = /\b(midi|midlength|mid-length|maxi|mini|long|short)\b/i.exec(scan.text)?.[1]?.toLowerCase().replace(/mid-?length/, "midi")
    const name = [color, length, garment[1]!.toLowerCase()].filter(Boolean).join(" ")
    scan.facts.backs = scan.facts.backs ?? []
    file(scan, { lane: "tracking", title: `Wearing: the ${name}`, line: `note: wearing the ${name} at ${clock12(scan.ctx.now)}`, why: `"${garment[0]}" said with "outfit today".`, source: c }, i)
    if (/\b(?:like|love|flattering|cute|good)\b/i.test(c)) file(scan, { lane: "tracking", title: "Mood: feeling good about how you look", line: `note: mood: feeling good about how I look at ${clock12(scan.ctx.now)}`, why: '"flattering", "I like".', source: c })
    const origin = /\b(?:the\s+one\s+)?i\s+got\s+(?:it\s+)?in\s+([a-z]+)\b(.*?)(?:\((\d{4})\)|\b(\d{4})\b)/i.exec(scan.text)
    const year = origin?.[3] ?? origin?.[4]
    const place = origin ? titleCase(origin[1]!) : null
    const story = origin ? origin[2]!.replace(/^\s*when\s+/i, "").replace(/\bi\b/g, "you").replace(/\bmy\b/g, "your").replace(/\bwent\b/, "flew").trim() : ""
    file(scan, { lane: "items", title: `Item: ${titleCase(name)}${place ? `, bought in ${place}${year ? ` in ${year}` : ""}` : ""}`, file: { as: "item", title: titleCase(name), list: "Wardrobe", note: [/flattering/i.test(c) ? "Flattering cut." : "", place ? `Bought in ${place}${year ? ` in ${year}` : ""}${story ? `, when ${story}` : ""}.` : ""].filter(Boolean).join(" "), ...(place && year ? { links: [`${place} trip ${year}`] } : {}) }, why: "A piece of clothing you named and like.", source: c })
    if (place && year) file(scan, { lane: "items", title: `Trip: ${place} trip ${year}, linked to the dress`, file: { as: "item", title: `${place} trip ${year}`, list: "Trips", note: story ? `${capStory(story)}.` : "" }, why: "The story names a trip.", source: c })
  })
}

const capStory = (s: string) => s[0]!.toUpperCase() + s.slice(1)

function readMood(scan: Scan): void {
  const moods: string[] = []
  const t = scan.text
  if (/\bmust\b/i.test(t) && scan.push >= 1) moods.push("motivated and a bit pressured")
  if (/\b(?:enjoying|love|loving|really\s+like|excited)\b/i.test(t)) {
    const about = /\benjoying\s+(?:this\s+|the\s+)?(?:new\s+)?(.+?)(?:\)|$)/i.exec(t)?.[1]
    moods.push(about ? `pleased with the new ${namesUp(scan, about.replace(/\binterface\b/i, "screen"))}` : /excited/i.test(t) ? "excited" : "happy")
  }
  if (/\bfirst\b/i.test(t) && scan.facts.start) moods.push("easing in")
  if (/\bcreative\b/i.test(t)) moods.push("a creative lift")
  if (/\bneed\b.*\b(?:really\s+bad|so\s+bad)\b/i.test(t)) moods.push("a strong want, today")
  if (/\bnot\s+texted\s+back\b|\bowe\b/i.test(t)) moods.push("a little catch-up")
  if (!moods.length) return
  file(scan, { lane: "tracking", title: `Mood: ${moods.join("; ")}`, line: `note: mood: ${moods.join("; ")} at ${clock12(scan.ctx.now)}`, why: scan.push ? `Said with force ${scan.push} of 3.` : "From the words.", source: moods.join("; ") })
}

function readCompany(scan: Scan): void {
  const present = scan.people.filter((p) => {
    const first = p.split(/\s+/)[0]!
    return new RegExp(`\\b${first}\\s+(?:gave|handed|was|is|took|got|came|drove)\\b|\\bwith\\s+${first}\\b|\\bme\\s+and\\s+${first}\\b`, "i").test(scan.text)
  })
  if (!present.length || /\bfamily\b/i.test(scan.text) || scan.facts.company) return
  file(scan, { lane: "tracking", title: `Company: ${present.join(", ")}`, line: `switch: company ${present.join(", ")} ${clock12(scan.ctx.now)}`, why: `${present.join(", ")} ${present.length === 1 ? "is" : "are"} with you on this line.`, source: present.join(", ") })
}

/** An open activity today, then a gap of over an hour: its end, offered for one tap. */
function readGap(scan: Scan): void {
  const lastStart = [...scan.ctx.thread].reverse().find((e) => e.filings.some((f) => f.line?.startsWith("switch: to ")))
  if (!lastStart) return
  // A later line that says what you did ends it; a to-do or a thought does not.
  const later = scan.ctx.thread.filter((e) => e.at > lastStart.at && e.filings.some((f) => /^(?:switch: to |track: |transit: )/.test(f.line ?? "") || /^log: (?!woke)/.test(f.line ?? "")))
  if (later.length || scan.filings.some((f) => /^(?:switch: to |track: )/.test(f.line ?? ""))) return
  const started = new Date(lastStart.at)
  const gapMin = (scan.ctx.now.getTime() - started.getTime()) / 60_000
  if (gapMin < 75) return
  const activity = lastStart.filings.find((f) => f.line?.startsWith("switch: to "))!.line!.replace(/^switch: to /, "").replace(/\s+\d{1,2}:\d{2}[ap]m$/, "")
  const end = new Date(started.getTime() + Math.min(45, gapMin / 2) * 60_000)
  const next = scan.ctx.thread.flatMap((e) => e.filings).filter((f) => f.file?.as === "todo" && f.file.priority).map((f) => f.file!.title)
  file(scan, { lane: "tracking", title: `Blank ${clockSay(started)}–${clockSay(scan.ctx.now)}: ${activity} until about ${clockSay(end)}, then ${next.length ? next.map((n) => `"${n}"`).join(" or ") : "?"}`, line: `track: ${activity} ${clock12(started)}-${clock12(end)} est`, why: `Nothing was said for ${Math.round(gapMin)} minutes after ${activity} started; a session is about 45 minutes.`, source: lastStart.text })
  for (const n of next.slice(0, 2)) scan.choices.push({ label: n.length > 22 ? `${n.slice(0, 21)}…` : n, text: `track: ${n.replace(/^Fix\b/, "fixing").replace(/^Finish\b/, "working on")} ${clock12(end)}-${clock12(scan.ctx.now)} est` })
}

export function readTracking(scan: Scan): void {
  readWake(scan)
  readBlocks(scan)
  readDrug(scan)
  readStart(scan)
  readDid(scan)
  readTrail(scan)
  readOutfit(scan)
  readCompany(scan)
  readMood(scan)
  readGap(scan)
}
