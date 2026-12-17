/**
 * lib/rule-ladder/arrows.ts — Each BIMBY as a typed arrow: the rooms it reads and writes, the BIMBIES it hands to
 *
 * Slice R3 of `docs/RULE_LADDER_PLAN.md`. A room is a store module (`task-store`, `report-bimby/store`). The arrow is
 * read from the BIMBY's own source, not from what it says about itself:
 * - a room is **read** when the BIMBY imports its `use…Store` hook;
 * - a room is **written** when it calls a method on that store's `getState()` (directly, through an alias, or a
 *   destructured name), or calls `setState`. Getter-like names (`get…`, `find…`, `list…`) count as reads;
 * - it **hands to** another BIMBY when it imports from that BIMBY's folder.
 *
 * `checkContracts` holds those arrows against the declared table (`bimby-rooms.ts`): a write to a room the table does
 * not name is a finding, and so is a declared room or handoff the code no longer has. Composition: what a BIMBY can
 * reach is its own writes plus those of every BIMBY it hands to (`reachOf`).
 *
 * Limits: only direct store calls are seen. A write through a shared helper (`lib/item-activity.ts`, a store's own
 * exported function) is not. Folder level: importing a type from another BIMBY counts as a handoff.
 *
 * Pure: the caller passes `{ path, text }` for each file (`contracts.test.ts` reads them from `lib/`).
 */

import { posix } from "node:path"

export interface SourceFile {
  /** Repo-relative, `lib/report-bimby/apply.ts`. */
  path: string
  text: string
}

export interface BimbyArrow {
  id: string
  files: number
  /** Room → the store hooks imported from it. */
  reads: string[]
  /** Room → the methods called on it. */
  writes: Record<string, string[]>
  handsTo: string[]
}

export interface DeclaredRooms {
  writes: readonly string[]
  handsTo?: readonly string[]
  /** Why a write that looks outside its job is meant, when it is. */
  why?: string
}

const READ_NAME = /^(get|find|list|has|is|select|read|peek|count|load)[A-Z]?/
/** Array and object methods: a call on what the state holds, not on the store. */
const VALUE_METHOD = new Set(["filter", "map", "some", "every", "find", "findIndex", "forEach", "at", "includes", "reduce", "slice", "flatMap", "concat", "join", "sort", "toSorted", "entries", "keys", "values"])

/** The BIMBY a lib path belongs to: `lib/report-bimby/x.ts` → `report-bimby`, `lib/texts-people-bimby.ts` → `texts-people-bimby`. */
export function bimbyOf(libPath: string): string | null {
  const m = /^lib\/([a-z0-9-]+-bimby)(?:\/|\.tsx?$)/.exec(libPath)
  return m ? m[1] : null
}

/** An import specifier as a path under `lib/`, without extension: `@/lib/task-store` → `task-store`. Null outside lib. */
export function libModule(spec: string, fromFile: string): string | null {
  if (spec.startsWith("@/lib/")) return spec.slice("@/lib/".length)
  if (spec.startsWith(".")) {
    const p = posix.normalize(posix.join(posix.dirname(fromFile), spec))
    return p.startsWith("lib/") ? p.slice(4) : null
  }
  return null
}

