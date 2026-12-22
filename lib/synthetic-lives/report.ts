/**
 * lib/synthetic-lives/report.ts — The synthetic-lives report: the scorecard section, then each life's misses (pure)
 */
import { formatSelfImageSection, type SelfImageSection } from "@/lib/bim-scorecard/self-image"
import type { PersonaScore } from "./harness"

export function formatSyntheticReport(section: SelfImageSection, scores: readonly PersonaScore[]): string {
  const out = [formatSelfImageSection(section), ""]
  for (const s of scores) {
    out.push(`── ${s.persona} · ${s.rows} rows · loop fates ${s.loopFates.right}/${s.loopFates.found} · forecast ${s.forecast.truth}, read ${s.forecast.got}`)
    if (s.misses.claims.length) out.push(`  claims not found: ${s.misses.claims.join("; ")}`)
    if (s.misses.loops.length) out.push(`  loops not found:  ${s.misses.loops.join("; ")}`)
    if (s.misses.fates.length) out.push(`  loop ends wrong:  ${s.misses.fates.join("; ")}`)
    const ch = s.change
    out.push(`  life change: ${ch.readChanged ? "read as changed" : "NOT read as changed"} · ${ch.closed ? "closed with until" : "claim NOT closed"} · wrong tombstones ${ch.wrongTombstones} · still holding ${ch.reDerived}`)
    if (s.misses.cues.length) out.push(`  not cued:         ${s.misses.cues.join("; ")}`)
    if (s.misses.wrong.length) out.push(`  shown, not true:  ${s.misses.wrong.join("; ")}`)
    const unanswered = s.answers.sheet.filter((a) => !a.right).map((a) => `${a.q}${a.answered ? " (answered, wrong)" : ""}`)
    if (unanswered.length) out.push(`  not answered right: ${unanswered.join("; ")}`)
    if (s.blind.length) out.push(`  blind map: ${s.blind.join(", ")}`)
  }
  return out.join("\n")
}
