/**
 * lib/thought-see/cues.ts — The latest night's clusters, readable while a step is said
 *
 * The book lives in IndexedDB. A hold is synchronous, so the last save also leaves this
 * small copy where a feature row and the day's-end line can read it. Empty until a night
 * has clustered. Missing is absent, not a guessed cluster.
 */
import { persistKey } from "@/lib/storage-keys"
import { clusterTitle } from "./names"
import type { ThoughtMeta } from "./types"

export interface ThoughtCue {
  at: string
  cluster: number
}

export interface ThoughtBook {
  cues: ThoughtCue[]
  /** Cluster index → the name a person sees (rename, else the proposal, else "cluster N"). */
  names: Record<number, string>
  /** Highest cluster index in this book (k − 1). Absent on a copy saved before this. */
  span?: number
}

const EMPTY: ThoughtBook = { cues: [], names: {} }

let book: ThoughtBook | null = null

function sane(raw: unknown): ThoughtBook {
  if (!raw || typeof raw !== "object") return EMPTY
  const o = raw as { cues?: unknown; names?: unknown; span?: unknown }
  const cues: ThoughtCue[] = []
  if (Array.isArray(o.cues)) {
    for (const c of o.cues) {
      if (!c || typeof c !== "object") continue
      const at = (c as { at?: unknown }).at
      const cluster = (c as { cluster?: unknown }).cluster
      if (typeof at !== "string" || typeof cluster !== "number" || !Number.isInteger(cluster) || cluster < 0) continue
      cues.push({ at, cluster })
    }
  }
  const names: Record<number, string> = {}
  if (o.names && typeof o.names === "object") {
    for (const [k, v] of Object.entries(o.names as Record<string, unknown>)) {
      const n = Number(k)
      if (Number.isInteger(n) && n >= 0 && typeof v === "string" && v.trim()) names[n] = v.trim()
    }
  }
  const span = o.span
  return { cues, names, ...(typeof span === "number" && Number.isInteger(span) && span >= 1 ? { span } : {}) }
}

/** Last night's lines and names. Empty when no night has been saved in this profile. */
export function thoughtBook(): ThoughtBook {
  if (book) return book
  book = EMPTY
  if (typeof localStorage === "undefined") return book
  try {
    const raw = localStorage.getItem(persistKey("thought-cues"))
    if (raw) book = sane(JSON.parse(raw))
  } catch {
    book = EMPTY
  }
  return book
}

export function thoughtCues(): ThoughtCue[] {
  return thoughtBook().cues
}

/** Called when the night's book is saved. Replaces the previous copy. */
export function rememberThoughtBook(meta: ThoughtMeta): void {
  const snap = meta.snapshot
  if (!snap) book = EMPTY
  else {
    const names: Record<number, string> = {}
    for (const c of snap.clusters) names[c.index] = clusterTitle(c.proposed, meta.renames[c.key], c.index)
    const span = snap.k - 1
    book = {
      cues: snap.points.map((p) => ({ at: p.at, cluster: p.cluster })),
      names,
      ...(span >= 1 ? { span } : {}),
    }
  }
  if (typeof localStorage === "undefined") return
  try {
    localStorage.setItem(persistKey("thought-cues"), JSON.stringify(book))
  } catch {
    /* a full disk leaves the in-memory copy */
  }
}
