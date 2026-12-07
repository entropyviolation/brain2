/**
 * lib/timer-bimby/parse.ts — What a line asks of the Timer BIMBY
 *
 * Pure. Only lines that say "timer", "stopwatch", "countdown" or "time me" are read, so a plain "starting dishes"
 * stays the grammar lane's activity start. A start may carry a countdown length ("set a timer for 20 minutes",
 * "1 hr countdown") or an end on the clock ("countdown to 6:50", "timer until 7pm"), and a label taken from the
 * line ("start with the kitchen … start a timer" → "kitchen"). A running timer can be paused and resumed.
 *
 * Why (2026-12-06, live): "start a countdown timer to 6:50" started a stopwatch, and "pause the timer" stopped it.
 */
import { parseClock } from "@/lib/ingest/bim-facts"

export type TimerAsk =
  | { kind: "start"; label?: string; minutes?: number; until?: string; countdown?: boolean }
  | { kind: "stop" }
  | { kind: "cancel" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "status" }

const NOUN = String.raw`(?:timer|stop\s?watch|count\s?-?down)`
const TIMER = new RegExp(String.raw`\b(?:timer|stop\s?watch|count\s?-?down|time\s+me|time\s+this|time\s+it)\b`, "i")
const STOP = new RegExp(
  String.raw`\b(?:stop|end|finish(?:ed)?|done)\b[^.?!]{0,20}\b(?:${NOUN}|timing)\b|\b${NOUN}\b[^.?!]{0,12}\b(?:stop|off|done)\b|\bstop\s+timing\b|\bi'?m\s+done\b[^.?!]{0,20}\btimer\b`,
  "i",
)
const CANCEL = new RegExp(String.raw`\b(?:cancel|clear|scrap|reset|kill|delete)\b[^.?!]{0,20}\b${NOUN}\b`, "i")
const PAUSE = new RegExp(String.raw`\b(?:pause|hold)\b[^.?!]{0,20}\b${NOUN}\b|\b${NOUN}\b[^.?!]{0,12}\bpause\b`, "i")
const RESUME = new RegExp(
  String.raw`\b(?:resume|unpause|un-pause|continue|keep\s+going\s+(?:with|on)|start\s+back\s+up|restart\s+the\s+paused)\b[^.?!]{0,20}\b${NOUN}\b|\b${NOUN}\b[^.?!]{0,12}\b(?:resume|back\s+on|going\s+again)\b`,
  "i",
)
const STATUS = new RegExp(
  String.raw`\b(?:how\s+long|how\s+much\s+time|time\s+left|where'?s|what'?s)\b[^.?!]{0,30}\b${NOUN}\b|\b${NOUN}\b\s*(?:status|\?)\s*$|^\s*(?:timer|countdown)\s*$`,
  "i",
)
// "start and timer now" is a slip for "start a timer now"; set, run and begin start one too.
const START = new RegExp(
  String.raw`\b(?:start(?:ing)?|set(?:ting)?|run|begin|put|kick\s+off|turn\s+on|make)\b[^.?!]{0,16}\b${NOUN}\b|\btime\s+(?:me|this|it)\b|\b${NOUN}\s+(?:for|on|now|to|until|till|til|of)\b|\b\d+\s*(?:-|\s)?(?:min(?:ute)?s?|m|hours?|hrs?|hr|h)\s+${NOUN}\b|^\s*count\s?-?down\b|\bcount\s+down\s+(?:from|to|until)\b|\b(?:an?|one|half\s+an?)\s+hour\s+${NOUN}\b`,
  "i",
)
/** A line that asks for a countdown, with or without its length. */
const COUNTDOWN = /\bcount\s?-?down\b/i

const UNITS: Record<string, number> = { h: 60, hr: 60, hrs: 60, hour: 60, hours: 60 }

/** "20 minutes", "1.5 hours", "an hour", "half an hour", "1h 30m": a countdown length in minutes. */
export function readMinutes(text: string): number | undefined {
  const t = text.toLowerCase()
  if (/\bhalf\s+an?\s+hour\b/.test(t)) return 30
  if (/\b(?:an|one)\s+hour\b/.test(t)) return 60
  const hm = /\b(\d+)\s*h(?:ours?|rs?)?\s*(?:and\s+)?(\d+)\s*m(?:in(?:ute)?s?)?\b/.exec(t)
  if (hm) return Number(hm[1]) * 60 + Number(hm[2])
  const one = /\b(\d+(?:\.\d+)?)\s*(?:-|\s)?(min(?:ute)?s?|m|hours?|hrs?|hr|h)\b/.exec(t)
  if (!one) return undefined
  const n = Number(one[1])
  const per = UNITS[one[2]!] ?? 1
  const minutes = Math.round(n * per)
  return minutes > 0 && minutes <= 24 * 60 ? minutes : undefined
}

const FILLER = /^(?:the|a|an|my|this|that|some|doing|to)\s+/i

