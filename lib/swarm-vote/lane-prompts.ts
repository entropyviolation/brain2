/**
 * lib/swarm-vote/lane-prompts.ts — Prompt and schema variants for the BIM chat lane nomination (pure)
 *
 * The lane point asks cheap models which lanes have a part of a line (`nominate` in `tally.ts` keeps the lanes
 * enough of them named). The full prompt is 77 lanes of prose, about 6,000 tokens: past a 4,096-token context a
 * small model never sees the end of it. Each variant here changes one thing (list size, wording, answer shape,
 * examples) so `scripts/lane-nominate-bench.mts` can say which one a 3B model answers best. Demo fiction only;
 * the examples are not in `lane-cases.ts`.
 */

import { cleanBallot } from "./tally"

export interface LaneAction {
  name: string
  does: string
}

export interface LanePrompt {
  id: string
  note: string
  system: (actions: readonly LaneAction[]) => string
  /** JSON schema for the answer. */
  schema: (names: readonly string[]) => Record<string, unknown>
  /** The nominated lanes from a parsed answer, most fitting first. */
  read: (out: unknown, names: readonly string[]) => string[]
}

/** The first sentence-ish part of a lane's description, cut at a word. */
export function brief(does: string, max = 100): string {
  const one = does.replace(/\s+/g, " ").trim()
  if (one.length <= max) return one
  const cut = one.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 40))}…`
}

const arraySchema = (cap: number) => (names: readonly string[]) => ({
  type: "object",
  required: ["ranking"],
  properties: { ranking: { type: "array", maxItems: cap, items: { type: "string", enum: [...names] } } },
})
const readArray = (out: unknown, names: readonly string[]) => cleanBallot((out as { ranking?: unknown } | null)?.ranking, names)

const mainAlsoSchema = (names: readonly string[]) => ({
  type: "object",
  required: ["main", "also"],
  properties: {
    main: { type: "string", enum: [...names] },
    also: { type: "array", maxItems: 2, items: { type: "string", enum: [...names] } },
  },
})
const readMainAlso = (out: unknown, names: readonly string[]) => {
  const o = out as { main?: unknown; also?: unknown } | null
  return cleanBallot([o?.main, ...(Array.isArray(o?.also) ? o!.also : [])], names)
}

const list = (actions: readonly LaneAction[], how: "names" | "brief" | "full") =>
  actions.map((a) => (how === "names" ? `- ${a.name}` : `- ${a.name}: ${how === "brief" ? brief(a.does) : a.does}`)).join("\n")

const OLD = "You choose which lanes of a personal assistant chat should take the person's line. A line can be more than one job. Select every choice that has a part of it, most fitting first, and leave out choices that have no part of it. Most lines need only one."
export const STRICT = "You route one line typed into a personal assistant chat. Name the lane that should take the line. Most lines are one job: answer with one lane. Add a second or third lane only when the line plainly holds a separate request for it. Never add a lane just because it is related."
const FEW = `Examples (not real lines):
"set the oven timer to 20 minutes" -> timer
"remind me at noon to call Grace Hopper and add rice to the grocery list" -> remind, kitchen
"what's on my books list?" -> list-show
"thanks" -> short
"slept badly, spent $9 on lunch, and need to book the dentist" -> grammar, money, keep`

export const FEW12 = `Examples (not real lines). Most lines are one lane; a second lane only when the line holds a separate request:
"set the oven timer to 20 minutes" -> timer
"what's on my books list?" -> list-show
"thanks" -> short
"add rice and beans to the grocery list" -> kitchen
"remind me at noon to call Grace Hopper" -> remind
"how much did I spend this week?" -> money
"had oatmeal and a coffee" -> food
"rename this chat to errands" -> rename
"when does my flight land?" -> flight-ask
"what's the weather in Lisbon on Friday?" -> web
"remind me at noon to call Grace Hopper and add rice to the grocery list" -> remind, kitchen
"slept badly, spent $9 on lunch, and need to book the dentist" -> grammar, money, keep`

export const LANE_PROMPTS: LanePrompt[] = [
  { id: "full-old", note: "the prompt as built: every lane in full, ranking array", system: (a) => `${OLD}\n${list(a, "full")}`, schema: arraySchema(77), read: readArray },
  { id: "names-old", note: "lane names only", system: (a) => `${OLD}\n${list(a, "names")}`, schema: arraySchema(4), read: readArray },
  { id: "brief-old", note: "name plus the first 100 characters", system: (a) => `${OLD}\n${list(a, "brief")}`, schema: arraySchema(4), read: readArray },
  { id: "brief-strict", note: "brief list, one lane unless plainly more", system: (a) => `${STRICT}\n${list(a, "brief")}`, schema: arraySchema(3), read: readArray },
  { id: "brief-mainalso", note: "answer is main plus also, not a ranking", system: (a) => `${STRICT}\nAnswer with "main" (the lane with most of the line) and "also" (other lanes with a separate part, usually none).\n${list(a, "brief")}`, schema: mainAlsoSchema, read: readMainAlso },
  { id: "brief-fewshot", note: "brief list, strict, with five examples", system: (a) => `${STRICT}\n${list(a, "brief")}\n${FEW}`, schema: arraySchema(3), read: readArray },
  { id: "fewshot12", note: "brief list, twelve examples, mostly single-lane", system: (a) => `${STRICT}\n${list(a, "brief")}\n${FEW12}`, schema: arraySchema(3), read: readArray },
  { id: "fewshot12-max2", note: "twelve examples, at most two lanes", system: (a) => `${STRICT}\n${list(a, "brief")}\n${FEW12}`, schema: arraySchema(2), read: readArray },
  { id: "fewshot-max2", note: "five examples, at most two lanes", system: (a) => `${STRICT}\n${list(a, "brief")}\n${FEW}`, schema: arraySchema(2), read: readArray },
  { id: "fewshot12-60", note: "twelve examples, 60-character descriptions", system: (a) => `${STRICT}\n${a.map((x) => `- ${x.name}: ${brief(x.does, 60)}`).join("\n")}\n${FEW12}`, schema: arraySchema(3), read: readArray },
  { id: "brief-mainalso-fewshot", note: "main plus also, with five examples", system: (a) => `${STRICT}\nAnswer with "main" (the lane with most of the line) and "also" (other lanes with a separate part, usually none).\n${list(a, "brief")}\n${FEW}`, schema: mainAlsoSchema, read: readMainAlso },
  { id: "names-mainalso", note: "names only, main plus also", system: (a) => `${STRICT}\nAnswer with "main" and "also" (usually none).\n${list(a, "names")}`, schema: mainAlsoSchema, read: readMainAlso },
]

export const lanePrompt = (id: string): LanePrompt | undefined => LANE_PROMPTS.find((p) => p.id === id)

export interface NominationScore {
  share: number
  /** Share of lines whose picked set is exactly the right set. */
  exact: number
  /** Exact among lines with one right lane: a miss here is a false fan-out or a wrong lane. */
  exactSingle: number
  /** Exact among lines with several right lanes. */
  exactMulti: number
  /** Share of single-lane lines that fanned out. */
  falseFan: number
  precision: number
  recall: number
  f1: number
}

/** Replay recorded ballots (one array of rankings per line) at a nominate share. `nominate` is passed in to keep this file pure. */
export function scoreNominations(
  rows: { right: string[]; ballots: string[][] }[],
  share: number,
  nominate: (ballots: { ranking: string[] }[], share: number, max: number) => { picked: string[] },
  max = 4,
): NominationScore {
  let exact = 0, es = 0, em = 0, ns = 0, nm = 0, ff = 0, p = 0, r = 0
  for (const row of rows) {
    const picked = nominate(row.ballots.map((ranking) => ({ ranking })), share, max).picked
    const want = new Set(row.right)
    const hit = picked.filter((a) => want.has(a)).length
    const ok = hit === want.size && picked.length === want.size
    const single = row.right.length === 1
    if (ok) exact++
    if (single) { ns++; if (ok) es++; if (picked.length > 1) ff++ } else { nm++; if (ok) em++ }
    p += picked.length ? hit / picked.length : 0
    r += hit / want.size
  }
  const n = rows.length || 1
  const precision = p / n, recall = r / n
  return { share, exact: exact / n, exactSingle: ns ? es / ns : 0, exactMulti: nm ? em / nm : 0, falseFan: ns ? ff / ns : 0, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 }
}
