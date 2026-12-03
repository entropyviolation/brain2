/**
 * scripts/build-docs-notes-shortcut.test.ts — The Docs Notes shortcut has no If
 */
import { describe, expect, it } from "vitest"
import { assertDocsNotesWorkflow, buildDocsNotesWorkflow } from "./build-docs-notes-shortcut.mjs"

describe("Brain2 Docs Notes shortcut", () => {
  it("posts every note and does not use an If", () => {
    expect(() => assertDocsNotesWorkflow()).not.toThrow()
    const names = buildDocsNotesWorkflow().WFWorkflowActions.map((item) => item.WFWorkflowActionIdentifier)
    expect(names.filter((name) => name === "is.workflow.actions.conditional")).toEqual([])
  })
})
