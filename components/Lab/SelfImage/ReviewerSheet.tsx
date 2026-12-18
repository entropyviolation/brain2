/**
 * components/Lab/SelfImage/ReviewerSheet.tsx — The Reviewer BIMBY: questions to answer, hunches, and the last runs
 *
 * `lib/reviewer-bimby/`. Off until you turn it on (each review costs Claude API tokens). Questions come first with
 * their tap keys and a box for your own words; each shows why it was asked. Hunches show their strength (computed
 * from days and rows) and the rows they stand on. Runs show calls, tokens, and the per-conversation readings.
 */
"use client"

import { useState } from "react"
import { formatLocalDateKey } from "@/lib/date-utils"
import { answerQuestion, dismissQuestion } from "@/lib/reviewer-bimby/answer"
import { BACKFILL_DAYS, BACKFILL_WEEKS, collectPackets, mondayOf, runDayReview, runReviewBackfill, runWeekReview } from "@/lib/reviewer-bimby/run"
import { openQuestions, useReviewerStore } from "@/lib/reviewer-bimby/store"
import type { ReviewQuestion, ReviewRun } from "@/lib/reviewer-bimby/types"

const yesterday = () => {
  const d = new Date()
  return formatLocalDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1))
}

function QuestionCard({ q }: { q: ReviewQuestion }) {
  const [words, setWords] = useState("")
  const [note, setNote] = useState("")
  return (
    <li>
      <span className="si-text">
        <b>{q.text}</b>
        <span className="lf-dim lf-small"> · {q.scope} of {q.period}</span>
      </span>
      {q.why ? <p className="lf-dim lf-small">{q.why}</p> : null}
      <div className="lf-row">
        {q.keys.map((k) => (
          <button key={k.label} type="button" className="lf-key is-small" title={k.effect} onClick={() => setNote(answerQuestion(q.id, k.effect, words).message)}>
            {k.label}
          </button>
        ))}
        <button type="button" className="lf-key is-small" onClick={() => dismissQuestion(q.id)}>
          Not now
        </button>
      </div>
      <input className="si-day" value={words} placeholder="Or say it in your words, then tap a key" aria-label="Your words" onChange={(e) => setWords(e.target.value)} />
      {note ? <p className="lf-small">{note}</p> : null}
    </li>
  )
}

const runLine = (r: ReviewRun) =>
  r.skipped
    ? `${r.scope} ${r.period} · skipped: ${r.skipped}`
    : r.waiting
      ? `${r.scope} ${r.period} · ${r.convos} conversations · ${r.waiting}`
      : r.model === "claude-code"
        ? `${r.scope} ${r.period} · Claude Code · ${r.convos} conversations${r.error ? ` · error: ${r.error}` : ""}`
        : `${r.scope} ${r.period} · ${r.calls} calls · ${r.convos} conversations · ${r.usage.input + r.usage.cacheRead} in (${r.usage.cacheRead} cached) · ${r.usage.output} out${r.error ? ` · error: ${r.error}` : ""}`

