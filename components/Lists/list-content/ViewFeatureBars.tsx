"use client"

/**
 * components/Lists/list-content/ViewFeatureBars.tsx — Prebuilt features on top of a list's Default display
 *
 * Reads `List.defaultView.features` (`lib/list-view-features/`). A `semantic-search` feature is a labelled CRT bar.
 * Typing ranks the rows by how closely the feature's attribute means the words (`rankRows`); the rows come back in
 * that order with a `lead` the Default rows draw: that attribute right after the name, each term lit by its hit.
 * Empty bar: the rows are as they were (stored order or the list's Sort). The query is kept for this list only while
 * it is open.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { viewFeaturesOf } from "@/lib/list-view-features/catalog"
import {
  distinctTerms,
  rankRows,
  scoreTermsByMeaning,
  strengthsByWords,
  type RankedRow,
  type ScoreMode,
} from "@/lib/list-view-features/semantic-search"
import { sanitizeListDefaultView } from "@/lib/default-view-prefs"
import { useItemTypeStore } from "@/lib/item-type-store"
import { listAttributeSchema } from "@/components/Lists/attribute-editor"
import type { AttributeDefinition, List, ListViewFeature, Task } from "@/lib/types"

/** What the Default rows draw while a semantic search is on. */
export interface ViewFeatureLead {
  featureId: string
  attributeId: string
  attributeName: string
  byTask: Map<string, RankedRow>
}

const TYPE_PAUSE_MS = 260

/**
 * The search state for one list: which feature has words in it, the ranking, and how it was scored. The ranking
 * shows by words at once and by meaning as soon as the model answers.
 */
export function useViewFeatureSearch(list: List | null, tasks: Task[], defs: readonly AttributeDefinition[]) {
  const features = useMemo(() => viewFeaturesOf(sanitizeListDefaultView(list?.defaultView)), [list?.defaultView])
  const [queries, setQueries] = useState<Record<string, string>>({})
  const [activeId, setActiveId] = useState<string | null>(null)
  const [scored, setScored] = useState<{ key: string; strengths: Map<string, number>; mode: ScoreMode } | null>(null)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    setQueries({})
    setActiveId(null)
    setScored(null)
  }, [list?.id])

  const active = features.find((f) => f.id === activeId && (queries[f.id] ?? "").trim()) ?? null
  const query = active ? queries[active.id]!.trim() : ""
  const terms = useMemo(() => (active ? distinctTerms(tasks, active.attributeId) : []), [active, tasks])
  const key = active ? `${active.id}\n${active.attributeId}\n${query}\n${terms.length}` : ""

  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => {
    abortRef.current?.abort()
    if (!active || !query) {
      setWorking(false)
      return
    }
    const ctl = new AbortController()
    abortRef.current = ctl
    setWorking(true)
    const timer = setTimeout(() => {
      void scoreTermsByMeaning(query, terms, { signal: ctl.signal }).then((out) => {
        if (ctl.signal.aborted) return
        setScored({ key, ...out })
        setWorking(false)
      })
    }, TYPE_PAUSE_MS)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
    // `key` holds the feature, the query and the term count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const ranking = useMemo(() => {
    if (!active || !query) return null
    // Until the model answers, words rank at once so typing never looks dead.
    const fresh = scored?.key === key ? scored : null
    const strengths = fresh?.strengths ?? strengthsByWords(query, terms)
    const rows = rankRows(tasks, active.attributeId, strengths)
    return { rows, mode: fresh?.mode ?? ("words" as ScoreMode), settled: !!fresh }
  }, [active, query, scored, key, tasks, terms])

  const lead = useMemo<ViewFeatureLead | null>(() => {
    if (!active || !ranking) return null
    const def = defs.find((d) => d.id === active.attributeId)
    return {
      featureId: active.id,
      attributeId: active.attributeId,
      attributeName: def?.name ?? active.attributeId,
      byTask: new Map(ranking.rows.map((r) => [r.task.id, r])),
    }
  }, [active, ranking, defs])

  const setQuery = (id: string, q: string) => {
    setQueries((prev) => ({ ...prev, [id]: q }))
    if (q.trim()) setActiveId(id)
    else if (activeId === id) setActiveId(null)
  }

  return {
    features,
    queries,
    setQuery,
    active,
    lead,
    shown: ranking ? ranking.rows.map((r) => r.task) : tasks,
    hitCount: ranking ? ranking.rows.filter((r) => r.hits > 0).length : null,
    mode: ranking?.mode ?? null,
    working: working && !ranking?.settled,
  }
}

