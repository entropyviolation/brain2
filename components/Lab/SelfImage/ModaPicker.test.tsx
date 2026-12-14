/**
 * M2 — the board picks whose page it shows; an item's detail shows its page's claims, collapsed.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { formatLocalDateKey } from "@/lib/date-utils"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { claimFields } from "@/lib/modas/claim"
import { MODA_TYPE_ID, modaFields } from "@/lib/modas/moda-type"
import type { Task } from "@/lib/types"
import { SelfImagePanel } from "./SelfImagePanel"
import { ModaClaimsSection } from "./ModaClaimsSection"

vi.mock("@/lib/bim-chat-sync/sync", () => ({ useBimChatSync: () => {} }))

const base = { description: "", stage: "list", createdAt: new Date(), completed: false, lists: [] }
const claimTask = (id: string, fields: ReturnType<typeof claimFields>) =>
  ({ id, title: String(fields.attributes.statement ?? id), type: CLAIM_TYPE_ID, ...base, ...fields }) as Task

describe("moda picker and item section", () => {
  beforeEach(() => {
    resetLocalStorage()
    const today = formatLocalDateKey(new Date())
    useTaskStore.setState({
      tasks: [
        { id: "moda-self-a", title: "You", type: MODA_TYPE_ID, ...base, attributes: modaFields({ kind: "self", by: "seeded" }) } as Task,
        { id: "moda-ada", title: "Ada Lovelace", type: MODA_TYPE_ID, ...base, attributes: modaFields({ kind: "person", subject: "person-ada", by: "named" }) } as Task,
        claimTask("c1", claimFields({ text: "I want a film camera", me: "material", face: "told", kind: "wants", order: "said", by: "told", supportedBy: ["message:bim:x1"], seenLast: today })),
        claimTask("c2", claimFields({ text: "Writes about engines in most letters", me: "material", face: "lived", kind: "pattern", order: "said", by: "told", supportedBy: ["message:bim:x2"], seenLast: today, modaId: "moda-ada" })),
      ],
    })
  })

  it("shows you first and switches the board to another page", async () => {
    render(<SelfImagePanel />)
    expect(await screen.findByText("1 claim · by Me and face")).toBeTruthy()
    const ada = screen.getByRole("button", { name: "Ada Lovelace" })
    fireEvent.click(ada)
    expect(await screen.findByText("1 claim about Ada Lovelace · by Me and face")).toBeTruthy()
    expect(screen.getByRole("button", { name: "You" }).getAttribute("aria-pressed")).toBe("false")
  })

  it("lists an item's claims, and renders nothing for an item with no page", () => {
    const { container, rerender } = render(<ModaClaimsSection subjectId="person-ada" />)
    expect(screen.getByText("What Brain2 knows · 1 claim")).toBeTruthy()
    expect(screen.getByText(/Writes about engines/)).toBeTruthy()
    rerender(<ModaClaimsSection subjectId="person-none" />)
    expect(container.querySelector("[data-testid=moda-claims]")).toBeNull()
  })
})
