/**
 * components/Lab/SelfImage/SelvesSheet.tsx — Selves over time and the Mirror (S13)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §16 and §17, logic in `lib/selves/`. Two sheets:
 *
 * - **Selves**: monthly snapshots, kept and backfilled on open. Pick a month to read it, or two to diff them.
 * - **Mirror**: off by default. Off, nothing is read and only the switch shows. On, each line where told and lived
 *   disagree shows its quotes and counts and three keys: Revise the aim, Back the aim, Not now. A weekly option
 *   shows only while the Mirror is on.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
import { dayOf, type ClaimItemLike } from "@/lib/modas/claim"
import type { StreamRow } from "@/lib/stream/stream"
import { diffLines, monthName, selfDiff, snapshotLines, type SelfSnapshot } from "@/lib/selves/snapshot"
import { mirrorDue, mirrorLines, type MirrorLine } from "@/lib/selves/mirror"
import { keepSnapshots, useSelvesStore } from "@/lib/selves/store"
import { backAim, notNow, reviseAim } from "@/lib/selves/act"
import "./selves.css"

const KIND_LABEL: Record<MirrorLine["kind"], string> = { "told-not-lived": "Told, not lived", "lived-not-told": "Lived, not told", lean: "One-sided lean" }

function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="sv-lines">
      {lines.map((l, i) => (
        <li key={i} className={/:$/.test(l) || /\):$/.test(l) ? "is-head" : undefined}>
          {l}
        </li>
      ))}
    </ul>
  )
}

function Selves({ items, now }: { items: readonly ClaimItemLike[]; now: Date }) {
  const [snaps, setSnaps] = useState<Record<string, SelfSnapshot>>({})
  useEffect(() => setSnaps(keepSnapshots(items, now)), [items, now])
  const months = useMemo(() => Object.keys(snaps).sort().reverse(), [snaps])
  const current = dayOf(now).slice(0, 7)
  const [from, setFrom] = useState<string>("")
  const pick = from && snaps[from] ? from : (months[1] ?? months[0] ?? "")
  const lines = useMemo(() => {
    const a = snaps[pick]
    const b = snaps[current]
    if (!a) return []
    if (!b || pick === current) return snapshotLines(a)
    return diffLines(selfDiff(a, b))
  }, [snaps, pick, current])
  return (
    <Sheet k="Selves" aside={`${months.length} monthly ${months.length === 1 ? "snapshot" : "snapshots"} · kept and backfilled`}>
      {months.length ? (
        <>
          <div className="sv-pick">
            <label className="lf-dim">
              Since{" "}
              <select value={pick} onChange={(e) => setFrom(e.target.value)} aria-label="Snapshot month">
                {months.map((m) => (
                  <option key={m} value={m}>
                    {`${monthName(m)} · ${snaps[m]!.claims.length}`}
                  </option>
                ))}
              </select>
            </label>
            <span className="lf-dim lf-small">{pick === current ? "this month as it stands" : `diff to ${monthName(current)}`}</span>
          </div>
          {lines.length ? <Lines lines={lines} /> : <div className="lf-empty">No change in likes, patterns, people, values, or closed claims.</div>}
        </>
      ) : (
        <div className="lf-empty">No snapshots yet. A month is kept once a claim has been seen in it.</div>
      )}
    </Sheet>
  )
}

function MirrorRow({ line, onDone }: { line: MirrorLine; onDone: (msg: string) => void }) {
  const [revising, setRevising] = useState(false)
  const [said, setSaid] = useState(line.kind === "told-not-lived" ? line.aim : "")
  return (
    <li className={`mr-line is-${line.kind}`}>
      <div className="mr-kind">{KIND_LABEL[line.kind]}</div>
      <div className="si-text">{line.text}</div>
      <ul className="mr-quotes">
        {line.quotes.map((q, i) => (
          <li key={i} title={q.from}>
            {`"${q.text}"${q.from && q.from !== q.text ? ` · ${q.from}` : ""}`}
          </li>
        ))}
      </ul>
      <div className="mr-keys">
        {revising ? (
          <>
            <input value={said} onChange={(e) => setSaid(e.target.value)} placeholder="The aim, in your words" aria-label="Revised aim" />
            <button type="button" className="lf-key is-small" onClick={() => onDone(reviseAim(line, said).message)}>
              Write it
            </button>
          </>
        ) : (
          <button type="button" className="lf-key is-small" onClick={() => setRevising(true)}>
            Revise the aim
          </button>
        )}
        <button type="button" className="lf-key is-small" onClick={() => (backAim(line), onDone("A To Do for this week names the aim."))}>
          Back the aim
        </button>
        <button type="button" className="lf-key is-small" onClick={() => onDone(`Put off until ${notNow(line)}.`)}>
          Not now
        </button>
      </div>
    </li>
  )
}

function Mirror({
  items,
  byDay,
  now,
  days,
  spanLabel,
}: {
  items: readonly ClaimItemLike[]
  byDay: ReadonlyMap<string, readonly StreamRow[]>
  now: Date
  days?: readonly string[]
  spanLabel?: string
}) {
  const on = useSelvesStore((s) => s.mirror)
  const weekly = useSelvesStore((s) => s.weekly)
  const lastShown = useSelvesStore((s) => s.lastShown)
  const snoozed = useSelvesStore((s) => s.snoozed)
  const setMirror = useSelvesStore((s) => s.setMirror)
  const setWeekly = useSelvesStore((s) => s.setWeekly)
  const [note, setNote] = useState<string | null>(null)
  const due = mirrorDue({ mirror: on, weekly, ...(lastShown ? { lastShown } : {}) }, now)
  // Off, nothing is read.
  const lines = useMemo(
    () => (on ? mirrorLines({ items, byDay, now, snoozed, sources: items as { id: string }[], ...(days ? { days } : {}) }) : []),
    [on, items, byDay, now, snoozed, days],
  )
  const windowNote = spanLabel ?? "last 30 days"
  useEffect(() => {
    if (on) useSelvesStore.getState().markShown(dayOf(now))
  }, [on, now])
  return (
    <Sheet k="Mirror" aside={on ? `${lines.length} ${lines.length === 1 ? "line" : "lines"} · told and lived, ${windowNote}${due ? " · weekly look due" : ""}` : "off"}>
      <div className="lf-row si-readers">
        <label className="lf-switch">
          <input type="checkbox" checked={on} onChange={(e) => setMirror(e.target.checked)} aria-label="Mirror" />
          <span>
            <b>Mirror</b>
            <span className="lf-dim"> · Where told and lived disagree, both ways, with quotes and counts. Off until you turn it on.</span>
          </span>
        </label>
        {on ? (
          <label className="lf-switch">
            <input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} aria-label="Weekly" />
            <span>Weekly</span>
          </label>
        ) : null}
        {note ? <span className="lf-dim lf-small">{note}</span> : null}
      </div>
      {on ? (
        lines.length ? (
          <ul className="mr-lines">
            {lines.map((l) => (
              <MirrorRow key={l.id} line={l} onDone={setNote} />
            ))}
          </ul>
        ) : (
          <div className="lf-empty">Told and lived agree in {windowNote}, or too few live days to count.</div>
        )
      ) : null}
    </Sheet>
  )
}

export function SelvesSheet({
  items,
  byDay,
  now,
  days,
  spanLabel,
}: {
  items: readonly ClaimItemLike[]
  byDay: ReadonlyMap<string, readonly StreamRow[]>
  now?: Date
  /** Days the Mirror reads. Omitted, it stays the last 30. */
  days?: readonly string[]
  spanLabel?: string
}) {
  const [at] = useState(() => now ?? new Date())
  return (
    <>
      <Selves items={items} now={at} />
      <Mirror items={items} byDay={byDay} now={at} days={days} spanLabel={spanLabel} />
    </>
  )
}
