/**
 * components/Lab/SwarmVote/SwarmVoteParts.tsx — The drawn pieces of the swarm vote lab
 *
 * Pure views over a tally: the verdict plate, two meters with the verdict rule marked on them, standings bars,
 * the ballot grid (one row per voter, its picks in rank order) and the bench sweep. State lives in
 * `SwarmVoteLab.tsx`.
 */
"use client"

import type { RewordKey } from "@/lib/swarm-vote/reword"
import type { SweepRow } from "@/lib/swarm-vote/bench"
import type { Ballot, Tally } from "@/lib/swarm-vote/types"

/** Cool inks only: seafoam, cornflower, slate, lilac. No yellow, no orange. */
const INKS = ["#4f9e96", "#5d83d0", "#7c6fb4", "#3f7a8a", "#9a72b0", "#5a8c69", "#46658c", "#a8738a", "#5fa9c2", "#7d8a99", "#6b7fb8", "#4c8f86"]

export function inkOf(action: string, all: readonly string[]): string {
  const i = all.indexOf(action)
  return INKS[(i < 0 ? hash(action) : i) % INKS.length]!
}

function hash(s: string): number {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0
  return Math.abs(h)
}

export const pct = (x: number) => `${Math.round(x * 100)}%`

export function Chip({ action, all, strong, dim }: { action: string; all: readonly string[]; strong?: boolean; dim?: boolean }) {
  return (
    <span className={`sv-chip${strong ? " is-strong" : ""}${dim ? " is-dim" : ""}`} style={{ "--act": inkOf(action, all) } as React.CSSProperties}>
      {action}
    </span>
  )
}

export function Lamp({ state }: { state: "clear" | "split" | "empty" | "wait" | "in" | "missed" | "off" }) {
  return <i className={`sv-lamp is-${state}`} aria-hidden />
}

/** A meter from 0 to 1 with the rule's line drawn on it; at or past the line lights it. */
export function Meter({ label, value, rule }: { label: string; value: number; rule: number }) {
  const over = value >= rule
  return (
    <div className={`sv-meter${over ? " is-over" : ""}`}>
      <div className="sv-meter-head">
        <span className="sv-k">{label}</span>
        <b>{pct(value)}</b>
        <span className="sv-dim">rule {pct(rule)}</span>
      </div>
      <div className="sv-meter-rail">
        <div className="sv-meter-fill" style={{ width: pct(Math.min(1, value)) }} />
        <div className="sv-meter-rule" style={{ left: pct(rule) }} />
      </div>
    </div>
  )
}

export function VerdictPlate({ t, expected, all, running, out }: { t: Tally; expected: string | null; all: readonly string[]; running: boolean; out: number }) {
  const winner = t.standings[0]?.action ?? null
  const state = running ? "wait" : t.verdict
  return (
    <div className="sv-plate">
      <Lamp state={state} />
      <div className="sv-plate-main">
        <div className="sv-verdict">{running ? "voting" : t.verdict}</div>
        <div className="sv-plate-sub">
          {winner ? <Chip action={winner} all={all} strong /> : <span className="sv-dim">no pick yet</span>}
          {running && <span className="sv-dim">{out} out</span>}
        </div>
      </div>
      {expected && !running && (
        <div className={`sv-match ${winner === expected ? "is-hit" : "is-miss"}`}>
          <span className="sv-k">Expected</span>
          <Chip action={expected} all={all} />
          <b>{winner === expected ? "match" : "miss"}</b>
        </div>
      )}
    </div>
  )
}

export function Standings({ t, all, expected }: { t: Tally; all: readonly string[]; expected: string | null }) {
  const top = t.standings[0]?.score || 1
  if (!t.standings.length) return <p className="sv-dim">No usable ballots.</p>
  return (
    <ol className="sv-standings">
      {t.standings.map((s, i) => (
        <li key={s.action} className={s.action === expected ? "is-expected" : undefined}>
          <span className="sv-rank">{i + 1}</span>
          <Chip action={s.action} all={all} strong={i === 0} />
          <span className="sv-bar">
            <span style={{ width: pct(s.score / top), background: inkOf(s.action, all) }} />
          </span>
          <span className="sv-num" title="Borda points">{s.score}</span>
          <span className="sv-num" title="Voters that listed it">{s.listedBy}/{t.voters}</span>
          <span className="sv-num" title="Voters that put it first">{s.firstBy} first</span>
        </li>
      ))}
    </ol>
  )
}

