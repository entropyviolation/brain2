import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { ImportWizardDialog } from "@/components/Lists/dialogs/ImportWizardDialog"
import { parseImportJsonText } from "@/lib/list-import/parse"
import type { ImportPlan } from "@/lib/list-import/plan"

const source = parseImportJsonText(
  JSON.stringify({
    "1": { title: "Infinite Jest", authors: [{ fl: "David Foster Wallace" }], pages: "1079", genre: ["Fiction"] },
    "2": { title: "Ficciones", authors: [{ fl: "Jorge Luis Borges" }], pages: "174", genre: ["Fiction", "Short stories"] },
  }),
  "librarything.json",
)

describe("ImportWizardDialog", () => {
  it("walks Source, Fields, Match, Review and merges a matched item", () => {
    const onImport = vi.fn<(r: { plan: ImportPlan; listName: string }) => void>()
    render(
      <ImportWizardDialog
        source={source}
        mode="into-list"
        listName="Books I own"
        schema={[
          { id: "author", name: "Author", type: "string" },
          { id: "pageCount", name: "Page count", type: "number", allowFloat: false },
        ]}
        existing={[{ id: "t1", description: "Infinite Jest", attributes: {} }]}
        onClose={() => {}}
        onPickAnother={() => {}}
        onImport={onImport}
      />,
    )
    expect(screen.getByText("Import items into Books I own")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    expect(screen.getByLabelText("Target for authors.fl").textContent).toContain("Author")
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    expect(screen.getByLabelText("Action for row 1").textContent).toContain("Merge")
    expect(screen.getByLabelText("Merge target for row 1").textContent).toBe("Infinite Jest")
    expect(screen.getByLabelText("Action for row 2").textContent).toContain("Add new")
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    fireEvent.click(screen.getByRole("button", { name: "Import 2" }))

    const { plan } = onImport.mock.calls[0][0]
    expect(plan.merges).toEqual([
      { id: "t1", attributes: { author: "David Foster Wallace", pageCount: 1079, attr_genre: ["Fiction"] }, changed: 3 },
    ])
    expect(plan.creates[0].name).toBe("Ficciones")
    expect(plan.newAttributes.map((a) => a.name)).toEqual(["Genre"])
  })

  it("new-list mode skips Match and names the list from the file", () => {
    const onImport = vi.fn<(r: { plan: ImportPlan; listName: string }) => void>()
    render(
      <ImportWizardDialog source={source} mode="new-list" schema={[]} existing={[]} onClose={() => {}} onPickAnother={() => {}} onImport={onImport} />,
    )
    expect(screen.queryByText("Match")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    fireEvent.click(screen.getByRole("button", { name: "Import 2" }))
    expect(onImport.mock.calls[0][0].listName).toBe("librarything")
    expect(onImport.mock.calls[0][0].plan.creates).toHaveLength(2)
  })
})
