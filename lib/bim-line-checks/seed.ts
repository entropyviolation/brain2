/**
 * lib/bim-line-checks/seed.ts — Put a case's `seed` in the stores before its line runs
 *
 * Habits by name, lists with items, and a displaced today step in the follow-through ledger. The caller resets
 * the stores first; `reset` here also empties the follow-through ledger, which `resetAllStores` leaves alone.
 */

import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { useFollowStore } from "@/lib/follow-through/store"
import type { Intention, Step } from "@/lib/follow-through/types"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { TaskType, type WeeklyTask } from "@/lib/types"
import type { Seed } from "./sets"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "import", name: "seed" } as const

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

export function resetLedger(): void {
  useFollowStore.setState({ intentions: [], actions: [], feelings: [] })
}

export function applySeed(seed: Seed | undefined, now: Date): void {
  if (!seed) return
  if (seed.habits?.length) {
    const habits = seed.habits.map((name) => ({ id: name.toLowerCase(), name, type: TaskType.BOOLEAN, frequency: "daily" }) as WeeklyTask)
    useHabitsStore.setState({ tasks: habits, weeklyData: {} })
  }
  for (const list of seed.lists ?? []) {
    const id = `list-seed-${list.name.replace(/\W+/g, "-")}`
    useTaskStore.getState().addList({ id, name: list.name, color: "#888888", createdAt: now })
    for (const item of list.items) {
      const task = createScheduledTodoTask({ description: item, period: "day", date: now })
      withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().addTask({ ...task, lists: [id] }))
    }
  }
  if (seed.displaced) {
    const at = new Date(now.getTime() - 3 * 3_600_000).toISOString()
    const step = { id: "seed-step", intentionId: "seed-plan", order: 0, what: seed.displaced, verdict: "displaced", standing: "confirmed", asked: [], repeats: [] } as unknown as Step
    const plan = { id: "seed-plan", at, day: dayOf(now), said: seed.displaced, steps: [step], source: "chat" } as unknown as Intention
    useFollowStore.setState({ intentions: [plan], actions: [], feelings: [] })
  }
}
