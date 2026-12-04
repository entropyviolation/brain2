/**
 * components/Docs/TextNetwork.tsx — InfraNodus-style text network of Docs
 *
 * Words are nodes. Words written near each other are joined. Size is
 * betweenness (how much meaning passes through a word); color is the topic.
 * Beside the graph: the diversity state, main concepts, topics, gaps with
 * bridging questions, gateways, and the paragraphs that hold the picked words.
 * **Ask** (the Topic BIMBY, `topic-ask.tsx`) talks about what is in focus: a
 * topic, a gap, picked words, or the whole network. **Save all** saves every
 * topic as a `topic` item. Logic: `lib/text-network/`, `lib/topic-ask-bimby/`.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import type { DocText } from "@/lib/doc-topics"
import { downloadTextFile } from "@/lib/doc-markdown"
import { addToBimChat, openQuickAddWith } from "@/lib/doc-selection/doc-selection-bus"
import {
  analyzeTextNetwork,
  buildTextNetwork,
  compareAnalyses,
  gapPrompt,
  neighborsOf,
  networkToCsv,
  networkToGexf,
  paragraphsFromHtml,
  statementsWith,
  type TextNetwork as Net,
  type TextNetworkAnalysis,
  type TextSource,
} from "@/lib/text-network"
import { allFocus, gapFocus, topicFocus, wordsFocus } from "@/lib/topic-ask-bimby/ask"
import { saveTopic } from "@/lib/topic-ask-bimby/save"
import { TopicAsk, topicToSave } from "./topic-ask"
import "./text-network.css"

/** Topic inks: house lamps only (phosphor, ice, violet, seafoam, cornflower …). No orange, no yellow. */
export const TOPIC_INKS = ["#2f9e57", "#3a8fc4", "#8a6fae", "#2f9e8c", "#5a7fdc", "#22306c", "#a0527f", "#5f6b78"] as const
const inkOf = (community: number) => TOPIC_INKS[community % TOPIC_INKS.length]!

type Scope = "page" | "shown" | "all"
const HIDDEN_KEY = "brain2-text-network-hidden"
const DRAW_CAP = 120
const LABEL_CAP = 40
const EDGE_CAP = 600
const STATEMENT_CAP = 40

function sourcesOf(docs: readonly DocText[]): TextSource[] {
  return docs.map((d) => {
    const title = d.title.trim() || "Untitled document"
    return { sourceId: d.id, sourceTitle: title, paragraphs: [title, ...paragraphsFromHtml(d.html)] }
  })
}

function readHidden(): string[] {
  if (typeof localStorage === "undefined") return []
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]")
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []
  } catch {
    return []
  }
}

/** The strongest links among the drawn words. A dense text would otherwise draw a gray felt. */
function drawnEdges(net: Net, keep: ReadonlySet<string>, cap = EDGE_CAP) {
  return net.edges.filter((e) => keep.has(e.a) && keep.has(e.b)).slice(0, cap)
}

