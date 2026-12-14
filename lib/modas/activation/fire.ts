/**
 * lib/modas/activation/fire.ts — Run one sensor on one row: a strength from 0 to 1, or nothing (pure)
 *
 * M5. A sensor never writes and is never evidence. Kinds:
 * - `pattern`: the regex source in `spec`, flags in `flags`. Fires 1 when the whole line, or any one of its sentences
 *   in the plain form the Told reader reads (`lib/modas/sentences.ts`), matches; so a `^` anchor works mid-line.
 * - `words`: one word or phrase per line. Each hit is a cue at one half: `1 - 0.5^hits`.
 * - `entity`: an Item id. Fires 1 when the row touches it (`itemIds`, `with`), or names it (`ReaderContext.names`).
 * - `source`: `key=value` pairs joined by `;`, all must hold: `source`, `kind`, `order`, `with` (contains),
 *   `centsOver`, `centsUnder`, `afterMin`, `beforeMin`. Fires 1.
 * - `composite`: member sensor ids, one per line. Fires at the weakest member's strength when all fired.
 * - `learned`: **Planned** (M6). Never fires; reported as not run.
 */
import type { Sensor } from "@/lib/modas/sensors/sensor-type"
import { plainSentence, sentences, tidySentence } from "@/lib/modas/sentences"
import type { ActivationRow, ReaderContext } from "./types"

export type FireResult = { strength: number } | { notRun: string } | null

const regexCache = new Map<string, RegExp | null>()

function compile(source: string, flags: string): RegExp | null {
  const key = `${flags}\u0000${source}`
  if (regexCache.has(key)) return regexCache.get(key)!
  let re: RegExp | null = null
  try {
    re = new RegExp(source, flags.replace(/[gy]/g, ""))
  } catch {
    re = null
  }
  regexCache.set(key, re)
  return re
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** True when `name` appears in `text` as whole words, any case. */
export function namesIn(text: string, name: string): boolean {
  const n = name.trim()
  if (n.length < 2) return false
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escape(n)}($|[^\\p{L}\\p{N}])`, "iu").test(text)
}

function lines(spec: string): string[] {
  return spec
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
}

function sourceHolds(spec: string, row: ActivationRow): boolean | null {
  const pairs = spec
    .split(";")
    .map((p) => p.trim())
    .filter(Boolean)
  if (!pairs.length) return null
  for (const pair of pairs) {
    const at = pair.indexOf("=")
    if (at < 1) return null
    const key = pair.slice(0, at).trim()
    const value = pair.slice(at + 1).trim()
    const num = Number(value)
    switch (key) {
      case "source":
        if (row.source !== value) return false
        break
      case "kind":
        if ((row.kind ?? "") !== value) return false
        break
      case "order":
        if (row.order !== value) return false
        break
      case "with":
        if (!(row.with ?? "").toLowerCase().includes(value.toLowerCase())) return false
        break
      case "centsOver":
        if (!Number.isFinite(num) || !(typeof row.cents === "number" && row.cents > num)) return false
        break
      case "centsUnder":
        if (!Number.isFinite(num) || !(typeof row.cents === "number" && row.cents < num)) return false
        break
      case "afterMin":
        if (!Number.isFinite(num) || !(typeof row.startMin === "number" && row.startMin >= num)) return false
        break
      case "beforeMin":
        if (!Number.isFinite(num) || !(typeof row.startMin === "number" && row.startMin < num)) return false
        break
      default:
        return null
    }
  }
  return true
}

/** One sensor on one row. `composite` needs the strengths already found for its members. */
export function fireSensor(
  sensor: Sensor,
  row: ActivationRow,
  ctx: ReaderContext,
  memberStrengths: ReadonlyMap<string, number> = new Map(),
): FireResult {
  switch (sensor.kind) {
    case "pattern": {
      const re = compile(sensor.spec, sensor.flags)
      if (!re) return { notRun: "bad pattern" }
      if (re.test(row.text)) return { strength: 1 }
      return sentences(row.text).some((s) => re.test(plainSentence(tidySentence(s)))) ? { strength: 1 } : null
    }
    case "words": {
      const words = lines(sensor.spec)
      if (!words.length) return { notRun: "no words" }
      const hits = words.filter((w) => namesIn(row.text, w)).length
      return hits ? { strength: 1 - 0.5 ** hits } : null
    }
    case "entity": {
      const id = sensor.spec.trim()
      if (!id) return { notRun: "no entity" }
      if (row.itemIds?.includes(id)) return { strength: 1 }
      const names = ctx.names[id] ?? []
      if (row.with && names.some((n) => n.toLowerCase() === row.with!.trim().toLowerCase())) return { strength: 1 }
      return names.some((n) => namesIn(row.text, n)) ? { strength: 1 } : null
    }
    case "source": {
      const holds = sourceHolds(sensor.spec, row)
      if (holds === null) return { notRun: "bad condition" }
      return holds ? { strength: 1 } : null
    }
    case "composite": {
      const members = lines(sensor.spec)
      if (!members.length) return { notRun: "no members" }
      let min = 1
      for (const m of members) {
        const s = memberStrengths.get(m)
        if (s === undefined) return null
        min = Math.min(min, s)
      }
      return { strength: min }
    }
    case "learned":
      return { notRun: "learned sensors are not built yet" }
  }
}
