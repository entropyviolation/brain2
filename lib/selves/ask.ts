/**
 * lib/selves/ask.ts — The two Self-ask answers of §16, from kept snapshots (pure)
 *
 * "What was I like last December?" reads that month's snapshot. "What changed since spring?" diffs that month's
 * snapshot against this month's. Each line is a claim's own dated sentence or a count.
 */
import { diffLines, monthName, selfDiff, snapshotLines, type SelfSnapshot } from "./snapshot"

export interface SelvesReply {
  text: string
  route: string
}

export function answerWasLike(snapshots: Readonly<Record<string, SelfSnapshot>>, month: string): SelvesReply {
  const snap = snapshots[month]
  if (!snap || !snap.claims.length) {
    return { text: `No self-claims were held in ${monthName(month)}: nothing seen by then, or nothing kept from then.`, route: "SELF-ASK · was like · none · code" }
  }
  const how = snap.how === "kept" ? "kept" : "rebuilt from when each claim was seen"
  return {
    text: `${monthName(month)}, as of ${snap.at} (${how}), ${snap.claims.length} claims, strongest first by Me:\n${snapshotLines(snap).join("\n")}`,
    route: `SELF-ASK · was like · ${month} · ${snap.claims.length} · code`,
  }
}

export function answerChangedSince(snapshots: Readonly<Record<string, SelfSnapshot>>, month: string, current: string): SelvesReply {
  const from = snapshots[month]
  const to = snapshots[current]
  if (!from || !to || month >= current) {
    return { text: `I have no snapshot for ${monthName(month)} to compare with.`, route: "SELF-ASK · changed since · none · code" }
  }
  const d = selfDiff(from, to)
  const lines = diffLines(d)
  const head = `Since ${monthName(month)} (${from.at}, ${from.claims.length} claims) to ${to.at} (${to.claims.length} claims):`
  if (!lines.length) return { text: `${head}\nNo new likes, dropped patterns, moves in people or values, or closed claims.`, route: `SELF-ASK · changed since · ${month} · 0 · code` }
  return { text: `${head}\n${lines.join("\n")}`, route: `SELF-ASK · changed since · ${month} · ${lines.filter((l) => l.startsWith("•")).length} · code` }
}
