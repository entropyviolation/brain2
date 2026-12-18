/**
 * components/Lab/ThoughtSee/ThoughtSeeLab.tsx — Thought map, weather, and the lines under them
 *
 * Reads the night's snapshot from `lib/thought-see/store.ts`. The window (a week to all
 * time) and the cluster count are the person's; either redraws here and the night keeps them. The map is `ThoughtMap.tsx`.
 * A cluster, a point, a day, or a tag opens `ThoughtLines.tsx`: the text, the words that
 * set those lines apart, the night's tag proposals, and labels the person sets. A rename
 * is stored over the proposed name. The night keeps the labels and does not use them as features.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { formatLocalDateKey } from "@/lib/date-utils"
import { hubChatLines } from "@/lib/bim-chat-sync/sync"
import { ollamaEmbedder } from "@/lib/idea-swarm/embed"
import { allBimLines, useBimChatStore } from "@/lib/ingest/bim-chat"
import { clusterTitle, withRename } from "@/lib/thought-see/names"
import { bimThoughtLines, bucketDays, dayBuckets, LOOKBACK_CHOICES, saneLookback, type Lookback } from "@/lib/thought-see/lines"
import { heldText, holdLines } from "@/lib/thought-see/line-text"
import { keepNames, regroup, seeThoughts } from "@/lib/thought-see/run"
import { browserVecCache, loadThoughtMeta, loadThoughtVecs, saveThoughtMeta } from "@/lib/thought-see/store"
import { countTags, toggleLabel } from "@/lib/thought-see/tags"
import { topicWords, type TopicWord } from "@/lib/thought-see/topics"
import { THOUGHT_TAGS, type ThoughtMeta, type ThoughtSnapshot, type ThoughtTag } from "@/lib/thought-see/types"
import { LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"
import { ThoughtLines, type SeenLine } from "./ThoughtLines"
import { CLUSTER_INK, ThoughtMap, type MapPick } from "./ThoughtMap"
import "./thought-see.css"

type Lens =
  | { kind: "cluster"; index: number }
  | { kind: "point"; id: string }
  | { kind: "day"; from: string; to: string }
  | { kind: "tag"; tag: ThoughtTag }
  | { kind: "loose" }

const EMPTY_BOOK = holdLines([])

function sameLens(a: Lens | null, b: Lens): boolean {
  if (!a || a.kind !== b.kind) return false
  if (a.kind === "cluster" && b.kind === "cluster") return a.index === b.index
  if (a.kind === "point" && b.kind === "point") return a.id === b.id
  if (a.kind === "day" && b.kind === "day") return a.from === b.from && a.to === b.to
  if (a.kind === "tag" && b.kind === "tag") return a.tag === b.tag
  return a.kind === "loose"
}

function carries(tags: Record<string, ThoughtTag[]>, labels: Record<string, ThoughtTag[]>, id: string, tag: ThoughtTag): boolean {
  return (tags[id] ?? []).includes(tag) || (labels[id] ?? []).includes(tag)
}

function spanName(from: string, to: string): string {
  return from === to ? from : `${from} – ${to}`
}

/** How the weather columns read: "by day", "by week", or "by month". */
function weatherAside(snap: ThoughtSnapshot): string {
  const size = bucketDays(snap.from, snap.to)
  return `${dayBuckets(snap.from, snap.to).length} ${size === 1 ? "days" : size === 7 ? "weeks" : "months"}`
}