function SemanticBar({
  feature,
  attributeName,
  query,
  onQuery,
  hitCount,
  mode,
  working,
  dim,
}: {
  feature: ListViewFeature
  attributeName: string
  query: string
  onQuery: (q: string) => void
  hitCount: number | null
  mode: ScoreMode | null
  working: boolean
  dim: boolean
}) {
  const status = !query.trim() ? null : working ? "reading" : mode === "meaning" ? "by meaning" : "by words"
  return (
    <div className={`fm-feature-search${dim ? " dim" : ""}`} role="search" data-testid="view-feature-search" data-feature={feature.id}>
      <label className="fm-feature-search-label" htmlFor={`vf-${feature.id}`}>
        {feature.label}
      </label>
      <div className="fm-list-search fm-feature-search-field">
        <input
          id={`vf-${feature.id}`}
          className="fm-list-search-input"
          type="search"
          value={query}
          placeholder={`Rank by ${attributeName}…`}
          aria-label={feature.label}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault()
              onQuery("")
            }
          }}
          spellCheck={false}
          autoComplete="off"
        />
        {status ? (
          <span className="fm-feature-search-mode" title={mode === "words" && !working ? "The embedding model did not answer, so terms are matched by their words." : undefined}>
            {status}
          </span>
        ) : null}
        {hitCount != null ? (
          <span className="fm-list-search-count" aria-live="polite" title="Rows with at least one hit">
            {hitCount}
          </span>
        ) : null}
      </div>
    </div>
  )
}

/** The bars, one per feature. Draws nothing when the list has none. */
export function ViewFeatureBars({
  search,
  defs,
}: {
  search: ReturnType<typeof useViewFeatureSearch>
  defs: readonly AttributeDefinition[]
}) {
  if (!search.features.length) return null
  return (
    <div className="fm-feature-bars">
      {search.features.map((f) => {
        const on = search.active?.id === f.id
        return (
          <SemanticBar
            key={f.id}
            feature={f}
            attributeName={defs.find((d) => d.id === f.attributeId)?.name ?? f.attributeId}
            query={search.queries[f.id] ?? ""}
            onQuery={(q) => search.setQuery(f.id, q)}
            hitCount={on ? search.hitCount : null}
            mode={on ? search.mode : null}
            working={on && search.working}
            dim={!!search.active && !on}
          />
        )
      })}
    </div>
  )
}

/** One row's lead cell: the searched attribute's terms, each lit by its hit, and the row's match meter. */
export function LeadTerms({ row, attributeName }: { row: RankedRow | undefined; attributeName: string }) {
  const terms = row?.terms ?? []
  const score = row?.score ?? 0
  return (
    <span className="fm-read-lead" title={`${attributeName}${row?.hits ? ` · ${row.hits} hit${row.hits === 1 ? "" : "s"} · match ${Math.round(score * 100)}` : ""}`} data-hits={row?.hits ?? 0}>
      <span className="fm-read-lead-meter" aria-label={`Match ${Math.round(score * 100)} of 100`}>
        <span style={{ width: `${Math.round(score * 100)}%` }} />
      </span>
      {terms.length ? (
        terms.map((t) => (
          <span
            key={t.term}
            className={`fm-lead-term${t.strength > 0 ? " hit" : ""}`}
            style={t.strength > 0 ? ({ "--hit": t.strength.toFixed(2) } as CSSProperties) : undefined}
            title={t.strength > 0 ? `${t.term}: hit ${Math.round(t.strength * 100)}` : t.term}
          >
            {t.term}
            {t.strength > 0 ? <b className="fm-lead-term-n">{Math.round(t.strength * 100)}</b> : null}
          </span>
        ))
      ) : (
        <span className="fm-lead-none">no {attributeName}</span>
      )}
    </span>
  )
}

/** Default rows with the list's features on top. The features re-order the rows; nothing else changes. */
export function DefaultWithFeatures({
  openCategory,
  tasks,
  render,
}: {
  openCategory: List | null
  tasks: Task[]
  render: (shown: Task[], lead: ViewFeatureLead | null) => ReactNode
}) {
  const types = useItemTypeStore((s) => s.types)
  const defs = useMemo(() => (openCategory ? listAttributeSchema(openCategory, types) : []), [openCategory, types])
  const search = useViewFeatureSearch(openCategory, tasks, defs)
  return (
    <>
      <ViewFeatureBars search={search} defs={defs} />
      {render(search.shown, search.lead)}
    </>
  )
}
