/**
 * lib/operation-folders/folders.ts — Folders on the Mac that mean "I am working on this operation" (pure)
 *
 * The person says, in BIM chat: "you can assume I am working on this operation when files are opened, edited, or
 * added in '~/Design/Holiday Cards: 2026'". The folder is kept on the operation itself
 * (`OPERATION_ATTR.workFolders`), never in code, so the same reader works for anyone.
 *
 * - `readFolderTell`: the folder paths in such a line, and the operation it names (or "this operation").
 * - `normalizeFolder`: trims quotes and a trailing slash. A Finder-style path with no "/" ("Macintosh HD:Users:…")
 *   is read with ":" as the separator; any other path keeps its colons, since a folder name can hold one.
 * - `readWorkFolders`: the folders an operation holds.
 */

export const WORK_FOLDERS_ATTR = "workFolders"

/** The folders kept on an operation. */
export function readWorkFolders(op: { attributes?: Record<string, unknown> } | null | undefined): string[] {
  const v = op?.attributes?.[WORK_FOLDERS_ATTR]
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : []
}

/** One folder path as said, tidied. Null when it does not look like a path. */
export function normalizeFolder(raw: string): string | null {
  let p = raw.trim().replace(/^[`'"“”‘’]+|[`'"“”‘’]+$/g, "").trim()
  if (!p) return null
  // Finder's own path ("Macintosh HD:Users:ada:Design"): ":" is the separator and the first part is the volume.
  if (!p.includes("/") && /^[^:]+:[^:]/.test(p)) {
    const parts = p.split(":").filter(Boolean)
    p = parts.length > 1 ? `/${parts.slice(1).join("/")}` : p
  }
  if (!/^(?:~|\/)/.test(p)) return null
  if (p.length > 1) p = p.replace(/\/+$/, "")
  return p || null
}

/** Two folder strings that name the same folder. */
export const sameFolder = (a: string, b: string) => a.replace(/\/+$/, "").toLowerCase() === b.replace(/\/+$/, "").toLowerCase()

export interface FolderTell {
  folders: string[]
  /** The operation's name as said, or null for "this operation" / "it". */
  name: string | null
}

// The rule words: "assume I'm working on …", "count it as work on …", "treat … as …", "when files … in".
const RULE = /\b(?:assume|count|treat|consider|mean[s]?|know)\b[\s\S]*\b(?:work(?:ing|ed)?|busy)\b|\bwhen(?:ever)?\s+(?:any\s+)?files?\b[\s\S]*\b(?:open(?:ed)?|edit(?:ed)?|add(?:ed)?|sav(?:ed|e)|chang(?:ed|e)|creat(?:ed|e)|touch(?:ed)?|modif(?:ied|y))\b/i
const FILE_WORDS = /\bfiles?\b|\bfolders?\b/i
const QUOTED = /`([^`]+)`|"([^"]+)"|“([^”]+)”|'([^']+?)'(?=\s|[,.;!?)]|$)|‘([^’]+)’/g
// An unquoted path: starts with ~/ or /, runs to the end of the line or to " and " + another path.
const BARE = /(?:^|\s)((?:~\/|\/)[^\n]*?)(?=\s+(?:and|or|&)\s+(?:~\/|\/|`|"|“|')|\s*[,;]\s*(?:~\/|\/|`|"|“|')|[.!?]?\s*$)/g
const THIS = /\b(?:this|that|the\s+(?:current|same))\s+(?:operation|project|op)\b|\bon\s+(?:it|this|that)\b/i
const NAMED = [
  // "Lighthouse Film: you can assume …"
  /^\s*([^:\n]{2,60}?)\s*:\s+(?=[\s\S]*\b(?:assume|count|treat|when)\b)/i,
  // "… working on the Lighthouse Film operation when …", "… working on Lighthouse Film whenever …"
  /\bwork(?:ing|ed)?\s+on\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:operation|project|op))?\s+(?:when(?:ever)?|if|any\s*time)\b/i,
  // "for the lighthouse film, assume …"
  /^\s*for\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:operation|project|op))?\s*,\s*/i,
]

/** "you can assume I'm working on this operation when files are edited or added in '~/Design/Q1: cards'". */
export function readFolderTell(text: string): FolderTell | null {
  const t = text.trim()
  if (!t || t.length > 1200 || !RULE.test(t) || !FILE_WORDS.test(t)) return null
  const raw: string[] = []
  for (const m of t.matchAll(QUOTED)) {
    const p = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? "").trim()
    if (p && normalizeFolder(p)) raw.push(p)
  }
  if (!raw.length) for (const m of t.matchAll(BARE)) raw.push(m[1]!.trim())
  const folders: string[] = []
  for (const r of raw) {
    const p = normalizeFolder(r)
    if (p && !folders.some((f) => sameFolder(f, p))) folders.push(p)
  }
  if (!folders.length) return null
  // The name is read from the words outside the paths, so a path that says "working on" is not a name.
  let words = t
  for (const r of raw) words = words.split(r).join(" ")
  words = words.replace(/[`"“”‘’]/g, " ").replace(/'\s*'/g, " ")
  const pick = (re: RegExp) => {
    const name = re.exec(words)?.[1]?.trim().replace(/^(?:ok(?:ay)?|so|hey|bim|also)[,\s]+/i, "").trim()
    return name && !/^(?:you|i|it|this|that|me|files?)$/i.test(name) && !/\b(?:assume|can|could|please|you)\b/i.test(name) ? name : null
  }
  // A name in front ("Holiday Cards: …", "for the holiday cards, …") wins; then "this operation"; then "working on X when".
  const lead = pick(NAMED[0]!) ?? pick(NAMED[2]!)
  if (lead) return { folders, name: lead }
  if (THIS.test(words.split(/\bwhen(?:ever)?\b/i)[0] ?? "")) return { folders, name: null }
  return { folders, name: pick(NAMED[1]!) }
}
