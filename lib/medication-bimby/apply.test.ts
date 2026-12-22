/**
 * Medication BIMBY writes: a dose logged through the executor makes one Medication item, the backfill stamps it and
 * links the claim that names it, a second run changes nothing, and the chat lane answers from the stores.
 * Made-up medicine ("Zorvane").
 */
import { beforeEach, describe, expect, it } from "vitest"
import { applyIntake } from "@/lib/ingest/apply-discrete-event"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { Task } from "@/lib/types"
import { resetAllStores } from "@/tests/test-utils"
import { tryMedication } from "./ask"
import { backfillMedications, medContextFromStores } from "./apply"
import { MENTION_RELATION } from "./link"
import { MEDICATION_TYPE_ID } from "./type"

const NOW = new Date(2026, 11, 18, 10, 0)

describe("linkMedications on the live stores", () => {
  beforeEach(() => resetAllStores())

  it("backfills, links, is idempotent, and answers", () => {
    expect(applyIntake("zorvane 1 tablet at 9:15am", NOW, "drug").status).toBe("ok")
    useTaskStore.getState().addTask({ id: "c1", description: "I take zorvane before coffee", title: "I take zorvane before coffee", type: "claim", stage: "list", createdAt: NOW, completed: false, lists: [] } as unknown as Task, { surface: "bim", name: "test" })

    const first = backfillMedications(NOW)
    expect(first.created).toEqual(["Zorvane"])
    const med = useTaskStore.getState().tasks.find((t) => t.type === MEDICATION_TYPE_ID)!
    expect(med.links?.map((l) => [l.relation, l.targetId])).toEqual([[MENTION_RELATION, "c1"]])
    const doses = useTimeTrackingStore.getState().entries.filter((e) => e.medicationId === med.id)
    expect(doses).toHaveLength(1)

    const again = backfillMedications(NOW)
    expect(again).toEqual({ created: [], stamped: 0, linked: 0 })

    const a = tryMedication("what time did I take zorvane today?", medContextFromStores(true), NOW)
    expect(a?.text).toMatch(/^Today you took Zorvane at 9:15 AM/)
  })
})
