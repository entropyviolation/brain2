/**
 * lib/json-canvas.ts — JSON Canvas 1.0, the open canvas file format
 *
 * The format Obsidian Canvas saves (`.canvas`), published as an open spec
 * under MIT at jsoncanvas.org (`obsidianmd/jsoncanvas`). Types follow spec
 * 1.0 field for field. The parser is lenient: a bad node or edge is dropped
 * and counted, never thrown, so a file from another tool still opens.
 */

export type CanvasColor = string
export type CanvasSide = "top" | "right" | "bottom" | "left"
export type CanvasEnd = "none" | "arrow"

interface CanvasNodeBase {
  id: string
  x: number
  y: number
  width: number
  height: number
  /** A preset "1".."6" or a hex color "#RRGGBB". */
  color?: CanvasColor
}

export interface CanvasTextNode extends CanvasNodeBase {
  type: "text"
  /** Markdown. */
  text: string
}

export interface CanvasFileNode extends CanvasNodeBase {
  type: "file"
  /** Path inside the vault, e.g. `Notes/Ada Lovelace.md`. */
  file: string
  /** A heading or block in the file, starting with `#`. */
  subpath?: string
}

export interface CanvasLinkNode extends CanvasNodeBase {
  type: "link"
  url: string
}

export interface CanvasGroupNode extends CanvasNodeBase {
  type: "group"
  label?: string
  background?: string
  backgroundStyle?: "cover" | "ratio" | "repeat"
}

export type CanvasNode = CanvasTextNode | CanvasFileNode | CanvasLinkNode | CanvasGroupNode

export interface CanvasEdge {
  id: string
  fromNode: string
  fromSide?: CanvasSide
  /** Default "none". */
  fromEnd?: CanvasEnd
  toNode: string
  toSide?: CanvasSide
  /** Default "arrow". */
  toEnd?: CanvasEnd
  color?: CanvasColor
  label?: string
}

/** Nodes are listed in z order, first at the back. */
export interface JsonCanvas {
  nodes?: CanvasNode[]
  edges?: CanvasEdge[]
}

export interface ParsedCanvas {
  canvas: { nodes: CanvasNode[]; edges: CanvasEdge[] }
  /** Nodes and edges that were malformed or pointed at a missing node. */
  dropped: number
}

const SIDES = new Set(["top", "right", "bottom", "left"])
const ENDS = new Set(["none", "arrow"])
const COLOR = /^([1-6]|#[0-9a-fA-F]{6})$/

const isStr = (v: unknown): v is string => typeof v === "string"
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

function readNode(raw: unknown): CanvasNode | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (!isStr(r.id) || !r.id || !isNum(r.x) || !isNum(r.y)) return null
  const base: CanvasNodeBase = {
    id: r.id,
    x: r.x,
    y: r.y,
    width: isNum(r.width) ? r.width : 0,
    height: isNum(r.height) ? r.height : 0,
  }
  if (isStr(r.color) && COLOR.test(r.color)) base.color = r.color
  switch (r.type) {
    case "text":
      return isStr(r.text) ? { ...base, type: "text", text: r.text } : null
    case "file":
      if (!isStr(r.file)) return null
      return { ...base, type: "file", file: r.file, ...(isStr(r.subpath) ? { subpath: r.subpath } : {}) }
    case "link":
      return isStr(r.url) ? { ...base, type: "link", url: r.url } : null
    case "group": {
      const node: CanvasGroupNode = { ...base, type: "group" }
      if (isStr(r.label)) node.label = r.label
      if (isStr(r.background)) node.background = r.background
      if (r.backgroundStyle === "cover" || r.backgroundStyle === "ratio" || r.backgroundStyle === "repeat") {
        node.backgroundStyle = r.backgroundStyle
      }
      return node
    }
    default:
      return null
  }
}

function readEdge(raw: unknown, nodeIds: ReadonlySet<string>): CanvasEdge | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (!isStr(r.id) || !isStr(r.fromNode) || !isStr(r.toNode)) return null
  if (!nodeIds.has(r.fromNode) || !nodeIds.has(r.toNode)) return null
  const edge: CanvasEdge = { id: r.id, fromNode: r.fromNode, toNode: r.toNode }
  if (isStr(r.fromSide) && SIDES.has(r.fromSide)) edge.fromSide = r.fromSide as CanvasSide
  if (isStr(r.toSide) && SIDES.has(r.toSide)) edge.toSide = r.toSide as CanvasSide
  if (isStr(r.fromEnd) && ENDS.has(r.fromEnd)) edge.fromEnd = r.fromEnd as CanvasEnd
  if (isStr(r.toEnd) && ENDS.has(r.toEnd)) edge.toEnd = r.toEnd as CanvasEnd
  if (isStr(r.color) && COLOR.test(r.color)) edge.color = r.color
  if (isStr(r.label)) edge.label = r.label
  return edge
}

/** Parse `.canvas` text. Throws only when the text is not a JSON object. */
export function parseJsonCanvas(text: string): ParsedCanvas {
  const data: unknown = JSON.parse(text)
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("A canvas file is one JSON object with nodes and edges.")
  }
  const d = data as Record<string, unknown>
  const rawNodes = Array.isArray(d.nodes) ? d.nodes : []
  const rawEdges = Array.isArray(d.edges) ? d.edges : []
  const nodes: CanvasNode[] = []
  const seen = new Set<string>()
  for (const raw of rawNodes) {
    const node = readNode(raw)
    if (!node || seen.has(node.id)) continue
    seen.add(node.id)
    nodes.push(node)
  }
  const edges: CanvasEdge[] = []
  for (const raw of rawEdges) {
    const edge = readEdge(raw, seen)
    if (edge) edges.push(edge)
  }
  return {
    canvas: { nodes, edges },
    dropped: rawNodes.length - nodes.length + (rawEdges.length - edges.length),
  }
}

/** Tab-indented, like Obsidian writes it. */
export function stringifyJsonCanvas(canvas: JsonCanvas): string {
  return `${JSON.stringify({ nodes: canvas.nodes ?? [], edges: canvas.edges ?? [] }, null, "\t")}\n`
}
