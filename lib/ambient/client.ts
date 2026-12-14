/**
 * lib/ambient/client.ts — Talk to `/api/ambient` on the Mac hub
 *
 * On the Mac the page is served by the hub, so the path is same-origin. On the iPhone the hub's address and
 * token come from `phoneHubRoute()`; with no Mac found yet there is nowhere to send or read, and both calls say so.
 */
import { isPhoneWebStorage } from "@/lib/phone-device"
import { parseHeardRows, type HeardRow } from "./types"

async function route(): Promise<{ base: string; headers: Record<string, string> } | null> {
  if (!isPhoneWebStorage()) return { base: "", headers: {} }
  const r = await import("@/lib/phone-window").then((m) => m.phoneHubRoute())
  return r.url ? { base: r.url, headers: r.headers } : null
}

/** Rows heard between two times (ms), or null when the hub cannot be reached. */
export async function loadHeard(from: number, to: number): Promise<HeardRow[] | null> {
  try {
    const r = await route()
    if (!r) return null
    const res = await fetch(`${r.base}/api/ambient?from=${Math.floor(from)}&to=${Math.ceil(to)}`, { headers: r.headers, cache: "no-store" })
    if (!res.ok) return null
    return parseHeardRows(((await res.json()) as { rows?: unknown }).rows)
  } catch {
    return null
  }
}

/** Send rows to the hub. Null when it cannot be reached or refused them, so the caller keeps its cursor. */
export async function pushHeard(rows: readonly unknown[]): Promise<{ added: number } | null> {
  try {
    const r = await route()
    if (!r) return null
    const res = await fetch(`${r.base}/api/ambient`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...r.headers },
      body: JSON.stringify({ rows }),
    })
    if (!res.ok) return null
    const body = (await res.json()) as { added?: number }
    return { added: typeof body.added === "number" ? body.added : 0 }
  } catch {
    return null
  }
}

/** The hub serves at most 31 days a call; this pages a longer window in 30-day pieces. Null when any piece fails. */
export async function loadHeardSpan(from: number, to: number): Promise<HeardRow[] | null> {
  const PIECE = 30 * 86_400_000
  const pieces: [number, number][] = []
  for (let a = from; a < to; a += PIECE) pieces.push([a, Math.min(to, a + PIECE)])
  const got = await Promise.all(pieces.map(([a, b]) => loadHeard(a, b)))
  if (got.some((g) => g === null)) return null
  const seen = new Set<string>()
  return got.flatMap((g) => g!).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))).sort((a, b) => a.at - b.at)
}
