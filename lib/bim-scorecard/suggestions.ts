/**
 * lib/bim-scorecard/suggestions.ts — BIM improvement suggestions, daily and per user per week (pure)
 *
 * The nightly loop (`loop.live.test.ts`) turns what it found into suggestions and merges them into
 * `data/bim-loop/suggestions.json` (gitignored), keeping each one's status. The admin dashboard's Suggestions page
 * lists them: confirm labels, queue a code fix (the `brain2-bim-fixes` Claude Code task makes a branch), dismiss.
 *
 * Kinds:
 * - `label`: a drafts file has proposed labels waiting for the person.
 * - `code-fix`: a lane still misses confirmed lines on the loop set's newest card. Scorecard-proven, so it is the
 *   only kind a fix branch starts from.
 * - `reliability`: a user had turns that errored, found no model, got no reply or were slow this week.
 * - `code-rule`: waiting proposals (not yet confirmed) that today's code misses, or that a code lane should own but
 *   today go to the model. Teach code that class of line, so BIM needs a model less each week.
 * - `model-tune`: waiting proposals that a local-model lane should own, or that no lane owns, and that go to the
 *   model today. Tune that lane's prompt or routing for a cheap local model, then judge it with a model run (`--llm`).
 * Both come from replaying the waiting proposals on today's code (`proposed-check.jsonl`). A line that is right
 * now drops out, so a suggestion made from lines fixed since they were said resolves itself.
 * - `review`: a rewrite Claude proposed after reading every BIM and BIMBY message since its last review
 *   (`scripts/bim-review.mjs`, the `brain2-bim-review` task). The nightly merge never resolves one: only the person
 *   or the fix task changes its status.
 * - `side`: a whole BIMBY chat about one person, item, list, operation, document, or topic.
 *   A flag is a hint. The fix is that BIMBY. The lines are not scored as BIM chat lanes.
 */

import { SIDE_BIMBIES } from "@/lib/bim-health/side-threads.mjs"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import type { CardRow, LaneSlip, HealthTurn, LoopDraft } from "./loop"
import { MISS_CAUSE_SAYS, rowRight, type MissCause } from "./loop"

export type SuggestionKind = "label" | "code-fix" | "reliability" | "code-rule" | "model-tune" | "review" | "side"
export type SuggestionStatus = "open" | "queued" | "working" | "branch-ready" | "needs-you" | "resolved" | "dismissed"

export interface SuggestionLine {
  n?: number
  user?: string
  ts?: string
  text: string
  reply?: string
  flags?: string[]
  lost?: boolean
  /** The thing a side-BIMBY chat was about. */
  subject?: string
  /** A label suggestion's proposal, in short: `ask · chat flight-ask · writes none · "…" (why)`, or `skip (why)`. */
  proposed?: string
}

/** A proposal in one short line. */
export function proposalText(p: NonNullable<LoopDraft["proposed"]>): string {
  const why = p.why ? ` (${p.why})` : ""
  if (p.skip) return `skip: not a test line${why}`
  return [p.expectedLane, p.expectedChatLane && `chat ${p.expectedChatLane}`, p.expectWrites?.length && `writes ${p.expectWrites.join("; ")}`, p.expectedAction && `"${p.expectedAction}"`].filter(Boolean).join(" · ") + why
}

export interface Suggestion {
  /** Stable across nights: `label|<drafts file>`, `code-fix|<lane>`, `reliability|<user>|<reason>`. */
  id: string
  kind: SuggestionKind
  users: string[]
  lane?: string
  reason?: string
  title: string
  detail: string
  count: number
  lines: SuggestionLine[]
  firstSeen: string
  lastSeen: string
  status: SuggestionStatus
  /** Set when a fix is queued: the branch the fix task works on. */
  branch?: string
  /** What the fix task or the person last said about it. */
  result?: string
  updatedAt?: string
  draftsFile?: string
}

/** Turn reasons that are BIM's own failure, not a lane choice. */
export const RELIABILITY = ["error", "no-model", "no-reply", "slow"] as const

const WEEK_MS = 7 * 86400000
const cutLine = (s: string | undefined, n: number) => String(s ?? "").replace(/\s+/g, " ").slice(0, n)

/**
 * One suggestion per side BIMBY that has a chat in tonight's health file.
 * Every turn of the chat is included. A flag on a line is a hint, not a filter.
 * The lines stay out of the BIM chat loop set.
 */