/** The thing being timed, when the line names one: "start with the kitchen", "timer for dishes", "how long it takes me to fold laundry". */
export function readLabel(text: string): string | undefined {
  const tries = [
    /\bhow\s+long\s+(?:it\s+takes?\s+(?:me\s+)?|i\s+take\s+)?to\s+([a-z][a-z' -]{1,40}?)(?=[.,!?]|\s+(?:and|then|now|rn)\b|$)/i,
    /\b(?:start(?:ing)?|begin(?:ning)?)\s+(?:with|on)\s+([a-z][a-z' -]{1,40}?)(?=[.,!?]|\s+(?:and|then|now|rn|first)\b|$)/i,
    /\b(?:timer|countdown|time\s+me)\s+(?:for|on|while\s+i)\s+(?!\d|an?\s+hour|half\s+an?\s+hour|one\s+hour)([a-z][a-z' -]{1,40}?)(?=[.,!?]|\s+(?:and|then|now|rn|until|till|to)\b|$)/i,
    /\b(?:timer|countdown|time\s+me)\s+(?:for|on|to|until)\s+\d[^,.!?]*?\b(?:for|on|while\s+i)\s+([a-z][a-z' -]{1,40}?)(?=[.,!?]|\s+(?:and|then|now|rn)\b|$)/i,
  ]
  for (const re of tries) {
    const m = re.exec(text)
    if (!m) continue
    let label = m[1]!.trim()
    while (FILLER.test(label)) label = label.replace(FILLER, "")
    label = label.replace(/\s+(?:now|rn|please|pls)$/i, "").trim()
    if (label && !/^(?:it|this|that|now|me|timer|countdown|an?\s+hour|half\s+an?\s+hour)$/i.test(label) && label.split(/\s+/).length <= 4) return label
  }
  return undefined
}

/** "until 6:50", "to 7pm", "till noon": the clock a countdown ends on. A bare number after "to" needs no unit after it. */
export function readUntil(text: string, now: Date): Date | undefined {
  const re = /\b(until|till|til|'til|to|at|for|ends?\s+at)\s+(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|noon|midnight)(\s+(?:tonight|today|tomorrow))?/gi
  for (const m of text.matchAll(re)) {
    const word = m[1]!.toLowerCase()
    const clock = m[2]!.trim()
    const after = text.slice(m.index! + m[0].length)
    // "for 20 minutes", "to 20 min": a length, not a clock.
    if (/^\s*(?:-|\s)?(?:min(?:ute)?s?|m\b|hours?|hrs?|hr\b|h\b|sec(?:ond)?s?)/i.test(after)) continue
    // "for 6" or "at 7" alone is too thin; "for" and "at" need a colon or am/pm.
    if ((word === "for" || word === "at" || word === "to") && !/:|[ap]\.?m/i.test(clock) && !COUNTDOWN.test(text) && !/^(?:noon|midnight)$/i.test(clock)) continue
    const at = parseClock(`${clock}${m[3] ?? ""}`, now)
    if (at && at.getTime() > now.getTime() && at.getTime() - now.getTime() <= 24 * 3_600_000) return at
  }
  return undefined
}

export function readTimerAsk(text: string, now = new Date()): TimerAsk | null {
  const t = text.trim()
  if (!t || !TIMER.test(t)) return null
  if (CANCEL.test(t)) return { kind: "cancel" }
  if (PAUSE.test(t)) return { kind: "pause" }
  if (RESUME.test(t)) return { kind: "resume" }
  if (STOP.test(t)) return { kind: "stop" }
  if (STATUS.test(t)) return { kind: "status" }
  if (!START.test(t)) return null
  const countdown = COUNTDOWN.test(t)
  const until = readUntil(t, now)
  const asksLength =
    countdown ||
    /\btimer\s+(?:for|of|to)\b|\btimer\s+\d|\b(?:set|start|make)\b[^.?!]{0,16}\btimer\b[^.?!]*\bfor\b|\d\s*(?:-|\s)?(?:min(?:ute)?s?|m|hours?|hrs?|hr|h)\s+timer\b|\bhalf\s+an\s+hour\b|\ban\s+hour\b/i.test(t)
  const minutes = until ? (until.getTime() - now.getTime()) / 60_000 : asksLength ? readMinutes(t) : undefined
  const label = readLabel(t)
  return {
    kind: "start",
    ...(label ? { label } : {}),
    ...(minutes ? { minutes } : {}),
    ...(until ? { until: until.toISOString() } : {}),
    ...(countdown && !minutes ? { countdown: true } : {}),
  }
}

/** "6:50 PM": a countdown's end on the clock. */
export function clockLabel(iso: string): string {
  const d = new Date(iso)
  const h = d.getHours()
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}

/** "32 min", "1 hr 5 min", "45 sec". */
export function formatSpan(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s} sec`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest ? `${h} hr ${rest} min` : `${h} hr`
}

/** "12:41", "1:02:07": the face of a running timer. */
export function formatFace(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}
