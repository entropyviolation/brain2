/**
 * components/Lab/BimTests/CoverageBoard.tsx — Lane coverage board: per BIM chat lane, what tests it
 *
 * Reads `/api/bim-lane-coverage` (labelled lines, unit test titles, the newest scorecard) and renders
 * `laneCoverage` (`lib/lane-coverage/coverage.ts`) over `CHAT_LANES` in their order. Red where no real line names
 * the lane. Renders only.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { laneCoverage, unitPaths, type CardIn, type LabelledIn, type LaneCoverage } from "@/lib/lane-coverage/coverage"
import { VOTE_POINTS } from "@/lib/swarm-vote/points"
import type { CoverageMap } from "@/lib/bim-scorecard/coverage"
import { Lamp, Plate, Sheet } from "../LabFrame"

interface CoverageBody {
  labelled: LabelledIn[]
  unitTitles: Record<string, string[]>
  card: (CardIn & { file: string; n?: number }) | null
  /** `data/bim-loop/coverage.json`, written by the nightly loop. */
  areas?: CoverageMap | null
}

const pc = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : "–")
const VOTE_CASES = VOTE_POINTS.find((p) => p.id === "bim-lane")?.cases ?? []

export function CoverageBoard() {
  const [body, setBody] = useState<CoverageBody | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [redOnly, setRedOnly] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/bim-lane-coverage?units=${encodeURIComponent(unitPaths().join(","))}`)
      .then(async (res) => {
        const b = (await res.json()) as CoverageBody & {
          ok?: boolean
          error?: string
        }
        if (!res.ok || b.ok === false) throw new Error(b.error ?? `HTTP ${res.status}`)
        setBody(b)
      })
      .catch((e: Error) => setErr(e.message))
  }, [])

  const board = useMemo(
    () =>
      body
        ? laneCoverage({
            lanes: CHAT_LANES,
            labelled: body.labelled,
            unitTitles: body.unitTitles,
            voteCases: VOTE_CASES,
            card: body.card,
          })
        : null,
    [body],
  )

  if (!board) return <p className="lf-empty">{err ? <span className="lf-error">{err}</span> : "Counting the lanes…"}</p>
  const rows = redOnly ? board.rows.filter((r) => r.red) : board.rows
  const t = board.totals
  return (
    <div className="lf-body">
      <Plate
        lamp={t.red ? "split" : "on"}
        word={`${t.red} of ${t.lanes} lanes with no real line`}
        sub={`${t.redModel} of them ask a model · ${t.realLines} labelled lines · ${t.noUnit} lanes with no unit test of their own · ${t.noVote} with no vote case`}
        right={
          <span>
            pass from <b>{body?.card ? body.card.file : "no scorecard"}</b>
          </span>
        }
      />
      <AreasToLabel map={body?.areas ?? null} />
      <Sheet
        k="Lanes, in the order a line meets them"
        aside={
          <label className="lf-switch">
            <input type="checkbox" checked={redOnly} onChange={(e) => setRedOnly(e.target.checked)} /> red only
          </label>
        }
      >
        <table className="lf-table bt-cover">
          <thead>
            <tr>
              <th />
              <th>Lane</th>
              <th>Cost</th>
              <th>Real</th>
              <th>Via a shared kind</th>
              <th>Unit</th>
              <th>Vote</th>
              <th>Last pass</th>
              <th>Lab</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <CoverRow key={r.id} r={r} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} />
            ))}
          </tbody>
        </table>
        <p className="lf-small lf-dim">
          Real: a labelled line whose kind only this lane takes, or that names the lane. Via: the kind is shared with other lanes, so it shows the shape is
          tested, not this lane. Pass: lane right on the newest scorecard, dim when read through a shared kind.
        </p>
      </Sheet>
    </div>
  )
}

function CoverRow({ r, open, onToggle }: { r: LaneCoverage; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className={`${r.red ? "is-red" : ""}${open ? " is-on" : ""}`} onClick={onToggle}>
        <td>{r.red ? <span className="bt-red-lamp" title="no real line" /> : <Lamp state="on" title="has real lines" />}</td>
        <td>
          <code>{r.id}</code>
        </td>
        <td className="lf-small">{r.cost === "code" ? "code" : "model"}</td>
        <td className="lf-num">{r.real || <span className="bt-red">none</span>}</td>
        <td className="lf-small lf-num">{r.via ? `${r.via} (${r.viaKinds.join(", ")})` : ""}</td>
        <td className="lf-num">{r.unit || <span className="lf-dim">lane table only</span>}</td>
        <td className="lf-num">{r.vote || ""}</td>
        <td className={`lf-num${r.pass?.from === "via" ? " lf-dim" : ""}`}>
          {r.pass ? `${pc(r.pass.right, r.pass.n)} of ${r.pass.n}${r.pass.from === "via" ? " via" : ""}` : ""}
        </td>
        <td className="lf-small">{r.lab ? <a href={r.lab}>{r.lab}</a> : ""}</td>
      </tr>
      {open ? (
        <tr className="bt-cover-more">
          <td />
          <td colSpan={8} className="lf-small">
            {r.unitFiles.length ? (
              <>
                Unit files:{" "}
                {r.unitFiles.map((f) => (
                  <code key={f} className="bt-file">
                    {f}
                  </code>
                ))}
              </>
            ) : (
              "No unit file of its own; bim-lanes.test.ts checks only its place and guards."
            )}
          </td>
        </tr>
      ) : null}
    </>
  )
}

/** The nightly coverage map: areas used a lot and tested little first, and users whose use differs from the tests. */
function AreasToLabel({ map }: { map: CoverageMap | null }) {
  const [all, setAll] = useState(false)
  if (!map) return <p className="lf-small lf-dim">No area map yet. The nightly loop writes it (npm run bim:loop).</p>
  const rows = all ? map.areas : map.areas.filter((a) => a.usage || a.thin).slice(0, 15)
  return (
    <Sheet
      k="Areas to label next"
      aside={
        <>
          {map.totals.tests} lines · {map.totals.convoTurns} conversation turns · {map.totals.usage} recent lines from {map.totals.users} users · {map.totals.thin} thin ·{" "}
          <button type="button" className="bt-link" onClick={() => setAll(!all)}>
            {all ? "fewer" : "all"}
          </button>
        </>
      }
    >
      <table className="lf-table bt-cover">
        <thead>
          <tr>
            <th>Area</th>
            <th>Tests</th>
            <th>Recent use</th>
            <th>By user</th>
            <th>Score</th>
            <th>Need</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.area} className={a.thin && a.usage ? "is-red" : ""}>
              <td>
                <code>{a.area}</code>
              </td>
              <td className="lf-num">{a.thin ? <span className="bt-red">{a.tests}</span> : a.tests}</td>
              <td className="lf-num">
                {a.usage} ({pc(a.usageShare * 1000, 1000)})
              </td>
              <td className="lf-small">
                {Object.entries(a.byUser)
                  .map(([u, n]) => `${u}: ${n}`)
                  .join(" · ")}
              </td>
              <td className="lf-num">{a.score ? `${a.score.right}/${a.score.of}` : ""}</td>
              <td className="lf-num">{a.need}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {map.leans.length ? (
        <ul className="lf-list lf-small">
          {map.leans.map((l) => (
            <li key={l.user}>
              user {l.user} ({l.lines} lines) leans on {l.areas.slice(0, 4).map((a) => `${a.area} (${pc(a.userShare * 1000, 1000)} of their lines, ${pc(a.testShare * 1000, 1000)} of tests)`).join(", ")}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="lf-small lf-dim">Need: recent use times misses, over the square root of the tests. The nightly report numbers the drafts in this order.</p>
    </Sheet>
  )
}