export function sideSuggestions(health: readonly HealthTurn[], base: Pick<Suggestion, "firstSeen" | "lastSeen" | "status">): Suggestion[] {
  const by = new Map<string, HealthTurn[]>()
  for (const t of health) {
    if (!t.bimby || !(t.bimby in SIDE_BIMBIES)) continue
    by.set(t.bimby, [...(by.get(t.bimby) ?? []), t])
  }
  return [...by.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([bimby, turns]) => {
      const meta = SIDE_BIMBIES[bimby as keyof typeof SIDE_BIMBIES]
      const ordered = [...turns].sort((a, b) => (a.subject ?? "").localeCompare(b.subject ?? "") || a.at.localeCompare(b.at))
      const chats = new Set(ordered.map((t) => t.subject ?? "")).size
      const n = ordered.length
      return {
        ...base,
        id: `side|${bimby}`,
        kind: "side" as const,
        users: [...new Set(ordered.map((t) => t.user))].sort(),
        lane: bimby,
        title: `Improve the ${meta.title}: ${n} turn${n === 1 ? "" : "s"} in ${chats} chat${chats === 1 ? "" : "s"}`,
        detail: `The whole chat is here, not only marked misses. Each chat is ${meta.holds}. Fix ${meta.lib}. These are not BIM chat lines: they do not join the loop set and they are not scored as a lane.`,
        count: n,
        lines: ordered.slice(0, 80).map((t) => ({ user: t.user, ts: t.at, text: cutLine(t.text, 300), reply: cutLine(t.reply, 200), ...(t.reasons?.length ? { flags: t.reasons } : {}), ...(t.subject ? { subject: t.subject } : {}) })),
      }
    })
}

/** Tonight's suggestions, before they are merged with the kept ones. */
export function freshSuggestions(x: {
  day: string
  now: number
  /** Every drafts file, each with its numbered rows. Each file with waiting proposals is one label suggestion. */
  draftFiles: readonly { file: string; drafts: readonly LoopDraft[] }[]
  health: readonly (HealthTurn & { text?: string; reply?: string })[]
  slips: readonly LaneSlip[]
  /** Who said a confirmed line, from the loop set. */
  userOf?: (text: string) => string | undefined
  /** The waiting proposals replayed on today's code (code only), when the check ran. */
  checked?: readonly (CardRow & { expectedChatLane?: string })[] | null
}): Suggestion[] {
  const out: Suggestion[] = []
  const base = { firstSeen: x.day, lastSeen: x.day, status: "open" as const }

  for (const { file, drafts } of x.draftFiles) {
    const waiting = drafts.filter((d) => d.proposed && !d.confirmedAt && !d.bimby)
    if (!waiting.length) continue
    out.push({
      ...base,
      id: `label|${file}`,
      kind: "label",
      users: [...new Set(waiting.map((d) => d.user ?? "1"))].sort(),
      title: `Confirm ${waiting.length} proposed label${waiting.length === 1 ? "" : "s"}`,
      detail: "Each new line has a proposed lane or a skip, flagged or not. Confirmed lines join the loop set and are scored.",
      count: waiting.length,
      lines: waiting.map((d) => ({ n: d.n, user: d.user, ts: d.ts, text: cutLine(d.text, 300), reply: cutLine(d.reply, 200), flags: d.flags, ...(d.proposed ? { proposed: proposalText(d.proposed) } : {}) })),
      draftsFile: file,
    })
  }

  out.push(...shiftSuggestions(x.checked ?? [], x.draftFiles, base))

  for (const s of x.slips) {
    out.push({
      ...base,
      id: `code-fix|${s.lane}`,
      kind: "code-fix",
      users: [...new Set(s.failing.map((r) => x.userOf?.(r.text)).filter((u): u is string => !!u))].sort(),
      lane: s.lane,
      title: `Fix ${s.lane}: ${s.failing.length} line${s.failing.length === 1 ? "" : "s"} across ${(s.lanes ?? [s.lane]).join(", ")}${s.lost.length ? `, ${s.lost.length} lost` : ""}`,
      detail: `Cause: ${MISS_CAUSE_SAYS[s.lane as MissCause] ?? s.lane}. One fix for every lane it touches. Branch when queued: ${s.branch}.`,
      count: s.failing.length,
      lines: s.failing.map((r) => ({ text: cutLine(r.text, 300), reply: cutLine(`${r.observed}${r.chatLane ? ` · chat ${r.chatLane}` : ""} · ${r.reply}`, 200), lost: s.lost.includes(r.text) })),
    })
  }

  const from = x.now - WEEK_MS
  const by = new Map<string, (HealthTurn & { text?: string; reply?: string })[]>()
  for (const t of x.health) {
    if (t.bimby || Date.parse(t.at) < from) continue
    for (const r of t.reasons) {
      if (!(RELIABILITY as readonly string[]).includes(r)) continue
      const k = `${t.user}|${r}`
      by.set(k, [...(by.get(k) ?? []), t])
    }
  }
  for (const [k, turns] of by) {
    const [user, reason] = k.split("|")
    out.push({
      ...base,
      id: `reliability|${k}`,
      kind: "reliability",
      users: [user],
      reason,
      title: `User ${user}: ${turns.length} ${reason} turn${turns.length === 1 ? "" : "s"} in 7 days`,
      detail: RELIABILITY_HELP[reason] ?? reason,
      count: turns.length,
      lines: turns.slice(0, 12).map((t) => ({ user, ts: t.at, text: cutLine(t.text, 300), reply: cutLine(t.reply, 200), flags: t.reasons })),
    })
  }
  out.push(...sideSuggestions(x.health, base))
  return out
}

