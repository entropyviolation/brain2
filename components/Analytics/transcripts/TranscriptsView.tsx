/**
 * components/Analytics/transcripts/TranscriptsView.tsx — Data → Transcripts
 *
 * What the iPhone heard (`lib/ambient/`), as transcripts you can search. Ambient lists every talk heard off a
 * call; Phone calls lists every call, from the phone's call rows and iPhone Calls blocks, with any words heard
 * during it. The shared range applies; "Last 365 days" widens a search past it. The shelf re-reads when the
 * window focuses, and once a minute, so a sync while it is open shows up. Reads only.
 */
"use client"

import { useEffect, useId, useMemo, useState } from "react"
import { loadHeardSpan } from "@/lib/ambient/client"
import { personSpans } from "@/lib/ambient/ask"
import { clearCallFocus, matchCallFocus, readCallFocus, type CallFocus } from "@/lib/ambient/transcript-nav"
import { voiceWord } from "@/lib/ambient/conversations"
import { ambientTranscripts, highlight, phoneCalls, searchTerms, visibleLines, type Transcript } from "@/lib/ambient/transcripts"
import type { HeardRow } from "@/lib/ambient/types"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useAnalyticsRange } from "../chrome/analytics-range-store"
import { ChartFrame } from "../studio/chart-frame"
import { CanvasTitle, StudioCheck, StudioReadout } from "../studio/studio-kit"
import "./transcripts.css"

const DAY_MS = 86_400_000
/** With no search, a long talk shows this many lines until opened. */
const FOLDED_LINES = 8

const startOfKey = (key: string) => {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y!, m! - 1, d!).getTime()
}
const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
const dayLabel = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })
const minutes = (a: number, b: number) => Math.max(1, Math.round((b - a) / 60_000))
const MODE_WORD: Record<Transcript["mode"], string> = { phone: "Phone", "in person": "In person", "you only": "Only your voice", unclear: "Voices unclear" }

function useHeard(from: number, to: number): { rows: HeardRow[] | null; state: "loading" | "ready" | "offline" } {
  const [got, setGot] = useState<{ key: string; rows: HeardRow[] | null } | null>(null)
  const key = `${from}:${to}`
  useEffect(() => {
    let live = true
    const pull = () => {
      void loadHeardSpan(from, to).then((rows) => {
        if (!live) return
        // A failed refresh keeps the rows already on screen.
        setGot((prev) => (rows === null && prev?.key === key && prev.rows ? prev : { key, rows }))
      })
    }
    pull()
    const onFocus = () => pull()
    window.addEventListener("focus", onFocus)
    const id = window.setInterval(pull, 60_000)
    return () => {
      live = false
      window.removeEventListener("focus", onFocus)
      window.clearInterval(id)
    }
  }, [from, to, key])
  if (!got || got.key !== key) return { rows: null, state: "loading" }
  return got.rows ? { rows: got.rows, state: "ready" } : { rows: null, state: "offline" }
}

function Marked({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlight(text, terms).map((run, i) => (run.hit ? <mark key={i}>{run.text}</mark> : <span key={i}>{run.text}</span>))}
    </>
  )
}

