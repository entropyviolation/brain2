/**
 * components/Docs/DocGraph.tsx — Docs as a graph of topic names
 *
 * A filled orb is a document. A hollow ring is a `[[name]]` with no page yet.
 * A small square is a `#tag` (when Tags is on). A solid edge is a link someone
 * wrote, thicker when the page names it more than once. A dashed edge is a
 * near neighbor from the term index. A page grows with the links pointing at
 * it. Positions settle from a fixed circle, so the same vault draws the same
 * picture.
 *
 * The gear opens Obsidian's graph settings in house form: Filters (search,
 * tags, names with no page, orphans, near lines), Groups (a query and an ink;
 * the first match wins), Display (arrows), Local (only the open page and its
 * links, depth 1 to 3), and Animate (pages appear in the order they were
 * made). Settings are kept on this device (`brain2-docs-graph`).
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { Settings } from "lucide-react"
import { orbFor } from "@/components/Icons"
import "./doc-graph.css"
import { Checkbox } from "@/components/ui/checkbox"
import {
  filterTopicGraph,
  groupInks,
  inboundCounts,
  localTopicGraph,
  timelapseOrder,
  TOPIC_GROUP_INKS,
  type DocText,
  type TopicGraph,
  type TopicGraphFilter,
  type TopicGroup,
} from "@/lib/doc-topics"

const SETTINGS_KEY = "brain2-docs-graph"

interface GraphSettings {
  filter: Required<TopicGraphFilter>
  groups: TopicGroup[]
  arrows: boolean
  local: boolean
  depth: number
}

const DEFAULTS: GraphSettings = {
  filter: { search: "", tags: false, names: true, orphans: true, near: true },
  groups: [],
  arrows: false,
  local: false,
  depth: 1,
}

function readSettings(): GraphSettings {
  if (typeof window === "undefined") return DEFAULTS
  try {
    const raw = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || "null") as Partial<GraphSettings> | null
    if (!raw || typeof raw !== "object") return DEFAULTS
    return {
      filter: { ...DEFAULTS.filter, ...(raw.filter ?? {}) },
      groups: Array.isArray(raw.groups)
        ? raw.groups.filter((g) => g && typeof g.query === "string" && typeof g.ink === "string").slice(0, 8)
        : [],
      arrows: raw.arrows === true,
      local: raw.local === true,
      depth: Math.min(3, Math.max(1, Number(raw.depth) || 1)),
    }
  } catch {
    return DEFAULTS
  }
}

function layout(graph: TopicGraph): Map<string, { x: number; y: number }> {
  const ids = graph.nodes.map((n) => n.id)
  const pos = new Map<string, { x: number; y: number }>()
  const n = Math.max(ids.length, 1)
  ids.forEach((id, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2
    const ring = n > 28 ? 30 + (i % 3) * 6 : 36
    pos.set(id, { x: 50 + Math.cos(a) * ring, y: 50 + Math.sin(a) * ring * 0.92 })
  })
  const edges = [
    ...graph.links.map((l) => [l.from, l.to] as const),
    ...graph.near.map((l) => [l.a, l.b] as const),
  ]
  for (let iter = 0; iter < 36; iter++) {
    const disp = new Map(ids.map((id) => [id, { x: 0, y: 0 }]))
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = pos.get(ids[i]!)!
        const b = pos.get(ids[j]!)!
        let dx = a.x - b.x
        let dy = a.y - b.y
        const d2 = dx * dx + dy * dy || 0.2
        const f = 22 / d2
        dx *= f
        dy *= f
        disp.get(ids[i]!)!.x += dx
        disp.get(ids[i]!)!.y += dy
        disp.get(ids[j]!)!.x -= dx
        disp.get(ids[j]!)!.y -= dy
      }
    }
    for (const [from, to] of edges) {
      const a = pos.get(from)
      const b = pos.get(to)
      if (!a || !b) continue
      const dx = (b.x - a.x) * 0.045
      const dy = (b.y - a.y) * 0.045
      disp.get(from)!.x += dx
      disp.get(from)!.y += dy
      disp.get(to)!.x -= dx
      disp.get(to)!.y -= dy
    }
    for (const id of ids) {
      const p = pos.get(id)!
      const d = disp.get(id)!
      p.x = Math.max(8, Math.min(92, p.x + d.x * 0.12))
      p.y = Math.max(10, Math.min(90, p.y + d.y * 0.12))
    }
  }
  return pos
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
}

export function DocGraph({
  graph,
  docs = [],
  focusId,
  onOpen,
  onCreate,
}: {
  graph: TopicGraph
  /** The pages the graph was built from; filters and groups read their text. */
  docs?: readonly DocText[]
  focusId?: string | null
  onOpen: (id: string) => void
  onCreate: (title: string) => void
}) {
  const [settings, setSettings] = useState<GraphSettings>(DEFAULTS)
  const [loaded, setLoaded] = useState(false)
  const [panel, setPanel] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const [shown, setShown] = useState<number | null>(null)

  useEffect(() => {
    setSettings(readSettings())
    setLoaded(true)
  }, [])
  useEffect(() => {
    if (!loaded) return
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
    } catch {
      /* private mode: settings last this visit only */
    }
  }, [settings, loaded])

  const view = useMemo(() => {
    const filtered = filterTopicGraph(graph, docs, settings.filter)
    return settings.local && focusId ? localTopicGraph(filtered, focusId, settings.depth) : filtered
  }, [graph, docs, settings.filter, settings.local, settings.depth, focusId])
  const pos = useMemo(() => layout(view), [view])
  const inbound = useMemo(() => inboundCounts(view), [view])
  const inks = useMemo(() => groupInks(view, docs, settings.groups), [view, docs, settings.groups])
  const order = useMemo(() => timelapseOrder(view, docs), [view, docs])
  const visible = useMemo(() => (shown === null ? null : new Set(order.slice(0, shown))), [order, shown])

  useEffect(() => {
    if (shown === null) return
    if (shown >= order.length) {
      const done = window.setTimeout(() => setShown(null), 900)
      return () => window.clearTimeout(done)
    }
    const step = window.setTimeout(() => setShown((n) => (n === null ? null : n + 1)), Math.max(60, 2400 / Math.max(order.length, 1)))
    return () => window.clearTimeout(step)
  }, [shown, order.length])

  const set = (patch: Partial<GraphSettings>) => setSettings((s) => ({ ...s, ...patch }))
  const setFilter = (patch: Partial<TopicGraphFilter>) => setSettings((s) => ({ ...s, filter: { ...s.filter, ...patch } }))
  const isOn = (id: string) => !visible || visible.has(id)

  const active = hover ?? focusId ?? null
  const caption = view.nodes.find((n) => n.id === active)

  if (graph.nodes.length === 0) {
    return <p className="docs-graph-empty">No documents.</p>
  }

  const ends = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    if (!settings.arrows) return { x2: b.x, y2: b.y }
    const dx = b.x - a.x
    const dy = b.y - a.y
    const d = Math.hypot(dx, dy) || 1
    const cut = Math.min(3.2, d / 2)
    return { x2: b.x - (dx / d) * cut, y2: b.y - (dy / d) * cut }
  }

  return (
    <div className="docs-graph">
      <svg className="docs-graph-svg" viewBox="0 0 100 100" role="img" aria-label="Document graph">
        <defs>
          <marker id="docs-graph-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="2.2" markerHeight="2.2" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0,0 L6,3 L0,6 z" fill="#1f2226" />
          </marker>
        </defs>
        {view.near.map((e) => {
          const a = pos.get(e.a)
          const b = pos.get(e.b)
          if (!a || !b || !isOn(e.a) || !isOn(e.b)) return null
          return <line key={`n-${e.a}-${e.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="docs-graph-near" />
        })}
        {view.links.map((e) => {
          const a = pos.get(e.from)
          const b = pos.get(e.to)
          if (!a || !b || !isOn(e.from) || !isOn(e.to)) return null
          const lit = active !== null && (e.from === active || e.to === active)
          return (
            <line
              key={`l-${e.from}-${e.to}`}
              x1={a.x}
              y1={a.y}
              {...ends(a, b)}
              className={lit ? "docs-graph-link is-lit" : "docs-graph-link"}
              style={e.count > 1 ? { strokeWidth: 0.35 * (1 + Math.log2(e.count)) } : undefined}
              markerEnd={settings.arrows ? "url(#docs-graph-arrow)" : undefined}
            />
          )
        })}
      </svg>
      {view.nodes.map((node) => {
        const p = pos.get(node.id)
        if (!p || !isOn(node.id)) return null
        const on = node.id === active
        const ink = inks.get(node.id)
        const size = node.kind === "doc" ? Math.round(18 + Math.min(14, 4 * Math.sqrt(inbound.get(node.id) ?? 0))) : 0
        const kindClass = node.kind === "doc" ? "" : node.kind === "tag" ? " is-tag" : " is-name"
        return (
          <button
            key={node.id}
            type="button"
            className={`docs-graph-node${kindClass}`}
            style={{ left: `${p.x}%`, top: `${p.y}%`, ...(ink ? { ["--group-ink" as string]: ink } : {}) }}
            data-no95
            data-group={ink ? "" : undefined}
            aria-label={node.title}
            aria-pressed={on}
            onMouseEnter={() => setHover(node.id)}
            onMouseLeave={() => setHover((id) => (id === node.id ? null : id))}
            onFocus={() => setHover(node.id)}
            onBlur={() => setHover((id) => (id === node.id ? null : id))}
            onClick={() => {
              if (node.kind === "doc") onOpen(node.id)
              else if (node.kind === "name") onCreate(node.title)
              else setFilter({ search: node.title })
            }}
          >
            {node.kind === "doc" ? (
              <img src={orbFor(node.id)} alt="" width={size} height={size} style={{ width: size, height: size }} />
            ) : node.kind === "tag" ? (
              <span className="docs-graph-tag" />
            ) : (
              <span className="docs-graph-ring" />
            )}
          </button>
        )
      })}
      <p className="docs-graph-caption">
        {caption
          ? `${caption.title}${caption.kind === "doc" && (inbound.get(caption.id) ?? 0) > 0 ? ` · ${inbound.get(caption.id)} in` : ""}`
          : `${view.nodes.length} of ${graph.nodes.length + (settings.filter.tags ? view.nodes.filter((n) => n.kind === "tag").length : 0)} · solid, a link · dashed, near in words`}
      </p>
      <div className="docs-graph-tools">
        <button
          type="button"
          className="docs-btn docs-cap"
          data-no95
          aria-pressed={shown !== null}
          title="Pages appear in the order they were made"
          onClick={() => setShown((n) => (n === null && !prefersReducedMotion() ? 0 : null))}
        >
          Animate
        </button>
        <button
          type="button"
          className="docs-btn docs-cap"
          data-no95
          aria-pressed={settings.local}
          disabled={!focusId}
          title={focusId ? "Only the open page and what it links" : "Open a page first"}
          onClick={() => set({ local: !settings.local })}
        >
          Local
        </button>
        <button
          type="button"
          className="docs-btn docs-cap docs-graph-gear"
          data-no95
          aria-pressed={panel}
          aria-label="Graph settings"
          title="Graph settings"
          onClick={() => setPanel((v) => !v)}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
      {panel ? (
        <div className="docs-graph-panel" role="group" aria-label="Graph settings">
          <section>
            <h4>Filters</h4>
            <input
              className="docs-graph-search"
              type="search"
              placeholder="Search pages  (#tag, title:word)"
              value={settings.filter.search}
              onChange={(e) => setFilter({ search: e.target.value })}
            />
            <Toggle label="Tags" on={settings.filter.tags} set={(v) => setFilter({ tags: v })} />
            <Toggle label="Names with no page" on={settings.filter.names} set={(v) => setFilter({ names: v })} />
            <Toggle label="Orphans" on={settings.filter.orphans} set={(v) => setFilter({ orphans: v })} />
            <Toggle label="Near in words" on={settings.filter.near} set={(v) => setFilter({ near: v })} />
          </section>
          <section>
            <h4>Groups</h4>
            {settings.groups.map((group, i) => (
              <div key={i} className="docs-graph-group">
                <button
                  type="button"
                  className="docs-graph-swatch"
                  data-no95
                  style={{ background: group.ink }}
                  aria-label="Next ink"
                  onClick={() => {
                    const at = TOPIC_GROUP_INKS.indexOf(group.ink as (typeof TOPIC_GROUP_INKS)[number])
                    const ink = TOPIC_GROUP_INKS[(at + 1) % TOPIC_GROUP_INKS.length]!
                    set({ groups: settings.groups.map((g, j) => (j === i ? { ...g, ink } : g)) })
                  }}
                />
                <input
                  className="docs-graph-search"
                  type="text"
                  placeholder="Query"
                  value={group.query}
                  onChange={(e) => set({ groups: settings.groups.map((g, j) => (j === i ? { ...g, query: e.target.value } : g)) })}
                />
                <button
                  type="button"
                  className="docs-rail-chip"
                  data-no95
                  aria-label="Remove group"
                  onClick={() => set({ groups: settings.groups.filter((_, j) => j !== i) })}
                >
                  ×
                </button>
              </div>
            ))}
            {settings.groups.length < 8 ? (
              <button
                type="button"
                className="docs-rail-chip"
                data-no95
                onClick={() =>
                  set({
                    groups: [
                      ...settings.groups,
                      { query: "", ink: TOPIC_GROUP_INKS[settings.groups.length % TOPIC_GROUP_INKS.length]! },
                    ],
                  })
                }
              >
                New group
              </button>
            ) : null}
          </section>
          <section>
            <h4>Display</h4>
            <Toggle label="Arrows" on={settings.arrows} set={(v) => set({ arrows: v })} />
            <div className="docs-graph-depth" role="group" aria-label="Local depth">
              <span>Local depth</span>
              {[1, 2, 3].map((d) => (
                <button
                  key={d}
                  type="button"
                  className="docs-rail-chip"
                  data-no95
                  aria-pressed={settings.depth === d}
                  onClick={() => set({ depth: d })}
                >
                  {d}
                </button>
              ))}
            </div>
          </section>
          <button type="button" className="docs-rail-chip" data-no95 onClick={() => setSettings(DEFAULTS)}>
            Restore defaults
          </button>
        </div>
      ) : null}
    </div>
  )
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="docs-graph-toggle">
      <Checkbox checked={on} onCheckedChange={(v) => set(v === true)} />
      <span>{label}</span>
    </label>
  )
}
