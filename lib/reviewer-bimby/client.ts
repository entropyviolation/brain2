/**
 * lib/reviewer-bimby/client.ts — The Reviewer's two hub calls (desktop: same origin)
 *
 * `callClaude`: `POST /api/reviewer/claude`, which holds the key and runs the Claude API call
 * (`scripts/reviewer-claude.mjs`). `loadTextsDay`: `GET /api/reviewer/texts?date=`.
 */
import type { TextThreadDay } from "./gather"
import type { ReviewerCall } from "./types"

export const callClaude: ReviewerCall = async (req) => {
  const res = await fetch("/api/reviewer/claude", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) })
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; json?: unknown; model?: string; usage?: Record<string, number> }
  if (!res.ok || !body.ok) throw new Error(body.error || `reviewer call failed (${res.status})`)
  const u = body.usage ?? {}
  return { json: body.json, model: body.model ?? "", usage: { input: u.input ?? 0, output: u.output ?? 0, cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0 } }
}

/** One day's texts, or null with the reason. */
export async function loadTextsDay(date: string): Promise<{ threads: TextThreadDay[] } | { threads: null; error: string }> {
  try {
    const res = await fetch(`/api/reviewer/texts?date=${encodeURIComponent(date)}`, { cache: "no-store" })
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; threads?: TextThreadDay[]; error?: string }
    if (!res.ok || !body.ok) return { threads: null, error: body.error || `texts: ${res.status}` }
    return { threads: body.threads ?? [] }
  } catch (e) {
    return { threads: null, error: e instanceof Error ? e.message : String(e) }
  }
}