const RELIABILITY_HELP: Record<string, string> = {
  error: "BIM answered with an error: a failed turn, a timeout, or a turn lost when BIM closed.",
  "no-model": "No model was reachable. Check the Ollama host and the model route for this user.",
  "no-reply": "BIM never answered. A turn that was still running when the chat was read also counts.",
  slow: "A stage took longer than the slow limit. Read the stage times in the turn's trace.",
}

const KEEP = new Set<SuggestionStatus>(["queued", "working", "branch-ready", "needs-you", "dismissed"])

/** An open code fix seen this many nights with the same count is stuck: it goes to `needs-you` with a note. */
export const STALE_DAYS = 5

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)

/**
 * Merges tonight's suggestions into the kept ones. A kept suggestion keeps its status, branch and result; one seen
 * again is refreshed (lines, count, last seen) and reopens if it had resolved; an open one not seen tonight resolves.
 */
export function mergeSuggestions(kept: readonly Suggestion[], fresh: readonly Suggestion[], day: string): Suggestion[] {
  const now = new Map(fresh.map((s) => [s.id, s]))
  const out: Suggestion[] = []
  for (const k of kept) {
    if (k.kind === "review") {
      out.push(k)
      continue
    }
    const f = now.get(k.id)
    now.delete(k.id)
    if (f) {
      // Seen night after night with no progress (same count, still open): not dropped, but put to the person once.
      const stuck = k.status === "open" && f.kind === "code-fix" && f.count >= k.count && daysBetween(k.firstSeen, day) >= STALE_DAYS
      out.push({
        ...f,
        firstSeen: k.firstSeen,
        status: stuck ? "needs-you" : KEEP.has(k.status) ? k.status : "open",
        ...(k.branch ? { branch: k.branch } : {}),
        ...(stuck ? { result: `Open ${daysBetween(k.firstSeen, day)} nights with no progress. Queue it, or dismiss it.`, updatedAt: day } : { ...(k.result ? { result: k.result } : {}), ...(k.updatedAt ? { updatedAt: k.updatedAt } : {}) }),
      })
    }
    else out.push(k.status === "open" ? { ...k, status: "resolved", updatedAt: `${day}` } : k)
  }
  return [...out, ...now.values()]
}

export interface UserWeek {
  user: string
  /** Flagged turns per day, oldest first, for the seven days ending on `day`. */
  perDay: { day: string; flagged: number }[]
  byReason: Record<string, number>
  open: number
}

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Each user's last seven days: flagged turns a day, by reason, and the open suggestions that name them. */
export function weekByUser(health: readonly HealthTurn[], suggestions: readonly Suggestion[], now: number): UserWeek[] {
  const days = Array.from({ length: 7 }, (_, i) => ymd(now - (6 - i) * 86400000))
  const users = new Map<string, UserWeek>()
  const get = (u: string) => {
    let w = users.get(u)
    if (!w) users.set(u, (w = { user: u, perDay: days.map((d) => ({ day: d, flagged: 0 })), byReason: {}, open: 0 }))
    return w
  }
  for (const t of health) {
    if (t.bimby) continue
    const d = days.indexOf(t.at.slice(0, 10))
    if (d === -1) continue
    const w = get(t.user)
    w.perDay[d].flagged++
    for (const r of t.reasons) w.byReason[r] = (w.byReason[r] ?? 0) + 1
  }
  for (const s of suggestions) if (s.status === "open" || s.status === "needs-you") for (const u of s.users) get(u).open++
  return [...users.values()].sort((a, b) => a.user.localeCompare(b.user))
}

