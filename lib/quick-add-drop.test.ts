import { beforeEach, describe, expect, it, vi } from "vitest"
import { PHOTO_ATTR } from "@/lib/photo-types"
import { DOCUMENT_ATTR } from "@/lib/document-types"
import { getBuiltinItemTypes } from "@/lib/item-types"

vi.mock("@/lib/attachments", async () => {
  const actual = await vi.importActual<typeof import("@/lib/attachments")>("@/lib/attachments")
  return {
    ...actual,
    putAttachment: vi.fn(async (id: string) => `idb:${id}`),
  }
})

import {
  draftFromFile,
  materializeQuickAddFile,
  quickAddFileKind,
  taskForQuickAddFile,
} from "@/lib/quick-add-drop"

describe("quickAddFileKind", () => {
  it("reads a picture, a PDF, a text file, and anything else", () => {
    expect(quickAddFileKind({ name: "shore.jpg", type: "image/jpeg" })).toBe("photo")
    expect(quickAddFileKind({ name: "scan.HEIC", type: "" })).toBe("photo")
    expect(quickAddFileKind({ name: "paper.pdf", type: "application/pdf" })).toBe("pdf")
    expect(quickAddFileKind({ name: "notes.md", type: "text/markdown" })).toBe("document")
    expect(quickAddFileKind({ name: "letter.docx", type: "" })).toBe("document")
    expect(quickAddFileKind({ name: "tape.zip", type: "application/zip" })).toBe("file")
  })
})

describe("materializeQuickAddFile", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("stores a picture as a Photo and a zip as a file resource", async () => {
    const photo = await materializeQuickAddFile({
      file: new File(["img"], "shore.jpg", { type: "image/jpeg" }),
      kind: "photo",
    })
    expect(photo.typeId).toBe("photo")
    expect(String(photo.attrs?.[PHOTO_ATTR.image])).toMatch(/^idb:/)

    const zip = await materializeQuickAddFile({
      file: new File(["z"], "tape.zip", { type: "application/zip" }),
      kind: "file",
    })
    expect(zip.typeId).toBeUndefined()
    expect(zip.resources).toHaveLength(1)
    expect(zip.resources?.[0].name).toBe("tape.zip")
    expect(zip.resources?.[0].uri).toMatch(/^idb:/)
  })

  it("stores a text file as a Document", async () => {
    const doc = await materializeQuickAddFile({
      file: new File(["# Shore"], "notes.md", { type: "text/markdown" }),
      kind: "document",
    })
    expect(doc.typeId).toBe("document")
    expect(doc.attrs?.[DOCUMENT_ATTR.file]).toMatchObject({ name: "notes.md", mime: "text/markdown" })
  })
})

describe("taskForQuickAddFile", () => {
  it("uses the typed name and note, and the chosen type", () => {
    const types = getBuiltinItemTypes()
    const task = taskForQuickAddFile({
      name: "The shore",
      fileName: "shore.jpg",
      note: "evening",
      suggestion: { description: "", category: "Snaps" },
      sendToInbox: true,
      target: { listIds: ["snaps"] },
      folders: [],
      types,
      materialized: { typeId: "photo", attrs: { [PHOTO_ATTR.image]: "idb:pic" } },
    })
    expect(task.description).toBe("The shore")
    expect(task.title).toBe("The shore")
    expect(task.notes).toBe("evening")
    expect(task.type).toBe("photo")
    expect(task.stage).toBe("inbox")
    expect(task.lists).toEqual(["snaps"])
    expect(task.attributes?.[PHOTO_ATTR.image]).toBe("idb:pic")
    expect(task.captureOrigin).toEqual({ kind: "quick-add", detail: "The shore" })
  })

  it("falls back to the file name and keeps a file on an ordinary item", () => {
    const task = taskForQuickAddFile({
      name: "   ",
      fileName: "tape.zip",
      note: "",
      suggestion: { description: "" },
      sendToInbox: false,
      target: { listIds: [] },
      folders: [],
      types: getBuiltinItemTypes(),
      materialized: {
        resources: [
          { id: "r", name: "tape.zip", mime: "application/zip", uri: "idb:z", addedAt: "2026-12-01T00:00:00.000Z" },
        ],
      },
    })
    expect(task.description).toBe("tape")
    expect(task.type).toBe("item")
    expect(task.notes).toBeUndefined()
    expect(task.resources).toHaveLength(1)
    expect(task.stage).not.toBe("inbox")
  })
})

describe("draftFromFile", () => {
  it("names the draft from the file and previews a picture", () => {
    const draft = draftFromFile(new File(["img"], "evening_shore.jpg", { type: "image/jpeg" }))
    expect(draft.name).toBe("evening shore")
    expect(draft.kind).toBe("photo")
    expect(draft.note).toBe("")
    expect(draft.previewUrl).toMatch(/^blob:/)
  })
})
