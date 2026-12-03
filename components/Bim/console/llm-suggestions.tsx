/**
 * components/Bim/console/llm-suggestions.tsx — "Suggestions" for the BIM console's Suggestions tab
 *
 * The week pass itself lives in `suggestion-run.ts`. This view only paints it. Leaving the tab or
 * closing BIM does not stop a pass; Stop does. The routed Log flow (`lib/bim-flow/suggestions.ts`)
 * reads the last week of BIM messages and sent texts, plus Screen Time and file saves, and lists
 * what Brain2 does not hold yet: time blocks, items, habit completions. Needs the local Ollama
 * daemon. Running writes nothing. Accept writes that one suggestion through the app's own paths
 * (`lib/bim-flow/accept.ts`, one undo step), with the row's note kept on the block. Reject asks why,
 * and keeps the reason (`lib/bim-flow/suggestion-verdicts.ts`). Every pass that asked the model is
 * kept as a BIM flow run marked "Activated from Brain2 button click" (`saveButtonRun`), reviewable
 * and annotatable in the bench's Runs. Accepted LLM blocks that overlap are listed below the
 * suggestions until their bounds are set in Tracking.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { formatLocalDateKey } from "@/lib/date-utils"
import { acceptSuggestion, llmOverlaps } from "@/lib/bim-flow/accept"
import { NEUTRAL_HINT, NEUTRAL_LABEL, type AcceptGrade } from "@/lib/accept-grade"
import { decidedIds, loadVerdicts, recordVerdict, type Verdict } from "@/lib/bim-flow/suggestion-verdicts"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { SUGGESTION_KINDS, type Suggestion } from "@/lib/bim-flow/suggestions"
import { loadTexts } from "@/lib/bim-flow/texts-client"
import { localDay, type TextRow } from "@/lib/bim-flow/texts"
import { snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { hydrateSuggestionRun, startSuggestionRun, stopSuggestionRun, useSuggestionRun } from "./suggestion-run"

const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`

const SOURCE_LABEL: Record<Suggestion["source"], string> = { bim: "BIM message", text: "texts you sent", screen: "Screen Time", files: "file saves" }
const hm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
const PAD_MIN = 30

/** "Conversation with Carl Jung" → the name, so both sides can be read from that thread. */
function personOf(s: Suggestion): string | null {
  for (const m of [...(s.sources ?? []).map((x) => x.text), ...s.evidence]) {
    const hit = /Conversation with ([^\n]+)/.exec(m)
    if (hit && hit[1] !== "group chat") return hit[1]!.trim()
  }
  return null
}

/**
 * The deeper folds of an open row. First the whole messages the flow read (a text burst in full, not its
 * first line), then for texts both sides of the conversation around that time, read from the hub on demand.
 */
