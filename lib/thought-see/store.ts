/**
 * lib/thought-see/store.ts — Vectors and the night's picture on this device
 *
 * IndexedDB `brain2-thought-see`. Store `vec` is line id → vector. Store `meta` key `book`
 * holds the snapshot (points keep the line text), tag proposals, the person's labels, and renames. Nothing is sent off the machine.
 */

import type { Vec } from "@/lib/idea-swarm/vec"
import { rememberThoughtBook } from "./cues"
import type { VecCache } from "./embed-cache"
import type { ThoughtMeta } from "./types"

const DB = "brain2-thought-see"
const EMPTY: ThoughtMeta = { snapshot: null, tags: {}, labels: {}, renames: {} }

function openDb(): Promise<IDBDatabase> {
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

export function browserVecCache(): VecCache {
  return {
    async get(id) {
      if (typeof indexedDB === "undefined") return undefined
      const db = await openDb()
      const v = await req<Vec | undefined>(db.transaction("vec").objectStore("vec").get(id))
      return v?.length ? v : undefined
    },
    async put(id, vec) {
      if (typeof indexedDB === "undefined") return
      const db = await openDb()
      await req(db.transaction("vec", "readwrite").objectStore("vec").put(vec.slice(), id))
    },
  }
}

export async function loadThoughtMeta(): Promise<ThoughtMeta> {
  if (typeof indexedDB === "undefined") return EMPTY
  try {
    const db = await openDb()
    const book = await req<ThoughtMeta | undefined>(db.transaction("meta").objectStore("meta").get("book"))
    if (!book) return EMPTY
    return { snapshot: book.snapshot ?? null, tags: book.tags ?? {}, labels: book.labels ?? {}, renames: book.renames ?? {} }
  } catch {
    return EMPTY
  }
}

export async function saveThoughtMeta(meta: ThoughtMeta): Promise<void> {
  if (typeof indexedDB === "undefined") return
  const db = await openDb()
  await req(db.transaction("meta", "readwrite").objectStore("meta").put(meta, "book"))
  rememberThoughtBook(meta)
}