function TranscriptCard({ t, terms, focused = false }: { t: Transcript; terms: string[]; focused?: boolean }) {
  const [open, setOpen] = useState(false)
  const searching = terms.length > 0
  const shown = open ? t.lines : visibleLines(t, searching)
  const folded = !open && !searching && shown.length > FOLDED_LINES
  const list = folded ? shown.slice(0, FOLDED_LINES) : shown
  const head = t.kind === "call" ? (t.outgoing === true ? "Outgoing call" : t.outgoing === false ? "Incoming call" : "Call") : MODE_WORD[t.mode]
  const voices = t.lines.length ? `${t.lines.length} line${t.lines.length === 1 ? "" : "s"} · ${t.mine} yours · ${t.others} other` : "no words"
  return (
    <article id={`an-tx-${t.id}`} className={focused ? "an-tx-card is-focused" : "an-tx-card"} data-kind={t.kind}>
      <header className="an-tx-head">
        <span className="an-tx-when">
          {clock(t.from)} – {clock(t.to)} <small>({minutes(t.from, t.to)} min)</small>
        </span>
        <span className="an-tx-mode">{head}</span>
        {t.with.length ? (
          <span className="an-tx-with">
            with <Marked text={t.with.join(", ")} terms={terms} />
          </span>
        ) : null}
        <span className="an-tx-count">
          {voices}
          {searching && t.hits ? ` · ${t.hits} match${t.hits === 1 ? "" : "es"}` : ""}
        </span>
      </header>
      {t.lines.length ? (
        <ol className="an-tx-lines">
          {list.map((l, i) =>
            "gap" in l ? (
              <li key={`gap-${i}`} className="an-tx-gap">
                {l.gap} line{l.gap === 1 ? "" : "s"}
              </li>
            ) : (
              <li key={l.line.id} className={l.hit ? "is-hit" : undefined} data-voice={l.line.voice}>
                <time>{clock(l.line.at)}</time>
                <b>{voiceWord(l.line)}</b>
                <span>
                  <Marked text={l.line.text} terms={terms} />
                </span>
              </li>
            ),
          )}
        </ol>
      ) : (
        <p className="an-tx-none">No words heard. iOS keeps the microphone from other apps during a call.</p>
      )}
      {(folded || (searching && shown.length !== t.lines.length && !open)) && (
        <button type="button" className="an-range-chip an-tx-more" onClick={() => setOpen(true)}>
          Show all {t.lines.length} lines
        </button>
      )}
      {open && (
        <button type="button" className="an-range-chip an-tx-more" onClick={() => setOpen(false)}>
          Fold
        </button>
      )}
    </article>
  )
}

