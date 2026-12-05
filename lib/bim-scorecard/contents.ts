/**
 * lib/bim-scorecard/contents.ts — Test contents: every BIM chat test line in one list, with what it expects and what BIM last said
 *
 * The Test contents tab of `/lab/bim-tests` reads it. The hub (`/api/bim-test-runs?contents=1`) sends the raw files:
 * the labelled lines, every set in `data/bim-test-sets/` (the regressions and loop sets too), the unlabelled drafts,
 * the line checks and the real conversations. It also sends `last`: per line text, the newest scorecard row that ran
 * it, and how many runs ran it and got the lane right. `testContents` turns that, plus the committed fixtures, into one
 * `TestLine` per line or conversation turn. Pure: no store, no fetch.
 */

import type { Conversation, TurnExpect } from "./convo"
import type { LabelledLine, PlannedEffect } from "./score"
import type { WriteCheck } from "./snapshot"
import type { JudgeVerdict } from "./judge"

/** Where a line lives. `fixture` and `convo-fixture` are committed paraphrases; the rest are the person's own lines. */
export type ContentGroup = "labelled" | "set" | "regressions" | "loop" | "draft" | "line-checks" | "convo" | "fixture" | "convo-fixture"

export const GROUP_WORD: Record<ContentGroup, string> = {
  labelled: "labelled lines",
  set: "line set",
  regressions: "corrected in chat",
  loop: "nightly loop",
  draft: "unlabelled draft",
  "line-checks": "line checks",
  convo: "conversation",
  fixture: "committed fixture",
  "convo-fixture": "committed conversation",
}

/** One raw file as the hub sends it. `rows` are the parsed JSONL rows, untouched. */
export interface ContentFile {
  file: string
  group: ContentGroup
  rows: Record<string, unknown>[]
}

/** The newest scorecard row that ran a line, cut to what the tab shows (no neurons). */
export interface LastRun {
  run: string
  at?: string
  llm?: boolean
  observed?: string
  laneRight?: boolean
  actionRight?: boolean
  chatLane?: string
  chatLaneRight?: boolean
  writeRight?: boolean
  writeChecks?: WriteCheck[]
  diff?: string[]
  route?: string
  status?: string
  kind?: string
  reply?: string
  writes?: { kind: string; summary?: string; raw?: string }[]
  cards?: string[]
  plan?: PlannedEffect[]
  invented?: string[]
  fieldsCaught?: string[]
  silentDrop?: boolean
  checks?: { name: string; ok: boolean; want: string; got: string }[]
  judge?: JudgeVerdict
  ms?: number
  /** Runs that held this line, and how many got the lane right. */
  runs: number
  right: number
}

export interface TestLine {
  key: string
  group: ContentGroup
  file: string
  text: string
  ts?: string
  user?: string
  chat?: string
  expectedLane?: string
  expectedChatLane?: string
  expectedAction?: string
  expectWrites?: string[]
  expectFields?: string[]
  missedAs?: string
  confidence?: number
  notes?: string
  flags?: string[]
  priority?: boolean
  /** BIM's reply saved with the line itself (drafts carry it; older labelled lines keep it in `actual`). */
  reply?: string
  replyKind?: string
  outcome?: string
  /** A proposed label (the nightly loop) not yet confirmed. */
  proposed?: unknown
  /** Line checks: the parts a multi-part line should split into. */
  parts?: { lane?: string; room?: string; words?: string[] }[]
  /** A conversation turn: which one, and what it expects. */
  convo?: { id: string; title: string; turn: number; of: number }
  expect?: TurnExpect
  last?: LastRun
  /** The row as stored, for the raw view. */
  raw: unknown
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined)
const strs = (v: unknown) => (Array.isArray(v) && v.length ? v.map((w) => (typeof w === "string" ? w : JSON.stringify(w))) : undefined)

function fromLabelled(r: Record<string, unknown>, group: ContentGroup, file: string, i: number): TestLine {
  const actual = r.actual as { reply?: string } | undefined
  return {
    key: `${file}#${i}`,
    group,
    file,
    text: String(r.text ?? ""),
    ts: str(r.ts),
    user: str(r.user),
    chat: str(r.chat),
    expectedLane: str(r.expectedLane),
    expectedChatLane: str(r.expectedChatLane),
    expectedAction: str(r.expectedAction),
    expectWrites: strs(r.expectWrites),
    expectFields: strs(r.expectFields),
    missedAs: str(r.missedAs),
    confidence: typeof r.labelConfidence === "number" ? r.labelConfidence : undefined,
    notes: str(r.notes),
    flags: strs(r.flags),
    priority: r.priority === true || undefined,
    reply: str(r.reply) ?? str(actual?.reply),
    replyKind: str(r.replyKind),
    outcome: str(r.outcome),
    proposed: r.proposed,
    raw: r,
  }
}