/** Communities on a ring, words around their center, then a short spring settle. Same input, same picture. */
function layoutNetwork(analysis: TextNetworkAnalysis, net: Net, ids: readonly string[]): Map<string, { x: number; y: number }> {
  const W = 160
  const H = 100
  const comms = [...new Set(ids.map((id) => analysis.byId.get(id)!.community))]
  const center = new Map(
    comms.map((c, i) => {
      const a = (i / Math.max(comms.length, 1)) * Math.PI * 2 - Math.PI / 2
      const r = comms.length > 1 ? 30 : 0
      return [c, { x: W / 2 + Math.cos(a) * r * 1.5, y: H / 2 + Math.sin(a) * r }] as const
    }),
  )
  const pos = new Map<string, { x: number; y: number }>()
  ids.forEach((id, i) => {
    const c = center.get(analysis.byId.get(id)!.community)!
    const a = i * 2.39996
    const r = 3 + (i % 7) * 1.6
    pos.set(id, { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r })
  })
  const keep = new Set(ids)
  const edges = drawnEdges(net, keep)
  const maxW = Math.max(1, ...edges.map((e) => e.weight))
  const commOf = (id: string) => analysis.byId.get(id)!.community
  for (let iter = 0; iter < 140; iter++) {
    const cool = 1 - iter / 160
    const disp = new Map(ids.map((id) => [id, { x: 0, y: 0 }]))
    for (let i = 0; i < ids.length; i++) {
      const pi = pos.get(ids[i]!)!
      for (let j = i + 1; j < ids.length; j++) {
        const pj = pos.get(ids[j]!)!
        let dx = pi.x - pj.x
        let dy = pi.y - pj.y
        const d2 = dx * dx + dy * dy || 0.01
        if (d2 > 900) continue
        const f = 6 / d2
        dx *= f
        dy *= f
        disp.get(ids[i]!)!.x += dx
        disp.get(ids[i]!)!.y += dy
        disp.get(ids[j]!)!.x -= dx
        disp.get(ids[j]!)!.y -= dy
      }
    }
    for (const e of edges) {
      const a = pos.get(e.a)!
      const b = pos.get(e.b)!
      // A link inside a topic pulls hard; a link across topics barely, so topics stay apart.
      const k = 0.012 * (0.4 + e.weight / maxW) * (commOf(e.a) === commOf(e.b) ? 1 : 0.15)
      const dx = (b.x - a.x) * k
      const dy = (b.y - a.y) * k
      disp.get(e.a)!.x += dx
      disp.get(e.a)!.y += dy
      disp.get(e.b)!.x -= dx
      disp.get(e.b)!.y -= dy
    }
    for (const id of ids) {
      const p = pos.get(id)!
      const d = disp.get(id)!
      const c = center.get(analysis.byId.get(id)!.community)!
      d.x += (c.x - p.x) * 0.05
      d.y += (c.y - p.y) * 0.05
      const len = Math.hypot(d.x, d.y)
      const max = 2.5 * cool
      const s = len > max ? max / len : 1
      p.x = Math.max(4, Math.min(W - 4, p.x + d.x * s))
      p.y = Math.max(4, Math.min(H - 4, p.y + d.y * s))
    }
  }
  return pos
}