function WeatherFig({ snap, hot, onDay }: { snap: ThoughtSnapshot; hot: string | null; onDay: (from: string, to: string) => void }) {
  const cols = dayBuckets(snap.from, snap.to).map((span) => {
    const counts = snap.clusters.map((c) => snap.points.filter((p) => p.day >= span.from && p.day <= span.to && p.cluster === c.index).length)
    return { ...span, day: spanName(span.from, span.to), counts, total: counts.reduce((s, n) => s + n, 0) }
  })
  const every = Math.max(1, Math.ceil(cols.length / 8))
  const peak = Math.max(1, ...cols.map((c) => c.total))
  const w = 640
  const h = 160
  const gap = 2
  const colW = (w - 16) / cols.length
  return (
    <svg className="ts-river" viewBox={`0 0 ${w} ${h}`} role="group" aria-label="Thought weather">
      <line x1="8" y1={h - 18} x2={w - 8} y2={h - 18} stroke="#8b9096" />
      {cols.map((col, i) => {
        let y = h - 18
        const x = 8 + i * colW
        const barW = Math.max(1, colW - gap)
        const on = hot === col.day
        return (
          <g
            key={col.day}
            className={`ts-day${on ? " is-on" : ""}`}
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={col.day}
            onClick={() => onDay(col.from, col.to)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onDay(col.from, col.to)
              }
            }}
          >
            <rect x={x} y={8} width={barW} height={h - 26} fill="transparent" />
            {col.counts.map((n, c) => {
              const bh = (n / peak) * (h - 36)
              y -= bh
              return n ? <rect key={c} x={x} y={y} width={barW} height={bh} fill={CLUSTER_INK[snap.clusters[c]!.index % CLUSTER_INK.length]} /> : null
            })}
            {on ? <rect x={x} y={h - 20} width={barW} height={3} fill="#1f2226" /> : null}
            {i % every === 0 ? (
              <text x={x} y={h - 6} fill="#6b7177" fontSize="10" fontFamily="Karla, sans-serif">
                {col.from.slice(5)}
              </text>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}

export function ThoughtSeeLab() {
  const [meta, setMeta] = useState<ThoughtMeta | null>(null)
  const [lens, setLens] = useState<Lens | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const today = formatLocalDateKey(new Date())
  const chatLines = useBimChatStore((s) => s.lines)
  const chatPast = useBimChatStore((s) => s.past)
  const [hubBook, setHubBook] = useState(EMPTY_BOOK)
  const [hubState, setHubState] = useState<"idle" | "reading" | "ready" | "off">("idle")
  const [kDraft, setKDraft] = useState<string | null>(null)
  const [kBusy, setKBusy] = useState(false)
  const [kNote, setKNote] = useState<string | null>(null)
  const [spanBusy, setSpanBusy] = useState<Lookback | null>(null)
  const askedHub = useRef(false)

  useEffect(() => {
    let live = true
    loadThoughtMeta().then((m) => {
      if (live) setMeta(m)
    })
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (!lens) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      setLens(null)
      setOpenId(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [lens])

  const localBook = useMemo(() => holdLines([...chatPast.flatMap((c) => c.lines), ...chatLines]), [chatLines, chatPast])
  const books = useMemo(() => [localBook, hubBook], [localBook, hubBook])

  const snap = meta?.snapshot ?? null
  const tags = meta?.tags ?? {}
  const labels = meta?.labels ?? {}
  const counts = countTags((snap?.lineIds ?? []).map((id) => ({ tags: tags[id] ?? [] })))
  const labelCounts = countTags((snap?.lineIds ?? []).map((id) => ({ tags: labels[id] ?? [] })))

  const pointById = useMemo(() => new Map((snap?.points ?? []).map((p) => [p.id, p])), [snap])

  function wordsOf(id: string, at = ""): string {
    const point = pointById.get(id)
    const own = point?.text?.replace(/\s+/g, " ").trim()
    if (own) return own
    return heldText(books, id, at || point?.at || "")
  }

  const clusterTopic = useMemo(() => {
    const out = new Map<number, TopicWord[]>()
    if (!snap) return out
    for (const c of snap.clusters) {
      const focus = snap.points.filter((p) => p.cluster === c.index).map((p) => wordsOf(p.id, p.at))
      const rest = snap.points.filter((p) => p.cluster !== c.index).map((p) => wordsOf(p.id, p.at))
      out.set(c.index, topicWords(focus, rest, 4))
    }
    return out
    // wordsOf reads the books and the points already listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, books])

  function titleOf(index: number): string {
    const c = snap?.clusters.find((row) => row.index === index)
    if (!c) return `cluster ${index + 1}`
    return clusterTitle(c.proposed, meta?.renames[c.key], c.index)
  }

  function seen(id: string): SeenLine {
    const point = pointById.get(id)
    const at = point?.at || ""
    const text = wordsOf(id, at)
    const cluster = point?.cluster ?? null
    const centre = cluster != null && snap?.clusters.some((c) => c.index === cluster && c.key === id)
    return {
      id,
      at,
      day: point?.day || "",
      cluster,
      text,
      pending: !text && hubState === "reading",
      proposed: tags[id] ?? [],
      labels: labels[id] ?? [],
      centre: !!centre,
    }
  }

  function idsFor(next: Lens): string[] {
    if (!snap) return []
    if (next.kind === "cluster") return snap.points.filter((p) => p.cluster === next.index).map((p) => p.id)
    if (next.kind === "point") {
      const cluster = pointById.get(next.id)?.cluster
      return cluster == null ? [next.id] : snap.points.filter((p) => p.cluster === cluster).map((p) => p.id)
    }
    if (next.kind === "day")
      return snap.lineIds.filter((id) => {
        const day = pointById.get(id)?.day || ""
        return day >= next.from && day <= next.to
      })
    if (next.kind === "tag") return snap.lineIds.filter((id) => carries(tags, labels, id, next.tag))
    const onMap = new Set(snap.points.map((p) => p.id))
    return snap.lineIds.filter((id) => !onMap.has(id))
  }

  const openLines = useMemo(() => {
    if (!lens || !snap) return []
    return idsFor(lens)
      .map(seen)
      .sort((a, b) => (b.at || "").localeCompare(a.at || "") || a.id.localeCompare(b.id))
    // idsFor and seen close over the latest snapshot, texts, and labels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lens, snap, books, tags, labels, hubState])

  const sheetTopics = useMemo(() => {
    if (!lens || !snap) return []
    const focusIds = new Set(openLines.map((l) => l.id))
    const focus = openLines.map((l) => l.text)
    const rest = snap.points.filter((p) => !focusIds.has(p.id)).map((p) => wordsOf(p.id, p.at))
    return topicWords(focus, rest, 8)
    // wordsOf reads the same books the lines were built from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lens, snap, openLines, books])

  useEffect(() => {
    if (!lens || !snap || askedHub.current) return
    const missing = idsFor(lens).some((id) => {
      const point = pointById.get(id)
      if (point?.text?.trim()) return false
      return !heldText([localBook], id, point?.at || "")
    })
    if (!missing) return
    // Mark the read before setState. "reading" re-renders this component, and that
    // must not drop the answer — the sheet would stay on "Reading the chats."
    askedHub.current = true
    setHubState("reading")
    hubChatLines()
      .then((lines) => {
        setHubBook(holdLines(lines))
        setHubState("ready")
      })
      .catch(() => setHubState("off"))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lens, snap, localBook])

  function pick(next: Lens) {
    if (sameLens(lens, next)) {
      setLens(null)
      setOpenId(null)
      return
    }
    setLens(next)
    setOpenId(next.kind === "point" ? next.id : null)
  }

  async function applyCount(k: number | null) {
    if (!meta?.snapshot || kBusy) return
    setKBusy(true)
    setKNote(null)
    try {
      const vecs = await loadThoughtVecs(meta.snapshot.points.map((p) => p.id))
      const snapshot = regroup(meta.snapshot, vecs, k ?? undefined)
      if (!snapshot) {
        setKNote("No vectors on this device.")
        setKDraft(null)
        return
      }
      const { chosenK: _drop, ...rest } = meta
      const next = k != null ? { ...rest, snapshot, chosenK: k } : { ...rest, snapshot }
      setMeta(next)
      setKDraft(null)
      setLens(null)
      setOpenId(null)
      await saveThoughtMeta(next)
    } finally {
      setKBusy(false)
    }
  }

  function commitCount(raw: string) {
    const n = Number(raw)
    if (!Number.isInteger(n) || n < 1) {
      setKDraft(null)
      return
    }
    if (n === (meta?.chosenK ?? snap?.k)) {
      setKDraft(null)
      return
    }
    void applyCount(n)
  }

  /**
   * Cluster a new window now, on this device. Vectors already stored are reused; a line
   * without one is sent to the local embedder, and when that is absent it stays loose.
   * No name or tag model is called here; the night does that.
   */
  async function applyWindow(next: Lookback) {
    if (!meta || kBusy || spanBusy != null) return
    setSpanBusy(next)
    setKNote(null)
    try {
      const held = (meta.snapshot?.points ?? []).flatMap((p) => (p.text ? [{ id: p.id, at: p.at, day: p.day, text: p.text }] : []))
      const seen = await seeThoughts({
        night: today,
        lines: [...held, ...bimThoughtLines(allBimLines(), today, "all")],
        embedder: ollamaEmbedder(),
        cache: browserVecCache(),
        priorTags: meta.tags,
        lookback: next,
        ...(meta.chosenK ? { k: meta.chosenK } : {}),
      })
      const snapshot = { ...seen.snapshot, clusters: keepNames(seen.snapshot.clusters, meta.snapshot?.clusters ?? []) }
      const nextMeta: ThoughtMeta = { ...meta, snapshot, tags: seen.tags, lookback: next }
      setMeta(nextMeta)
      setLens(null)
      setOpenId(null)
      if (seen.snapshot.skipped) setKNote(`Lines without a stored vector stay loose: ${seen.snapshot.skipped}`)
      await saveThoughtMeta(nextMeta)
    } catch (e) {
      setKNote(e instanceof Error ? e.message : "That window did not load.")
    } finally {
      setSpanBusy(null)
    }
  }

  async function rename(key: string, name: string) {
    if (!meta) return
    const next = { ...meta, renames: withRename(meta.renames, key, name) }
    setMeta(next)
    await saveThoughtMeta(next)
  }

  async function label(id: string, tag: ThoughtTag) {
    if (!meta) return
    const next = { ...meta, labels: toggleLabel(meta.labels ?? {}, id, tag) }
    setMeta(next)
    await saveThoughtMeta(next)
  }

  const loose = snap ? snap.lineIds.filter((id) => !pointById.has(id)).length : 0

  const mapPick: MapPick | undefined = (() => {
    if (!lens || !snap) return undefined
    const ids = new Set(lens.kind === "point" ? [lens.id] : openLines.filter((l) => pointById.has(l.id)).map((l) => l.id))
    const cluster = lens.kind === "cluster" ? lens.index : lens.kind === "point" ? pointById.get(lens.id)?.cluster : openId ? pointById.get(openId)?.cluster : undefined
    return { ids, ring: openId ?? undefined, ...(cluster != null ? { cluster } : {}) }
  })()

  const names = useMemo(() => {
    const out: Record<number, string> = {}
    for (const c of snap?.clusters ?? []) out[c.index] = titleOf(c.index)
    return out
    // titleOf reads the snapshot and renames already in this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, meta?.renames])

  const sheetTitle = (() => {
    if (!lens) return ""
    if (lens.kind === "cluster" || lens.kind === "point") {
      const index = lens.kind === "cluster" ? lens.index : pointById.get(lens.id)?.cluster
      return index == null ? "Line" : titleOf(index)
    }
    if (lens.kind === "day") return spanName(lens.from, lens.to)
    if (lens.kind === "tag") return lens.tag
    return "No vector"
  })()

  return (
    <LabFrame title="Thought see" note="Lines you already wrote, laid out by a local vector. Names and pattern tags are proposals. A label you set is kept beside them." data-ui-name="Thought see" data-ui-docs="lib/thought-see/README.md">
      <LabCols
        rail={
          <>
            <RailStep n={1} title="Window" em={spanBusy != null ? "…" : undefined}>
              <div className="ts-span" role="group" aria-label="Window">
                {LOOKBACK_CHOICES.map((c) => {
                  const on = (spanBusy ?? saneLookback(snap?.lookback ?? meta?.lookback)) === c.value
                  return (
                    <button
                      key={String(c.value)}
                      type="button"
                      className={`ts-mode${on ? " is-on" : ""}`}
                      data-no95
                      aria-pressed={on}
                      disabled={!meta || kBusy || spanBusy != null}
                      onClick={() => void applyWindow(c.value)}
                    >
                      {c.label}
                    </button>
                  )
                })}
              </div>
              {spanBusy != null ? <p className="lf-dim lf-small">Clustering on this device. New lines go to the local embedder.</p> : null}
            </RailStep>
            <RailStep n={2} title="Clusters" em={snap ? String(snap.k) : "0"}>
              <div className="ts-k">
                <input
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  aria-label="Clusters"
                  data-no95
                  disabled={!snap?.points.length || kBusy || spanBusy != null}
                  value={kDraft ?? (snap?.points.length ? String(meta?.chosenK ?? snap.k) : "")}
                  onChange={(e) => setKDraft(e.target.value)}
                  onBlur={() => {
                    if (kDraft != null) commitCount(kDraft)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      commitCount((e.target as HTMLInputElement).value)
                    }
                  }}
                />
                <button
                  type="button"
                  className={`ts-mode${meta?.chosenK == null ? " is-on" : ""}`}
                  data-no95
                  aria-pressed={meta?.chosenK == null}
                  disabled={!snap?.points.length || kBusy || spanBusy != null || meta?.chosenK == null}
                  onClick={() => void applyCount(null)}
                >
                  Silhouette
                </button>
              </div>
              {kNote ? <p className="lf-dim lf-small">{kNote}</p> : null}
              {snap?.clusters.length ? (
                <div className="ts-key">
                  {snap.clusters.map((c) => {
                    const on = (lens?.kind === "cluster" && lens.index === c.index) || (lens?.kind === "point" && pointById.get(lens.id)?.cluster === c.index)
                    const topics = clusterTopic.get(c.index) ?? []
                    const name = titleOf(c.index)
                    return (
                      <div key={c.key} className={`ts-cluster${on ? " is-on" : ""}`}>
                        <button type="button" className="ts-swatch-hit" data-no95 aria-pressed={on} aria-label={`Open ${name}`} onClick={() => pick({ kind: "cluster", index: c.index })}>
                          <span className="ts-swatch" style={{ background: CLUSTER_INK[c.index % CLUSTER_INK.length] }} />
                        </button>
                        <span className="ts-cluster-main">
                          <input
                            className="ts-rename"
                            aria-label={`Name for ${name}`}
                            defaultValue={meta?.renames[c.key] ?? ""}
                            placeholder={c.proposed || `cluster ${c.index + 1}`}
                            data-no95
                            onBlur={(e) => rename(c.key, e.target.value)}
                          />
                          <button type="button" className="ts-count" data-no95 aria-pressed={on} onClick={() => pick({ kind: "cluster", index: c.index })}>
                            <span>
                              {c.count} lines{c.proposed && meta?.renames[c.key] ? ` · proposed ${c.proposed}` : ""}
                            </span>
                            {topics.length ? <span className="ts-topic-line">{topics.map((t) => t.word).join(" · ")}</span> : null}
                          </button>
                        </span>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="lf-dim lf-small">No clusters yet.</p>
              )}
            </RailStep>
            <RailStep n={3} title="Tag counts">
              <div className="ts-counts">
                {THOUGHT_TAGS.map((t) => {
                  const labeled = labelCounts[t]
                  const proposed = counts[t]
                  const on = lens?.kind === "tag" && lens.tag === t
                  const figure = !labeled && !proposed ? "0" : labeled && proposed && labeled !== proposed ? `${labeled} · ${proposed}` : String(labeled || proposed)
                  return (
                    <button
                      key={t}
                      type="button"
                      className={`ts-tag${on ? " is-on" : ""}`}
                      data-no95
                      aria-pressed={on}
                      aria-label={`${t}, ${labeled} labeled, ${proposed} proposed`}
                      title={labeled || proposed ? `${labeled} labeled, ${proposed} proposed` : undefined}
                      onClick={() => pick({ kind: "tag", tag: t })}
                    >
                      <span>{t}</span>
                      <b className={!labeled && proposed ? "is-proposed" : ""}>{figure}</b>
                    </button>
                  )
                })}
              </div>
            </RailStep>
          </>
        }
      >
        <Plate
          lamp={meta === null ? "wait" : snap?.points.length ? "on" : "off"}
          word={meta === null ? "Reading" : snap?.points.length ? `${snap.k} clusters` : "Quiet"}
          sub={meta === null ? "This device." : snap ? `${snap.from} – ${snap.to}${snap.skipped ? ` · ${snap.skipped}` : ""}` : "No night has embedded lines yet."}
        />
        <Sheet k="Thought map" aside={snap ? `silhouette ${snap.silhouette.toFixed(2)}` : undefined}>
          {snap?.points.length ? (
            <ThoughtMap snap={snap} today={today} names={names} pick={mapPick} onPoint={(id) => pick({ kind: "point", id })} onCluster={(index) => pick({ kind: "cluster", index })} />
          ) : (
            <p className="lf-dim">The map waits for two or more vectors.</p>
          )}
          <p className="lf-dim lf-small">Each point is a line. The pale disc is the cluster, sized by how many lines it holds. The trail is today. A point, a disc, a day, or a tag opens those lines.</p>
          {loose ? (
            <button type="button" className="ts-count" data-no95 aria-pressed={lens?.kind === "loose"} onClick={() => pick({ kind: "loose" })}>
              {loose} {loose === 1 ? "line has" : "lines have"} no vector
            </button>
          ) : null}
        </Sheet>
        {lens && snap ? (
          <ThoughtLines
            title={sheetTitle}
            aside={`${openLines.length} ${openLines.length === 1 ? "line" : "lines"}`}
            topics={sheetTopics}
            lines={openLines}
            openId={openId}
            onOpen={(id) => setOpenId((cur) => (cur === id ? null : id))}
            onLabel={(id, tag) => void label(id, tag)}
            onClose={() => {
              setLens(null)
              setOpenId(null)
            }}
            nameOf={titleOf}
          />
        ) : null}
        <Sheet k="Thought weather" aside={snap?.points.length ? weatherAside(snap) : undefined}>
          {snap?.points.length ? (
            <WeatherFig snap={snap} hot={lens?.kind === "day" ? spanName(lens.from, lens.to) : null} onDay={(from, to) => pick({ kind: "day", from, to })} />
          ) : (
            <p className="lf-dim">The river waits for a night with vectors.</p>
          )}
        </Sheet>
      </LabCols>
    </LabFrame>
  )
}
