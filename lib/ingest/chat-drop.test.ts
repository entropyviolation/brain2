import { describe, it, expect } from "vitest"
import { ATTACH_TAG, attachmentTag, dragHasFiles, isPdfFile, isPhotoFile, isTextFile, readChatFiles, TEXT_MAX, textBlock } from "./chat-drop"

const file = (name: string, type: string, body = "x") => new File([body], name, { type })

describe("files dropped into BIM chat", () => {
  it("sorts photos, PDFs and text documents by type or name", () => {
    expect(isPhotoFile(file("a.heic", ""))).toBe(true)
    expect(isPdfFile(file("lease.pdf", ""))).toBe(true)
    expect(isTextFile(file("notes.md", ""))).toBe(true)
    expect(isTextFile(file("plain", "text/plain"))).toBe(true)
    expect(isTextFile(file("deck.key", "application/octet-stream"))).toBe(false)
  })

  it("a PDF is attached, a text file joins the draft, anything else is named and left out", async () => {
    const got = await readChatFiles([file("lease.pdf", "application/pdf", "%PDF-1.4"), file("list.txt", "text/plain", "milk\r\neggs"), file("deck.key", "application/octet-stream")])
    expect(got.attachments).toHaveLength(1)
    expect(got.attachments[0]).toMatchObject({ kind: "pdf", name: "lease.pdf", mime: "application/pdf" })
    expect(got.attachments[0]!.dataUrl.startsWith("data:application/pdf")).toBe(true)
    expect(got.texts).toEqual(["list.txt:\nmilk\neggs"])
    expect(got.refused).toEqual(["deck.key"])
  })

  it("a long text document is cut and says so", () => {
    const block = textBlock("big.txt", "a".repeat(TEXT_MAX + 5))
    expect(block).toContain("cut at")
    expect(block.length).toBeLessThan(TEXT_MAX + 60)
  })

  it("tags a line by what it carries, and the tag keeps it from a plain-text retry", () => {
    expect(attachmentTag([{ kind: "photo" }])).toBe("Photo")
    expect(attachmentTag([{ kind: "photo" }, { kind: "photo" }, { kind: "pdf" }])).toBe("2 photos + PDF")
    expect(attachmentTag([{ kind: "pdf" }, { kind: "pdf" }])).toBe("2 PDFs")
    expect(attachmentTag([])).toBe("")
    expect(ATTACH_TAG.test("2 photos + PDF · scan these")).toBe(true)
    expect(ATTACH_TAG.test("PDF")).toBe(true)
    expect(ATTACH_TAG.test("Photography class at 6")).toBe(false)
  })

  it("only a drag that carries files counts", () => {
    expect(dragHasFiles(["text/plain", "Files"])).toBe(true)
    expect(dragHasFiles(["text/uri-list"])).toBe(false)
    expect(dragHasFiles(undefined)).toBe(false)
  })
})
