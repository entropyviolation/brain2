/**
 * lib/modas/learning/golden.ts — The Told golden turns, as a regression check (M6, pure)
 *
 * A proposed sensor fails when it would also fire on a line the Told seeds already read. Demo fiction only,
 * names from the approved example list. The same lines are the golden turns in `told-sensors.test.ts`.
 */
import { plainSentence } from "@/lib/modas/sentences"
import type { Sensor } from "@/lib/modas/sensors/sensor-type"

/** One golden turn per Told seed, and a second phrasing. */
export const TOLD_GOLDEN: { key: string; kind: string; lines: [string, string] }[] = [
  { key: "dislikes", kind: "dislikes", lines: ["I can't stand waiting in line with Carl Jung", "I really hate cold coffee"] },
  { key: "likes", kind: "likes", lines: ["I love reading Ada Lovelace's notes", "I'm into long walks after dinner"] },
  { key: "wants", kind: "wants", lines: ["I want a signed print of Marilyn Monroe", "I'm saving up for a film camera"] },
  { key: "values", kind: "values", lines: ["I care deeply about what Ada Lovelace started", "I believe in second chances"] },
  { key: "values-matters", kind: "values", lines: ["Writing letters like Carl Jung matters to me", "Keeping promises really matters a lot to me"] },
  { key: "values-what-matters", kind: "values", lines: ["What matters most to me is a quiet morning with Marilyn Monroe films", "what matters to me is a calm home"] },
  { key: "pattern", kind: "pattern", lines: ["I always quote Marilyn Monroe at parties", "I tend to walk to work"] },
]

export const GOLDEN_LINES: readonly string[] = TOLD_GOLDEN.flatMap((g) => g.lines)

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function hits(line: string, re: RegExp): boolean {
  re.lastIndex = 0
  return re.test(plainSentence(line))
}

/**
 * Lines a candidate would also read. A pattern that does not compile fails every turn. Words shorter than 4
 * characters are ignored, so a spec of "tea" does not collide with these lines by accident. Entity, source,
 * learned and composite sensors do not read the Told sentences.
 */
export function goldenFailures(candidate: Pick<Sensor, "kind" | "spec" | "flags" | "scope">): string[] {
  if (candidate.scope.length && !candidate.scope.includes("chat")) return []
  if (candidate.kind === "pattern") {
    let re: RegExp
    try {
      re = new RegExp(candidate.spec, (candidate.flags || "i").replace(/[gy]/g, ""))
    } catch {
      return ["the pattern does not compile"]
    }
    return GOLDEN_LINES.filter((line) => hits(line, re))
  }
  if (candidate.kind === "words") {
    const words = candidate.spec
      .split("\n")
      .map((s) => s.trim())
      .filter((w) => w.length >= 4)
    if (!words.length) return []
    return GOLDEN_LINES.filter((line) => words.some((w) => hits(line, new RegExp(`(^|[^\\p{L}\\p{N}])${escape(w)}($|[^\\p{L}\\p{N}])`, "iu"))))
  }
  return []
}