function fromLineCheck(r: Record<string, unknown>, file: string, i: number): TestLine {
  const c = (r.case ?? {}) as { id?: string; line?: string; parts?: TestLine["parts"]; from?: string }
  return {
    key: `${file}#${i}`,
    group: "line-checks",
    file,
    text: String(c.line ?? ""),
    expectedAction: c.parts?.length ? `${c.parts.length} parts: ${c.parts.map((p) => `${p.lane ?? "?"} (${(p.words ?? []).join(", ")})`).join(" · ")}` : undefined,
    expectedLane: c.parts?.[0]?.lane,
    parts: c.parts,
    notes: [str(r.set) && `set ${r.set}`, c.id, c.from].filter(Boolean).join(" · ") || undefined,
    raw: r,
  }
}

function fromConvo(c: Conversation, group: ContentGroup, file: string): TestLine[] {
  return c.turns.map((t, i) => ({
    key: `${file}#${c.id}#${i + 1}`,
    group,
    file,
    text: t.text,
    ts: i === 0 ? c.start : t.at && !t.at.startsWith("+") ? t.at : undefined,
    user: c.user,
    expectedChatLane: t.expect?.chatLane,
    expectedAction: t.expect?.judge ?? (t.expect ? undefined : "context only: not scored"),
    expectWrites: t.expect?.writes,
    convo: { id: c.id, title: c.title, turn: i + 1, of: c.turns.length },
    expect: t.expect,
    priority: c.priority || undefined,
    raw: { convo: c.id, turn: t },
  }))
}

/** Every test line, in file order: the person's lines first, then the committed fixtures. `last` is keyed by line text. */
export function testContents(
  files: ContentFile[],
  last: Record<string, LastRun>,
  fixtures: { lines: { file: string; rows: LabelledLine[] }[]; convos: { file: string; convos: Conversation[] }[] } = { lines: [], convos: [] },
): TestLine[] {
  const out: TestLine[] = []
  for (const f of files) {
    f.rows.forEach((r, i) => {
      if (f.group === "line-checks") out.push(fromLineCheck(r, f.file, i))
      else if (f.group === "convo") out.push(...fromConvo(r as unknown as Conversation, "convo", f.file))
      else out.push(fromLabelled(r, f.group, f.file, i))
    })
  }
  for (const f of fixtures.lines) f.rows.forEach((r, i) => out.push(fromLabelled(r as unknown as Record<string, unknown>, "fixture", f.file, i)))
  for (const f of fixtures.convos) for (const c of f.convos) out.push(...fromConvo(c, "convo-fixture", f.file))
  for (const l of out) {
    const hit = last[l.text]
    if (hit) l.last = hit
  }
  return out
}

/** The local day of an ISO time, or of a file named `YYYY-MM-DD-…`. */
const dayOf = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-CA") : "")

/** A line is new today when its file is dated today or it was said today (local time). */
export function isToday(l: TestLine, today = new Date().toLocaleDateString("en-CA")): boolean {
  return l.file.split("/").pop()!.startsWith(today) || dayOf(l.ts) === today
}

export type ContentShow = "all" | "today" | "unlabelled" | "missed" | "never-run"

export interface ContentFilter {
  q?: string
  file?: string
  lane?: string
  chatLane?: string
  show?: ContentShow
  today?: string
}

/** No lane and no action: a draft waiting for its label. A conversation turn is labelled by its expectation. */
export const unlabelled = (l: TestLine) => !l.expectedLane && !l.expectedAction && !l.expect

export function filterContents(lines: TestLine[], f: ContentFilter): TestLine[] {
  const words = f.q?.trim().toLowerCase()
  return lines.filter((l) => {
    if (f.file && l.file !== f.file) return false
    if (f.lane && l.expectedLane !== f.lane) return false
    if (f.chatLane && l.expectedChatLane !== f.chatLane) return false
    if (f.show === "today" && !isToday(l, f.today)) return false
    if (f.show === "unlabelled" && !unlabelled(l)) return false
    if (f.show === "missed" && !(l.last && (l.last.laneRight === false || l.last.actionRight === false || l.last.chatLaneRight === false || l.last.writeRight === false))) return false
    if (f.show === "never-run" && l.last) return false
    if (words) {
      const hay = [l.text, l.expectedAction, l.notes, l.reply, l.last?.reply, l.last?.route, l.chat, ...(l.expectWrites ?? [])].join(" ").toLowerCase()
      if (!hay.includes(words)) return false
    }
    return true
  })
}

export interface ContentTotals {
  lines: number
  labelled: number
  chatLane: number
  writes: number
  fields: number
  ran: number
  today: number
}

export function contentTotals(lines: TestLine[], today?: string): ContentTotals {
  return {
    lines: lines.length,
    labelled: lines.filter((l) => !unlabelled(l)).length,
    chatLane: lines.filter((l) => l.expectedChatLane).length,
    writes: lines.filter((l) => l.expectWrites?.length).length,
    fields: lines.filter((l) => l.expectFields?.length).length,
    ran: lines.filter((l) => l.last).length,
    today: lines.filter((l) => isToday(l, today)).length,
  }
}
