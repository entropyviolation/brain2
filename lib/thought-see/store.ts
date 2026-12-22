/**
 * lib/thought-see/store.ts — Vectors and the night's picture on this device
 *
 * IndexedDB `brain2-thought-see`. Store `vec` is `<EMBED_SPACE>|<line id>` → vector, so a change of embedding
 * prefix starts fresh vectors instead of mixing spaces (rows keyed by the bare line id are from before 2026-12-21
 * and are no longer read). Store `meta` key `book`
 * holds the snapshot (points keep the line text), tag proposals, the person's labels, and renames. Nothing is sent off the machine.
 */

import { EMBED_SPACE } from "@/lib/idea-swarm/embed"
import type { Vec } from "@/lib/idea-swarm/vec"
import { rememberThoughtBook } from "./cues"
import type { VecCache } from "./embed-cache"
import type { ThoughtMeta } from "./types"

const DB = "brain2-thought-see"
const EMPTY: ThoughtMeta = { snapshot: null, tags: {}, labels: {}, renames: {} }

let opened: Promise<IDBDatabase> | null = null

/** One connection for the page. A long window reads thousands of vectors. */
function openDb(): Promise<IDBDatabase> {
  if (!opened) {
    opened = openFresh().catch((e) => {
      opened = null
      throw e
    })
  }
  return opened
}

function openFresh(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains("vec")) db.createObjectStore("vec")
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta")
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export function browserVecCache(space = EMBED_SPACE): VecCache {
  const key = (id: string) => `${space}|${id}`
  return {
    async get(id) {
      if (typeof indexedDB === "undefined") return undefined
      const db = await openDb()
      const v = await req<Vec | undefined>(db.transaction("vec").objectStore("vec").get(key(id)))
      return v?.length ? v : undefined
    },
    async put(id, vec) {
      if (typeof indexedDB === "undefined") return
      const db = await openDb()
      await req(db.transaction("vec", "readwrite").objectStore("vec").put(vec.slice(), key(id)))
    },
  }
}

export async function loadThoughtMeta(): Promise<ThoughtMeta> {
  if (typeof indexedDB === "undefined") return EMPTY
  try {
    const db = await openDb()
    const book = await req<ThoughtMeta | undefined>(db.transaction("meta").objectStore("meta").get("book"))
    if (!book) return EMPTY
    const chosenK = book.chosenK
    const lookback = book.lookback
    return {
      snapshot: book.snapshot ?? null,
      tags: book.tags ?? {},
      labels: book.labels ?? {},
      renames: book.renames ?? {},
      ...(typeof chosenK === "number" && Number.isInteger(chosenK) && chosenK >= 1 ? { chosenK } : {}),
      ...(lookback === "all" || (typeof lookback === "number" && Number.isInteger(lookback) && lookback >= 1) ? { lookback } : {}),
    }
  } catch {
    return EMPTY
  }
}

/** Vectors already stored for these line ids. An id with none is left out. */
export async function loadThoughtVecs(ids: readonly string[]): Promise<Map<string, Vec>> {
  const out = new Map<string, Vec>()
  if (typeof indexedDB === "undefined" || !ids.length) return out
  const db = await openDb()
  const store = db.transaction("vec").objectStore("vec")
  for (const id of ids) {
    const v = await req<Vec | undefined>(store.get(id))
    if (v?.length) out.set(id, v)
  }
  return out
}

export async function saveThoughtMeta(meta: ThoughtMeta): Promise<void> {
  if (typeof indexedDB === "undefined") return
  const db = await openDb()
  await req(db.transaction("meta", "readwrite").objectStore("meta").put(meta, "book"))
  rememberThoughtBook(meta)
}