export function ReviewerSheetBody() {
  const auto = useReviewerStore((s) => s.auto)
  const engine = useReviewerStore((s) => s.engine)
  const setEngine = useReviewerStore((s) => s.setEngine)
  const packets = useReviewerStore((s) => s.packets)
  const setAuto = useReviewerStore((s) => s.setAuto)
  const minUseRows = useReviewerStore((s) => s.minUseRows)
  const setMinUseRows = useReviewerStore((s) => s.setMinUseRows)
  const questions = useReviewerStore((s) => s.questions)
  const hunches = useReviewerStore((s) => s.hunches)
  const runs = useReviewerStore((s) => s.runs)
  const [day, setDay] = useState(yesterday)
  const [busy, setBusy] = useState("")
  const [running, setRunning] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const waiting = openQuestions(questions)
  const live = hunches.filter((h) => h.status === "open").sort((a, b) => b.strength - a.strength)
  const recent = [...runs].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 14)

  const go = async (what: "day" | "week") => {
    setRunning(true)
    setBusy("Starting")
    try {
      const out = what === "day" ? await runDayReview(day, { onProgress: setBusy }) : await runWeekReview(mondayOf(day), { onProgress: setBusy })
      setBusy(runLine(out.run))
    } catch (e) {
      setBusy(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
    }
  }

  const catchUp = async () => {
    setRunning(true)
    setBusy("Catching up")
    try {
      const out = await runReviewBackfill({ onProgress: setBusy })
      const dayWord = out.days.length === 1 ? "day" : "days"
      const weekWord = out.weeks.length === 1 ? "week" : "weeks"
      setBusy(`Catch-up sent ${out.days.length} ${dayWord} and ${out.weeks.length} ${weekWord}. A week waits while its days are still in the inbox.`)
    } catch (e) {
      setBusy(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
    }
  }

  const collect = async () => {
    setRunning(true)
    try {
      const n = await collectPackets()
      setBusy(n ? `Read ${n} answer${n === 1 ? "" : "s"} from Claude Code` : "No answers yet")
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="si-garden">
      <div className="lf-row si-readers">
        <label className="lf-switch">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          <span>
            <b>Nightly reviews</b>
            <span className="lf-dim"> · after 4, Claude reads yesterday&apos;s conversations, texts, tracking and what the phone heard; Mondays, the week.</span>
          </span>
        </label>
        <label className="lf-switch">
          <span>Run on </span>
          <select aria-label="Who runs the review" value={engine} onChange={(e) => setEngine(e.target.value === "api" ? "api" : "claude-code")}>
            <option value="claude-code">Claude Code (your plan)</option>
            <option value="api">Claude API (billed per token)</option>
          </select>
        </label>
        <label className="lf-switch">
          <span>A day counts as used at </span>
          <input type="number" min={1} step={1} aria-label="Rows you wrote that make a day count as used" value={minUseRows} onChange={(e) => setMinUseRows(Number(e.target.value))} />
          <span className="lf-dim"> rows you wrote</span>
        </label>
      </div>
      <div className="lf-row">
        <input className="si-day" type="date" value={day} aria-label="Day to review" onChange={(e) => e.target.value && setDay(e.target.value)} />
        <button type="button" className="lf-key is-small" disabled={running} onClick={() => void go("day")}>
          Review this day
        </button>
        <button type="button" className="lf-key is-small" disabled={running} onClick={() => void go("week")}>
          Review its week
        </button>
        <button type="button" className="lf-key is-small" disabled={running} title={`The last ${BACKFILL_DAYS} days and ${BACKFILL_WEEKS} finished weeks that have no review yet`} onClick={() => void catchUp()}>
          Catch up
        </button>
        {packets.length ? (
          <button type="button" className="lf-key is-small" disabled={running} onClick={() => void collect()}>
            Read answers ({packets.length} waiting)
          </button>
        ) : null}
        {busy ? <span className="lf-dim lf-small">{busy}</span> : null}
      </div>
      {packets.length ? (
        <p className="lf-dim lf-small">
          {packets.map((p) => `${p.id} · about ${Math.round(p.chars / 4 / 1000)}k tokens`).join(" · ")}. The scheduled Claude Code task answers these; the app reads them back every hour.
        </p>
      ) : null}

      <section>
        <h4 className="lf-small">Questions · {waiting.length} waiting</h4>
        {waiting.length ? (
          <ul className="si-claims">
            {waiting.map((q) => (
              <QuestionCard key={q.id} q={q} />
            ))}
          </ul>
        ) : (
          <div className="lf-empty">No questions waiting.</div>
        )}
      </section>

      <section>
        <h4 className="lf-small">Hunches · {live.length} open</h4>
        <ul className="si-claims">
          {live.slice(0, 30).map((h) => (
            <li key={h.id} title={h.refs.join("\n")}>
              <span className="si-text">
                [{h.lens}] {h.text}
              </span>
              <span className="si-meta">
                {h.strength.toFixed(2)} · {h.days.length} days · {h.refs.length} rows
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h4 className="lf-small">Runs</h4>
        <ul className="si-claims">
          {recent.map((r) => (
            <li key={r.id}>
              <button type="button" className="lf-key is-small" onClick={() => setOpen(open === r.id ? null : r.id)}>
                {open === r.id ? "Hide" : "Open"}
              </button>
              <span className="si-text">{runLine(r)}</span>
              {open === r.id ? (
                <div className="lf-small">
                  {r.summary ? <p>{r.summary}</p> : null}
                  {r.readings.map((x, i) => (
                    <p key={i}>
                      [{x.lens}] {x.text} <span className="lf-dim">({x.refs.join(", ")})</span>
                    </p>
                  ))}
                  {r.notes.map((n) => (
                    <details key={n.convoId}>
                      <summary>{n.title}</summary>
                      {n.readings.map((x, i) => (
                        <p key={i}>
                          [{x.lens}] {x.text} <span className="lf-dim">({x.refs.join(", ")})</span>
                        </p>
                      ))}
                    </details>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
