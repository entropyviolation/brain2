/**
 * lib/modas/learning/propose.ts — A proposed sensor, checked and ranked (M6, pure)
 *
 * The model proposes; code places. A draft that does not compile, names no subject, or reads every source is
 * dropped. At most 3 a night, ranked by expected gain on the backtest, and never one that fails a golden turn.
 * Nothing here writes `live`.
 */
import type { SensorKind, SensorPolarity } from "@/lib/modas/sensors/sensor-type"

export const PROPOSE_CAP = 3

const KINDS = new Set<SensorKind>(["pattern", "words", "entity", "source"])
const SOURCES = new Set(["chat", "ingest", "activity", "block", "item", "text", "spend", "calendar"])
const POLARITIES = new Set<SensorPolarity>(["excite", "inhibit"])

export interface SensorDraft {
  title: string
  kind: SensorKind
  spec: string
  flags: string
  family: string
  scope: string[]
  polarity: SensorPolarity
  modaId: string
}

/** One draft from a model, or null when it cannot be a sensor. */
export function checkDraft(raw: unknown): SensorDraft | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  const kind = r.kind
  const title = typeof r.title === "string" ? r.title.trim() : ""
  const spec = typeof r.spec === "string" ? r.spec.trim() : ""
  const modaId = typeof r.modaId === "string" ? r.modaId.trim() : ""
  const scope = Array.isArray(r.scope) ? r.scope.filter((s): s is string => typeof s === "string" && SOURCES.has(s)) : []
  if (!KINDS.has(kind as SensorKind) || title.length < 2 || title.length > 80 || !spec || spec.length > 400 || !modaId || !scope.length) return null
  if (kind === "pattern") {
    try {
      new RegExp(spec, typeof r.flags === "string" ? r.flags.replace(/[gy]/g, "") : "i")
    } catch {
      return null
    }
  }
  if (kind === "words" && !spec.split("\n").some((w) => w.trim().length >= 2)) return null
  const polarity = POLARITIES.has(r.polarity as SensorPolarity) ? (r.polarity as SensorPolarity) : "excite"
  return {
    title,
    kind: kind as SensorKind,
    spec,
    flags: kind === "pattern" && typeof r.flags === "string" ? r.flags : kind === "pattern" ? "i" : "",
    family: typeof r.family === "string" ? r.family.trim().slice(0, 40) : "",
    scope,
    polarity,
    modaId,
  }
}

export function parseProposals(raw: unknown): SensorDraft[] {
  const list = raw && typeof raw === "object" && "sensors" in raw ? (raw as { sensors?: unknown }).sensors : raw
  if (!Array.isArray(list)) return []
  const out: SensorDraft[] = []
  const seen = new Set<string>()
  for (const row of list) {
    const d = checkDraft(row)
    if (!d) continue
    const key = `${d.kind}\n${d.spec}\n${d.scope.join(",")}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(d)
  }
  return out
}

/** The one call. The batch is the lines, not the vault. */
export function proposePrompt(input: { accepted: readonly string[]; surprises: readonly string[]; misses: readonly string[] }): { system: string; user: string } {
  const block = (name: string, lines: readonly string[]) => (lines.length ? `${name}:\n${lines.slice(0, 12).map((l) => `- ${l}`).join("\n")}` : "")
  return {
    system:
      "You propose at most 3 small detectors. Each reads one kind of line and votes for one subject. " +
      "Answer only with JSON {\"sensors\":[{\"title\":\"...\",\"kind\":\"words\"|\"pattern\"|\"entity\"|\"source\",\"spec\":\"...\",\"scope\":[\"chat\"],\"modaId\":\"self\",\"polarity\":\"excite\"}]}. " +
      "A words spec is one word or phrase per line. A pattern spec is a regex for a class of line, never one person's sentence. " +
      "scope is one or more of chat, ingest, activity, block, item, text, spend, calendar.",
    user: [block("Accepted", input.accepted), block("Surprises, rows nothing noticed", input.surprises), block("Recall misses", input.misses)].filter(Boolean).join("\n\n") || "Nothing new today.",
  }
}

/** `recallHits` plus precision times the rows whose waking would change. A sensor with no judged rows gains only its recall hits. */
export function expectedGain(precision: number | null, changed: number, recallHits: number): number {
  return recallHits + (precision ?? 0) * changed
}

/** Highest gain first. A golden failure is not ranked. At most `cap`. */
export function rankForCard<T extends { gain: number; golden: number }>(rows: readonly T[], cap = PROPOSE_CAP): T[] {
  return [...rows].filter((r) => r.golden === 0).sort((a, b) => b.gain - a.gain || 0).slice(0, cap)
}
