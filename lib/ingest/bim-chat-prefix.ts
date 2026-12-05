/**
 * lib/ingest/bim-chat-prefix.ts — A line's own prefix, read before any lane
 *
 * `brain2:`, `log:`, `inbox:`, `todo:`, `plan:` and `note:` say where the words go. They are read in code, so the
 * correction lane and the router never call a prefixed line a fix to the last reply. On 2026-12-04 three prefixed
 * lines were answered “that reads as a fix to my last reply” and nothing was filed; one `brain2:` line was read as
 * a Brain2 idea and filed as an Inbox item instead.
 *
 * A prefix with nothing after it asks what the item is. It is never a correction and never a log line.
 */

const PREFIX = /^(brain2|log|inbox|todo|to-?do|plan|note|groc|groceries|idea)\s*:\s*/i

export interface LinePrefix {
  /** The prefix as the app writes it: `brain2`, `log`, `inbox`, `todo`, `plan`, `note`, `groc`, `idea`. */
  name: string
  /** The words after it, trimmed. Empty when the line was only a prefix. */
  body: string
  /** Nothing was said after the prefix. */
  empty: boolean
}

/** The prefix a line carries, or null. */
export function readLinePrefix(text: string): LinePrefix | null {
  const line = text.trim()
  const m = PREFIX.exec(line)
  if (!m) return null
  const name = m[1]!.toLowerCase().replace(/^to-?do$/, "todo").replace(/^groceries$/, "groc")
  const body = line.slice(m[0].length).trim()
  return { name, body, empty: !body }
}

/** “Nothing after “brain2:”. What's the item?” — the reply to a prefix with nothing after it. */
export function emptyPrefixReply(prefix: LinePrefix): string {
  return `Nothing after “${prefix.name}:”. What's the item?`
}
