/**
 * lib/check-prompt.ts — Which just-checked items should open the check window (pure)
 *
 * A list with `List.checkPrompt` asks for a few details when one of its items is checked off. This finds the
 * items that went from open to done between two snapshots of the task store, on such a list, checked in the
 * last two minutes (so a sync from another device or a restore does not open windows). A bulk change of more
 * than `BULK` items at once is a tidy, not a check, and asks nothing. The window is `CheckPromptHost.tsx`.
 */

import type { List, ListCheckPrompt, Task } from "@/lib/types"

export const BULK = 5
const RECENT_MS = 2 * 60_000

export interface CheckAsk {
  taskId: string
  listId: string
  prompt: ListCheckPrompt
}

export function newlyChecked(prev: Task[], next: Task[], lists: List[], now: Date): CheckAsk[] {
  const prompts = lists.filter((l) => l.checkPrompt?.attributeIds.length)
  if (!prompts.length || prev === next) return []
  const was = new Map(prev.map((t) => [t.id, t]))
  const flips: Task[] = []
  for (const t of next) {
    const p = was.get(t.id)
    if (!p || p.completed || !t.completed) continue
    const at = t.completedDate ? new Date(t.completedDate as Date | string).getTime() : now.getTime()
    if (Math.abs(now.getTime() - at) > RECENT_MS) continue
    flips.push(t)
  }
  if (flips.length > BULK) return []
  const out: CheckAsk[] = []
  for (const t of flips) {
    const list = prompts.find((l) => (t.lists ?? []).includes(l.id))
    if (list) out.push({ taskId: t.id, listId: list.id, prompt: list.checkPrompt! })
  }
  return out
}
