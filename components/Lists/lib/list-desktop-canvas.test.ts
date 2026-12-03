import { describe, expect, it } from "vitest"
import { parseJsonCanvas, stringifyJsonCanvas } from "@/lib/json-canvas"
import type { Task } from "@/lib/types"
import {
  canvasFileName,
  canvasNodeTitle,
  canvasToDesktopPositions,
  desktopToCanvas,
} from "./list-desktop-canvas"
import { VELVET_ICON_CELL } from "./velvet-icon-grid"

const task = (id: string, title: string, links: Task["links"] = []): Task =>
  ({ id, title, links }) as unknown as Task

const ada = task("t1", "Ada Lovelace", [
  { id: "l1", relation: "supports", targetId: "t2" },
  { id: "l2", relation: "mentions", targetId: "off-desktop" },
])
const jung = task("t2", "Carl Jung")
const monroe = task("t3", "Marilyn Monroe")

describe("desktopToCanvas", () => {
  it("writes one text node per icon and edges only between icons", () => {
    const canvas = desktopToCanvas([ada, jung, monroe], {
      t1: { x: 16, y: 16 },
      t2: { x: 128.4, y: 16 },
      t3: { x: 300, y: 250 },
    })
    expect(canvas.nodes).toHaveLength(3)
    expect(canvas.nodes![1]).toMatchObject({ id: "t2", type: "text", text: "Carl Jung", x: 128, y: 16 })
    expect(canvas.edges).toEqual([
      { id: "link-l1", fromNode: "t1", toNode: "t2", toEnd: "arrow", label: "supports" },
    ])
  })

  it("round-trips through the file format by id", () => {
    const pos = { t1: { x: 40, y: 60 }, t2: { x: 400, y: 60 }, t3: { x: 40, y: 500 } }
    const text = stringifyJsonCanvas(desktopToCanvas([ada, jung, monroe], pos))
    const { canvas, dropped } = parseJsonCanvas(text)
    expect(dropped).toBe(0)
    const placed = canvasToDesktopPositions(canvas, [ada, jung, monroe])
    expect(placed.matched).toBe(3)
    // Shifted so the top-left node sits at the pad.
    const pad = VELVET_ICON_CELL.pad
    expect(placed.positions).toEqual({
      t1: { x: pad, y: pad },
      t2: { x: 360 + pad, y: pad },
      t3: { x: pad, y: 440 + pad },
    })
  })
})

describe("canvasToDesktopPositions", () => {
  it("matches Obsidian file and text nodes by title", () => {
    const { canvas } = parseJsonCanvas(
      JSON.stringify({
        nodes: [
          { id: "g", type: "group", x: -500, y: -500, width: 2000, height: 2000, label: "People" },
          { id: "a", type: "file", file: "People/Ada Lovelace.md", x: -200, y: -100, width: 400, height: 400 },
          { id: "b", type: "text", text: "# [[Carl Jung]]\nnotes", x: 300, y: -100, width: 250, height: 60 },
          { id: "c", type: "text", text: "Someone else", x: 0, y: 0, width: 250, height: 60 },
          { id: "d", type: "link", url: "https://example.com", x: 0, y: 900, width: 250, height: 60 },
        ],
        edges: [],
      }),
    )
    const placed = canvasToDesktopPositions(canvas, [ada, jung, monroe])
    expect(placed.matched).toBe(2)
    expect(placed.unmatchedNodes).toBe(1)
    expect(placed.positions.t1).toEqual({ x: 16, y: 16 })
    expect(placed.positions.t2).toEqual({ x: 516, y: 16 })
    expect(placed.positions.t3).toBeUndefined()
  })

  it("places an item once, from its first node", () => {
    const placed = canvasToDesktopPositions(
      {
        nodes: [
          { id: "x", type: "text", text: "Carl Jung", x: 0, y: 0, width: 1, height: 1 },
          { id: "y", type: "text", text: "carl  jung", x: 900, y: 900, width: 1, height: 1 },
        ],
      },
      [jung],
    )
    expect(placed.matched).toBe(1)
    expect(placed.unmatchedNodes).toBe(1)
  })
})

describe("parseJsonCanvas", () => {
  it("drops bad nodes and edges to missing nodes", () => {
    const { canvas, dropped } = parseJsonCanvas(
      JSON.stringify({
        nodes: [
          { id: "a", type: "text", text: "A", x: 0, y: 0, width: 10, height: 10, color: "3" },
          { id: "b", type: "text", x: 0, y: 0 },
          { id: "c", type: "shape", x: 0, y: 0 },
          { id: "a", type: "text", text: "dupe", x: 0, y: 0 },
        ],
        edges: [
          { id: "e1", fromNode: "a", toNode: "a", toEnd: "none", fromSide: "left" },
          { id: "e2", fromNode: "a", toNode: "gone" },
        ],
      }),
    )
    expect(canvas.nodes).toEqual([{ id: "a", type: "text", text: "A", x: 0, y: 0, width: 10, height: 10, color: "3" }])
    expect(canvas.edges).toEqual([{ id: "e1", fromNode: "a", toNode: "a", toEnd: "none", fromSide: "left" }])
    expect(dropped).toBe(4)
  })

  it("refuses a file that is not a canvas object", () => {
    expect(() => parseJsonCanvas("[]")).toThrow()
    expect(() => parseJsonCanvas("not json")).toThrow()
  })
})

describe("names", () => {
  it("reads node titles and file names", () => {
    expect(canvasNodeTitle({ id: "x", type: "text", text: "\n## **Big** idea\nmore", x: 0, y: 0, width: 0, height: 0 })).toBe(
      "big idea",
    )
    expect(canvasFileName('A/B: "list"')).toBe("A B list.canvas")
    expect(canvasFileName(undefined)).toBe("Desktop.canvas")
  })
})
