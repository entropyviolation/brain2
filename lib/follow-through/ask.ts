/**
 * lib/follow-through/ask.ts — Only the gaps, one tap each, at natural moments
 *
 * Pure. `nextQuestion` picks one gap in the ledger and returns it as tap choices; `readAnswer`
 * reads the line a tap sends back. In order: a displacement with no reason ("what pulled you
 * away?"), a step that keeps coming back undone ("what's in the way?"), a block that just ended
 * with no feeling ("how was that?"), then a fresh plan step with no pull or push stated.
 * Every question has Skip, and a skipped gap is never asked again.
 */
import { clock } from "./link"
import { AFTER_WORDS, LEVEL_WORDS, type Action, type Ledger, type Scale, type Step } from "./types"

export interface Choice {
  label: string
  text: string
}

export interface Question {
  kind: "away" | "blocker" | "after" | "pull" | "push"
  text: string
  choices: Choice[]
}

/** A step said this many times without being done earns "what's in the way?". */
export const REPEATS_TO_ASK = 2
/** "How was that?" is asked only about a block that ended this recently. */
export const AFTER_WINDOW_MIN = 180

const AWAY = ["phone", "tired", "did not want to", "something came up", "forgot"]
const BLOCKERS = ["dread", "boring", "too big", "unclear first step", "needs someone else", "no time"]

const levels = (verb: string, what: string): Choice[] => LEVEL_WORDS.map((w, i) => ({ label: `${i} ${w}`, text: `${verb} ${i}: ${what}` }))
const skip = (what: string): Choice => ({ label: "Skip", text: `skip: ${what}` })

const hasBefore = (l: Ledger, s: Step, key: "excitement" | "resistance") => l.feelings.some((f) => f.phase === "before" && f.stepId === s.id && f.standing !== "rejected" && f[key] !== undefined)
const hasAfter = (l: Ledger, a: Action) => l.feelings.some((f) => f.phase === "after" && f.actionId === a.id && f.standing !== "rejected" && f.satisfaction !== undefined)

export function nextQuestion(l: Ledger, now: Date): Question | null {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  const steps = l.intentions.flatMap((i) => i.steps.map((s) => ({ s, i })))

  const away = steps.find(({ s, i }) => i.day === today && s.verdict === "displaced" && s.standing !== "rejected" && !s.awayReason && !s.asked.includes("away"))
  if (away) return { kind: "away", text: `What pulled you away from "${away.s.what}"?`, choices: [...AWAY.map((r) => ({ label: r, text: `away: ${r} | ${away.s.what}` })), skip(away.s.what)] }

  const stuck = [...steps].reverse().find(({ s, i }) => i.day === today && s.verdict === "open" && s.repeats.length >= REPEATS_TO_ASK && !s.blocker && !s.asked.includes("blocker"))
  if (stuck) return { kind: "blocker", text: `"${stuck.s.what}" has come up ${stuck.s.repeats.length + 1} times undone. What's in the way?`, choices: [...BLOCKERS.map((r) => ({ label: r, text: `in the way: ${r} | ${stuck.s.what}` })), skip(stuck.s.what)] }

  const ended = [...l.actions].reverse().find((a) => {
    if (a.day !== today || a.kind !== "activity" || !a.end || a.asked.includes("after") || hasAfter(l, a)) return false
    const ago = (now.getTime() - new Date(a.end).getTime()) / 60_000
    return ago >= 0 && ago <= AFTER_WINDOW_MIN
  })
  if (ended) return { kind: "after", text: `How was ${ended.what} (${clock(ended.at)}–${clock(ended.end!)})?`, choices: [...AFTER_WORDS.map((w, i) => ({ label: w, text: `after ${i}: ${ended.what}` })), skip(ended.what)] }

  // Only the newest plan of today is asked about, and only steps still ahead.
  const plan = [...l.intentions].reverse().find((i) => i.day === today && i.steps.some((s) => s.verdict === "open"))
  for (const s of plan?.steps ?? []) {
    if (s.verdict !== "open") continue
    if (!hasBefore(l, s, "excitement") && !s.asked.includes("pull")) return { kind: "pull", text: `"${s.what}": how much do you want to?`, choices: [...levels("pull", s.what), skip(s.what), { label: "Skip the rest", text: "skip all" }] }
    if (!hasBefore(l, s, "resistance") && !s.asked.includes("push")) return { kind: "push", text: `"${s.what}": how much resistance?`, choices: [...levels("push", s.what), skip(s.what), { label: "Skip the rest", text: "skip all" }] }
  }
  return null
}

export type Answer =
  | { kind: "pull" | "push"; value: Scale; what: string }
  | { kind: "after"; value: Scale; what: string }
  | { kind: "away" | "blocker"; reason: string; what: string }
  | { kind: "skip"; what: string }
  | { kind: "skip-all" }

/** The line a tap sends. Typed by hand works too: `push 3: call marilyn`. */
export function readAnswer(text: string): Answer | null {
  const t = text.trim()
  if (/^skip all$/i.test(t)) return { kind: "skip-all" }
  const level = /^(pull|push|after)\s+([0-4]):\s*(.+)$/i.exec(t)
  if (level) return { kind: level[1]!.toLowerCase() as "pull" | "push" | "after", value: Number(level[2]) as Scale, what: level[3]!.trim() }
  const why = /^(away|in the way):\s*([^|]+?)\s*\|\s*(.+)$/i.exec(t)
  if (why) return { kind: why[1]!.toLowerCase() === "away" ? "away" : "blocker", reason: why[2]!.trim(), what: why[3]!.trim() }
  const sk = /^skip:\s*(.+)$/i.exec(t)
  if (sk) return { kind: "skip", what: sk[1]!.trim() }
  return null
}

