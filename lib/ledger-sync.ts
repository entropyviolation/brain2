/**
 * lib/ledger-sync.ts — Send never-trimmed ledger rows to the vault
 *
 * Graph integrity G2 (`docs/GRAPH_INTEGRITY_PLAN.md`). The browser keeps a capped cache of the item history and the
 * Gardener verdicts; the vault (`lib/ledger/store.mjs`, `/api/ledger`) keeps every row. New rows wait in an outbox
 * in `localStorage` until the hub says it has them, so a closed tab or a hub that is down loses nothing. The hub
 * skips ids it already has, so a retry and the one-time backfill are both safe. Node (the phone hub) has no outbox:
 * it does nothing here. G2b: `fetchLedgerRows` reads the vault back, and `mergeLedgerRows` joins it with the cache, so
 * the History tab and the Gardener rates see rows this device's cache dropped or never had.
 */

import { isPhoneWebStorage } from "@/lib/phone-device"

export type LedgerKind = "item-activity" | "gardener-verdicts" | "writer-verdicts"
export interface LedgerRow {
  id: string
  at: string
}

export const LEDGER_OUTBOX_KEY = "brain2-ledger-outbox-v1"
const BACKFILL_KEY = (kind: LedgerKind) => `brain2-ledger-backfilled-v1:${kind}`
/** Rows per POST. The hub refuses bodies over 5 MB. */
export const LEDGER_PAGE = 500
/** The outbox never grows past this; the oldest wait rows go first, and the backfill sends them again later. */
const OUTBOX_CAP = 20_000
const FLUSH_DELAY_MS = 2_000

type Outbox = Partial<Record<LedgerKind, LedgerRow[]>>

let timer: ReturnType<typeof setTimeout> | null = null
let flushing: Promise<void> | null = null

const hasStorage = () => typeof window !== "undefined" && typeof localStorage !== "undefined"

function readOutbox(): Outbox {
  try {
    return JSON.parse(localStorage.getItem(LEDGER_OUTBOX_KEY) ?? "{}") as Outbox
  } catch {
    return {}
  }
}

function writeOutbox(box: Outbox): void {
  try {
    localStorage.setItem(LEDGER_OUTBOX_KEY, JSON.stringify(box))
  } catch {
    /* quota: the rows stay in memory for this flush; the backfill covers a lost outbox */
  }
}

/** Queue rows for the vault. A flush follows shortly. */
export function queueLedgerRows(kind: LedgerKind, rows: readonly LedgerRow[]): void {
  if (!hasStorage() || !rows.length) return
  const box = readOutbox()
  const next = [...(box[kind] ?? []), ...rows]
  box[kind] = next.length > OUTBOX_CAP ? next.slice(next.length - OUTBOX_CAP) : next
  writeOutbox(box)
  if (!timer) timer = setTimeout(() => void flushLedgerOutbox(), FLUSH_DELAY_MS)
}

async function hubBase(): Promise<string | null> {
  if (!isPhoneWebStorage()) return ""
  try {
    const route = await (await import("@/lib/phone-window")).phoneHubRoute()
    return route.url ? route.url.replace(/\/+$/, "") : null
  } catch {
    return null
  }
}

async function post(base: string, kind: LedgerKind, rows: LedgerRow[]): Promise<boolean> {
  try {
    const res = await fetch(`${base}/api/ledger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, rows }),
      keepalive: rows.length <= 50,
    })
    return res.ok
  } catch {
    return false
  }
}

/** Sends the outbox a page at a time. A page the hub took leaves the outbox; a failed page stays for next time. */
export function flushLedgerOutbox(): Promise<void> {
  timer = null
  if (!hasStorage() || typeof fetch === "undefined") return Promise.resolve()
  if (flushing) return flushing
  flushing = (async () => {
    const base = await hubBase()
    if (base === null) return
    for (const kind of Object.keys(readOutbox()) as LedgerKind[]) {
      for (;;) {
        const page = (readOutbox()[kind] ?? []).slice(0, LEDGER_PAGE)
        if (!page.length || !(await post(base, kind, page))) break
        const sent = new Set(page.map((r) => r.id))
        const box = readOutbox()
        box[kind] = (box[kind] ?? []).filter((r) => !sent.has(r.id))
        if (!box[kind]!.length) delete box[kind]
        writeOutbox(box)
      }
    }
  })().finally(() => {
    flushing = null
  })
  return flushing
}

/** Queues every cached row once per device, so the history from before G2 reaches the vault too. */
export function backfillLedgerOnce(kind: LedgerKind, rows: () => readonly LedgerRow[]): void {
  if (!hasStorage()) return
  try {
    if (localStorage.getItem(BACKFILL_KEY(kind))) return
    queueLedgerRows(kind, rows())
    localStorage.setItem(BACKFILL_KEY(kind), new Date().toISOString())
  } catch {
    /* try again next launch */
  }
}

const READ_TTL_MS = 60_000
const reads = new Map<string, { at: number; rows: Promise<LedgerRow[]> }>()

/**
 * G2b: the rows the vault holds (`GET /api/ledger`), newest reads cached for a minute. Empty when the hub cannot be
 * reached, so a reader falls back to this device's cache alone.
 */
export function fetchLedgerRows<T extends LedgerRow = LedgerRow>(kind: LedgerKind, since = ""): Promise<T[]> {
  if (!hasStorage() || typeof fetch === "undefined") return Promise.resolve([])
  const key = `${kind}|${since}`
  const hit = reads.get(key)
  if (hit && Date.now() - hit.at < READ_TTL_MS) return hit.rows as Promise<T[]>
  const rows = (async () => {
    try {
      const base = await hubBase()
      if (base === null) return []
      const res = await fetch(`${base}/api/ledger?kind=${encodeURIComponent(kind)}${since ? `&since=${encodeURIComponent(since)}` : ""}`)
      if (!res.ok) return []
      const body = (await res.json()) as { rows?: LedgerRow[] }
      return Array.isArray(body.rows) ? body.rows : []
    } catch {
      return []
    }
  })()
  reads.set(key, { at: Date.now(), rows })
  return rows as Promise<T[]>
}

/** This device's cache and the vault's rows together, once each by id, oldest first. */
export function mergeLedgerRows<T extends LedgerRow>(cache: readonly T[], vault: readonly T[]): T[] {
  const byId = new Map<string, T>()
  for (const r of vault) if (r?.id) byId.set(r.id, r)
  for (const r of cache) if (r?.id) byId.set(r.id, r)
  return [...byId.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

/** Tests start clean. */
export function resetLedgerSyncForTests(): void {
  reads.clear()
  if (timer) clearTimeout(timer)
  timer = null
  flushing = null
}
