/**
 * lib/ingest/bim-fast-command.ts — Whole-message BIM commands that skip the slow turn queue
 *
 * Read-only or light-control lines (`status`, `info`, `groc`, `today`, `hi`, `skip`) may run
 * while a model turn is in flight. `undo` stays on the serial queue so it never races a write.
 * The Timer BIMBY's keys ("pause the timer", "resume the timer", "stop the timer", "cancel the timer", "timer?") are
 * fast too: a pause pressed in the top bar must not wait 90 s behind a model turn (2026-12-06).
 * Review and follow-through tap keys use the same queue rule via `bim-tap-answer.ts`.
 */
import { isBareGreeting } from "./greeting"
import { looksLikeVerb, parseMessage } from "./parse-message"
import type { IngestIntentKind } from "./types"
import { readTimerAsk } from "@/lib/timer-bimby/parse"

const FAST_KINDS = new Set<IngestIntentKind>(["status", "info", "grocery", "today"])

/** True when the whole line is a fast command (aliases included). `undo` is never fast. */
export function isFastBimCommand(text: string, now = new Date()): boolean {
  const t = text.trim()
  if (!t || t.includes("\n")) return false
  if (/^undo\b/i.test(t)) return false
  if (/^skip(?:\s+all)?$/i.test(t)) return true
  if (isBareGreeting(t)) return true
  if (t.length <= 40 && /^(?:pause|resume|stop|cancel|status)$/.test(readTimerAsk(t, now)?.kind ?? "")) return true
  if (!looksLikeVerb(t, now)) return false
  const v = parseMessage(t, now)
  return FAST_KINDS.has(v.kind) && !String(v.payload ?? "").trim()
}