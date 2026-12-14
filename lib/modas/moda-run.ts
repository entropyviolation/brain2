/**
 * lib/modas/moda-run.ts — Read the person's modas from the item store, and seed the `self` moda on first read
 *
 * M2. Exactly one `self` moda per person, made lazily: an empty vault works, and the first read (the board, or a
 * claim being placed) writes it through the item door. Other modas are made by a person (`startModa`); the
 * Gardener's Moda job that proposes them is M8, Planned.
 */
import { useItemTypeStore } from "@/lib/item-type-store"
import { withItemWriteSource, type ItemWriteAttribution } from "@/lib/item-write-source"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { listModas, modaFields, MODA_TYPE_ID, selfModa, type Moda, type ModaKind } from "@/lib/modas/moda-type"

export const MODA_WRITER: ItemWriteAttribution = { surface: "bim", name: "Self-image" }

let seq = 0

function modaTask(id: string, title: string, attributes: Task["attributes"], now: Date): Task {
  return {
    id,
    title,
    description: "",
    type: MODA_TYPE_ID,
    stage: "list",
    estimatedDuration: 0,
    cognitiveLoad: 1,
    urgency: 1,
    importance: 1,
    dependencies: [],
    context: "@anywhere",
    entropy: 0,
    rewardValue: 0,
    completed: false,
    lists: [],
    allowPartialCompletion: false,
    minimumChunkSize: 0,
    createdAt: now,
    attributes,
    links: [],
  } as Task
}

/** The person's modas as they stand, `self` first. Does not seed. */
export function currentModas(): Moda[] {
  return listModas(useTaskStore.getState().tasks)
}

/** The `self` moda, written once if the person has none. */
export function ensureSelfModa(now = new Date()): Moda {
  const have = selfModa(currentModas())
  if (have) return have
  useItemTypeStore.getState().seedSelfImageTypes()
  const id = `moda-self-${now.getTime().toString(36)}`
  const task = modaTask(id, "You", modaFields({ kind: "self", by: "seeded" }), now)
  withItemWriteSource(MODA_WRITER, () => useTaskStore.getState().addTask(task, MODA_WRITER))
  return selfModa(currentModas())!
}

/**
 * A person starts a page of what Brain2 knows about one Item or item type. Returns the moda that already covers
 * that subject when there is one, so a second press does not make a twin.
 */
export function startModa(input: { kind: Exclude<ModaKind, "self">; title: string; subject?: string }, now = new Date()): Moda {
  const modas = currentModas()
  const twin = input.subject ? modas.find((m) => m.subject === input.subject && m.status !== "archived") : undefined
  if (twin) return twin
  useItemTypeStore.getState().seedSelfImageTypes()
  const id = `moda-${now.getTime().toString(36)}-${(seq++).toString(36)}`
  const task = modaTask(id, input.title.trim() || "Untitled", modaFields({ kind: input.kind, subject: input.subject, by: "named" }), now)
  withItemWriteSource(MODA_WRITER, () => useTaskStore.getState().addTask(task, MODA_WRITER))
  return currentModas().find((m) => m.id === id)!
}
