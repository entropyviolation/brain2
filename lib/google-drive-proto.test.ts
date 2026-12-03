/**
 * lib/google-drive-proto.test.ts — Drive proto title and folder path
 */
import { describe, expect, it } from "vitest"
import { driveFolderPath, parseDriveProto } from "./google-drive-proto.js"

function fieldString(field: number, text: string): Buffer {
  const bytes = Buffer.from(text, "utf8")
  return Buffer.concat([Buffer.from([field << 3 | 2, bytes.length]), bytes])
}

function fieldVarint(field: number, value: number): Buffer {
  const out = [field * 8]
  let v = value
  while (v > 127) {
    out.push((v % 128) + 128)
    v = Math.floor(v / 128)
  }
  out.push(v)
  return Buffer.from(out)
}

describe("parseDriveProto", () => {
  it("reads the title and the created and modified times", () => {
    const buf = Buffer.concat([
      fieldString(3, "Ada notes"),
      fieldVarint(10, 1_700_000_000_000),
      fieldVarint(11, 1_700_000_100_000),
    ])
    expect(parseDriveProto(buf)).toEqual({
      title: "Ada notes",
      createdMs: 1_700_000_000_000,
      modifiedMs: 1_700_000_100_000,
    })
  })
})

describe("driveFolderPath", () => {
  it("joins folders above the file and leaves My Drive off", () => {
    const parentOf = new Map<number, number>([
      [3, 2],
      [2, 1],
    ])
    const titleOf = new Map<number, string>([
      [1, "My Drive"],
      [2, "Recipes"],
    ])
    expect(driveFolderPath(3, parentOf, titleOf)).toBe("Recipes")
  })
})
