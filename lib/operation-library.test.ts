import { describe, expect, it } from "vitest"
import { DOCUMENT_TYPE_ID } from "@/lib/document-types"
import { PHOTO_TYPE_ID } from "@/lib/photo-types"
import {
  LIBRARY_ATTR,
  LIBRARY_AUDIO_FILE_NOTE,
  buildLibraryItem,
  isLibraryItem,
  libraryAcceptsAudioMime,
  libraryItemTypeForMime,
} from "@/lib/operation-library"
import type { FileValue } from "@/lib/types"

const NOW = new Date("2026-12-13T12:00:00.000Z")

function file(mime: string, name: string): FileValue {
  return { id: "f1", name, mime, uri: "idb:f1" }
}

describe("operation library", () => {
  it("stores an image as a photo and audio as a document attachment", () => {
    expect(libraryItemTypeForMime("image/png")).toBe(PHOTO_TYPE_ID)
    expect(libraryItemTypeForMime("audio/mpeg")).toBe(DOCUMENT_TYPE_ID)
    expect(libraryAcceptsAudioMime("audio/wav")).toBe(true)
    expect(LIBRARY_AUDIO_FILE_NOTE.toLowerCase()).toContain("audio")

    const photo = buildLibraryItem({
      id: "p",
      operationId: "op",
      name: "Cover",
      note: "Scan",
      mime: "image/png",
      file: file("image/png", "cover.png"),
      now: NOW,
    })
    expect(photo.type).toBe(PHOTO_TYPE_ID)
    expect(photo.title).toBe("Cover")
    expect(photo.attributes?.[LIBRARY_ATTR.note]).toBe("Scan")
    expect(photo.attributes?.[LIBRARY_ATTR.forOperation]).toBe("op")
    expect(isLibraryItem(photo, "op")).toBe(true)

    const audio = buildLibraryItem({
      id: "a",
      operationId: "op",
      name: "Demo",
      mime: "audio/mpeg",
      file: file("audio/mpeg", "demo.mp3"),
      now: NOW,
    })
    expect(audio.type).toBe(DOCUMENT_TYPE_ID)
    expect(audio.attributes?.[LIBRARY_ATTR.audio]).toBe(true)
    expect(audio.attributes?.docFile).toMatchObject({ mime: "audio/mpeg" })
  })
})
