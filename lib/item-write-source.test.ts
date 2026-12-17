import { afterEach, describe, expect, it, vi } from "vitest"
import { appendItemActivity } from "@/lib/item-activity"
import {
  appCodeCaller,
  withDefaultItemWriteSource,
  formatItemWriteClause,
  itemWriteActor,
  registerItemWriteSurface,
  resetItemWriteUnknownWarnings,
  resolveItemWriteAttribution,
  setItemWriteClientForTests,
  withItemWriteSource,
} from "@/lib/item-write-source"

describe("item write source", () => {
  afterEach(() => {
    setItemWriteClientForTests(null)
    vi.unstubAllEnvs()
  })

  it("prints the house clauses, including iOS", () => {
    expect(formatItemWriteClause({ attribution: { surface: "quick-add", client: "electron" } }, { create: true })).toBe(
      "source quick add, electron",
    )
    expect(
      formatItemWriteClause({ attribution: { surface: "list", name: "Groceries", client: "electron" } }, { create: true }),
    ).toBe("source from Groceries, electron")
    expect(
      formatItemWriteClause(
        { attribution: { surface: "quick-add", name: "Groceries", client: "electron" } },
        { create: true },
      ),
    ).toBe("source quick add, from Groceries, electron")
    expect(formatItemWriteClause({ attribution: { surface: "item-detail", client: "ios" } })).toBe("source item detail, iOS")
    expect(formatItemWriteClause({ attribution: { surface: "rule", name: "Mark owned" } })).toBe(
      "source autoapplied rule Mark owned",
    )
    expect(formatItemWriteClause({ attribution: { surface: "membership-rule", name: "Errands" } })).toBe(
      "source autoapplied rule Errands",
    )
    expect(formatItemWriteClause({ attribution: { surface: "workflow", name: "File it" } })).toBe("source workflow, File it")
    expect(formatItemWriteClause({ attribution: { surface: "unknown", client: "electron" } })).toBe("source unknown")
    expect(formatItemWriteClause({})).toBe("source recorded before sources")
    expect(formatItemWriteClause({ source: "item-detail" })).toBe("source item-detail")
  })

  it("prints a registered label, and an unregistered id as itself", () => {
    registerItemWriteSurface({ id: "night-agent", label: "night agent" })
    expect(formatItemWriteClause({ attribution: { surface: "night-agent" } })).toBe("source night agent")
    expect(formatItemWriteClause({ attribution: { surface: "not-registered" } })).toBe("source not-registered")
  })

  it("lets a nested frame override, and an explicit argument override the frame", () => {
    setItemWriteClientForTests(() => undefined)
    withItemWriteSource({ surface: "item-detail" }, () => {
      expect(resolveItemWriteAttribution().surface).toBe("item-detail")
      withItemWriteSource({ surface: "rule", name: "Owned" }, () => {
        expect(resolveItemWriteAttribution()).toEqual({ surface: "rule", name: "Owned", actor: "person" })
      })
      expect(resolveItemWriteAttribution({ surface: "quick-add" })).toEqual({ surface: "quick-add", actor: "person" })
      expect(resolveItemWriteAttribution().surface).toBe("item-detail")
    })
  })

  it("keeps an async frame until the promise settles", async () => {
    vi.stubEnv("ITEM_WRITE_UNKNOWN_OK", "1")
    setItemWriteClientForTests(() => undefined)
    let seen = ""
    await withItemWriteSource({ surface: "bim" }, async () => {
      await Promise.resolve()
      seen = resolveItemWriteAttribution().surface
    })
    expect(seen).toBe("bim")
    expect(resolveItemWriteAttribution().surface).toBe("unknown")
  })

  it("stamps the shell when client is omitted, and keeps an explicit client", () => {
    setItemWriteClientForTests(() => "electron")
    expect(resolveItemWriteAttribution({ surface: "list", name: "Groceries" })).toEqual({
      surface: "list",
      name: "Groceries",
      client: "electron",
      actor: "person",
    })
    expect(resolveItemWriteAttribution({ surface: "item-detail", client: "ios" }).client).toBe("ios")
    setItemWriteClientForTests(() => undefined)
    expect(resolveItemWriteAttribution({ surface: "bim" })).toMatchObject({ surface: "bim", actor: "machine", runId: expect.stringMatching(/^run-/) })
  })

  it("warns once per stack for an unknown write outside production", () => {
    vi.stubEnv("ITEM_WRITE_UNKNOWN_OK", "1")
    setItemWriteClientForTests(() => undefined)
    resetItemWriteUnknownWarnings()
    const err = vi.spyOn(console, "error").mockImplementation(() => {})
    const write = () => resolveItemWriteAttribution()
    for (let i = 0; i < 2; i++) write()
    expect(err).toHaveBeenCalledTimes(1)
    expect(String(err.mock.calls[0][0])).toContain("source unknown")
    err.mockRestore()
  })
})

