import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { appendHeard, readHeard, resetAmbientStoreForTests } from "./store.mjs"
import { parseHeardRows } from "./types"

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ambient-")), "heard.jsonl")

afterEach(() => resetAmbientStoreForTests())

describe("ambient store", () => {
  it("keeps a row once, refuses bad ones, and reads a window", () => {
    const file = tmp()
    const rows = [
      { kind: "speech", id: "sp:1", at: 1000, end: 2000, text: "hello", voice: "me" },
      { kind: "song", id: "song:5", at: 5000, title: "Clair de Lune" },
      { kind: "nope", id: "x", at: 1 },
    ]
    expect(appendHeard(file, rows)).toEqual({ added: 2, refused: 1 })
    expect(appendHeard(file, rows.slice(0, 2))).toEqual({ added: 0, refused: 0 })
    resetAmbientStoreForTests()
    expect(appendHeard(file, rows.slice(0, 1))).toEqual({ added: 0, refused: 0 })
    expect(readHeard(file, 0, 3000).map((r: { id: string }) => r.id)).toEqual(["sp:1"])
    expect(readHeard(file, 1500, 10_000).map((r: { id: string }) => r.id)).toEqual(["sp:1", "song:5"])
  })
})

describe("parseHeardRows", () => {
  it("checks each kind", () => {
    const rows = parseHeardRows([
      { kind: "speech", id: "a", at: 1, text: " hi ", voice: "other", me: 0.4 },
      { kind: "speech", id: "b", at: 1, text: "" },
      { kind: "sound", id: "c", at: 1, end: 0, label: "laughter" },
      { kind: "song", id: "d", at: 1 },
      { kind: "call", id: "e", at: 1, end: 9, outgoing: true },
    ])
    expect(rows).toEqual([
      { kind: "speech", id: "a", at: 1, text: "hi", voice: "other", me: 0.4 },
      { kind: "sound", id: "c", at: 1, label: "laughter" },
      { kind: "call", id: "e", at: 1, end: 9, outgoing: true },
    ])
  })
})
