/**
 * components/Lab/SelfImage/BlindMapSheet.tsx — The blind map: what the Self-image covers, as one board
 *
 * Slice S11 (`docs/BRAIN_MODEL_PLAN.md` §19). Each Me by each face: a lamp (dark = blind, blue = thin, sea =
 * known), then claims, faded strength, and independent sources. Below: gaps in days per Stream source from the
 * heartbeat, and the blind areas as question and source candidates. Pure view: the caller passes the items and the
 * Stream range it already read, so this sheet adds no store read. See `lib/blind-map/README.md`.
 */
"use client"

import { useMemo } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
import { blindCandidates, blindMap, type CoverageCell } from "@/lib/blind-map/map"
import { meCircle, meRoot, type ClaimItemLike } from "@/lib/self-image/claim"
import { FACES, type Face } from "@/lib/self-image/claim-type"
import { useClaimMathSettings } from "@/lib/self-image/math-settings"
import { heartbeat, type StreamRow } from "@/lib/stream/stream"
import "./blind-map.css"

const FACE_LABEL: Record<Face, string> = { told: "Told", shown: "Shown", lived: "Lived", unsaid: "Unsaid", charged: "Charged", whole: "Whole" }

const SOURCE_LABEL: Record<string, string> = { chat: "said", ingest: "texted", text: "texts", block: "blocks", spend: "spend", activity: "edits", item: "items" }

function meLabel(me: string): string {
  const root = meRoot(me)
  if (root === "social") return `Social · ${meCircle(me) ?? "everyone"}`
  return root === "material" ? "Material" : "Spiritual"
}

const pct = (n: number) => `.${String(Math.round(n * 100)).padStart(2, "0")}`

function Cell({ cell }: { cell: CoverageCell }) {
  const title =
    cell.level === "blind"
      ? "No live claims"
      : `${cell.claims} claims (${cell.held} held) · strength ${cell.strength.toFixed(2)} · fresh ${cell.freshness.toFixed(2)} · ${cell.evidence} rows from ${cell.sources} sources${cell.lastSeen ? ` · last ${cell.lastSeen}` : ""}`
  return (
    <span className={`bm-cell is-${cell.level}`} title={title}>
      <span className="bm-lamp" aria-hidden />
      {cell.level === "blind" ? (
        <span className="bm-meta">blind</span>
      ) : (
        <span className="bm-meta">{`${cell.claims} · ${pct(cell.strength)} · ${cell.sources} src`}</span>
      )}
    </span>
  )
}

export function BlindMapSheet({ items, byDay, now }: { items: readonly ClaimItemLike[]; byDay: ReadonlyMap<string, readonly StreamRow[]>; now?: Date }) {
  const math = useClaimMathSettings()
  const map = useMemo(() => blindMap(items, now ?? new Date(), { sources: items as { id: string }[], beats: heartbeat(byDay), math }), [items, byDay, now, math])
  const candidates = useMemo(() => blindCandidates(map).slice(0, 8), [map])
  const cells = map.rows.flatMap((r) => FACES.map((f) => r.faces[f]))
  const known = cells.filter((c) => c.level === "known").length

  return (
    <Sheet k="Blind map" aside={`${known} of ${cells.length} known · ${map.gaps[0]?.days ?? 0} days of sources`}>
      <div className="si-scroll">
        <table className="lf-table bm-board">
          <thead>
            <tr>
              <th>Me</th>
              {FACES.map((f) => (
                <th key={f}>{FACE_LABEL[f]}</th>
              ))}
              <th>All</th>
            </tr>
          </thead>
          <tbody>
            {map.rows.map((row) => (
              <tr key={row.me}>
                <th scope="row">{meLabel(row.me)}</th>
                {FACES.map((f) => (
                  <td key={f}>
                    <Cell cell={row.faces[f]} />
                  </td>
                ))}
                <td>
                  <Cell cell={row.all} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bm-split">
        <div>
          <h4 className="bm-k">Gaps in days</h4>
          {map.gaps.length ? (
            <table className="lf-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>On</th>
                  <th>Quiet</th>
                  <th>Off</th>
                  <th>Longest off</th>
                  <th>Last on</th>
                </tr>
              </thead>
              <tbody>
                {map.gaps.map((g) => (
                  <tr key={g.source} className={g.off >= g.days / 2 ? "is-gap" : undefined}>
                    <td>{SOURCE_LABEL[g.source] ?? g.source}</td>
                    <td className="si-num">{g.on}</td>
                    <td className="si-num">{g.quiet}</td>
                    <td className="si-num">{g.off}</td>
                    <td className="si-num">{g.longestOff}</td>
                    <td className="si-num">{g.lastOn ?? "never"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="lf-empty">No Stream read for this window.</div>
          )}
        </div>
        <div>
          <h4 className="bm-k">Ask or feed next</h4>
          {candidates.length ? (
            <ul className="bm-cands">
              {candidates.map((c) => (
                <li key={`${c.kind}|${c.me ?? c.source}|${c.face ?? ""}`} className={`is-${c.kind}`}>
                  <span className="bm-tag">{c.kind === "question" ? "ask" : "feed"}</span>
                  <span className="si-text">{c.text}</span>
                  <span className="si-meta">{c.why}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="lf-empty">Every area has claims from two or more sources.</div>
          )}
        </div>
      </div>
    </Sheet>
  )
}