function WhatItRead({ s }: { s: Suggestion }) {
  const [showFull, setShowFull] = useState(false)
  const [convo, setConvo] = useState<TextRow[] | "loading" | "none" | null>(null)
  const full = s.sources ?? []
  const fromTexts = s.source === "text" || full.some((x) => x.source === "text")

  const loadConvo = async () => {
    setConvo("loading")
    const from = Date.parse(s.at) - PAD_MIN * 60_000
    const to = Date.parse(s.end ?? s.at) + PAD_MIN * 60_000
    const days = [...new Set([localDay(new Date(from).toISOString()), localDay(new Date(to).toISOString())])]
    // Same names and hidden handles as the pass itself, so a hidden thread stays hidden here too.
    const snap = snapshotFromStores()
    const got = (await Promise.all(days.map((day) => loadTexts({ day, days: 60, people: snap.people, hideHandles: snap.secretHandles })))).flatMap((r) => r ?? [])
    const who = personOf(s)
    const near = got.filter((r) => {
      const t = Date.parse(r.at)
      return t >= from && t <= to
    })
    // The thread of the person named, when one is; else every thread with a text of mine in the window.
    const threads = new Set(near.filter((r) => (who ? r.who === who : r.dir === "out")).map((r) => r.thread))
    const rows = near.filter((r) => threads.has(r.thread)).sort((a, b) => a.at.localeCompare(b.at))
    setConvo(rows.length ? rows : "none")
  }

  if (!full.length && !fromTexts) return null
  return (
    <div className="bim-llm-read">
      <div className="bim-chips">
        {full.length ? (
          <button data-no95 type="button" aria-expanded={showFull} title="The full messages this suggestion was read from" onClick={() => setShowFull((v) => !v)}>
            {showFull ? "Hide" : "Show"} what it read ({full.length})
          </button>
        ) : null}
        {fromTexts ? (
          <button data-no95 type="button" disabled={convo === "loading"} title="Texts from both sides of that thread, 30 minutes either side" onClick={() => (convo && convo !== "loading" ? setConvo(null) : void loadConvo())}>
            {convo === "loading" ? "Reading texts…" : convo ? "Hide the conversation" : "Both sides of the conversation"}
          </button>
        ) : null}
      </div>
      {showFull
        ? full.map((m, i) => (
            <div key={i} className="bim-llm-src">
              <p className="bim-llm-src-head">
                {SOURCE_LABEL[m.source]} · {localDay(m.at)} {hm(m.at)}
              </p>
              <p className="bim-llm-src-body">{m.text}</p>
            </div>
          ))
        : null}
      {convo === "none" ? <p className="bim-dim">No texts came back for that time. The hub may be off, or the texts are older than it keeps.</p> : null}
      {Array.isArray(convo) ? (
        <div className="bim-llm-src">
          <p className="bim-llm-src-head">
            {personOf(s) ?? "Texts"} · {PAD_MIN} min either side
          </p>
          {convo.map((r, i) => (
            <p key={i} className={`bim-llm-text${r.dir === "out" ? " is-me" : ""}`}>
              <span>{hm(r.at)} {r.dir === "out" ? "me" : r.who}</span> {r.text}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function LlmSuggestions() {
  const { phase, suggestions, progress, runId } = useSuggestionRun()
  const [verdicts, setVerdicts] = useState<Verdict[]>([])
  const [decided, setDecided] = useState<Set<string>>(() => new Set())
  const [open, setOpen] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [words, setWords] = useState<Record<string, string>>({})
  const [note, setNote] = useState("")
  const entries = useTimeTrackingStore((s) => s.entries)
  const scopes = useTimeTrackingStore((s) => s.scopes)
  const overlaps = useMemo(() => llmOverlaps(entries), [entries])
  const penName = (id: string) => scopes.find((x) => x.id === "activity")?.pens.find((p) => p.id === id)?.name ?? id

  useEffect(() => {
    const v = loadVerdicts()
    setVerdicts(v)
    setDecided(decidedIds(v))
    hydrateSuggestionRun()
  }, [])

  const decide = (s: Suggestion, verdict: Verdict["verdict"], grade?: AcceptGrade) => {
    const next = recordVerdict({ suggestionId: s.id, verdict, reason: (words[s.id] ?? "").trim(), at: new Date().toISOString(), runId, suggestion: s, ...(grade === "ok" ? { grade } : {}) })
    setVerdicts(next)
    setDecided((d) => new Set(d).add(s.id))
    setRejecting(null)
  }

  /** `grade` "ok" is the Neutral key: the same write, kept as a verdict that is never a good example. */
  const accept = (s: Suggestion, grade: AcceptGrade = "good") => {
    const r = acceptSuggestion(s, words[s.id] ?? "")
    setNote(`${r.ok ? "" : "Not saved: "}${r.message}${r.ok && grade === "ok" ? " (neutral: not learned from)" : ""}`)
    if (r.ok) decide(s, "accepted", grade)
  }

  const shown = useMemo(() => suggestions.filter((s) => !decided.has(s.id)), [suggestions, decided])
  const rejectedCount = verdicts.filter((v) => v.verdict === "rejected").length
  const neutralCount = verdicts.filter((v) => v.verdict === "accepted" && v.grade === "ok").length
  const busy = phase === "loading" || phase === "running"
  const today = formatLocalDateKey(new Date())

  return (
    <div className="bim-llm-sug">
      <p className="bim-legend">Suggestions</p>
      <p>The last 7 days of BIM messages, texts you sent, screen time and file saves, minus what Brain2 already holds. Accept saves one (undo works). Leaving this tab, or closing BIM, does not stop a pass.</p>
      <div className="bim-chips">
        {busy ? (
          <button data-no95 type="button" title="Stop this pass. Suggestions already found stay." onClick={() => stopSuggestionRun()}>
            Stop
          </button>
        ) : (
          <button data-no95 type="button" className="is-on" title="Read the last 7 days and list what Brain2 does not hold yet. The pass keeps going if you leave." onClick={() => void startSuggestionRun()}>
            {phase === "idle" ? "Suggest from the last week" : "Run again"}
          </button>
        )}
      </div>
      {phase === "no-ollama" ? <p style={{ color: "var(--bim-fault)" }}>Ollama did not answer on 127.0.0.1:11434. Start it, then run again.</p> : null}
      {note ? <p>{note}</p> : null}
      {progress && phase !== "no-ollama" ? <p className="bim-dim">{progress}</p> : null}
      {verdicts.length || runId ? (
        <p className="bim-dim">
          {verdicts.length} verdicts kept ({rejectedCount} rejected with reasons{neutralCount ? `, ${neutralCount} neutral` : ""}){runId ? " · this pass is kept as a run" : ""} · review and annotate in Flow bench → Runs
        </p>
      ) : null}
      {phase === "idle" ? null : SUGGESTION_KINDS.map(({ kind, label, empty }) => {
        const rows = shown.filter((s) => s.kind === kind)
        return (
          <section key={kind} className="bim-llm-sec" aria-label={label}>
            <p className="bim-llm-head">
              {label} ({rows.length})
            </p>
            {rows.length === 0 ? <p className="bim-dim">{busy ? "…" : empty}</p> : null}
            {rows.map((s) => (
              <div key={s.id} className="bim-llm-row">
                <button data-no95 type="button" className="bim-llm-main" aria-expanded={open === s.id} title="Why this was suggested, what it read, and a note" onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <span>{s.title}</span>
                  <span className="bim-llm-detail">
                    {s.detail}
                    {s.estimated ? " · estimated" : ""} · {s.source}
                    {s.at.slice(0, 10) === today ? " · today" : ""}
                  </span>
                </button>
                <button data-no95 type="button" className="bim-act bim-yes" aria-label={`Accept ${s.title}`} title={`Save “${s.title}” into Brain2. Undo takes it back.`} onClick={() => accept(s)}>
                  Accept
                </button>
                <button data-no95 type="button" className="bim-act" aria-label={`Accept ${s.title} neutrally`} title={NEUTRAL_HINT} onClick={() => accept(s, "ok")}>
                  {NEUTRAL_LABEL}
                </button>
                <button data-no95 type="button" className="bim-act" aria-label={`Reject ${s.title}`} title={`Reject “${s.title}” and say why, so a later pass can learn.`} onClick={() => { setRejecting(s.id); setOpen(s.id) }}>
                  Reject
                </button>
                {open === s.id ? (
                  <div className="bim-llm-why">
                    {(s.detections?.length ?? 0) > 1 ? <p>Detected {s.detections!.length} times by the LLM</p> : null}
                    <p className="bim-dim">Why: {s.why}</p>
                    {s.evidence.map((line, i) => (
                      <p key={i} className="bim-dim">
                        &gt; {line}
                      </p>
                    ))}
                    <WhatItRead s={s} />
                    <label className="bim-legend" htmlFor={`bim-llm-words-${s.id}`}>
                      {rejecting === s.id ? "Why is this wrong? Kept so the flow can learn from it." : "Note (optional). Accept keeps it on the block."}
                    </label>
                    <textarea
                      id={`bim-llm-words-${s.id}`}
                      className="bim-llm-words"
                      data-no95
                      rows={2}
                      autoFocus={rejecting === s.id}
                      value={words[s.id] ?? ""}
                      onChange={(e) => setWords((w) => ({ ...w, [s.id]: e.target.value }))}
                    />
                    {rejecting === s.id ? (
                      <div className="bim-chips">
                        <button data-no95 type="button" title="Keep this rejection and the reason" onClick={() => decide(s, "rejected")}>
                          Save rejection
                        </button>
                        <button data-no95 type="button" title="Leave it in the list" onClick={() => setRejecting(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </section>
        )
      })}
      {overlaps.length ? (
        <section className="bim-llm-sec" aria-label="LLM blocks that overlap">
          <p className="bim-llm-head">Accepted LLM blocks that overlap ({overlaps.length})</p>
          <p className="bim-dim">Open the day in Tracking, read each block&apos;s notes, and set its true start and end. Moving one edge trims the other.</p>
          {overlaps.map((o) => (
            <p key={`${o.a.id}:${o.b.id}`}>
              {o.date} · {penName(o.a.penId)} {clock(o.a.startMin)}–{clock(o.a.endMin)} × {penName(o.b.penId)} {clock(o.b.startMin)}–{clock(o.b.endMin)} · {o.endMin - o.startMin} min shared
            </p>
          ))}
        </section>
      ) : null}
    </div>
  )
}
