/**
 * lib/strategy-library/strategies.ts — One plain list of ways to start, and the switches
 *
 * Each row is a kind, the barriers it fits, and the line that is said. Nothing here is a fact
 * about one person's life: no deadline, opinion, or number is invented. A line may name a
 * method ("two minutes") the person then chooses to use.
 * Blunt and loss-framing start off. Settings live on the strategy store, beside the scoreboard.
 */
import type { Barrier } from "@/lib/overcome-bimby/types"
import { SENSOR_PRIORS } from "@/lib/modas/sensors/sensor-type"

/** Same neutral prior the sensor rules use for a proposed arm (`a` hits, `b` misses). */
export const STRATEGY_PRIOR = SENSOR_PRIORS.proposed

/** Started or done inside this many minutes of the offer. */
export const STRATEGY_WINDOW_MIN = 30

/** Unsolicited nudges in one local day. A reply the person just asked for does not spend it. */
export const STRATEGY_DAILY_CAP = 4

/** Share of picks that try the least-used fitting arm. */
export const EXPLORE_RATE = 0.2

/** This many mutes in a row, in one context, turn that arm down. */
export const MUTE_RUN = 3

export const STRATEGY_KINDS = [
  "start-smaller",
  "if-then",
  "mental-contrasting",
  "pairing",
  "body-doubling",
  "friction",
  "commitment",
  "framing",
  "timing",
  "tone",
] as const

export type StrategyKind = (typeof STRATEGY_KINDS)[number]

export const TONES = ["plain", "warm", "blunt", "playful", "coach"] as const
export type Tone = (typeof TONES)[number]

export const HOUR_BANDS = ["night", "morning", "afternoon", "evening"] as const
export type HourBand = (typeof HOUR_BANDS)[number]

export interface Strategy {
  id: string
  name: string
  kind: StrategyKind
  /** Empty fits any barrier. */
  helps: Barrier[]
  /** The sentence that is said. No invented fact. */
  line: string
  /** Tone arms only. */
  tone?: Tone
  /** Off until this person turns it on. */
  defaultOff?: boolean
}

