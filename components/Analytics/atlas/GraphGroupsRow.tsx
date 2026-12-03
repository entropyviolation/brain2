/**
 * components/Analytics/atlas/GraphGroupsRow.tsx — The color group editor on
 * the Atlas (TN-O3). A query and an ink per row; the first group that matches
 * a node rings it in that ink. The list is shared with BIM GRAPH
 * (`lib/graph/graph-groups-store.ts`). Query words: a plain word, `#tag`,
 * `title:word`, `is:person` / `is:item` / `is:list` / `is:day` (the node kind or item type).
 */
"use client"

import { useGraphGroupsStore } from "@/lib/graph/graph-groups-store"
import { ATLAS_GROUP_INKS } from "./GraphAtlas"

export function GraphGroupsRow() {
  const { groups, add, setQuery, nextInk, remove } = useGraphGroupsStore()
  return (
    <div className="atlas-row atlas-groups" role="group" aria-label="Color groups">
      <span className="atlas-key">Groups</span>
      {groups.map((g, i) => (
        <span key={i} className="atlas-group">
          <button
            type="button"
            className="atlas-swatch"
            style={{ background: ATLAS_GROUP_INKS[g.ink % ATLAS_GROUP_INKS.length] }}
            aria-label="Next ink"
            title="Next ink"
            onClick={() => nextInk(i)}
          />
          <input
            type="text"
            value={g.query}
            placeholder="is:item, #tag, a word"
            aria-label={`Group ${i + 1} query`}
            onChange={(e) => setQuery(i, e.target.value)}
          />
          <button type="button" className="an-chip" aria-label="Remove group" title="Remove group" onClick={() => remove(i)}>
            ×
          </button>
        </span>
      ))}
      <button type="button" className="an-chip" onClick={add} disabled={groups.length >= 8} title="Color nodes by a query. The first group that matches wins. Shared with BIM GRAPH.">
        New group
      </button>
    </div>
  )
}
