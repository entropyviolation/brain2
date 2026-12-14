/**
 * lib/operation-setup/flesh.ts — Living status, phases, to-dos, and waiting lines
 *
 * Proposed from the dump. This file does not write a store. Phases come from
 * "then" and from -ing clauses the ops lane already reads (`doingNow`).
 */

import { doingNow } from "@/lib/ops-bimby/status"
import type { Heard } from "./types"

export interface Fleshed {
  status: string
  phases: string[]
  todos: string[]
  waiting: string[]
}

function clean(s: string): string {
  return s.replace(/\s+/g, " ").replace(/^[\s,:;.-]+|[\s,:;.!-]+$/g, "").trim()
}

function cap(s: string): string {
  const t = clean(s)
  if (!t) return t
  return t[0]!.toUpperCase() + t.slice(1)
}

/** Split on "then" outside brackets. */
function thenParts(sentence: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  const re = /[()[\]]|\bthen\b/gi
  for (let match = re.exec(sentence); match; match = re.exec(sentence)) {
    const token = match[0]
    if (token === "(" || token === "[") depth++
    else if (token === ")" || token === "]") depth = Math.max(0, depth - 1)
    else if (depth === 0) {
      out.push(sentence.slice(from, match.index))
      from = match.index + token.length
    }
  }
  out.push(sentence.slice(from))
  return out.map(clean).filter((part) => part.length > 1)
}

function pushPhase(out: string[], title: string): void {
  const next = cap(title)
  if (!next || out.some((row) => row.toLowerCase() === next.toLowerCase())) return
  out.push(next.length > 80 ? `${next.slice(0, 77)}…` : next)
}

function phasesFrom(text: string): string[] {
  const out: string[] = []
  for (const sentence of text.split(/(?<=\.)\s+/)) {
    if (!/\bthen\b/i.test(sentence)) continue
    for (const part of thenParts(sentence)) pushPhase(out, part)
  }
  for (const title of doingNow(text)) pushPhase(out, title)
  return out.slice(0, 8)
}

function statusOf(text: string): string {
  const body = clean(
    text
      .replace(/^(?:please\s+)?(?:flesh(?:\s+out)?|set\s+up|make|build)\s+(?:me\s+)?(?:an?\s+)?(?:operation|hub|workshop|release)\s+for\s+(?:the\s+)?/i, "")
      .replace(/\bto[\s-]?do(?:\s+list)?\s*[:\-–—][\s\S]*$/i, ""),
  )
  return body.length > 280 ? `${body.slice(0, 277).replace(/\s+\S*$/, "")}…` : body
}

/** Living status, phases, to-dos, and waiting. No store writes. */
export function flesh(text: string, heard: Heard, briefOnly: boolean): Fleshed {
  if (briefOnly) {
    return { status: statusOf(text.replace(/^(?:the\s+)?(?:current\s+)?status\s*(?:is|:)\s+/i, "")), phases: [], todos: [], waiting: [] }
  }
  return {
    status: statusOf(text),
    phases: phasesFrom(text),
    todos: heard.todos,
    waiting: heard.waiting,
  }
}
