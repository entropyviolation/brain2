/**
 * lib/bimby-side-sync.ts — Send a side BIMBY thread to the hub for the nightly loop.
 *
 * The chat on screen stays in localStorage. Each save posts who spoke, the words,
 * the time, and whether it was undone, to `/api/bimby-threads`. The loop flags a
 * miss and aims the fix at this BIMBY. Item Expert uses `/api/item-expert` instead.
 * Offline, the local thread stands and the next save tries again.
 */

import { isPhoneWebStorage } from "@/lib/phone-device"

const BIMBIES = new Set(["operation", "doc-ask", "topic-ask"])

type SideLine = { id?: string; who?: string; text?: string; at?: string; undone?: boolean; ms?: number }

/** Post this chat's lines. An empty list clears it on the hub. No-op outside the browser. */
export function pushSideThread(bimby: string, subject: string, lines: readonly SideLine[]): void {
  if (!BIMBIES.has(bimby) || !subject || typeof window === "undefined") return
  const slim = lines.length
    ? lines.slice(-80).flatMap((l) => {
        if (!l || typeof l.text !== "string" || /\\secret/i.test(l.text)) return []
        return [{ ...(l.id ? { id: l.id } : {}), who: l.who, text: l.text, at: l.at, ...(l.undone ? { undone: true } : {}), ...(typeof l.ms === "number" ? { ms: l.ms } : {}) }]
      })
    : []
  void post(bimby, subject, slim)
}

async function post(bimby: string, subject: string, lines: readonly SideLine[]): Promise<void> {
  try {
    let base = ""
    let headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" }
    if (isPhoneWebStorage()) {
      const route = await import("@/lib/phone-window").then((m) => m.phoneHubRoute())
      if (!route.url) return
      base = route.url.replace(/\/+$/, "")
      headers = { ...headers, ...route.headers }
    }
    await fetch(`${base}/api/bimby-threads`, { method: "POST", headers, body: JSON.stringify({ bimby, subject, lines }) })
  } catch {
    // The local thread stands. The next save tries again.
  }
}
