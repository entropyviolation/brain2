/**
 * lib/ops-bimby/task-status.ts — Snapshot progress onto to-do statuses
 *
 * A sitting is split into clauses. Each clause is matched to a to-do by the
 * distinctive words they share, so "Rewards module desk" can land on a longer
 * title that is not the same sentence. A clear winner is written. Two close
 * titles are a question. Nothing is created, and a task is not marked done.
 */

import type { SnapshotLane, SnapshotSitting } from "./snapshot"

/** Same column the Lists helper writes. A sentence fits a string Status. */
export const TASK_STATUS_ATTR = "item-status"

const STOP = new Set([
  "the", "and", "for", "with", "from", "this", "that", "into", "over", "about",
  "just", "also", "then", "when", "what", "how", "make", "made", "add", "fix",
  "more", "other", "some", "work", "update", "list", "lists", "task", "tasks",
  "panel", "panels", "tab", "tabs", "module", "feature", "operation", "project",
  "note", "notes", "status", "info", "log", "main", "side", "branch", "not",
  "detail", "details", "default", "defaults", "view", "screen", "page",
])

const WHERE: Record<SnapshotLane, string> = {
  committed: "On main",
  wip: "Uncommitted",
  branch: "Side branch",
  other: "Noted",
}

export interface ProgressClause {
  text: string
  where: string
}

export interface StatusCandidate {
  id: string
  title: string
}

export interface StatusWrite {
  taskId: string
  title: string
  status: string
  /** Every clause, in full, for the note. The attribute may be shorter. */
  lines: string[]
}

export interface StatusAsk {
  text: string
  where: string
  options: { id: string; title: string; score: number }[]
}

export function progressClauses(sittings: SnapshotSitting[]): ProgressClause[] {
  const out: ProgressClause[] = []
  for (const sitting of sittings) {
    const bits = sitting.text.split(/\n+|;\s*/).map((part) => part.trim()).filter((part) => part.length >= 8)
    const pieces = bits.length ? bits : [sitting.text.trim()].filter((part) => part.length >= 8)
    for (const piece of pieces) {
      const lead = /^([^:]{2,48}):\s+(.+)$/.exec(piece)
      const body = lead && lead[1]!.split(/\s+/).length <= 6 && lead[2]!.length >= 8 ? lead[2]! : piece
      const text = body.replace(/[.\s]+$/, "")
      if (text.length < 8) continue
      out.push({ text, where: WHERE[sitting.lane] })
    }
  }
  return out
}

function fold(word: string): string {
  return word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word
}

function tokens(text: string): string[] {
  const seen = new Set<string>()
  for (const raw of text.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(/\s+/)) {
    const word = fold(raw)
    if (word.length < 3 || STOP.has(word)) continue
    seen.add(word)
  }
  return [...seen]
}

/** 0–1. How much of the shorter side the other holds, after stop-words. */
export function clauseScore(clause: string, title: string): number {
  const left = tokens(clause)
  const right = tokens(title)
  if (!left.length || !right.length) return 0
  const have = new Set(right)
  const shared = left.filter((word) => have.has(word))
  if (!shared.length) return 0
  // Both sides have to carry the same idea. One word of a long clause is not a title.
  const cover = Math.min(shared.length / left.length, shared.length / right.length)
  // One distinctive word that is half the clause can be the title, when no other title has it.
  // A short leftover word only raises a question, and only when it is most of that title.
  if (shared.length === 1 && shared[0]!.length >= 6 && shared.length / left.length >= 0.5) return 0.62
  if (shared.length === 1 && left.length <= 4 && shared.length / right.length >= 0.5) return 0.42
  if (shared.length === 1) return cover * 0.45
  return cover
}

function statusLine(parts: { where: string; texts: string[] }[]): string {
  const line = parts
    .map((part) => `${part.where} — ${[...new Set(part.texts.map((text) => text.replace(/\s+/g, " ").trim()))].join(" · ")}`)
    .join("\n")
  return line.length > 280 ? `${line.slice(0, 260).replace(/\s+\S*$/, "")}…` : line
}

/**
 * Sure writes and questions. A clause is sure when its best title is at
 * least 0.5 and the next title is well behind. Otherwise a close field is
 * asked, and a weak one is left alone.
 */
export function planTaskStatuses(clauses: ProgressClause[], tasks: StatusCandidate[]): { sure: StatusWrite[]; ask: StatusAsk[] } {
  const scored = clauses.map((clause) => {
    const options = tasks
      .map((task) => ({ id: task.id, title: task.title, score: clauseScore(clause.text, task.title) }))
      .filter((row) => row.score >= 0.38)
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    return { clause, options }
  })

  const claimedTask = new Set<string>()
  const taken: { taskId: string; title: string; where: string; text: string }[] = []
  const ask: StatusAsk[] = []

  const order = scored
    .map((row, index) => ({ index, best: row.options[0]?.score ?? 0 }))
    .sort((a, b) => b.best - a.best)

  for (const { index } of order) {
    const row = scored[index]!
    const best = row.options[0]
    const second = row.options[1]
    if (!best) continue
    const gap = second ? best.score - second.score : 1
    const clear = best.score >= 0.5 && (second == null || second.score < 0.3 || gap >= 0.2)
    if (clear) {
      claimedTask.add(best.id)
      taken.push({ taskId: best.id, title: best.title, where: row.clause.where, text: row.clause.text })
      continue
    }
    if (best.score >= 0.38) {
      const close = row.options.filter((option) => best.score - option.score <= 0.2).slice(0, 4)
      ask.push({ text: row.clause.text, where: row.clause.where, options: close.length ? close : [best] })
    }
  }

  const byTask = new Map<string, { title: string; parts: { where: string; texts: string[] }[]; lines: string[] }>()
  for (const hit of taken) {
    const group = byTask.get(hit.taskId) ?? { title: hit.title, parts: [], lines: [] }
    let part = group.parts.find((row) => row.where === hit.where)
    if (!part) {
      part = { where: hit.where, texts: [] }
      group.parts.push(part)
    }
    part.texts.push(hit.text)
    group.lines.push(`${hit.where}: ${hit.text}`)
    byTask.set(hit.taskId, group)
  }

  const sureWrites: StatusWrite[] = [...byTask.entries()].map(([taskId, group]) => ({
    taskId,
    title: group.title,
    status: statusLine(group.parts),
    lines: group.lines,
  }))
  return { sure: sureWrites, ask }
}
