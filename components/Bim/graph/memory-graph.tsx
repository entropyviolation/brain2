/**
 * components/Bim/graph/memory-graph.tsx — BIM console GRAPH tab
 *
 * Draws `lib/memory-graph/vault.ts` on CRT glass: one center (you by default, or any item) and two hops of
 * real links around it from the whole-vault knowledge graph, with the relations between the neighbors too.
 * Lines follow the KG-V2 grammar (part, depends, evidence, list, same, same name?, mention, worked out).
 * Nodes settle by a small force layout (no library), sit on rings by their distance from the center, and can
 * be dragged; positions are kept per center (`localStorage`), so the picture holds still between visits.
 * Drag the glass to pan, wheel to zoom. Click a node to
 * read it in the inspector: ASK BIM puts a question about it in the compose well (never sent on its own),
 * TELL BIM puts "Tell BIM about <it>: " there instead, so what you say next is read into proposed changes
 * (`lib/graph-bimby/`); on a date node it opens that day's Day Log correction. Shift-click picks several items,
 * and TELL BIM ABOUT THESE tells about them as a group. Waiting changes are drawn as dashed nodes with
 * ACCEPT / REJECT. OPEN opens the item, CENTER walks the graph to it (double-click does too), THOUGHT opens a turn's Thought.
 * Search centers on any item in Brain2. `openBimGraph(id)` (`lib/memory-graph/open.ts`) opens here from outside.
 * An item that names the center but has no link to it ("mentions it") gets LINK IT in the inspector, which writes
 * a recorded `mentioned` link (`lib/memory-graph/link-it.ts`). GROUPS colors nodes by a query, first match wins,
 * as Obsidian's graph groups do; the list is shared with the Atlas (`lib/graph/graph-groups-store.ts`).
 */
"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { useTaskStore } from "@/lib/task-store"
import { useBimChatStore, type BimLine } from "@/lib/ingest/bim-chat"
import { useShownLines } from "@/components/Bim/use-bim-chat"
import { searchItems, type GraphNode, type GraphNodeKind, type MemoryGraph } from "@/lib/memory-graph/build"
import { vaultGraph } from "@/lib/memory-graph/vault"
import { postAbout } from "@/lib/memory-graph/about-chat"
import { themes } from "@/lib/memory-graph/themes"
import { topMentions } from "@/lib/memory-graph/top-mentions"
import { useItemTypeStore } from "@/lib/item-type-store"
import { allRelations } from "@/lib/relation-registry"
import { persistKey } from "@/lib/storage-keys"
import { useBimGraphFocus } from "@/lib/memory-graph/open"
import { openItemDetailPopup } from "@/lib/points-ledger-nav"
import { itemTitle } from "@/lib/item-utils"
import { useReportStore } from "@/lib/report-bimby/store"
import { acceptEffect, rejectEffect } from "@/lib/report-bimby/decide"
import { withProposals } from "@/lib/graph-bimby/ghosts"
import { tellLead } from "@/lib/graph-bimby/parse"
import { useGraphTellTarget } from "@/lib/graph-bimby/target"
import { groupInkFor, itemSubject } from "@/lib/graph/color-groups"
import { useGraphGroupsStore } from "@/lib/graph/graph-groups-store"
import { linkMention } from "@/lib/memory-graph/link-it"
import "./memory-graph.css"

type Body = { x: number; y: number; vx: number; vy: number; ring: number; pinned?: boolean }

/** Where each node settled, per center, so the picture does not jump. At most `KEEP_CENTERS` centers. */
const PLACES_KEY = persistKey("bim-graph-places-v1")
const KEEP_CENTERS = 40
type Places = Record<string, Record<string, [number, number]>>
let placesCache: Places | null = null
function readPlaces(): Places {
  if (placesCache) return placesCache
  try {
    placesCache = typeof localStorage === "undefined" ? {} : (JSON.parse(localStorage.getItem(PLACES_KEY) ?? "{}") as Places)
  } catch {
    placesCache = {}
  }
  return placesCache
}
function savePlaces(centerId: string, bodies: Map<string, Body>) {
  const all = readPlaces()
  const here: Record<string, [number, number]> = {}
  for (const [id, b] of bodies) here[id] = [Math.round(b.x), Math.round(b.y)]
  delete all[centerId]
  all[centerId] = here
  const keys = Object.keys(all)
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_CENTERS))) delete all[k]
  try {
    localStorage.setItem(PLACES_KEY, JSON.stringify(all))
  } catch {
    /* full or blocked: the layout still works, it just is not kept */
  }
}

