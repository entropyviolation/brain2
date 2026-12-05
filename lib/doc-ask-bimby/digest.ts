/**
 * lib/doc-ask-bimby/digest.ts — The digest of a long page: every paragraph summed once, kept
 *
 * Pure. A long page does not fit the model (4,096 tokens), so a sum-up from
 * one call can only skim. The digest reads all of it, in steps:
 *
 * 1. **Parts.** `digestTree` cuts the page into parts of about 7,000
 *    characters, starting a new part at a heading once a part is 40% full.
 *    One model call sums each part in 2–4 sentences (`partPrompt`).
 * 2. **Groups.** Part notes are merged, a few at a time, into group notes
 *    (`mergePrompt`), until there are 12 or fewer. The tree's shape comes from
 *    the parts alone, so it is known before any note is written.
 * 3. **Sheet.** A sum-up reads the most detailed level that fits
 *    (`digestSheet`), so it is drawn from every paragraph.
 *
 * Each note is kept under a hash of what it read (the part's text, or its
 * children's keys). After an edit only the parts that changed, and the groups
 * above them, are summed again.
 */

import type { DocFact } from "./ask"

/** Characters of page text one part call reads. */
export const PART_CHARS = 7000
/** At most this many notes on the top level. */
export const TOP_NOTES = 12
const PARA_MAX = 1500

export interface DigestNode {
  /** Hash of what the note reads: the part's text, or the children's keys. */
  key: string
  /** First and last block index (0-based, inclusive). */
  from: number
  to: number
  /** Level 0: the part's text. */
  text?: string
  /** Level 1+: the keys of the notes merged. */
  children?: string[]
}

/** Level 0 is the parts; each level above merges the one below; the last has `TOP_NOTES` or fewer. */
export type DigestTree = DigestNode[][]

/** Notes by node key. */
export type DigestNotes = Record<string, string>

export const DIGEST_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: { note: { type: "string", maxLength: 700 } },
  required: ["note"],
}

/** FNV-1a, 32 bits, with the length: enough to tell two parts apart. */
export function hashText(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${(h >>> 0).toString(36)}${s.length.toString(36)}`
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

const trees = new WeakMap<readonly DocFact[], DigestTree>()

/** The whole digest's shape for a page. Kept per `facts` array. */
export function digestTree(facts: readonly DocFact[], size = PART_CHARS): DigestTree {
  const hit = size === PART_CHARS ? trees.get(facts) : undefined
  if (hit) return hit
  const parts: DigestNode[] = []
  let lines: string[] = []
  let len = 0
  let from = 0
  const flush = (to: number) => {
    if (!lines.length) return
    const text = lines.join("\n")
    parts.push({ key: `p${hashText(text)}`, from, to, text })
    lines = []
    len = 0
  }
  facts.forEach((f, i) => {
    const l = `${f.isHeading ? "## " : ""}${cut(f.text, PARA_MAX)}`
    if (lines.length && (len + l.length > size || (f.isHeading && len > size * 0.4))) flush(i - 1)
    if (!lines.length) from = i
    lines.push(l)
    len += l.length + 1
  })
  flush(facts.length - 1)

  const tree: DigestTree = [parts]
  let level = parts
  while (level.length > TOP_NOTES) {
    const g = Math.min(TOP_NOTES, Math.ceil(level.length / TOP_NOTES))
    const next: DigestNode[] = []
    for (let i = 0; i < level.length; i += g) {
      const kids = level.slice(i, i + g)
      const children = kids.map((k) => k.key)
      next.push({ key: `g${hashText(children.join(","))}`, from: kids[0].from, to: kids[kids.length - 1].to, children })
    }
    tree.push(next)
    level = next
  }
  if (size === PART_CHARS) trees.set(facts, tree)
  return tree
}

/** Every node key in the tree. */
export const treeKeys = (tree: DigestTree): string[] => tree.flatMap((level) => level.map((n) => n.key))

/** How far the digest has got. `ready` once every note is written. */
export function digestProgress(tree: DigestTree, notes: DigestNotes): { done: number; total: number; ready: boolean } {
  const keys = treeKeys(tree)
  const done = keys.filter((k) => typeof notes[k] === "string").length
  return { done, total: keys.length, ready: keys.length > 0 && done === keys.length }
}

const RULES = [
  "State what it actually says: its claims, ideas, names, examples and turns, in order.",
  'Never write "this part discusses", "the author explores" or "the text covers": state the ideas themselves.',
  "Plain sentences. No emoji, no lists, no headings. Use only what is in the text.",
].join("\n")

export function partPrompt(title: string, facts: readonly DocFact[], node: DigestNode, n: number, total: number): { system: string; user: string } {
  return {
    system: `You write the digest of one part of a long document, "${title}". Read the part and write 2 to 4 sentences.\n${RULES}`,
    user: `Part ${n} of ${total} (${facts[node.from].id} to ${facts[node.to].id}):\n${node.text ?? ""}`,
  }
}

export function mergePrompt(title: string, facts: readonly DocFact[], node: DigestNode, notes: DigestNotes): { system: string; user: string } {
  const kids = (node.children ?? []).map((k, i) => `${i + 1}. ${notes[k] ?? ""}`)
  return {
    system: `You merge the digests of consecutive parts of a long document, "${title}", into one digest of 3 to 5 sentences that keeps the main ideas in order and drops repeats.\n${RULES}`,
    user: `Digests of ${facts[node.from].id} to ${facts[node.to].id}, in order:\n${kids.join("\n")}`,
  }
}

/** A note from the model's JSON, or null. */
export function checkNote(raw: unknown): string | null {
  const note = raw && typeof raw === "object" ? (raw as Record<string, unknown>).note : null
  return typeof note === "string" && note.trim() ? note.trim().replace(/\s+/g, " ") : null
}

/**
 * The sum-up sheet from a finished digest: the most detailed level that fits
 * `budget`, each note under the id of its first paragraph so a cite opens
 * there. Null while the digest is not ready.
 */
export function digestSheet(facts: readonly DocFact[], notes: DigestNotes, budget: number): { text: string; read: string } | null {
  const tree = digestTree(facts)
  if (!digestProgress(tree, notes).ready) return null
  const n = facts.length.toLocaleString("en-US")
  const lineFor = (node: DigestNode, j: number, of: number, width = 4000) =>
    `[${facts[node.from].id}] (${facts[node.from].id} to ${facts[node.to].id}, part ${j + 1} of ${of}) ${cut(notes[node.key], width)}`
  for (const level of tree) {
    const lines = level.map((node, j) => lineFor(node, j, level.length))
    if (lines.reduce((s, l) => s + l.length + 1, 0) <= budget - 120) {
      lines.push(`(A digest of the whole page: ${level.length} parts in order, summed from all ${n} paragraphs.)`)
      return { text: lines.join("\n"), read: `Read the digest: ${level.length} parts summed from all ${n} paragraphs.` }
    }
  }
  const top = tree[tree.length - 1]
  const width = Math.max(120, Math.floor((budget - 120) / top.length) - 40)
  const lines = top.map((node, j) => lineFor(node, j, top.length, width))
  lines.push(`(A digest of the whole page: ${top.length} parts in order, summed from all ${n} paragraphs, cut short.)`)
  return { text: lines.join("\n"), read: `Read the digest: ${top.length} parts summed from all ${n} paragraphs.` }
}