export const STRATEGIES: Strategy[] = [
  { id: "two-minutes", name: "Two-minute start", kind: "start-smaller", helps: ["dread", "overwhelm", "vague", "boring"], line: "Set a timer for two minutes and only open the first thing. Stopping when it rings is allowed." },
  { id: "next-action", name: "Next physical action", kind: "start-smaller", helps: ["overwhelm", "vague"], line: "Write the next physical action as one line, then do only that." },
  { id: "just-open", name: "Just open it", kind: "start-smaller", helps: ["dread", "boring", "unknown"], line: "Open the file, the tab, or the page. That is the whole start." },
  { id: "when-then", name: "When, then", kind: "if-then", helps: [], line: "Name a cue you already do, then the first move. When that cue happens, do the move." },
  { id: "after-this", name: "After this thing", kind: "if-then", helps: [], line: "When you finish what is in front of you, start the smallest piece of this." },
  { id: "wish-obstacle", name: "Wish and obstacle", kind: "mental-contrasting", helps: ["dread", "overwhelm", "vague"], line: "Name what you want from this, the obstacle in the way, and the next move." },
  { id: "picture-snag", name: "Picture, then the snag", kind: "mental-contrasting", helps: ["perfectionism", "dread"], line: "Picture it done, name the one snag, then the first step past that snag." },
  { id: "beside-like", name: "Beside something you like", kind: "pairing", helps: ["boring", "dread"], line: "Do this beside something you already like. You choose what." },
  { id: "before-and-after", name: "Before and after", kind: "pairing", helps: ["boring"], line: "Put something you like just before it and just after it, then start." },
  { id: "alongside", name: "Work alongside", kind: "body-doubling", helps: ["dread", "boring", "overwhelm", "unknown"], line: "Work beside someone for a short block, in the room or on a call. You choose who." },
  { id: "tell-one", name: "Tell one person", kind: "body-doubling", helps: ["dread", "unknown"], line: "Tell one person you are starting. You choose who, and what you say." },
  { id: "remove-one", name: "Remove one step", kind: "friction", helps: ["overwhelm", "vague"], line: "Remove one step between you and starting." },
  { id: "add-one", name: "Add one step", kind: "friction", helps: ["boring", "dread"], line: "Add one step between you and whatever usually pulls you away." },
  { id: "phone-away", name: "Phone in another room", kind: "friction", helps: [], line: "Put the phone in another room, then begin." },
  { id: "tell-a-time", name: "A time you choose", kind: "commitment", helps: ["dread", "unknown"], line: "Tell someone a time you choose, and what you will have ready by then." },
  { id: "promise-you-want", name: "A promise you want", kind: "commitment", helps: [], line: "Make one promise you already want to keep, to one person you choose." },
  { id: "self-compassion", name: "Be on your side", kind: "framing", helps: [], line: "This is hard, and a small start still counts. Be on your own side for the first few minutes." },
  { id: "curiosity", name: "One curious minute", kind: "framing", helps: ["boring", "dread", "unknown"], line: "For one minute, look only for what is interesting. You can stop after that." },
  { id: "identity", name: "Someone who begins", kind: "framing", helps: ["dread", "perfectionism"], line: "Start as someone who begins. The first piece can be rough." },
  { id: "loss-framing", name: "Cost you already named", kind: "framing", helps: [], defaultOff: true, line: "If you have already said a cost of waiting, repeat that cost in your own words, once, then start the smallest piece." },
  { id: "usual-hour", name: "The hour you usually start", kind: "timing", helps: [], line: "If this is the hour you usually start this kind of thing, begin now. If not, choose that hour." },
  { id: "same-part", name: "The part of the day it fits", kind: "timing", helps: ["boring", "dread"], line: "Start in the part of the day this kind of step usually gets done." },
  { id: "tone-plain", name: "Plain", kind: "tone", tone: "plain", helps: [], line: "The next move, plainly: start the smallest piece." },
  { id: "tone-warm", name: "Warm", kind: "tone", tone: "warm", helps: [], line: "Take this gently. Start the smallest piece, and you may stop after a few minutes." },
  { id: "tone-blunt", name: "Blunt", kind: "tone", tone: "blunt", helps: [], defaultOff: true, line: "Start the smallest piece now." },
  { id: "tone-playful", name: "Playful", kind: "tone", tone: "playful", helps: [], line: "Play the first two minutes as a game, then you may stop." },
  { id: "tone-coach", name: "Coach", kind: "tone", tone: "coach", helps: [], line: "Name the smallest piece out loud, then begin it." },
]

export const strategyById = (id: string): Strategy | undefined => STRATEGIES.find((s) => s.id === id)

/** Said after a miss. No cost. Null when this person turned self-compassion off. */
export const SELF_COMPASSION_LINE = "This did not start, and that happens. You can come back to a smaller piece when you want."

export interface StrategyPrefs {
  /** Missing means on. */
  kinds: Partial<Record<StrategyKind, boolean>>
  tones: Partial<Record<Tone, boolean>>
  /** Missing uses the row. `false` forces off, `true` forces on. */
  arms: Partial<Record<string, boolean>>
  selfCompassion: boolean
}

export const DEFAULT_STRATEGY_PREFS: StrategyPrefs = {
  kinds: {},
  tones: { blunt: false },
  arms: { "loss-framing": false },
  selfCompassion: true,
}

export function strategyEnabled(row: Strategy, prefs: StrategyPrefs): boolean {
  if (row.kind === "tone" && row.tone) {
    const set = prefs.tones[row.tone]
    if (set === false) return false
    if (set === true) return true
    return !row.defaultOff
  }
  if (prefs.kinds[row.kind] === false) return false
  if (row.id === "self-compassion" && !prefs.selfCompassion) return false
  const arm = prefs.arms[row.id]
  if (arm === false) return false
  if (arm === true) return true
  return !row.defaultOff
}

export function lineAfterMiss(prefs: StrategyPrefs): string | null {
  return prefs.selfCompassion ? SELF_COMPASSION_LINE : null
}

/** Local day, so the cap matches the person's clock. */
export function strategyDay(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}

/** Night 0–5, morning 6–11, afternoon 12–17, evening 18–23. */
export function hourBand(now: Date): HourBand {
  const h = now.getHours()
  if (h < 6) return "night"
  if (h < 12) return "morning"
  if (h < 18) return "afternoon"
  return "evening"
}
