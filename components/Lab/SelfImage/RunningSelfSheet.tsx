/**
 * components/Lab/SelfImage/RunningSelfSheet.tsx — The Running self: each self-sheet, and the day told (S6)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §4 and §13. Each Me's sheet lists its sentences; press one to light the claims it came
 * from (refs c1, c2, … in code's order). Each sheet says who wrote it (code, or the model over code's picks) and
 * what it left out. Below: the last told day, every sentence with its beats and Stream rows, and the line for what
 * the story left out; then the week told from its days. Before the first night, the sheets are a code read of the
 * live claims. Machine-written: nothing here is evidence. See `lib/running-self/README.md`.
 */
"use client"

import { useMemo, useState } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
import { formatLocalDateKey } from "@/lib/date-utils"
import { readClaim, type SelfClaim } from "@/lib/self-image/claim"
import { compileNight, liveSheets } from "@/lib/running-self/run"
import { periodStory } from "@/lib/running-self/narrate"
import { sheetTitle } from "@/lib/running-self/sheet"
import { useRunningSelfStore } from "@/lib/running-self/store"
import type { Narration, SelfSheet, SheetLeftOut } from "@/lib/running-self/types"
import { useTaskStore } from "@/lib/task-store"
import "./running-self.css"

function leftOutText(l: SheetLeftOut): string {
  const parts = [
    l.closed ? `${l.closed} closed` : "",
    l.private ? `${l.private} private` : "",
    l.offLimits ? `${l.offLimits} off limits` : "",
    l.unsaid ? `${l.unsaid} unsaid` : "",
    l.beyondCap ? `${l.beyondCap} weaker` : "",
  ].filter(Boolean)
  return parts.length ? `Left out: ${parts.join(", ")}.` : "Left out: nothing."
}