/** A steady angle for an id, so a new node does not reshuffle the others. */
function angleOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) / 4294967296) * Math.PI * 2
}

/** Group ink slots on CRT glass: the house lamps (phosphor, blue, violet, white). */
const GROUP_LAMPS = ["#5cf2d6", "#8fd3ff", "#b39cff", "#e4f3ff"] as const

const RADIUS: Partial<Record<GraphNodeKind, number>> = { claim: 6, place: 8, proposal: 6, hub: 15, project: 10, person: 9, item: 8, lane: 8, list: 7, date: 7, turn: 6, step: 5, note: 6, resource: 6, evidence: 4 }

const KIND_SAYS: Record<GraphNodeKind, string> = {
  hub: "BIM core",
  item: "item",
  project: "project",
  person: "person",
  step: "step",
  list: "list",
  note: "note",
  date: "date",
  resource: "file",
  lane: "lane",
  turn: "chat turn",
  evidence: "evidence row",
  place: "place",
  proposal: "proposed change",
  claim: "belief",
}

/** Distance from the center along edges: the ring a node sits on. */
function rings(graph: MemoryGraph): Map<string, number> {
  const out = new Map<string, number>([[graph.centerId, 0]])
  const next = new Map<string, string[]>()
  for (const e of graph.edges) {
    next.set(e.a, [...(next.get(e.a) ?? []), e.b])
    next.set(e.b, [...(next.get(e.b) ?? []), e.a])
  }
  const queue = [graph.centerId]
  while (queue.length) {
    const id = queue.shift()!
    for (const n of next.get(id) ?? []) {
      if (out.has(n)) continue
      out.set(n, out.get(id)! + 1)
      queue.push(n)
    }
  }
  for (const n of graph.nodes) if (!out.has(n.id)) out.set(n.id, 3)
  return out
}

/** Places nodes on their rings, then lets springs, repulsion and the ring pull settle them. */
function useLayout(graph: MemoryGraph, size: { w: number; h: number }) {
  const bodies = useRef(new Map<string, Body>())
  const alpha = useRef(1)
  const raf = useRef(0)
  const [, paint] = useState(0)
  const ringOf = useMemo(() => rings(graph), [graph])
  const maxRing = Math.max(1, ...ringOf.values())
  const step = Math.max(70, (Math.min(size.w, size.h) / 2 - 40) / maxRing)

  // Keep the nodes still here where they are, put back the ones this center has placed before, and seed new
  // ones on their ring at a steady angle. A picture that is all remembered starts nearly settled.
  useEffect(() => {
    const keep = new Map<string, Body>()
    const placed = readPlaces()[graph.centerId] ?? {}
    let fresh = 0
    for (const n of graph.nodes) {
      const id = n.id
      const ring = ringOf.get(id) ?? 3
      const old = bodies.current.get(id)
      const was = placed[id]
      if (old && id !== graph.centerId) keep.set(id, { ...old, ring })
      else if (was) keep.set(id, { x: was[0], y: was[1], vx: 0, vy: 0, ring })
      else {
        fresh++
        const angle = angleOf(id)
        keep.set(id, { x: Math.cos(angle) * ring * step, y: Math.sin(angle) * ring * step, vx: 0, vy: 0, ring })
      }
    }
    const center = keep.get(graph.centerId)
    if (center) Object.assign(center, { x: 0, y: 0, vx: 0, vy: 0, pinned: true })
    bodies.current = keep
    alpha.current = fresh ? 1 : 0.15
    kick()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, step])

  const tick = useCallback(() => {
    const list = [...bodies.current.entries()]
    const a = alpha.current
    for (let i = 0; i < list.length; i++) {
      const [, p] = list[i]
      for (let j = i + 1; j < list.length; j++) {
        const [, q] = list[j]
        let dx = q.x - p.x
        let dy = q.y - p.y
        let d2 = dx * dx + dy * dy
        if (d2 < 1) {
          dx = Math.random() - 0.5
          dy = Math.random() - 0.5
          d2 = 1
        }
        const f = (1600 / d2) * a
        const d = Math.sqrt(d2)
        p.vx -= (dx / d) * f
        p.vy -= (dy / d) * f
        q.vx += (dx / d) * f
        q.vy += (dy / d) * f
      }
    }
    for (const e of graph.edges) {
      const p = bodies.current.get(e.a)
      const q = bodies.current.get(e.b)
      if (!p || !q) continue
      const dx = q.x - p.x
      const dy = q.y - p.y
      const d = Math.max(1, Math.hypot(dx, dy))
      const f = (d - step * 0.9) * 0.02 * a
      p.vx += (dx / d) * f
      p.vy += (dy / d) * f
      q.vx -= (dx / d) * f
      q.vy -= (dy / d) * f
    }
    for (const [, p] of list) {
      if (p.pinned) {
        p.vx = p.vy = 0
        continue
      }
      // The ring pull: each node drifts to its own distance from the center.
      const d = Math.max(1, Math.hypot(p.x, p.y))
      const want = p.ring * step
      p.vx += (p.x / d) * (want - d) * 0.06 * a
      p.vy += (p.y / d) * (want - d) * 0.06 * a
      p.vx *= 0.6
      p.vy *= 0.6
      p.x += p.vx
      p.y += p.vy
    }
    alpha.current *= 0.965
    paint((n) => n + 1)
    raf.current = alpha.current > 0.02 ? requestAnimationFrame(tick) : 0
    if (!raf.current && graph.centerId) savePlaces(graph.centerId, bodies.current)
  }, [graph, step])

  const kick = useCallback(
    (to = 1) => {
      alpha.current = Math.max(alpha.current, to)
      if (!raf.current) raf.current = requestAnimationFrame(tick)
    },
    [tick],
  )
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  useEffect(() => {
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(tick)
  }, [tick])

  return { bodies: bodies.current, kick, step, maxRing }
}

