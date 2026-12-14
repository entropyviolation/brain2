/**
 * lib/episodes/name.ts — A proposed name for an Episode you have not named (code, then optionally a model)
 *
 * Law 1: the model proposes, code places. A model is asked only when the Episode has no name of yours, and its
 * answer lands in `proposedName`, never `name`. Code checks it: one plain line, at most `NAME_MAX` characters,
 * letters, digits and simple punctuation only. A name you give always wins. The model sees dates and the lines that
 * marked the run, nothing else.
 */
import type { ModelCall } from "@/lib/bim-flow/ollama"
import type { Episode, EpisodeKind } from "./types"

export const NAME_MAX = 40

const KIND_WORD: Record<EpisodeKind, string> = { trip: "Trip", sick: "Sick spell", crunch: "Crunch", holiday: "Holiday", change: "Change" }
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "Dec 3", from "2026-12-03". */
export function shortDay(day: string): string {
  const [, m, d] = day.split("-").map(Number)
  return `${MONTHS[m! - 1]} ${d}`
}

export function spanLabel(e: Pick<Episode, "from" | "to">): string {
  return e.from === e.to ? shortDay(e.from) : `${shortDay(e.from)} to ${shortDay(e.to)}`
}

/** The name code proposes: the kind and the span. */
export function codeName(e: Episode): string {
  return `${KIND_WORD[e.kind ?? e.suggestedKind]}, ${spanLabel(e)}`
}

/** A model's name made safe: one short line of plain characters, or null. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const flat = raw.replace(/[^\p{L}\p{N} ,.'&()/-]/gu, "").replace(/\s+/g, " ").trim()
  if (flat.length < 2) return null
  return flat.length > NAME_MAX ? flat.slice(0, NAME_MAX).trim() : flat
}

const SYSTEM =
  "Episode namer. You get a run of days that differed from the days around them, with the signals that marked it. " +
  'Reply with a short plain name, two to five words, no emoji, no judgement of the person. JSON: {"name": "..."}.'

/**
 * A name proposal for an Episode with none of yours. With `ask` (a `ModelCall`), the model's cleaned answer; if
 * it fails or is unusable, the code name. Never runs for a named Episode: returns null.
 */
export async function proposeEpisodeName(e: Episode, ask?: ModelCall): Promise<{ name: string; by: "model" | "code" } | null> {
  if (e.name) return null
  if (ask) {
    try {
      const out = (await ask({
        system: SYSTEM,
        user: [`Days: ${e.from} to ${e.to} (${e.days})`, `Looks like: ${e.kind ?? e.suggestedKind}`, ...e.marks.map((m) => `- ${m.line}`)].join("\n"),
        schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
        maxTokens: 40,
      })) as { name?: unknown } | null
      const name = cleanName(out?.name)
      if (name) return { name, by: "model" }
    } catch {
      // A down model leaves the code name.
    }
  }
  return { name: codeName(e), by: "code" }
}
