/**
 * lib/filing-bimby/done.ts — "dishes are done" finds the open to-do it means (pure)
 *
 * A clause that says something is finished ("the dishes are done", "finished the laundry", "done with
 * taxes", "just did the dishes") is matched to the open to-dos by its content words, loosely: plurals,
 * "-ing", and a few same-thing words ("dishwasher" for "dishes"). The best match is proposed as a `close`
 * on the card, stamped with the time of the line. Several equal matches are offered as choices. It
 * proposes only, so a wrong guess is one tap to decline.
 */

import { file, type Scan } from "./scan"
import { clock12 } from "./words"

const DONE_BEFORE = /^(?:i\s+|i'?ve\s+|we\s+|just\s+|finally\s+|all\s+)*(?:the\s+|my\s+|all\s+(?:the\s+|my\s+)?)?(.+?)\s+(?:is|are|was|were|got|have\s+been|has\s+been)\s+(?:all\s+)?(?:done|finished|complete|completed|handled|sorted|taken\s+care\s+of)\b/i
const DONE_AFTER = /^(?:i\s+|i'?ve\s+|we\s+|just\s+|finally\s+|all\s+)*(?:done\s+with|finished|completed|did|done|handled|sorted|took\s+care\s+of)\s+(?:the\s+|my\s+|all\s+(?:the\s+|my\s+)?)?(.+)$/i

const STOP = new Set(["the", "a", "an", "my", "our", "some", "all", "to", "of", "up", "out", "do", "did", "done", "get", "go", "make", "just", "and", "for", "on", "in", "it", "that", "this", "today", "now"])
/** Words that mean the same chore. First is the stem used. */
const SAME: string[][] = [["dish", "dishwasher"], ["laundry", "clothes", "load"], ["trash", "garbage", "bin", "rubbish"], ["tax", "return"], ["vacuum", "hoover"]]

/** "dishes" → "dish", "washing" → "wash", "taxes" → "tax". */
function stem(w: string): string {
  let s = w.toLowerCase().replace(/[^a-z0-9]/g, "")
  if (s.length > 4 && s.endsWith("ing")) s = s.slice(0, -3)
  else if (s.length > 4 && /(?:sh|ch|x|ss)es$/.test(s)) s = s.slice(0, -2)
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1)
  for (const g of SAME) if (g.includes(s)) return g[0]!
  return s
}

const tokens = (s: string): string[] => s.split(/\s+/).map(stem).filter((w) => w && !STOP.has(w))

/** Open to-dos this thing could be, best first: every said word is in the title, fewest extra words wins. */
export function matchTodos(said: string, todos: string[]): string[] {
  const want = tokens(said)
  if (!want.length) return []
  return todos
    .map((t) => ({ t, have: new Set(tokens(t)) }))
    .filter(({ have }) => want.every((w) => have.has(w)))
    .sort((a, b) => a.have.size - b.have.size)
    .map(({ t }) => t)
}

export function readDone(scan: Scan): void {
  const todos = scan.ctx.todos ?? []
  if (!todos.length) return
  scan.clauses.forEach((c, i) => {
    const m = DONE_BEFORE.exec(c) ?? DONE_AFTER.exec(c)
    if (!m) return
    const hits = matchTodos(m[1]!, todos)
    const best = hits[0]
    if (!best) return
    // A second hit as short as the first is a tie: ask which, never guess.
    const tied = hits.filter((h) => tokens(h).length === tokens(best).length)
    const at = clock12(scan.ctx.now)
    file(scan, { lane: "lists", title: `Mark "${best}" done at ${at}`, file: { as: "close", title: best, note: `Done at ${at}.` }, why: `You said "${c}" and "${best}" is an open to-do.`, source: c }, i)
    scan.facts.done = [...(scan.facts.done ?? []), best]
    if (tied.length > 1) for (const t of tied.slice(0, 3)) scan.choices.push({ label: `It was "${t}"`, text: `done: ${t}` })
    else scan.choices.push({ label: "Yes, mark it done", text: `done: ${best}` })
  })
}