export function BallotGrid({ voterIds, ballots, missed, running, winner, all }: {
  voterIds: string[]
  ballots: Ballot[]
  missed: string[]
  running: boolean
  winner: string | null
  all: readonly string[]
}) {
  const byId = new Map(ballots.map((b) => [b.voter.id, b]))
  const slowest = Math.max(1, ...ballots.map((b) => b.ms))
  return (
    <ul className="sv-ballots">
      {voterIds.map((id) => {
        const b = byId.get(id)
        const state = b ? "in" : missed.includes(id) ? "missed" : running ? "wait" : "missed"
        return (
          <li key={id} className={`is-${state}`}>
            <Lamp state={state} />
            <code title={id}>{id}</code>
            <span className="sv-ms">
              {b ? (
                <>
                  <span className="sv-ms-bar" style={{ width: pct(b.ms / slowest) }} />
                  {(b.ms / 1000).toFixed(1)}s
                </>
              ) : state === "wait" ? "…" : "no answer"}
            </span>
            <span className="sv-picks">
              {b && (b.ranking.length ? b.ranking.map((a) => <Chip key={a} action={a} all={all} strong={a === winner} dim={a !== winner} />) : <span className="sv-dim">nothing on the list</span>)}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function Keys({ keys, onPick }: { keys: RewordKey[]; onPick: (sentence: string) => void }) {
  if (!keys.length) return null
  return (
    <div className="sv-keys">
      <span className="sv-k">Split. Which was meant?</span>
      <div className="sv-keyrow">
        {keys.map((k) => (
          <button data-no95 type="button" key={k.action} className="sv-key" title={`${k.action}${k.reworded ? "" : " (not reworded)"}`} onClick={() => onPick(k.sentence)}>
            {k.sentence}
          </button>
        ))}
      </div>
    </div>
  )
}

export function MathFold({ t }: { t: Tally }) {
  const [a, b] = t.standings
  return (
    <details className="sv-math">
      <summary>Show the math</summary>
      <p>
        <b>Borda.</b> A ballot of n picks gives its first pick n points, its second n−1, down to 1; unlisted picks get 0. Each
        voter’s points are multiplied by its weight. score(a) = Σ<sub>voters</sub> w · (n − rank(a) + 1).
      </p>
      <p>
        <b>Agreement</b> = voters whose first pick is the winner ÷ voters = {a ? `${a.firstBy} ÷ ${t.voters}` : "0"} = {pct(t.agreement)}.
      </p>
      <p>
        <b>Margin</b> = (winner − runner-up) ÷ winner = {a && b ? `(${a.score} − ${b.score}) ÷ ${a.score}` : a ? "1 (one pick stands alone)" : "0"} = {pct(t.margin)}.
      </p>
      <p>
        <b>Verdict.</b> clear when both meters reach their rule; split otherwise; empty when no ballot listed anything.
      </p>
    </details>
  )
}

export function SweepTable({ rows }: { rows: SweepRow[] }) {
  return (
    <table className="sv-table">
      <thead>
        <tr>
          <th>Voters</th><th>Pick</th><th>Borda right</th><th>Plurality right</th><th>Called clear</th><th>Right when clear</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.pick}-${r.voters}`}>
            <td className="sv-num">{r.voters}</td>
            <td>{r.pick}</td>
            <Cell v={r.borda} />
            <Cell v={r.plurality} />
            <Cell v={r.clearRate} />
            <Cell v={r.rightWhenClear} />
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Cell({ v }: { v: number }) {
  return (
    <td className="sv-cell">
      <span className="sv-cell-bar" style={{ width: pct(v) }} />
      <span className="sv-num">{pct(v)}</span>
    </td>
  )
}