function SheetCard({ sheet, claims }: { sheet: SelfSheet; claims: ReadonlyMap<string, SelfClaim> }) {
  const [on, setOn] = useState<number | null>(null)
  const ref = new Map(sheet.claimIds.map((id, i) => [id, `c${i + 1}`]))
  const lit = new Set(on === null ? [] : sheet.sentences[on]?.claimIds ?? [])
  return (
    <div>
      <h4 className="rs-k">
        {sheetTitle(sheet.me)}
        <span className="rs-tag">{sheet.by === "model" ? `model${sheet.model ? ` · ${sheet.model}` : ""}` : "code"}</span>
      </h4>
      {sheet.sentences.length ? (
        <ul className="rs-sents">
          {sheet.sentences.map((s, i) => (
            <li key={i} className={on === i ? "is-on" : undefined}>
              <button type="button" className="si-text si-open" aria-pressed={on === i} onClick={() => setOn((x) => (x === i ? null : i))}>
                {s.text}
              </button>
              <span className="rs-refs">
                {s.claimIds.map((id) => ref.get(id) ?? "?").join(" ")} · {s.order}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lf-dim lf-small">No sentence: every claim on this Me was left out.</p>
      )}
      <ul className="rs-claims">
        {sheet.claimIds.map((id) => {
          const c = claims.get(id)
          return (
            <li key={id} className={lit.has(id) ? "is-on" : undefined} title={c ? `${c.face} · ${c.order} · ${c.kind} · seen ${c.seenFirst ?? "?"} to ${c.seenLast ?? "?"}` : "claim no longer on this device"}>
              <span className="rs-refs">{ref.get(id)}</span> {c ? c.text : id}
            </li>
          )
        })}
      </ul>
      <p className="lf-dim lf-small">
        {leftOutText(sheet.leftOut)} {sheet.day}
      </p>
    </div>
  )
}

function Story({ n }: { n: Narration }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div>
      <h4 className="rs-k">
        {n.day}
        <span className="rs-tag">{n.by === "model" ? `model${n.model ? ` · ${n.model}` : ""}` : "code"}</span>
      </h4>
      {n.sentences.length ? (
        <ul className="rs-sents">
          {n.sentences.map((s, i) => (
            <li key={i}>
              <button type="button" className="si-text si-open" aria-expanded={open === i} onClick={() => setOpen((x) => (x === i ? null : i))}>
                {s.text}
              </button>
              <span className="rs-refs">
                {s.beatIds.map((id) => `${id} ${n.beats.find((b) => b.id === id)?.part ?? ""}`).join(" · ")} · {s.rows.length} rows
              </span>
              {open === i ? <div className="rs-rows">{s.rows.join("  ")}</div> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="lf-dim lf-small">Nothing in the Stream to tell for this day.</p>
      )}
      <p className="lf-dim lf-small">{n.leftOut}</p>
      {n.dayLogBrief ? <p className="lf-dim lf-small">Day Log brief: {n.dayLogBrief}</p> : null}
    </div>
  )
}

export function RunningSelfSheet() {
  const enabled = useRunningSelfStore((s) => s.enabled)
  const setEnabled = useRunningSelfStore((s) => s.setEnabled)
  const stored = useRunningSelfStore((s) => s.sheets)
  const narrations = useRunningSelfStore((s) => s.narrations)
  const lastNight = useRunningSelfStore((s) => s.lastNight)
  const tasks = useTaskStore((s) => s.tasks)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const sheets = useMemo(() => {
    const kept = Object.values(stored)
    return kept.length ? kept : liveSheets()
    // `tasks` redraws the code read when claims change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored, tasks])
  const claims = useMemo(() => {
    const m = new Map<string, SelfClaim>()
    for (const t of tasks) {
      const c = readClaim(t)
      if (c) m.set(c.id, c)
    }
    return m
  }, [tasks])
  const days = Object.keys(narrations).sort()
  const last = days.length ? narrations[days[days.length - 1]!] : null
  const week = useMemo(() => {
    const to = new Date()
    const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - 7)
    return periodStory({ from: formatLocalDateKey(from), to: formatLocalDateKey(new Date(to.getFullYear(), to.getMonth(), to.getDate() - 1)), label: "Last 7 days" }, narrations)
  }, [narrations])

  const compileNow = async () => {
    setBusy(true)
    try {
      const now = new Date()
      const done = await compileNight(formatLocalDateKey(now), now, { record: false })
      setNote(`${done.sheets} sheets, ${done.changed.length} changed, ${done.calls} model ${done.calls === 1 ? "call" : "calls"}; today told so far.`)
    } catch {
      setNote("Compile failed; the last sheets stand.")
    } finally {
      setBusy(false)
    }
  }

  const sentences = sheets.reduce((n, s) => n + s.sentences.length, 0)
  return (
    <Sheet k="Running self" aside={`${sheets.length} sheets · ${sentences} sentences · machine-written, never evidence`}>
      <div className="lf-row si-readers">
        <label className="lf-switch">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>
            <b>Nightly compile</b>
            <span className="lf-dim">
              {" "}
              · after 3, a sheet per Me from the strongest live claims, and yesterday told as a story.
              {lastNight ? ` Last night: ${lastNight.night}.` : " Not run yet."}
            </span>
          </span>
        </label>
        <button type="button" className="lf-key is-small" disabled={busy} onClick={compileNow}>
          {busy ? "Compiling" : "Compile now"}
        </button>
      </div>
      {note ? <p className="lf-dim lf-small">{note}</p> : null}

      {sheets.length ? (
        <>
          {!Object.keys(stored).length ? <p className="lf-dim lf-small">Not compiled yet: a code read of the live claims.</p> : null}
          <div className="rs-grid">
            {sheets.map((s) => (
              <SheetCard key={s.me} sheet={s} claims={claims} />
            ))}
          </div>
        </>
      ) : (
        <div className="lf-empty">
          <b>No self-sheet yet.</b>
          Sheets are compiled from self-claims that hold. Closed, private, off-limits and unsaid claims are left out.
        </div>
      )}

      <div className="rs-grid rs-story">
        {last ? <Story n={last} /> : <p className="lf-dim lf-small">No day told yet. The story of yesterday is written after 3, or press Compile now for today so far.</p>}
        {week.lines.length ? (
          <div>
            <h4 className="rs-k">Last 7 days, from the days</h4>
            <ul className="rs-sents">
              {week.lines.map((l) => (
                <li key={l.day}>
                  <span className="si-text">{l.text}</span>
                  <span className="rs-refs">
                    {l.day} · {l.rows.length} rows
                  </span>
                </li>
              ))}
            </ul>
            {week.missing.length ? <p className="lf-dim lf-small">Not told: {week.missing.join(", ")}.</p> : null}
          </div>
        ) : null}
      </div>
    </Sheet>
  )
}
