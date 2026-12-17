/**
 * lib/keep-local.ts — Hidden stays on this device (idea 42)
 *
 * An item with `keepLocal: true` is still searched, shown, and read by the
 * models on this Mac. It never leaves the machine: a model call to a cloud
 * model, a rented GPU, or any box that is not this one gets the item's words
 * replaced with `KEPT_LOCAL_MARK`, and a shared export leaves the item out.
 *
 * `secret` is the stronger flag: hidden from search and every model unless
 * unlocked (`lib/secrets.ts`). `keepLocal` is the middle step for a source you
 * want local models to read but no one else's machine to see.
 *
 * Pure and dependency-free, so `lib/bim-flow/ollama.ts` can read it without an
 * import cycle. The task store registers the reader (`setKeptLocalReader`).
 */

export interface MaybeKeptLocal {
  id?: string
  keepLocal?: boolean
  /** A secret item is kept local too: a secret never leaves the device. */
  secret?: boolean
  title?: string
  description?: string
  body?: string
  notes?: string
  url?: string
}

/** What replaces a kept-local item's words in text that leaves the device. */
export const KEPT_LOCAL_MARK = "[kept on this device]"

/** Words shorter than this are not scrubbed: a 2-letter title would shred every prompt. */
const MIN_SCRUB_CHARS = 4

export function isKeptLocal(item: MaybeKeptLocal | null | undefined): boolean {
  return item?.keepLocal === true || item?.secret === true
}

/** The items that may leave this device, for a shared export or an outside call. */
export function shareableItems<T extends MaybeKeptLocal>(items: readonly T[]): T[] {
  return items.filter((item) => !isKeptLocal(item))
}

/** Ids of the kept-local items, for rows that only know an item by id. */
export function keptLocalIds(items: readonly MaybeKeptLocal[]): Set<string> {
  const out = new Set<string>()
  for (const item of items) if (isKeptLocal(item) && item.id) out.add(item.id)
  return out
}

/** The strings to scrub: title, body, notes, and link of each kept-local item, longest first. */
export function keptLocalTexts(items: readonly MaybeKeptLocal[]): string[] {
  const seen = new Set<string>()
  for (const item of items) {
    if (!isKeptLocal(item)) continue
    for (const raw of [item.title, item.description, item.body, item.notes, item.url]) {
      const text = typeof raw === "string" ? raw.trim() : ""
      if (text.length >= MIN_SCRUB_CHARS) seen.add(text)
    }
  }
  return [...seen].sort((a, b) => b.length - a.length)
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** `text` with every kept-local string replaced by the mark. Case is ignored. */
export function scrubKeptLocal(text: string, texts: readonly string[]): string {
  if (!text || texts.length === 0) return text
  let out = text
  for (const phrase of texts) {
    if (!out.toLowerCase().includes(phrase.toLowerCase())) continue
    out = out.replace(new RegExp(escapeRegExp(phrase), "gi"), KEPT_LOCAL_MARK)
  }
  return out
}

// ------------------------------------------------------------------ where a call goes

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"])

/**
 * Extra hosts that count as this device, comma-separated, such as a home Mac
 * mini that holds the vault: `BRAIN2_ON_DEVICE_HOSTS` (server) or
 * `NEXT_PUBLIC_BRAIN2_ON_DEVICE_HOSTS` (the window). A rented GPU never belongs here.
 */
function extraHosts(): Set<string> {
  const raw = (typeof process !== "undefined" ? process.env.NEXT_PUBLIC_BRAIN2_ON_DEVICE_HOSTS || process.env.BRAIN2_ON_DEVICE_HOSTS : "") || ""
  return new Set(
    raw
      .split(",")
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean),
  )
}

/**
 * True when a model base URL is this device. Loopback is; a relative path is
 * this app's own server (the Mac hub's `/api/ollama` proxy, which asks the
 * Mac's daemon). Anything else, a tailnet box or a rented GPU, is not.
 */
export function isOnDevice(base: string): boolean {
  const trimmed = base.trim()
  if (!trimmed || trimmed.startsWith("/")) return true
  let host = ""
  try {
    host = new URL(trimmed).hostname.toLowerCase()
  } catch {
    return false
  }
  if (LOOPBACK.has(host) || host.endsWith(".localhost")) return true
  // The phone asks the Mac hub's proxy, and the hub is the Mac that holds the vault.
  if (/\/api\/ollama\/?$/.test(new URL(trimmed).pathname)) return true
  return extraHosts().has(host)
}

// ------------------------------------------------------------------ the reader

let reader: () => readonly MaybeKeptLocal[] = () => []
let memo: { items: readonly MaybeKeptLocal[]; texts: string[] } | null = null

/** The task store hands over its items here, so the model gate can scrub without importing the store. */
export function setKeptLocalReader(next: () => readonly MaybeKeptLocal[]): void {
  reader = next
  memo = null
}

/** The scrub list for the items now in the store, recomputed only when the item array changes. */
export function currentKeptLocalTexts(): string[] {
  const items = reader()
  if (memo && memo.items === items) return memo.texts
  memo = { items, texts: keptLocalTexts(items) }
  return memo.texts
}
