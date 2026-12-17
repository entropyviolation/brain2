/**
 * lib/reviewer-bimby/packet.ts — The Claude Code engine: a review as a file, answered by a scheduled task (pure)
 *
 * Instead of calling the Claude API, the app writes one **packet** per day or week to the hub's inbox
 * (`data/private/reviewer/inbox/<id>.md`): the one-pass instructions, the distilled material, and the answer's
 * shape. A scheduled Claude Code task reads each packet and writes `outbox/<id>.json`. The app reads it back and
 * `applyPacket` runs the same checks as the API engine (refs the material holds, computed strength, capped
 * questions). The run costs plan usage, not API money.
 *
 * The packet's `meta` (allowed refs, aliases, conversation titles) stays in the app, so the file holds only what
 * the model must read.
 */
import { renderConvo } from "./gather"
import { DAY_ONE_PASS, WEEK_ONE_PASS } from "./prompts"
import { readConvoNotes } from "./parse"
import { askedBlock, blankRun, dayKeepRef, dayPrompt, daySkip, defaultId, finish, weekDaysByKept, weekFinishOpts, weekPrompt, type ReviewOut, type ReviewState, type WeekMaterial } from "./review"
import type { DayMaterial, ReviewScope } from "./types"

export interface PacketMeta {
  id: string
  scope: ReviewScope
  period: string
  days: string[]
  writtenAt: string
  allowed: string[]
  /** Day: alias → full ref. Week: allowed ref → kept ref. */
  keep: Record<string, string>
  /** Week: kept ref → its day. */
  dayOfKept: Record<string, string>
  convos: { id: string; title: string }[]
  /** Characters in the packet, for the cost line. */
  chars: number
}

export interface Packet {
  meta: PacketMeta
  markdown: string
}

export const packetId = (scope: ReviewScope, period: string) => `review-${scope}-${period}`

/** The day's packet, or the reason it needs none. */
export function dayPacket(m: DayMaterial, state: ReviewState, now = new Date()): Packet | { skipped: string } {
  const skip = daySkip(m)
  if (skip) return { skipped: skip }
  const { context, allowed } = dayPrompt(m, state)
  const markdown = [
    DAY_ONE_PASS,
    "---",
    context,
    "## Conversations",
    m.convos.length ? m.convos.map(renderConvo).join("\n\n") : "(none)",
    "## Questions asked before, and the answers (do not repeat)",
    askedBlock(state.questions, 30),
  ].join("\n\n")
  const keep = dayKeepRef(m)
  return {
    meta: {
      id: packetId("day", m.date),
      scope: "day",
      period: m.date,
      days: [m.date],
      writtenAt: now.toISOString(),
      allowed: [...allowed],
      keep: Object.fromEntries([...allowed].map((r) => [r, keep(r)])),
      dayOfKept: {},
      convos: m.convos.map((c) => ({ id: c.id, title: c.title })),
      chars: markdown.length,
    },
    markdown,
  }
}

export function weekPacket(w: WeekMaterial, state: ReviewState, now = new Date()): Packet | { skipped: string } {
  const wp = weekPrompt(w, state)
  if (!wp) return { skipped: "Nothing gathered this week" }
  const f = weekFinishOpts(wp)
  const markdown = [WEEK_ONE_PASS, "---", wp.context, wp.user].join("\n\n")
  return {
    meta: {
      id: packetId("week", w.monday),
      scope: "week",
      period: w.monday,
      days: w.days,
      writtenAt: now.toISOString(),
      allowed: [...wp.allowed],
      keep: Object.fromEntries(wp.refFull),
      dayOfKept: Object.fromEntries(f.dayOfKept),
      convos: [],
      chars: markdown.length,
    },
    markdown,
  }
}

/** The answer Claude Code wrote, checked and placed exactly as the API engine's would be. */
export function applyPacket(meta: PacketMeta, json: unknown, state: ReviewState, o: { now?: Date; newId?: (p: string) => string; model?: string } = {}): ReviewOut {
  const now = o.now ?? new Date()
  const run = blankRun(meta.scope, meta.period, now.toISOString(), meta.id)
  run.calls = 1
  run.model = o.model ?? "claude-code"
  run.convos = meta.convos.length
  const allowed = new Set(meta.allowed)
  const keepRef = (r: string) => meta.keep[r] ?? r
  if (meta.scope === "day") {
    const titles = new Map(meta.convos.map((c) => [c.id, c.title]))
    for (const n of readConvoNotes(json, allowed, new Set(titles.keys()))) run.notes.push({ convoId: n.convoId, title: titles.get(n.convoId) ?? n.convoId, readings: n.readings })
    return finish(run, json, state, { allowed, keepRef, daysOf: () => [meta.period], now, newId: o.newId ?? defaultId })
  }
  const dayOfKept = new Map(Object.entries(meta.dayOfKept))
  return finish(run, json, state, { allowed, keepRef, daysOf: (refs) => weekDaysByKept({ days: meta.days }, dayOfKept, refs), now, newId: o.newId ?? defaultId })
}

/** Pull the JSON object out of what was written: tolerates a code fence or words around it. */
export function readAnswerFile(raw: string): unknown {
  const t = raw.trim()
  try {
    return JSON.parse(t)
  } catch {
    const a = t.indexOf("{")
    const b = t.lastIndexOf("}")
    if (a < 0 || b <= a) throw new Error("no JSON object in the answer")
    return JSON.parse(t.slice(a, b + 1))
  }
}