/** The gap BIM's last line asked about, read from its words: "What pulled you away from "…"?" or "… What's in the way?". */
export function openGap(lastBim: string | undefined): { kind: "away" | "blocker"; what: string } | null {
  if (!lastBim) return null
  const away = /What pulled you away from "([^"]+)"\?\s*$/.exec(lastBim)
  if (away) return { kind: "away", what: away[1]! }
  const stuck = /"([^"]+)" has come up \d+ times undone\. What's in the way\?\s*$/.exec(lastBim)
  return stuck ? { kind: "blocker", what: stuck[1]! } : null
}

/** Words that are a reason in themselves. The first one said is kept as the reason. */
const REASON_WORDS = /\b(tedious|boring|bored|tired|exhausted|sleepy|overwhelm(?:ed|ing)|frustrat(?:ed|ing)|annoying|confusing|stuck|hungry|dread|anxious|stressed|distracted|scrolling|phone|forgot|something came up|too big|too hard|no time)\b/i

/**
 * A typed answer to that gap: "what pulled me away was how tedious it was feeling", "because I got hungry", "phone".
 * Null when the line does not read as a reason (a question, or something else said instead), so it goes on as usual.
 */
export function readTypedReason(text: string): string | null {
  const t = text.trim()
  if (!t || t.length > 300 || /\?\s*$/.test(t)) return null
  const phrase =
    /\b(?:pulled me away|took me away|got me away|got in the way|in the way)\s+(?:was|is|were)\s+(.+)$/i.exec(t)?.[1] ??
    /\b(?:because|cause|cuz|bc)\s+(.+)$/i.exec(t)?.[1] ??
    null
  const word = REASON_WORDS.exec(phrase ?? t)?.[1]?.toLowerCase()
  if (word) return word
  if (!phrase) return null
  return phrase.replace(/[.!\s]+$/, "").slice(0, 60)
}

/** A line that says something urgent is happening now. A reflective question never rides on it. */
export function urgentLine(text: string): boolean {
  return /\b(?:emergency|urgent|asap|storm(?:ing|s)?|hurricane|flood(?:ing)?|fire|hospital|911|ambulance|bleeding|need to go|gotta go|have to go|got to go|gtg|brb)\b/i.test(text)
}

const SHOWER_LINE =
  /\b(?:just|about to|gonna|going to|took|take|taking|had|have|having|finished|done with|after|before)\s+(?:a\s+)?(?:shower|showered)\b|\b(?:shower|showered)\s+(?:now|rn|done|time)\b|\bjust\s+showered\b/i
const APP_CONTEXT = /\b(?:brain2|bim\s*chat|the app|this app|ios app|iphone app|mobile app|keyboard|keypad|capacitor)\b/i
const BUG_WORDS =
  /\b(?:bug|broken|crash(?:es|ed|ing)?|collaps(?:e|es|ed|ing)|glitch(?:y|es)?|keeps?\s+(?:closing|dismissing|hiding|collapsing)|won'?t\s+(?:stay|open|type)|can'?t\s+type|keyboard\s+(?:keeps|won)|dismiss(?:es|ed|ing)?(?:\s+(?:the\s+)?keyboard)?|every time i try)\b/i

/**
 * A plain life line or an app complaint, not someone naming a chore they are avoiding. Gap and pull/push
 * questions do not ride on these.
 */
export function mundaneLine(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (SHOWER_LINE.test(t)) return true
  if (APP_CONTEXT.test(t) && BUG_WORDS.test(t)) return true
  // "resistance to shower" is hygiene dread, not executive dysfunction on a task.
  if (/\b(?:resist\w*|dread\w*)\b[\s\S]{0,40}\b(?:shower|showered|bath)\b/i.test(t)) return true
  return false
}

/** Whether a pull, push, away, blocker or after question may ride on this line. */
export function mayAskReflective(said: string, question: Question | null): boolean {
  if (!question) return false
  if (mundaneLine(said) || urgentLine(said)) return false
  return true
}

/** Replies that filed nothing of their own: a plain log, a note, an Inbox capture. A gap question may ride on these. */
export const PLAIN_REPLIES: ReadonlySet<string> = new Set(["event-log", "note", "capture", "now-capture"])
/** "What pulled you away?" is asked at most once in this many minutes, whatever step it is about. */
export const GAP_REPEAT_MIN = 60

const AWAY_ASKED = /What pulled you away from "/

/**
 * Whether a gap question may ride on this reply. Only on a plain log, never on a filing (a grocery add, a To Do, a
 * card, an answer). The same question is not asked twice within `GAP_REPEAT_MIN`, and "what pulled you away?" is
 * asked at most once in that hour whatever it is about. Why: on 2026-12-01 four grocery adds in 15 minutes each
 * ended in the same "What pulled you away from …?" (`docs/AGENT_LAB_TEST_PROPOSAL.md` F3, Patch 2). The turn's one
 * question is still granted by the switchboard's budget (`lib/ingest/ask-budget.ts`).
 */
export function mayAskGap(
  reply: { kind?: string },
  question: string,
  recentBim: readonly { text: string; at: string }[],
  now: Date,
  said?: string,
): boolean {
  if (said && mundaneLine(said)) return false
  if (!reply.kind || !PLAIN_REPLIES.has(reply.kind)) return false
  const since = now.getTime() - GAP_REPEAT_MIN * 60_000
  const away = AWAY_ASKED.test(question)
  return !recentBim.some((l) => new Date(l.at).getTime() >= since && (l.text.includes(question) || (away && AWAY_ASKED.test(l.text))))
}
