/**
 * List Desktop ↔ JSON Canvas (TN-O8 in `docs/TEXT_NETWORK_PLAN.md`).
 *
 * Export: each icon on a list's Desktop becomes a text node at its spot, id =
 * item id, text = item title. Each `ItemLink` between two items on the Desktop
 * becomes an edge labeled with its relation.
 *
 * Import: nodes are matched to the list's items, then their spots are used.
 * A node matches by item id first (a round trip), then by title: a file node
 * by its file name without folders or `.md`, a text node by its first line
 * with `#`, `[[ ]]` and `**` removed. So an Obsidian canvas of notes named
 * like the items lays those items out. Groups and links never match. The
 * canvas is shifted so its top-left matched node sits at the grid pad.
 */
import type { CanvasEdge, CanvasNode, CanvasTextNode, JsonCanvas } from "@/lib/json-canvas"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import { VELVET_ICON_BOX, VELVET_ICON_CELL, type IconPos } from "./velvet-icon-grid"

export function desktopToCanvas(tasks: readonly Task[], positions: Readonly<Record<string, IconPos>>): JsonCanvas {
  const nodes: CanvasTextNode[] = []
  const onDesktop = new Set<string>()
  tasks.forEach((task, i) => {
    const pos = positions[task.id]
    nodes.push({
      id: task.id,
      type: "text",
      text: itemTitle(task) || "Untitled",
      x: Math.round(pos?.x ?? VELVET_ICON_CELL.pad + i * VELVET_ICON_CELL.w),
      y: Math.round(pos?.y ?? VELVET_ICON_CELL.pad),
      width: VELVET_ICON_BOX.w,
      height: VELVET_ICON_BOX.h,
    })
    onDesktop.add(task.id)
  })
  const edges: CanvasEdge[] = []
  const seen = new Set<string>()
  for (const task of tasks) {
    for (const link of task.links ?? []) {
      if (!onDesktop.has(link.targetId) || link.targetId === task.id) continue
      const key = `${task.id}\u0000${link.targetId}\u0000${link.relation}`
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({
        id: `link-${link.id || seen.size}`,
        fromNode: task.id,
        toNode: link.targetId,
        toEnd: "arrow",
        label: link.relation,
      })
    }
  }
  return { nodes, edges }
}

export function normalizeCanvasTitle(text: string): string {
  return text
    .replace(/\[\[([^\]|]*)(\|[^\]]*)?\]\]/g, "$1")
    .replace(/^#+\s*/, "")
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

/** The title a node stands for, or null when it cannot name an item. */
export function canvasNodeTitle(node: CanvasNode): string | null {
  if (node.type === "file") {
    const base = node.file.split("/").pop() ?? node.file
    return normalizeCanvasTitle(base.replace(/\.[^.]+$/, "")) || null
  }
  if (node.type === "text") {
    const first = node.text.split("\n").find((line) => line.trim()) ?? ""
    return normalizeCanvasTitle(first) || null
  }
  return null
}

export interface CanvasPlacement {
  /** Item id → new spot, shifted onto the Desktop. */
  positions: Record<string, IconPos>
  matched: number
  /** Item nodes in the canvas that named no item here. */
  unmatchedNodes: number
}

export function canvasToDesktopPositions(
  canvas: { nodes: readonly CanvasNode[] },
  tasks: readonly Task[],
): CanvasPlacement {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const byTitle = new Map<string, string>()
  for (const t of tasks) {
    const key = normalizeCanvasTitle(itemTitle(t))
    if (key && !byTitle.has(key)) byTitle.set(key, t.id)
  }
  const raw = new Map<string, IconPos>()
  let unmatchedNodes = 0
  for (const node of canvas.nodes) {
    if (node.type === "group" || node.type === "link") continue
    let id = byId.has(node.id) ? node.id : undefined
    if (!id) {
      const title = canvasNodeTitle(node)
      id = title ? byTitle.get(title) : undefined
    }
    if (!id || raw.has(id)) {
      unmatchedNodes++
      continue
    }
    raw.set(id, { x: node.x, y: node.y })
  }
  if (raw.size === 0) return { positions: {}, matched: 0, unmatchedNodes }
  let minX = Infinity
  let minY = Infinity
  for (const p of raw.values()) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
  }
  const pad = VELVET_ICON_CELL.pad
  const positions: Record<string, IconPos> = {}
  for (const [id, p] of raw) {
    positions[id] = { x: Math.round(p.x - minX + pad), y: Math.round(p.y - minY + pad) }
  }
  return { positions, matched: raw.size, unmatchedNodes }
}

/** A safe `.canvas` file name for a list. */
export function canvasFileName(name: string | undefined): string {
  const base = (name ?? "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()
  return `${base || "Desktop"}.canvas`
}
