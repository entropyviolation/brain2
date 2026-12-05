/**
 * lib/bim-scorecard/comments.ts — Notes the person leaves on a test line, from the Test contents sheet
 *
 * A comment hangs on the line's text, so it follows the line when a draft moves into a set. `on` says which part it
 * is about: the line itself, what it expects, the reply, or the row as stored. The hub keeps them in
 * `data/bim-test-comments/comments.jsonl` (gitignored) through `/api/bim-test-comments`. Pure.
 */

export type CommentOn = "line" | "expected" | "reply" | "stored" | "general"

export const COMMENT_ON: { id: CommentOn; label: string }[] = [
  { id: "general", label: "general" },
  { id: "line", label: "the line" },
  { id: "expected", label: "expected" },
  { id: "reply", label: "reply" },
  { id: "stored", label: "as stored" },
]

export const COMMENTS_FILE = "data/bim-test-comments/comments.jsonl"

export interface TestComment {
  id: string
  /** The test line's text: what the comment hangs on. */
  line: string
  /** The file the line was read from when the comment was written. */
  file: string
  on: CommentOn
  body: string
  at: string
}

const ONS = new Set<string>(COMMENT_ON.map((o) => o.id))

/** A new comment, or null when the body is empty. */
export function newComment(line: { text: string; file: string }, on: CommentOn, body: string, at: string): TestComment | null {
  const text = body.trim()
  if (!text || !line.text) return null
  return { id: `c-${Date.parse(at).toString(36)}-${Math.random().toString(36).slice(2, 7)}`, line: line.text, file: line.file, on: ONS.has(on) ? on : "general", body: text, at }
}

/** A line's comments, oldest first. */
export function commentsFor(all: TestComment[], text: string): TestComment[] {
  return all.filter((c) => c.line === text).sort((a, b) => a.at.localeCompare(b.at))
}

/** How many comments each line text has. */
export function commentCounts(all: TestComment[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const c of all) m.set(c.line, (m.get(c.line) ?? 0) + 1)
  return m
}

/** True when a posted row is a comment the hub may store. */
export function isComment(v: unknown): v is TestComment {
  const c = v as TestComment
  return !!c && typeof c.id === "string" && typeof c.line === "string" && !!c.line && typeof c.body === "string" && !!c.body.trim() && ONS.has(c.on) && typeof c.at === "string"
}