export function MemoryGraphPane({ onAsk, onThought, onChat }: { onAsk: (text: string) => void; onThought: (line: BimLine) => void; onChat?: () => void }) {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const lines = useShownLines(useBimChatStore((s) => s.lines))
  const rules = useItemTypeStore((s) => s.relationRules)
  const customRelations = useItemTypeStore((s) => s.relations)
  const overrides = useItemTypeStore((s) => s.relationOverrides)
  const defs = useMemo(() => allRelations().filter((d) => !d.archived), [customRelations, overrides]) // eslint-disable-line react-hooks/exhaustive-deps
  const centerId = useBimGraphFocus((s) => s.centerId)
  const setCenter = useBimGraphFocus((s) => s.setCenter)
  const [trail, setTrail] = useState<(string | null)[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState<string[]>([])
  const plans = useReportStore((s) => s.plans)
  const order = useReportStore((s) => s.order)
  const setTargets = useGraphTellTarget((s) => s.set)

  const base = useMemo(() => vaultGraph({ centerId, items: tasks, lists, defs, rules, lines }), [centerId, tasks, lists, defs, rules, lines])
  // Changes BIM proposed about the center and you have not decided yet: dashed nodes on the graph.
  const graph = useMemo(() => (base.centerId ? withProposals(base, order.map((id) => plans[id]).filter(Boolean)) : base), [base, plans, order])
  const proposedCount = graph.nodes.filter((n) => n.kind === "proposal").length
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph])
  const top = useMemo(() => topMentions(lines, tasks), [lines, tasks])
  const recurring = useMemo(() => themes(lines, tasks.map((t) => itemTitle(t))), [lines, tasks])
  const found = useMemo(() => searchItems(query, tasks), [query, tasks])
  const groups = useGraphGroupsStore((s) => s.groups)
  const groupActs = useGraphGroupsStore()
  const [groupsOpen, setGroupsOpen] = useState(false)
  const inkOf = useMemo(() => {
    const out = new Map<string, number>()
    if (!groups.some((g) => g.query.trim())) return out
    const taskById = new Map(tasks.map((t) => [t.id, t]))
    for (const n of graph.nodes) {
      if (n.kind === "proposal") continue
      const item = n.itemId ? taskById.get(n.itemId) : undefined
      const subject = item ? itemSubject(item, n.kind) : { title: n.label, text: n.facts.join(" "), tags: [], kind: n.kind }
      const ink = groupInkFor(subject, groups)
      if (ink !== undefined) out.set(n.id, ink)
    }
    return out
  }, [graph, tasks, groups])

  const wrap = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 640, h: 420 })
  useEffect(() => {
    const el = wrap.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setSize({ w: width, h: height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { bodies, kick, step, maxRing } = useLayout(graph, size)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  useEffect(() => setView({ x: 0, y: 0, k: 1 }), [graph.centerId])
  useEffect(() => setSelected(graph.centerId), [graph.centerId])

  const go = (id: string | null) => {
    if (id === centerId) return
    setTrail((t) => [...t.slice(-20), centerId])
    setCenter(id)
    setQuery("")
  }
  const back = () => {
    if (!trail.length) return
    setCenter(trail[trail.length - 1])
    setTrail((t) => t.slice(0, -1))
  }

  // Pointer: a node drags (and selects on a still click); the glass pans.
  const drag = useRef<{ id: string | null; x: number; y: number; moved: boolean; vx: number; vy: number; shift: boolean } | null>(null)
  const toGraph = (e: ReactPointerEvent) => {
    const r = wrap.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left - r.width / 2 - view.x) / view.k, y: (e.clientY - r.top - r.height / 2 - view.y) / view.k }
  }
  const onDown = (e: ReactPointerEvent, id: string | null) => {
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    drag.current = { id, x: e.clientX, y: e.clientY, moved: false, vx: view.x, vy: view.y, shift: e.shiftKey || e.metaKey }
  }
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true
    if (!d.moved) return
    if (d.id) {
      const b = bodies.get(d.id)
      if (!b) return
      const p = toGraph(e)
      Object.assign(b, { x: p.x, y: p.y, vx: 0, vy: 0, pinned: true })
      kick(0.3)
    } else setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }))
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    // Shift-click (or Cmd-click) picks an item for a group; a plain click selects.
    const itemId = d.id ? byId.get(d.id)?.itemId : undefined
    if (d.id && !d.moved && d.shift && itemId) setPicked((p) => (p.includes(itemId) ? p.filter((x) => x !== itemId) : [...p, itemId]))
    else if (d.id && !d.moved) setSelected(d.id)
    if (!d.id && !d.moved) setSelected(null)
    // A dragged node stays where it was put; the center stays pinned anyway.
  }
  const onWheel = (e: React.WheelEvent) => {
    const k = Math.min(2.5, Math.max(0.4, view.k * (e.deltaY > 0 ? 0.9 : 1.1)))
    setView((v) => ({ ...v, k }))
  }

  const sel = selected ? byId.get(selected) : undefined
  const selEdges = new Set(graph.edges.filter((e) => e.a === selected || e.b === selected).map((e) => `${e.a}>${e.b}`))
  const linkCount = (id: string) => graph.edges.filter((e) => e.a === id || e.b === id).length
  const dense = graph.nodes.length > 34
  const center = byId.get(graph.centerId)
  const thoughtLine = sel?.traceId ? lines.find((l) => l.traceId === sel.traceId) : undefined
  const selEffect = sel?.proposal ? plans[sel.proposal.planId]?.effects.find((e) => e.id === sel.proposal!.effectId) : undefined
  const selUnlinked = !!sel?.itemId && graph.edges.some((e) => e.unlinked && e.a === graph.centerId && e.b === sel.id)
  const linkIt = () => {
    const from = sel?.itemId ? tasks.find((t) => t.id === sel.itemId) : undefined
    const to = tasks.find((t) => t.id === graph.centerId)
    if (from && to) linkMention(from, to)
  }
  const pickedItems = picked.map((id) => tasks.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t)

  /** "Tell BIM about …: " in the compose well, with the exact ids kept so a shared name is never mixed up. */
  const tell = (items: { id: string; name: string }[]) => {
    if (!items.length) return
    setTargets(items)
    onAsk(tellLead(items.map((i) => i.name)))
  }

  return (
    <div className="bim-crt-pane bim-graph-pane">
      <div className="bim-glass bim-graph">
        <div className="bim-graph-bar">
          <span className="bim-graph-title">
            GRAPH // {base.centeredOn === "you" ? `YOU · ${(center?.label ?? "").toUpperCase()}` : (center?.label ?? "your vault").toUpperCase()}
          </span>
          <span className="bim-graph-count">
            {graph.nodes.length - proposedCount} nodes · {graph.edges.length - proposedCount} links
            {proposedCount ? <em className="bim-graph-proposed"> · {proposedCount} proposed</em> : null}
          </span>
          <span className="bim-graph-gap" />
          <button data-no95 type="button" className="bim-graph-key" disabled={!trail.length} onClick={back} title="Back to the last center">
            ← back
          </button>
          <button data-no95 type="button" className={`bim-graph-key${centerId ? "" : " is-on"}`} onClick={() => go(null)} title="Center on you: your person on People I Know, else the most linked item">
            you
          </button>
          <button
            data-no95
            type="button"
            className={`bim-graph-key${groupsOpen ? " is-on" : ""}`}
            aria-pressed={groupsOpen}
            onClick={() => setGroupsOpen((v) => !v)}
            title="Color nodes by a query. The first group that matches wins. Shared with the Atlas."
          >
            groups{groups.length ? ` ${groups.length}` : ""}
          </button>
          <div className="bim-graph-find">
            <input type="search" aria-label="Find any item to graph" placeholder="Graph any item…" value={query} onChange={(e) => setQuery(e.target.value)} />
            {found.length ? (
              <ul role="listbox" aria-label="Items">
                {found.map((t) => (
                  <li key={t.id}>
                    <button data-no95 type="button" role="option" aria-selected={false} title={`Center the graph on ${itemTitle(t) || "this item"}`} onClick={() => go(t.id)}>
                      {itemTitle(t) || "Untitled"}
                      <small>{t.personProfile ? "person" : t.subtasks?.length ? "project" : t.completed ? "done" : ""}</small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>

        {recurring.length ? (
          <div className="bim-graph-top" aria-label="Phrases you keep coming back to">
            <span className="bim-graph-top-label">YOU KEEP SAYING</span>
            {recurring.map((r) => (
              <button data-no95 type="button" key={r.phrase} className="bim-graph-key" title={`You said "${r.phrase}" in ${r.count} lines. Puts a question about it in the chat; nothing is sent until you send.`} onClick={() => onAsk(`What have I said about ${r.phrase}?`)}>
                {r.phrase}
                <small> {r.count}</small>
              </button>
            ))}
          </div>
        ) : null}
        {top.length ? (
          <div className="bim-graph-top" aria-label="What you bring up most">
            <span className="bim-graph-top-label">YOU BRING UP</span>
            {top.map((m) => (
              <button data-no95 type="button" key={m.id} className={`bim-graph-key${centerId === m.id ? " is-on" : ""}`} title={`You named ${m.label} in ${m.count} lines. Center the graph on it.`} onClick={() => go(m.id)}>
                {m.label}
                <small> {m.count}</small>
              </button>
            ))}
          </div>
        ) : null}

        <div ref={wrap} className="bim-graph-well" onPointerDown={(e) => onDown(e, null)} onPointerMove={onMove} onPointerUp={onUp} onWheel={onWheel}>
          {graph.nodes.length === 1 ? <p className="bim-graph-empty">Nothing is linked to this yet. Ask BIM about it, or open it and add links.</p> : null}
          {!graph.nodes.length ? <p className="bim-graph-empty">Your graph fills in as items get links. Search an item above to graph it.</p> : null}
          <svg className="bim-graph-svg" width={size.w} height={size.h} viewBox={`${-size.w / 2} ${-size.h / 2} ${size.w} ${size.h}`} role="img" aria-label={`Graph of ${center?.label ?? "BIM"}`}>
            <defs>
              <radialGradient id="bim-graph-core">
                <stop offset="0" stopColor="currentColor" stopOpacity="0.35" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </radialGradient>
            </defs>
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {Array.from({ length: maxRing }, (_, i) => (
                <circle key={i} className="bim-graph-ring" r={(i + 1) * step} />
              ))}
              {graph.edges.map((e) => {
                const p = bodies.get(e.a)
                const q = bodies.get(e.b)
                if (!p || !q) return null
                const hot = selEdges.has(`${e.a}>${e.b}`)
                return (
                  <g key={`${e.a}>${e.b}>${e.label ?? ""}`} className={`bim-graph-edge is-${e.line ?? "link"}${e.order === "derived" ? " is-derived" : ""}${hot ? " is-hot" : ""}${e.proposed ? " is-proposed" : ""}`}>
                    <title>{`${e.label ?? "linked"}${e.order === "derived" ? ` · worked out${e.proof ? ` (${e.proof})` : ""}` : ""}`}</title>
                    <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
                    {e.line === "same" ? <line className="bim-graph-edge-twin" x1={p.x} y1={p.y} x2={q.x} y2={q.y} transform="translate(0 2.5)" /> : null}
                    {hot && e.label ? (
                      <text x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 - 4} textAnchor="middle">
                        {e.order === "derived" ? `${e.label} · worked out` : e.label}
                      </text>
                    ) : null}
                  </g>
                )
              })}
              {graph.nodes.map((n) => {
                const b = bodies.get(n.id)
                if (!b) return null
                // A belief's size is how far it leans from 0.5 (no lean) after fade.
                const r = n.id === graph.centerId ? 15 : n.kind === "claim" && n.strength !== undefined ? 3.5 + Math.abs(n.strength - 0.5) * 14 : (RADIUS[n.kind] ?? 6)
                const quiet = dense && (n.kind === "evidence" || n.kind === "turn" || n.kind === "step") && n.id !== selected
                return (
                  <g
                    key={n.id}
                    className={`bim-graph-node is-${n.kind}${n.id === selected ? " is-sel" : ""}${n.itemId && picked.includes(n.itemId) ? " is-picked" : ""}${n.id === graph.centerId ? " is-center" : ""}${n.dim ? " is-dim" : ""}`}
                    transform={`translate(${b.x} ${b.y})`}
                    onPointerDown={(e) => onDown(e, n.id)}
                    onDoubleClick={() => n.itemId && go(n.itemId)}
                    tabIndex={0}
                    role="button"
                    aria-label={`${KIND_SAYS[n.kind]}: ${n.label}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault()
                        setSelected(n.id)
                      }
                    }}
                  >
                    <title>{`${KIND_SAYS[n.kind]}: ${n.label}`}</title>
                    {n.id === graph.centerId ? <circle className="bim-graph-halo" r={r * 2.6} fill="url(#bim-graph-core)" /> : null}
                    {inkOf.has(n.id) ? (
                      <circle className="bim-graph-ink" r={r + 4} style={{ ["--group-ink" as string]: GROUP_LAMPS[inkOf.get(n.id)!] }} />
                    ) : null}
                    {n.page ? <circle className="bim-graph-page" r={r + 6} /> : null}
                    {n.kind === "lane" || n.kind === "claim" ? <rect className="bim-graph-dot" x={-r} y={-r} width={r * 2} height={r * 2} transform="rotate(45)" /> : <circle className="bim-graph-dot" r={r} />}
                    <circle className="bim-graph-pip" r={Math.max(1.6, r * 0.32)} />
                    {quiet ? null : (
                      <text className="bim-graph-label" y={r + 12} textAnchor="middle">
                        {n.label.length > 24 ? `${n.label.slice(0, 23)}…` : n.label}
                      </text>
                    )}
                  </g>
                )
              })}
            </g>
          </svg>

          {sel ? (
            <aside className="bim-graph-inspect" onPointerDown={(e) => e.stopPropagation()}>
              <p className="bim-graph-inspect-head">
                <span>NODE · {KIND_SAYS[sel.kind]}</span>
                <span>{linkCount(sel.id)} links</span>
              </p>
              <p className="bim-graph-inspect-title" title={sel.label}>{sel.label}</p>
              {sel.facts.length ? (
                <ul className="bim-graph-facts">
                  {sel.facts.slice(0, 7).map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              ) : null}
              <div className="bim-graph-acts">
                {selEffect && (selEffect.status === "pending" || selEffect.status === "failed") ? (
                  <>
                    <button data-no95 type="button" className="bim-graph-ask" title="Save this proposed change" onClick={() => void acceptEffect(sel.proposal!.planId, selEffect.id)}>
                      Accept ✓
                    </button>
                    <button data-no95 type="button" title="Drop this proposed change" onClick={() => rejectEffect(sel.proposal!.planId, selEffect.id)}>
                      reject
                    </button>
                  </>
                ) : null}
                {selUnlinked ? (
                  <button
                    data-no95
                    type="button"
                    className="bim-graph-ask"
                    title={`This item names ${center?.label ?? "the center"} but has no link to it. Write a "mentioned" link. Undo takes it back.`}
                    onClick={linkIt}
                  >
                    Link it ✓
                  </button>
                ) : null}
                {sel.ask && (!sel.itemId || sel.kind === "claim") ? (
                  <button data-no95 type="button" className="bim-graph-ask" title="Put a question about this in the chat. Nothing is sent until you send." onClick={() => onAsk(sel.ask!)}>
                    Ask BIM about this ↵
                  </button>
                ) : null}
                {sel.itemId && !sel.day ? (
                  <button data-no95 type="button" className="bim-graph-ask" title="BIM summarizes what the graph holds on this: facts, beliefs, links. Read straight from the node; nothing is logged." onClick={() => postAbout(sel.itemId!) && onChat?.()}>
                    Summarize ↵
                  </button>
                ) : null}
                {sel.itemId ? (
                  <button data-no95 type="button" className="bim-graph-ask bim-graph-tell" onClick={() => tell([{ id: sel.itemId!, name: sel.label }])} title="What you say next is read into changes to this item, proposed for you to accept">
                    Tell BIM about this ↵
                  </button>
                ) : null}
                {sel.day ? (
                  <button data-no95 type="button" className="bim-graph-ask bim-graph-tell" onClick={() => onAsk(`day log for ${sel.day}: `)} title="What you say next is kept, word for word, in that day's Day Log">
                    Tell BIM about this day ↵
                  </button>
                ) : null}
                {sel.itemId ? (
                  <button data-no95 type="button" title="Open this item" onClick={() => openItemDetailPopup(sel.itemId!)}>
                    open
                  </button>
                ) : null}
                {sel.itemId && sel.itemId !== centerId ? (
                  <button data-no95 type="button" title="Put this item at the center of the graph" onClick={() => go(sel.itemId!)}>
                    center
                  </button>
                ) : null}
                {thoughtLine ? (
                  <button data-no95 type="button" title="Open the whole turn" onClick={() => onThought(thoughtLine)}>
                    thought ⇱
                  </button>
                ) : null}
              </div>
            </aside>
          ) : null}
          {groupsOpen ? (
            <div className="bim-graph-groups" role="group" aria-label="Color groups" onPointerDown={(e) => e.stopPropagation()}>
              <p className="bim-graph-inspect-head">
                <span>GROUPS · first match wins</span>
                <span>#tag is:person</span>
              </p>
              {groups.map((g, i) => (
                <div key={i} className="bim-graph-group-row">
                  <button
                    data-no95
                    type="button"
                    className="bim-graph-swatch"
                    style={{ ["--group-ink" as string]: GROUP_LAMPS[g.ink % GROUP_LAMPS.length] }}
                    aria-label="Next ink"
                    title="Next ink"
                    onClick={() => groupActs.nextInk(i)}
                  />
                  <input
                    type="text"
                    aria-label={`Group ${i + 1} query`}
                    placeholder="is:person, #tag, a word…"
                    value={g.query}
                    onChange={(e) => groupActs.setQuery(i, e.target.value)}
                  />
                  <button data-no95 type="button" className="bim-graph-key" aria-label="Remove group" title="Remove group" onClick={() => groupActs.remove(i)}>
                    ×
                  </button>
                </div>
              ))}
              <button data-no95 type="button" className="bim-graph-key" onClick={() => groupActs.add()} disabled={groups.length >= 8}>
                + group
              </button>
            </div>
          ) : null}
          {pickedItems.length ? (
            <div className="bim-graph-group bim-graph-acts" onPointerDown={(e) => e.stopPropagation()}>
              <span>
                GROUP · {pickedItems.length} picked: {pickedItems.map((t) => itemTitle(t) || "Untitled").join(" + ")}
              </span>
              <button data-no95 type="button" className="bim-graph-ask bim-graph-tell" title="What you say next is read into changes to these items, proposed for you to accept" onClick={() => tell(pickedItems.map((t) => ({ id: t.id, name: itemTitle(t) || "Untitled" })))}>
                Tell BIM about {pickedItems.length > 1 ? "these" : "this"} ↵
              </button>
              <button data-no95 type="button" title="Clear the picked group" onClick={() => setPicked([])}>
                clear
              </button>
            </div>
          ) : null}
          <p className="bim-graph-key-strip" aria-label="Line key">
            <span className="is-part">part</span>
            <span className="is-depends">needs</span>
            <span className="is-evidence">evidence</span>
            <span className="is-link">link</span>
            <span className="is-about">belief about</span>
            <span className="is-derived">worked out</span>
            <span className="is-maybe">same name?</span>
            <span className="is-mention">names it</span>
          </p>
          <p className="bim-graph-hint">drag nodes · drag glass to pan · wheel zooms · double-click walks · shift-click picks a group</p>
        </div>
      </div>
    </div>
  )
}

export type { GraphNode }