describe("G1 write stamp", () => {
  afterEach(() => {
    setItemWriteClientForTests(null)
    vi.unstubAllEnvs()
  })

  it("a write with no named source fails under test when app code made it", () => {
    const at = (file: string) => `Error\n    at resolveItemWriteAttribution (/r/lib/item-write-source.ts:1:1)\n    at addTask (/r/lib/task-store.ts:2:2)\n    at ${file}`
    expect(appCodeCaller(at("fileNow (/r/lib/day-log-bimby/file.ts:9:9)"))).toBeTruthy()
    expect(appCodeCaller(at("/r/lib/foo.test.ts:3:3"))).toBeNull()
    expect(appCodeCaller(at("/r/tests/integration/x.ts:3:3"))).toBeNull()
    expect(appCodeCaller(at("handleSave (/r/components/Completion/CompletionDialog.tsx:3:3)"))).toBe("handleSave (/r/components/Completion/CompletionDialog.tsx:3:3)")
    expect(appCodeCaller(at("applyTidyUp (/r/lib/gardener/apply.ts:3:3)"))).toBeTruthy()
    expect(appCodeCaller(at("run (/r/lib/texts-people-bimby.ts:3:3)"))).toBeTruthy()
    expect(appCodeCaller(at("/r/lib/commit-item-edit.test.ts:3:3"))).toBeNull()
  })

  it("calls model doors and BIMBY names machine, rules and hand edits person", () => {
    expect(itemWriteActor({ surface: "llm-suggestion" })).toBe("machine")
    expect(itemWriteActor({ surface: "module", name: "Lists BIMBY" })).toBe("machine")
    expect(itemWriteActor({ surface: "rule", name: "Weekly" })).toBe("person")
    expect(itemWriteActor({ surface: "item-detail" })).toBe("person")
    expect(itemWriteActor({ surface: "bim", actor: "person" })).toBe("person")
    registerItemWriteSurface({ id: "test-bot", label: "test bot", machine: true })
    expect(itemWriteActor({ surface: "test-bot" })).toBe("machine")
  })

  it("one machine frame is one run, shared by nested frames and explicit writes inside it", () => {
    setItemWriteClientForTests(() => undefined)
    const seen = withItemWriteSource({ surface: "llm-suggestion", name: "Filing BIMBY", from: ["line-1"] }, () => [
      resolveItemWriteAttribution(),
      resolveItemWriteAttribution({ surface: "rule", name: "Weekly" }),
      withItemWriteSource({ surface: "agent", name: "Filing BIMBY" }, () => resolveItemWriteAttribution()),
    ])
    const runId = seen[0].runId
    expect(runId).toMatch(/^run-/)
    expect(seen.map((a) => a.runId)).toEqual([runId, runId, runId])
    expect(seen[1]).toMatchObject({ actor: "person", from: ["line-1"] })
    const next = withItemWriteSource({ surface: "llm-suggestion", name: "Filing BIMBY" }, () => resolveItemWriteAttribution())
    expect(next.runId).not.toBe(runId)
  })

  it("a service's default source yields to the screen that called it", () => {
    setItemWriteClientForTests(() => undefined)
    const inner = () => withDefaultItemWriteSource({ surface: "completion" }, () => resolveItemWriteAttribution().surface)
    expect(inner()).toBe("completion")
    expect(withItemWriteSource({ surface: "item-detail" }, inner)).toBe("item-detail")
  })

  it("a person frame mints no run", () => {
    setItemWriteClientForTests(() => undefined)
    expect(withItemWriteSource({ surface: "item-detail" }, () => resolveItemWriteAttribution()).runId).toBeUndefined()
  })

  it("the ledger keeps from as derivedFrom, not on the attribution", () => {
    const row = appendItemActivity({
      itemId: "item-g1",
      at: new Date(0).toISOString(),
      summary: "filed",
      changes: [],
      attribution: { surface: "llm-suggestion", name: "Filing BIMBY", actor: "machine", runId: "run-x", from: ["line-9"] },
    })
    expect(row.derivedFrom).toEqual(["line-9"])
    expect(row.attribution).toEqual({ surface: "llm-suggestion", name: "Filing BIMBY", actor: "machine", runId: "run-x" })
  })
})
