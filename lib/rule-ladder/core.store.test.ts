// @vitest-environment jsdom
/**
 * The proven core (R6, `docs/RULE_LADDER_PLAN.md`), law 3: a rule suggests and never blocks a save. Every rule
 * action on every trigger, alone and all at once, with a condition that holds, saved through the real task store.
 * Demo fiction only.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { formatHistoryLine, listItemActivity } from "@/lib/item-activity"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useTaskStore } from "@/lib/task-store"
import type { ItemRuleAction, ItemRuleTrigger, ItemTypeRule, Task } from "@/lib/types"

const ACTIONS: ItemRuleAction[] = [
  { kind: "require", field: "isbn", message: "An ISBN is required." },
  { kind: "block", message: "Not allowed." },
  { kind: "setDefault", field: "shelf", value: "front" },
  { kind: "setAttribute", field: "owned", value: true },
  { kind: "addTag", tag: "ruled" },
  { kind: "addToNextActions" },
  { kind: "logAction", titleTemplate: "Read {title}" },
  { kind: "incrementHabit", habitId: "no-such-habit", amount: 1 },
]
const TRIGGERS: ItemRuleTrigger[] = ["create", "update", "complete", "schedule", "validate"]

const task = (partial: Partial<Task> & Pick<Task, "id" | "description">): Task => ({ stage: "list", createdAt: new Date("2026-12-01T00:00:00.000Z"), completed: false, lists: [], ...partial })
/** The person, editing in the item detail. */
const PERSON = { attribution: { surface: "item-detail" as const } }
const get = (id: string) => useTaskStore.getState().tasks.find((t) => t.id === id)

/** Saves a create, an edit and a completion under `rules`; returns what landed. */
function saveUnder(rules: ItemTypeRule[], n: number) {
  useItemTypeStore.getState().addType({ id: `book-${n}`, name: "Book", rules })
  const id = `b-${n}`
  useTaskStore.getState().addTask(task({ id, title: "Dune", description: "Dune", type: `book-${n}`, attributes: { note: "mine" } }), PERSON.attribution)
  const created = get(id)
  useTaskStore.getState().updateTask({ ...get(id)!, title: "Dune Messiah", description: "Dune Messiah", attributes: { ...(get(id)!.attributes ?? {}), pages: 256 } }, undefined, PERSON)
  const edited = get(id)
  useTaskStore.getState().updateTask({ ...get(id)!, completed: true }, undefined, PERSON)
  return { created, edited, done: get(id) }
}

describe("law 3: a rule suggests and never blocks a save", () => {
  beforeEach(() => resetAllStores())

  it("every action on every trigger, alone and all at once: the create, the edit and the completion all land", () => {
    const cases: ItemTypeRule[][] = []
    for (const trigger of TRIGGERS)
      for (const action of ACTIONS) cases.push([{ id: `${trigger}-${action.kind}`, name: `${trigger} ${action.kind}`, trigger, when: { field: "title", operator: "exists" }, action }])
    cases.push(cases.flat())
    cases.forEach((rules, n) => {
      const { created, edited, done } = saveUnder(rules, n)
      const at = rules.length === 1 ? rules[0]!.id : "all"
      expect(created?.title, at).toBe("Dune")
      expect(edited?.title, at).toBe("Dune Messiah")
      expect(edited?.attributes?.pages, at).toBe(256)
      expect(edited?.attributes?.note, at).toBe("mine")
      expect(done?.completed, at).toBe(true)
    })
    expect(cases.length).toBe(TRIGGERS.length * ACTIONS.length + 1)
  })

  it("a setAttribute on the field just written stays a suggestion, and the person's value stands", () => {
    const { edited } = saveUnder([{ id: "pages", name: "Pages", trigger: "update", action: { kind: "setAttribute", field: "pages", value: 1 } }], 99)
    expect(edited?.attributes?.pages).toBe(256)
    const hinted = listItemActivity(edited!.id).map(formatHistoryLine).find((line) => line.includes("suggested"))
    expect(hinted).toMatch(/pages — suggested 1/)
    expect(hinted).toMatch(/source autoapplied rule Pages/)
  })
})
