/**
 * lib/ingest/bim-fast-command.ts — Whole-message BIM commands that skip the slow turn queue
 *
 * Read-only or light-control lines (`status`, `info`, `groc`, `today`, `hi`, `skip`) may run
 * while a model turn is in flight. `undo` stays on the serial queue so it never races a write.
 */
import { isBareGreeting } from "./greeting"
import { looksLikeVerb, parseMessage } from "./parse-message"
import type { IngestIntentKind } from "./types"

const FAST_KINDS = new Set<IngestIntentKind>(["status", "info", "grocery", "today"])

/** True when the whole line is a fast command (aliases included). `undo` is never fast. */
export function isFastBimCommand(text: string, now = new Date()): boolean {
  const t = text.trim()
  if (!t || t.includes("\n")) return false
  if (/^undo\b/i.test(t)) return false
  if (/^skip(?:\s+all)?$/i.test(t)) return true
  if (isBareGreeting(t)) return true
  if (!looksLikeVerb(t, now)) return false
  const v = parseMessage(t, now)
  return FAST_KINDS.has(v.kind) && !String(v.payload ?? "").trim()
}