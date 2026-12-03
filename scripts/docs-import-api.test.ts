/**
 * scripts/docs-import-api.test.ts — iPhone note posts stay in the session
 */
import { describe, expect, it, beforeEach } from "vitest"
import { _resetDocsImportSessions, parseDocsNotePost } from "./docs-import-api.mjs"

describe("parseDocsNotePost", () => {
  beforeEach(() => _resetDocsImportSessions())

  it("reads the shortcut text and a JSON wrap", () => {
    const text = "iphone-notes:\nid: Grocery|Quick Notes|2020-01-02\ntitle: Grocery\nfolder: Quick Notes\naccount: On My iPhone\ncreated: 2019-01-01\nmodified: 2020-01-02\n---\nmilk\neggs"
    const note = parseDocsNotePost(JSON.stringify({ dump: text }))
    expect(note).toMatchObject({
      id: "iphone:Grocery|Quick Notes|2020-01-02",
      title: "Grocery",
      folder: "Quick Notes",
      createdAt: "2019-01-01",
      modifiedAt: "2020-01-02",
      body: "milk\neggs",
    })
  })
})