function TranscriptsShelf({ kind }: { kind: "ambient" | "call" }) {
  const { dateKeys, label } = useAnalyticsRange()
  const entries = useTimeTrackingStore((s) => s.entries)
  const scopes = useTimeTrackingStore((s) => s.scopes)
  const [query, setQuery] = useState("")
  // A call block's "Open transcript" names the call to show (`lib/ambient/transcript-nav.ts`).
  const [focus] = useState<CallFocus | null>(() => (kind === "call" && typeof window !== "undefined" ? readCallFocus() : null))
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [wide, setWide] = useState(false)
  const searchId = useId()
  const wideId = useId()

  const { from, to } = useMemo(() => {
    const end = dateKeys.length ? startOfKey(dateKeys[dateKeys.length - 1]!) + DAY_MS : Date.now()
    if (wide) return { from: end - 365 * DAY_MS, to: end }
    return { from: dateKeys.length ? startOfKey(dateKeys[0]!) : end - 30 * DAY_MS, to: end }
  }, [dateKeys, wide])
  const { rows, state } = useHeard(from, to)
  const spans = useMemo(() => personSpans(entries, scopes, from, to), [entries, scopes, from, to])
  const terms = useMemo(() => searchTerms(query), [query])
  const all = useMemo(() => (rows ? (kind === "call" ? phoneCalls(rows, spans) : ambientTranscripts(rows, spans)) : []), [rows, spans, kind])
  const found = useMemo(() => (rows ? (kind === "call" ? phoneCalls(rows, spans, query) : ambientTranscripts(rows, spans, query)) : []), [rows, spans, kind, query])
  const byDay = useMemo(() => {
    const days = new Map<string, Transcript[]>()
    for (const t of found) {
      const k = dayLabel(t.from)
      days.set(k, [...(days.get(k) ?? []), t])
    }
    return [...days]
  }, [found])

  // The call is older than the range: widen to the last 365 days so it is on the shelf.
  useEffect(() => {
    if (focus && !wide && focus.from < from) setWide(true)
  }, [focus, wide, from])
  useEffect(() => {
    if (!focus || focusedId || state !== "ready" || focus.from < from) return
    const hit = matchCallFocus(found, focus)
    clearCallFocus()
    if (!hit) return
    setFocusedId(hit.id)
    window.setTimeout(() => document.getElementById(`an-tx-${hit.id}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" }), 0)
  }, [focus, focusedId, state, found, from])

  const where = wide ? "last 365 days" : label
  const lineCount = all.reduce((n, t) => n + t.lines.length, 0)
  const hitCount = found.reduce((n, t) => n + t.hits, 0)
  const noun = kind === "call" ? "call" : "talk"

  return (
    <div className="an-canvas an-stack an-tx">
      <p className="an-canvas-kicker">
        {kind === "call" ? "Calls from the phone and iPhone Calls in Tracking" : "Talks the phone heard off a call"} · {where} · no audio is kept, only
        the words the phone understood
      </p>
      <div className="an-tx-bar">
        <label className="an-studio-field an-tx-search" htmlFor={searchId}>
          <span>Search</span>
          <input
            id={searchId}
            type="search"
            value={query}
            placeholder={kind === "call" ? "A name or a word said" : 'Words, or "a phrase"'}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <StudioCheck id={wideId} checked={wide} onChange={setWide} title="Search the 365 days up to the end of the range, not only the range.">
          Last 365 days
        </StudioCheck>
      </div>

      {state === "loading" ? (
        <ChartFrame empty emptySentence="Reading what the phone heard…" />
      ) : state === "offline" ? (
        <ChartFrame empty emptySentence="What the phone heard is kept on the Mac hub and only its owner can read it. The hub cannot be reached, or this account is not the owner." />
      ) : !all.length ? (
        <ChartFrame
          empty
          emptySentence={
            kind === "call"
              ? `No calls in the ${where}. Calls come from Ambient listening on the iPhone and from iPhone Calls blocks in Tracking.`
              : `Nothing heard in the ${where}. Turn on Ambient listening in the iPhone app; talks appear here once it has synced.`
          }
        />
      ) : (
        <>
          <section className="an-plate">
            <CanvasTitle
              title={kind === "call" ? "Calls" : "Talks"}
              help={
                kind === "call"
                  ? "Each call is the phone's own call mark and any iPhone Calls block over the same time, joined. Most calls have no words: iOS keeps the microphone from other apps during a call."
                  : "Lines less than 5 minutes apart are one talk. 'you' is your voice by your voice print, 'someone' is another voice, '?' is not sure. Talks during a call are under Phone calls."
              }
            />
            <div className="an-readouts">
              <StudioReadout label={kind === "call" ? "Calls" : "Talks"} value={all.length} note={where} />
              <StudioReadout label="Lines heard" value={lineCount} note={kind === "call" ? "during calls" : "off calls"} />
              <StudioReadout
                label="Found"
                value={terms.length ? found.length : "—"}
                note={terms.length ? `${noun}s · ${hitCount} matching line${hitCount === 1 ? "" : "s"}` : "type to search"}
              />
            </div>
          </section>

          {!found.length ? (
            <ChartFrame empty emptySentence={`No ${noun} in the ${where} holds every word of “${query.trim()}”.`} />
          ) : (
            byDay.map(([day, ts]) => (
              <section key={day} className="an-plate an-tx-day">
                <h3 className="an-tx-dayname">{day}</h3>
                {ts.map((t) => (
                  <TranscriptCard key={t.id} t={t} terms={terms} focused={t.id === focusedId} />
                ))}
              </section>
            ))
          )}
        </>
      )}
    </div>
  )
}

export function AmbientTranscriptsView() {
  return <TranscriptsShelf kind="ambient" />
}

export function CallTranscriptsView() {
  return <TranscriptsShelf kind="call" />
}