/** A paragraph with the picked words marked. */
function Marked({ text, picked, conceptOf }: { text: string; picked: ReadonlySet<string>; conceptOf: ReadonlyMap<string, string> }) {
  const parts = text.split(/(\p{L}[\p{L}\p{N}'’-]*)/u)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 && picked.has(conceptOf.get(part.toLowerCase().replace(/[’]/g, "'")) ?? "") ? (
          <mark key={i} className="tn-mark">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  )
}

export function TextNetwork({
  docs,
  shownIds,
  selectedId,
  onOpen,
  onMakePage,
}: {
  docs: readonly DocText[]
  shownIds: readonly string[]
  selectedId: string | null
  onOpen: (id: string) => void
  /** Open or create the page with this title (words to links). */
  onMakePage?: (title: string) => void
}) {
  const secretIds = useMemo(() => new Set(docs.filter((d) => d.secret).map((d) => d.id)), [docs])
  const [savedAll, setSavedAll] = useState(0)
  const [scope, setScope] = useState<Scope>(selectedId ? "page" : "shown")
  const [hidden, setHidden] = useState<string[]>(readHidden)
  const [hideTop, setHideTop] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const [focusTopic, setFocusTopic] = useState<number[] | null>(null)
  const [compareId, setCompareId] = useState("")
  const [hideDraft, setHideDraft] = useState("")

  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden))
    } catch {
      /* private mode */
    }
  }, [hidden])

  const scoped = useMemo(() => {
    if (scope === "page") return docs.filter((d) => d.id === selectedId)
    if (scope === "shown") {
      const keep = new Set(shownIds)
      return docs.filter((d) => keep.has(d.id))
    }
    return [...docs]
  }, [scope, docs, selectedId, shownIds])

  const sources = useMemo(() => sourcesOf(scoped), [scoped])
  const base = useMemo(() => {
    const net = buildTextNetwork(sources, { exclude: hidden })
    return { net, analysis: analyzeTextNetwork(net) }
  }, [sources, hidden])
  const { net, analysis } = useMemo(() => {
    if (hideTop <= 0) return base
    const extra = base.analysis.main.slice(0, hideTop).map((c) => c.id)
    const n = buildTextNetwork(sources, { exclude: [...hidden, ...extra] })
    return { net: n, analysis: analyzeTextNetwork(n) }
  }, [base, hideTop, sources, hidden])

  const drawIds = useMemo(
    () =>
      [...analysis.concepts]
        .filter((c) => c.degree > 0)
        .sort((a, b) => b.bc - a.bc || b.count - a.count)
        .slice(0, DRAW_CAP)
        .map((c) => c.id),
    [analysis],
  )
  const pos = useMemo(() => layoutNetwork(analysis, net, drawIds), [analysis, net, drawIds])
  const shownEdges = useMemo(() => drawnEdges(net, new Set(drawIds)), [net, drawIds])
  const labelIds = useMemo(() => new Set(drawIds.slice(0, LABEL_CAP)), [drawIds])
  const maxBc = Math.max(1e-9, ...analysis.concepts.map((c) => c.bc))

  const pickedSet = useMemo(() => new Set(picked), [picked])
  const lit = useMemo(() => {
    if (focusTopic) return new Set(analysis.concepts.filter((c) => focusTopic.includes(c.community)).map((c) => c.id))
    if (picked.length === 0) return null
    const s = new Set(picked)
    for (const id of picked) for (const n of neighborsOf(net, id, 12)) s.add(n.id)
    return s
  }, [picked, focusTopic, analysis, net])
  const statements = useMemo(() => statementsWith(net, picked), [net, picked])

  const compare = useMemo(() => {
    if (!compareId || scope !== "page") return null
    const other = docs.find((d) => d.id === compareId)
    if (!other) return null
    const b = analyzeTextNetwork(buildTextNetwork(sourcesOf([other]), { exclude: hidden }))
    return { title: other.title.trim() || "Untitled document", ...compareAnalyses(analysis, b) }
  }, [compareId, scope, docs, hidden, analysis])

  // A word that was hidden away or left the scope drops out of the pick.
  useEffect(() => {
    setPicked((p) => {
      const next = p.filter((id) => analysis.byId.has(id))
      return next.length === p.length ? p : next
    })
  }, [analysis])

  const toggle = (id: string) => {
    setFocusTopic(null)
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-2), id]))
  }
  const label = (id: string) => analysis.byId.get(id)?.label ?? id
  const title = scope === "page" ? scoped[0]?.title || "This page" : scope === "shown" ? "Shown docs" : "All docs"
  const focus = useMemo(() => {
    if (focusTopic?.length === 1) return topicFocus(analysis, focusTopic[0]!)
    if (focusTopic?.length === 2) return gapFocus(analysis, focusTopic[0]!, focusTopic[1]!)
    if (picked.length) return wordsFocus(analysis, picked)
    return analysis.topics.length ? allFocus(analysis, title) : null
  }, [focusTopic, picked, analysis, title])
  const saveAllTopics = () => {
    const topics = analysis.topics.slice(0, 8)
    for (const t of topics) {
      const f = topicFocus(analysis, t.id)
      if (f) saveTopic(topicToSave(net, analysis, f, title))
    }
    setSavedAll(topics.length)
  }

  const scopeKeys: { id: Scope; text: string; disabled?: boolean }[] = [
    { id: "page", text: "Page", disabled: !selectedId },
    { id: "shown", text: "Shown" },
    { id: "all", text: "All" },
  ]

  return (
    <div className="tn" aria-label="Text network">
      <div className="tn-bar">
        <div className="tn-keys" role="radiogroup" aria-label="Which text">
          {scopeKeys.map((k) => (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={scope === k.id}
              className="tn-key"
              data-no95
              disabled={k.disabled}
              onClick={() => {
                setScope(k.id)
                setPicked([])
                setFocusTopic(null)
              }}
            >
              {k.text}
            </button>
          ))}
        </div>
        <div className="tn-keys" aria-label="Hide the main concepts">
          <span className="tn-legend">Hide top</span>
          <button type="button" className="tn-key" data-no95 aria-label="Show more main concepts" disabled={hideTop === 0} onClick={() => setHideTop((n) => Math.max(0, n - 1))}>
            −
          </button>
          <span className="tn-count" aria-live="polite">{hideTop}</span>
          <button type="button" className="tn-key" data-no95 aria-label="Hide one more main concept" disabled={hideTop >= 10} onClick={() => setHideTop((n) => Math.min(10, n + 1))}>
            +
          </button>
        </div>
        <div className="tn-keys">
          <button
            type="button"
            className="tn-key"
            data-no95
            disabled={net.nodes.length === 0}
            onClick={() => downloadTextFile(`${title.slice(0, 60)} network.gexf`, networkToGexf(net, analysis, title), "application/gexf+xml")}
          >
            GEXF
          </button>
          <button
            type="button"
            className="tn-key"
            data-no95
            disabled={net.edges.length === 0}
            onClick={() => downloadTextFile(`${title.slice(0, 60)} network.csv`, networkToCsv(net), "text/csv;charset=utf-8")}
          >
            CSV
          </button>
        </div>
        <form
          className="tn-keys"
          onSubmit={(e) => {
            e.preventDefault()
            const word = hideDraft.trim().toLowerCase()
            if (word) setHidden((h) => [...new Set([...h, word])])
            setHideDraft("")
          }}
        >
          <input
            className="tn-input"
            value={hideDraft}
            onChange={(e) => setHideDraft(e.target.value)}
            placeholder="hide a word, or -word to keep one"
            aria-label="Hide a word. Start with a minus to keep a common word."
          />
        </form>
        {hidden.length ? (
          <div className="tn-hidden" aria-label="Hidden and kept words">
            {hidden.map((id) => (
              <button
                key={id}
                type="button"
                className={id.startsWith("-") ? "tn-chip" : "tn-chip is-off"}
                data-no95
                title={id.startsWith("-") ? "Kept although common. Click to drop the rule." : "Show again"}
                onClick={() => setHidden((h) => h.filter((x) => x !== id))}
              >
                {id.startsWith("-") ? `+${id.slice(1)}` : id} ✕
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="tn-body">
        <div className="tn-graph">
          {drawIds.length === 0 ? (
            <p className="tn-empty">{scoped.length === 0 ? "No documents here." : "Not enough words to draw a network yet."}</p>
          ) : (
            <svg viewBox="0 0 160 100" className="tn-svg" role="img" aria-label={`Text network of ${title}`}>
              {shownEdges.map((e) => {
                const a = pos.get(e.a)
                const b = pos.get(e.b)
                if (!a || !b) return null
                const on = !lit || (lit.has(e.a) && lit.has(e.b))
                return (
                  <line
                    key={`${e.a}|${e.b}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    className={on ? "tn-edge" : "tn-edge is-dim"}
                    strokeWidth={0.12 + Math.min(e.weight, 12) * 0.05}
                  />
                )
              })}
              {drawIds.map((id) => {
                const c = analysis.byId.get(id)!
                const p = pos.get(id)!
                const r = 0.9 + 3.4 * Math.sqrt(c.bc / maxBc)
                const on = !lit || lit.has(id)
                const isPicked = pickedSet.has(id)
                return (
                  <g
                    key={id}
                    className={`tn-node${on ? "" : " is-dim"}${isPicked ? " is-picked" : ""}`}
                    transform={`translate(${p.x} ${p.y})`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isPicked}
                    aria-label={`${c.label}, used ${c.count} times`}
                    onClick={() => toggle(id)}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter" || ev.key === " ") {
                        ev.preventDefault()
                        toggle(id)
                      }
                    }}
                  >
                    <circle r={r} fill={inkOf(c.community)} />
                    {labelIds.has(id) || isPicked || (lit && on) ? (
                      <text y={-r - 0.6} fontSize={1.9 + 2.2 * Math.sqrt(c.bc / maxBc)} textAnchor="middle">
                        {c.label}
                      </text>
                    ) : null}
                  </g>
                )
              })}
            </svg>
          )}
          <p className="tn-caption">
            {hideTop > 0 ? `Latent layer: top ${hideTop} hidden. ` : ""}
            {analysis.concepts.length} words · {analysis.edgeCount} links · size is influence, color is topic
          </p>
        </div>

        <aside className="tn-side" aria-label="Insights">
          <section className="tn-sec">
            <h3 className="tn-h">State</h3>
            <p className={`tn-state is-${analysis.diversity.state}`}>
              {analysis.diversity.state}
              <span className="tn-state-cap">{analysis.diversity.caption}</span>
            </p>
            <p className="tn-p">{analysis.diversity.sentence}</p>
            <p className="tn-p tn-quiet">{analysis.diversity.advice}</p>
          </section>

          {focus ? <TopicAsk net={net} analysis={analysis} focus={focus} scope={title} secretIds={secretIds} onOpen={onOpen} /> : null}

          {picked.length ? (
            <section className="tn-sec">
              <h3 className="tn-h">Picked</h3>
              <div className="tn-chips">
                {picked.map((id) => (
                  <button key={id} type="button" className="tn-chip is-on" data-no95 onClick={() => toggle(id)}>
                    {label(id)}
                  </button>
                ))}
                {onMakePage && picked.length === 1 && !/^(\[\[|#|@)/.test(picked[0]!) ? (
                  <button
                    type="button"
                    className="tn-chip"
                    data-no95
                    title="Open or make a page with this name. Its Mentions row can then link every plain use."
                    onClick={() => onMakePage(label(picked[0]!))}
                  >
                    Page
                  </button>
                ) : null}
                <button
                  type="button"
                  className="tn-chip is-off"
                  data-no95
                  title="Leave these words out of the network"
                  onClick={() => {
                    setHidden((h) => [...new Set([...h, ...picked])])
                    setPicked([])
                  }}
                >
                  Hide
                </button>
              </div>
              <p className="tn-p tn-quiet">
                {statements.length === 0 ? "No paragraph holds all of these." : `${statements.length} paragraph${statements.length === 1 ? "" : "s"} hold${statements.length === 1 ? "s" : ""} ${picked.length > 1 ? "all of them" : "it"}.`}
              </p>
              <ul className="tn-statements">
                {statements.slice(0, STATEMENT_CAP).map((s, i) => (
                  <li key={`${s.sourceId}-${s.index}-${i}`}>
                    <button type="button" className="tn-statement" data-no95 onClick={() => onOpen(s.sourceId)}>
                      {scope !== "page" ? <span className="tn-src">{s.sourceTitle}</span> : null}
                      <Marked text={s.text} picked={pickedSet} conceptOf={net.conceptOf} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="tn-sec">
            <h3 className="tn-h">Main concepts</h3>
            <div className="tn-chips">
              {analysis.main.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={pickedSet.has(c.id) ? "tn-chip is-on" : "tn-chip"}
                  data-no95
                  onClick={() => toggle(c.id)}
                  style={{ borderColor: inkOf(c.community) }}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </section>

          <section className="tn-sec">
            <div className="tn-ask-head">
              <h3 className="tn-h">Topics</h3>
              <button
                type="button"
                className="tn-mini"
                data-no95
                disabled={analysis.topics.length === 0}
                title="Save every topic below as a Topic item, linked to its pages. Saving again updates them."
                onClick={saveAllTopics}
              >
                {savedAll ? `Saved ${savedAll}` : "Save all"}
              </button>
            </div>
            <p className="tn-p tn-quiet">Click a topic to light it and ask about it.</p>
            <ul className="tn-list">
              {analysis.topics.slice(0, 8).map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    className="tn-row"
                    data-no95
                    aria-pressed={focusTopic?.length === 1 && focusTopic[0] === t.id}
                    onClick={() => {
                      setPicked([])
                      setFocusTopic((f) => (f?.length === 1 && f[0] === t.id ? null : [t.id]))
                    }}
                  >
                    <span className="tn-dot" style={{ background: inkOf(t.id) }} />
                    <span className="tn-row-text">{t.top.join(" · ")}</span>
                    <span className="tn-num">{Math.round(t.influence * 100)} %</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {analysis.gaps.length ? (
            <section className="tn-sec">
              <h3 className="tn-h">Gaps</h3>
              <ul className="tn-list">
                {analysis.gaps.map((g) => {
                  const on = focusTopic?.length === 2 && focusTopic.includes(g.a) && focusTopic.includes(g.b)
                  return (
                    <li key={`${g.a}-${g.b}`} className="tn-gap">
                      <button
                        type="button"
                        className="tn-row"
                        data-no95
                        aria-pressed={on}
                        onClick={() => {
                          setPicked([])
                          setFocusTopic(on ? null : [g.a, g.b])
                        }}
                      >
                        <span className="tn-dot" style={{ background: inkOf(g.a) }} />
                        <span className="tn-row-text">{g.aTop.slice(0, 2).join(" · ")}</span>
                        <span className="tn-gap-mid">↔</span>
                        <span className="tn-dot" style={{ background: inkOf(g.b) }} />
                        <span className="tn-row-text">{g.bTop.slice(0, 2).join(" · ")}</span>
                      </button>
                      {on ? (
                        <div className="tn-gap-body">
                          {g.questions.map((q) => (
                            <p key={q} className="tn-q">
                              {q}
                              <button type="button" className="tn-mini" data-no95 title="Put this question in Quick Add" onClick={() => openQuickAddWith(q)}>
                                Add
                              </button>
                            </p>
                          ))}
                          <button type="button" className="tn-key" data-no95 title="Put a bridging prompt in BIM chat. You send it." onClick={() => addToBimChat(gapPrompt(g))}>
                            Ask BIM
                          </button>
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}

          {analysis.gateways.length ? (
            <section className="tn-sec">
              <h3 className="tn-h">Gateways</h3>
              <p className="tn-p tn-quiet">Rare words that join topics. A way in.</p>
              <div className="tn-chips">
                {analysis.gateways.map((c) => (
                  <button key={c.id} type="button" className={pickedSet.has(c.id) ? "tn-chip is-on" : "tn-chip"} data-no95 onClick={() => toggle(c.id)} style={{ borderColor: inkOf(c.community) }}>
                    {c.label}
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {scope === "page" && selectedId ? (
            <section className="tn-sec">
              <h3 className="tn-h">Compare</h3>
              <select className="tn-select" value={compareId} onChange={(e) => setCompareId(e.target.value)} aria-label="Compare with">
                <option value="">With another page…</option>
                {docs
                  .filter((d) => d.id !== selectedId)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title.trim() || "Untitled document"}
                    </option>
                  ))}
              </select>
              {compare ? (
                <dl className="tn-compare">
                  <dt>Both</dt>
                  <dd>{compare.shared.join(", ") || "—"}</dd>
                  <dt>Only here</dt>
                  <dd>{compare.onlyA.join(", ") || "—"}</dd>
                  <dt>Only in {compare.title}</dt>
                  <dd>{compare.onlyB.join(", ") || "—"}</dd>
                </dl>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