const IMPORT = /import\s+(type\s+)?(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g

/** One file's reads, writes and handoffs. */
export function scanFile(file: SourceFile): { reads: Map<string, Set<string>>; writes: Map<string, Set<string>>; uses: Set<string> } {
  const self = bimbyOf(file.path)
  const hooks = new Map<string, string>() // local hook name → room
  const reads = new Map<string, Set<string>>()
  const writes = new Map<string, Set<string>>()
  const uses = new Set<string>()
  const add = (m: Map<string, Set<string>>, room: string, v: string) => {
    let s = m.get(room)
    if (!s) m.set(room, (s = new Set()))
    s.add(v)
  }

  for (const m of file.text.matchAll(IMPORT)) {
    const mod = libModule(m[4], file.path)
    if (!mod) continue
    const other = bimbyOf(`lib/${mod}.ts`) ?? bimbyOf(`lib/${mod}/`)
    if (other && other !== self) uses.add(other)
    if (m[1]) continue
    for (const part of (m[3] ?? "").split(",")) {
      const [orig, local] = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)
      const name = (local ?? orig)?.trim()
      if (orig && /^use[A-Z]\w*Store$/.test(orig.trim()) && name) hooks.set(name, mod)
    }
  }

  const write = (room: string, method: string) => {
    if (VALUE_METHOD.has(method)) return
    if (READ_NAME.test(method)) add(reads, room, method)
    else add(writes, room, method)
  }
  const body = file.text.replace(IMPORT, "")
  for (const [hook, room] of hooks) {
    const h = hook.replace(/\$/g, "\\$")
    if (!new RegExp(`\\b${h}\\b`).test(body)) continue
    add(reads, room, hook)
    for (const c of file.text.matchAll(new RegExp(`\\b${h}\\.getState\\(\\)\\.(\\w+)\\s*\\(`, "g"))) write(room, c[1])
    if (new RegExp(`\\b${h}\\.setState\\s*\\(`).test(file.text)) write(room, "setState")
    for (const a of file.text.matchAll(new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*=\\s*${h}\\.getState\\(\\)(?!\\s*[.?])`, "g")))
      for (const c of file.text.matchAll(new RegExp(`\\b${a[1]}\\.(\\w+)\\s*\\(`, "g"))) write(room, c[1])
    for (const d of file.text.matchAll(new RegExp(`(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*${h}\\.getState\\(\\)`, "g"))) {
      for (const part of d[1].split(",")) {
        const [key, alias] = part.split(":").map((s) => s.trim())
        const local = alias || key
        if (local && new RegExp(`\\b${local}\\s*\\(`).test(file.text)) write(room, key)
      }
    }
  }
  return { reads, writes, uses }
}

/** Every BIMBY's arrow, from its files. Files outside a BIMBY and test files are ignored. */
export function arrowsOf(files: readonly SourceFile[]): BimbyArrow[] {
  const by = new Map<string, { files: number; reads: Set<string>; writes: Map<string, Set<string>>; uses: Set<string> }>()
  for (const f of files) {
    const id = bimbyOf(f.path)
    if (!id || /\.test\.tsx?$/.test(f.path)) continue
    let a = by.get(id)
    if (!a) by.set(id, (a = { files: 0, reads: new Set(), writes: new Map(), uses: new Set() }))
    a.files++
    const s = scanFile(f)
    for (const room of s.reads.keys()) a.reads.add(room)
    for (const [room, ms] of s.writes) {
      let w = a.writes.get(room)
      if (!w) a.writes.set(room, (w = new Set()))
      for (const m of ms) w.add(m)
    }
    for (const u of s.uses) a.uses.add(u)
  }
  return [...by.entries()]
    .map(([id, a]) => ({
      id,
      files: a.files,
      reads: [...a.reads].sort(),
      writes: Object.fromEntries([...a.writes.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([r, ms]) => [r, [...ms].sort()])),
      handsTo: [...a.uses].sort(),
    }))
    .sort((x, y) => x.id.localeCompare(y.id))
}

export interface ContractFinding {
  bimby: string
  kind: "undeclared-bimby" | "writes-outside" | "stale-room" | "undeclared-handoff" | "stale-handoff" | "missing-bimby"
  what: string
}

/** The arrows held against the declared table. Empty when every BIMBY writes only its rooms and hands only where it says. */
export function checkContracts(arrows: readonly BimbyArrow[], declared: Readonly<Record<string, DeclaredRooms>>): ContractFinding[] {
  const out: ContractFinding[] = []
  const seen = new Set<string>()
  for (const a of arrows) {
    seen.add(a.id)
    const d = declared[a.id]
    if (!d) {
      out.push({ bimby: a.id, kind: "undeclared-bimby", what: `no row in the rooms table (writes ${Object.keys(a.writes).join(", ") || "nothing"})` })
      continue
    }
    for (const [room, ms] of Object.entries(a.writes)) if (!d.writes.includes(room)) out.push({ bimby: a.id, kind: "writes-outside", what: `writes ${room} (${ms.join(", ")})` })
    for (const room of d.writes) if (!a.writes[room]) out.push({ bimby: a.id, kind: "stale-room", what: `declares ${room} but no longer writes it` })
    const hands = d.handsTo ?? []
    for (const b of a.handsTo) if (!hands.includes(b)) out.push({ bimby: a.id, kind: "undeclared-handoff", what: `hands to ${b}` })
    for (const b of hands) if (!a.handsTo.includes(b)) out.push({ bimby: a.id, kind: "stale-handoff", what: `declares a handoff to ${b} it no longer makes` })
  }
  for (const id of Object.keys(declared)) if (!seen.has(id)) out.push({ bimby: id, kind: "missing-bimby", what: "in the rooms table but has no source" })
  return out
}

/** Every room a BIMBY can write, itself or through the BIMBIES it hands to, transitively. */
export function reachOf(arrows: readonly BimbyArrow[]): Map<string, string[]> {
  const by = new Map(arrows.map((a) => [a.id, a]))
  const out = new Map<string, string[]>()
  for (const a of arrows) {
    const rooms = new Set<string>()
    const seen = new Set<string>()
    const walk = (id: string) => {
      if (seen.has(id)) return
      seen.add(id)
      const b = by.get(id)
      if (!b) return
      for (const r of Object.keys(b.writes)) rooms.add(r)
      for (const n of b.handsTo) walk(n)
    }
    walk(a.id)
    out.set(a.id, [...rooms].sort())
  }
  return out
}

/** Handoff cycles (A hands to B hands to A), each once, as the BIMBIES in order. A graph law (R5) seen early. */
export function handoffCycles(arrows: readonly BimbyArrow[]): string[][] {
  const by = new Map(arrows.map((a) => [a.id, a.handsTo]))
  const cycles = new Map<string, string[]>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const done = new Set<string>()
  const visit = (id: string) => {
    stack.push(id)
    onStack.add(id)
    for (const n of by.get(id) ?? []) {
      if (onStack.has(n)) {
        const cyc = stack.slice(stack.indexOf(n))
        const start = cyc.indexOf([...cyc].sort()[0])
        const norm = [...cyc.slice(start), ...cyc.slice(0, start)]
        cycles.set(norm.join(">"), norm)
      } else if (!done.has(n)) visit(n)
    }
    stack.pop()
    onStack.delete(id)
    done.add(id)
  }
  for (const a of arrows) if (!done.has(a.id)) visit(a.id)
  return [...cycles.values()]
}

/** The arrows as markdown: one row per BIMBY, then findings and cycles. Names and rooms only. */
export function formatArrows(arrows: readonly BimbyArrow[], findings: readonly ContractFinding[]): string {
  const reach = reachOf(arrows)
  const rows = arrows.map((a) => {
    const own = Object.keys(a.writes)
    const via = (reach.get(a.id) ?? []).filter((r) => !own.includes(r))
    return `| ${a.id} | ${own.join(", ") || "–"} | ${via.join(", ") || "–"} | ${a.reads.filter((r) => !own.includes(r)).join(", ") || "–"} | ${a.handsTo.join(", ") || "–"} |`
  })
  const cycles = handoffCycles(arrows)
  return [
    "## BIMBY arrows (R3)",
    "",
    `${arrows.length} BIMBIES, ${findings.length} contract findings, ${cycles.length} handoff cycles.`,
    "",
    "| BIMBY | Writes | Also reaches through handoffs | Reads only | Hands to |",
    "|---|---|---|---|---|",
    ...rows,
    "",
    ...(findings.length ? ["### Findings", "", ...findings.map((f) => `- ${f.bimby}: ${f.kind}, ${f.what}`), ""] : []),
    ...(cycles.length
      ? [
          "### Handoff cycles",
          "",
          `${cycles.length} recorded as folder imports. The scan sees an import between BIMBY folders, not a call, so none of these is judged a broken loop.`,
          "",
          ...cycles.map((c) => `- ${[...c, c[0]].join(" → ")}`),
          "",
        ]
      : []),
  ].join("\n")
}