/** The weekly rollup as Markdown, one section per user. Holds no chat lines. */
export function weekReport(weeks: readonly UserWeek[], suggestions: readonly Suggestion[], day: string): string {
  const out = [`# BIM week · to ${day}`, ""]
  for (const w of weeks) {
    const total = w.perDay.reduce((n, d) => n + d.flagged, 0)
    const reasons = Object.entries(w.byReason).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", ")
    out.push(`## user ${w.user}`, "", `${total} flagged turns (${w.perDay.map((d) => d.flagged).join(" ")} a day). ${reasons || "Nothing flagged."}`, "")
    const mine = suggestions.filter((s) => s.users.includes(w.user) && s.status !== "resolved" && s.status !== "dismissed")
    for (const s of mine) out.push(`- [${s.status}] ${s.title}`)
    if (mine.length) out.push("")
  }
  const fixes = suggestions.filter((s) => s.kind === "code-fix" && s.status !== "resolved" && s.status !== "dismissed")
  out.push("## Lanes (every user)", "")
  if (!fixes.length) out.push("No lane misses a confirmed line.", "")
  for (const s of fixes) out.push(`- [${s.status}] ${s.title}${s.branch ? ` · \`${s.branch}\`` : ""}`)
  return out.join("\n")
}

const laneCost = new Map<string, string>(CHAT_LANES.map((l) => [l.id, l.cost]))

/**
 * `code-rule` and `model-tune` suggestions from the replayed proposals: one per lane that should own the lines.
 * A line right on today's code is left out (fixed since it was said, or the miss was the model or a slow turn).
 */
export function shiftSuggestions(
  checked: readonly (CardRow & { expectedChatLane?: string })[],
  draftFiles: readonly { file: string; drafts: readonly LoopDraft[] }[],
  base: Pick<Suggestion, "firstSeen" | "lastSeen" | "status">,
): Suggestion[] {
  const byText = new Map<string, LoopDraft>()
  for (const f of draftFiles) for (const d of f.drafts) if (d.proposed && !d.confirmedAt) byText.set(d.text, d)
  const groups = new Map<string, { kind: SuggestionKind; lane: string; rows: CardRow[] }>()
  for (const r of checked) {
    if (rowRight(r)) continue
    const lane = r.expectedChatLane || byText.get(r.text)?.proposed?.expectedChatLane || ""
    const toModel = r.chatLane === "ladder"
    const codeLane = lane && laneCost.get(lane) === "code"
    const kind: SuggestionKind = !toModel || codeLane ? "code-rule" : "model-tune"
    const key = `${kind}|${lane || r.expected}`
    const g = groups.get(key) ?? { kind, lane: lane || r.expected, rows: [] }
    g.rows.push(r)
    groups.set(key, g)
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].rows.length - a[1].rows.length || a[0].localeCompare(b[0]))
    .map(([id, g]) => {
      const users = [...new Set(g.rows.map((r) => byText.get(r.text)?.user ?? "1"))].sort()
      const n = g.rows.length
      const lines = g.rows.map((r) => ({ text: cutLine(r.text, 300), reply: cutLine(`${r.observed}${r.chatLane ? ` · chat ${r.chatLane}` : ""} · ${r.reply}`, 200), ...(byText.get(r.text)?.proposed ? { proposed: proposalText(byText.get(r.text)!.proposed!) } : {}) }))
      return g.kind === "code-rule"
        ? { ...base, id, kind: g.kind, users, lane: g.lane, title: `Teach code the ${g.lane} lines: ${n} waiting line${n === 1 ? "" : "s"} miss in code today`, detail: "From proposed labels, not yet confirmed. Name the class of line, not one sentence; a rule in code needs no model next time.", count: n, lines }
        : { ...base, id, kind: g.kind, users, lane: g.lane, title: `Tune the ${g.lane} prompt or routing: ${n} waiting line${n === 1 ? "" : "s"} need the model`, detail: "From proposed labels, not yet confirmed. Make a cheap local model get these right (prompt, examples, routing), or find a code rule for part of them; check with a model run (--llm).", count: n, lines }
    })
}
