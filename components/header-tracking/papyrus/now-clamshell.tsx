/**
 * Now, as a Papyrus clamshell — the top of the Now dialog on both panes.
 *
 * The lid is one grey-green LCD: Tracking / Plan as inverse folder tabs, the
 * clock line, dot bars for the day (tracked past full, untracked past
 * hatched), a ten-row table of what is true now, and the LCD pet. The
 * selected row is inverse. Enter (or a click on a row) opens that row's page
 * inside the LCD: the same tools as before (Working on, the activity-pen
 * clock, Update state for a lane, Intake, Events, Notes, Thought process).
 *
 * The deck is the keyboard: row keys with printed numbers 1–0, a verb rank
 * for the selected row (Open, Still, Metrics, Close), and a d-pad. Up / down
 * walk rows, left / right switch Tracking and Plan, the center is Enter.
 * Esc closes an open page first, then the dialog.
 */
"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { usePenColorSessionStore } from "@/lib/pen-color-session-store"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { applyScopeNowUpdate, formatLoggedMoment, type ScopeStatusLane } from "@/lib/tracking-presence"
import { formatElapsedClock, isSessionPaused, sessionElapsedMs } from "@/lib/operation-work-session"
import { classifyLogBookRow, compareLogRows, logClockLabel, type LogBookEntry } from "@/components/Home/Tracking/tracking-log-model"
import { PenColorNowStrip } from "@/components/Home/Tracking/pen-color-now-strip"
import { WorkingNowStrip } from "@/components/Home/Tracking/working-now-strip"
import { MetricLoggerButton } from "@/components/Tracking/MetricLogger"
import { useCurrentMomentLanes } from "@/components/header-tracking/current-moment/current-moment"
import { UpdateState } from "@/components/header-tracking/current-moment/update-state"
import { NowIntake } from "@/components/header-tracking/current-moment/now-intake"
import { NOW_LOG_LISTS, NowLogList } from "@/components/header-tracking/current-moment/now-log-lists"
import { EstMark } from "@/components/header-tracking/est-mark"
import { LcdPet, type LcdPetMood } from "@/components/header-tracking/papyrus/lcd-pet"
import "./now-clamshell.css"

type Pane = "tracking" | "plan"
type RowId = "work" | "pen" | "activity" | "location" | "mood" | "company" | "intake" | "event" | "note" | "thought"

const ROWS: Array<{ id: RowId; key: string; label: string; short: string }> = [
  { id: "work", key: "1", label: "Working on", short: "WORK" },
  { id: "pen", key: "2", label: "Pen clock", short: "PEN" },
  { id: "activity", key: "3", label: "Activity", short: "ACT" },
  { id: "location", key: "4", label: "Location", short: "LOC" },
  { id: "mood", key: "5", label: "Mood", short: "MOOD" },
  { id: "company", key: "6", label: "Company", short: "CO" },
  { id: "intake", key: "7", label: "Intake", short: "EAT" },
  { id: "event", key: "8", label: "Events", short: "EVT" },
  { id: "note", key: "9", label: "Notes", short: "NOTE" },
  { id: "thought", key: "0", label: "Thought process", short: "THINK" },
]

const LANE_ROWS = new Set<RowId>(["activity", "location", "mood", "company"])

/** Day bar: 8:00 to midnight in half hours. */
const BAR_START = 8 * 60
const BAR_CELL = 30
const BAR_CELLS = (24 * 60 - BAR_START) / BAR_CELL

function nowMinute(): number {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

function clockLabel(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
}

function dateLabel(date: Date): string {
  return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" })
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT"
}

/** Ticks once a second while a clock runs. */
function useSecondTick(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const id = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now())
    }, 1000)
    return () => window.clearInterval(id)
  }, [on])
  return now
}

type RowView = { value: string; when: string; estimated: boolean; count?: number; lit: boolean }

export function NowClamshell({ pane, onPane }: { pane: Pane; onPane: (pane: Pane) => void }) {
  const { today, lanes } = useCurrentMomentLanes()
  const entries = useTimeTrackingStore((s) => s.entries)
  const scopes = useTimeTrackingStore((s) => s.scopes)
  const work = useWorkSessionStore((s) => s.session)
  const pen = usePenColorSessionStore((s) => s.session)
  const tick = useSecondTick(Boolean(work || pen))
  const rootRef = useRef<HTMLElement>(null)
  const [selected, setSelected] = useState<RowId>("activity")
  const [openRow, setOpenRow] = useState<RowId | null>(null)
  const [nowName, setNowName] = useState("")
  const [toast, setToast] = useState("")
  const [cheer, setCheer] = useState(false)

  const laneById = useMemo(() => new Map(lanes.map((lane) => [lane.scopeId, lane])), [lanes])

  const logRows = useMemo(() => {
    const penName = new Map<string, string>()
    for (const scope of scopes) for (const p of scope.pens) penName.set(p.id, p.name)
    const out: Record<"intake" | "event" | "note" | "thought", LogBookEntry[]> = { intake: [], event: [], note: [], thought: [] }
    for (const entry of entries) {
      if (entry.date !== today) continue
      const row = classifyLogBookRow(entry, penName.get(entry.penId))
      if (!row) continue
      if (row.list === "intake" || row.list === "event" || row.list === "note" || row.list === "thought") out[row.list].push(row)
    }
    for (const list of Object.values(out)) list.sort(compareLogRows)
    return out
  }, [entries, scopes, today])

  /** Activity minutes tracked today, per half-hour cell. */
  const bar = useMemo(() => {
    const covered = new Array<number>(BAR_CELLS).fill(0)
    for (const entry of entries) {
      if (entry.date !== today || entry.kind === "instant" || entry.scopeId !== "activity") continue
      const end = entry.endMin ?? entry.startMin
      for (let cell = 0; cell < BAR_CELLS; cell++) {
        const a = BAR_START + cell * BAR_CELL
        const b = a + BAR_CELL
        const overlap = Math.min(b, end + 1) - Math.max(a, entry.startMin)
        if (overlap > 0) covered[cell] += overlap
      }
    }
    const nowCell = Math.floor((nowMinute() - BAR_START) / BAR_CELL)
    return covered.map((minutes, cell) => {
      if (cell > nowCell) return ""
      if (cell === nowCell) return "n"
      return minutes >= BAR_CELL / 2 ? "f" : "h"
    })
    // The bar reads the store; the minute moves with the clock tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, today, Math.floor(tick / 60000)])
  const untrackedCells = bar.filter((cell) => cell === "h").length

  function lastOf(list: LogBookEntry[]): RowView {
    const last = list[list.length - 1]
    if (!last) return { value: "—", when: "", estimated: false, count: 0, lit: false }
    const clock = logClockLabel(last)
    return {
      value: last.title?.trim() || "Untitled",
      when: clock.time ?? "",
      estimated: clock.badge === "Estimated",
      count: list.length,
      lit: true,
    }
  }

  function viewOf(id: RowId): RowView {
    if (id === "work") {
      if (!work) return { value: "—", when: "off", estimated: false, lit: false }
      return {
        value: work.title,
        when: `${isSessionPaused(work) ? "paused " : ""}${formatElapsedClock(sessionElapsedMs(work, tick))}`,
        estimated: false,
        lit: true,
      }
    }
    if (id === "pen") {
      if (!pen) return { value: "—", when: "off", estimated: false, lit: false }
      return {
        value: pen.title,
        when: `${isSessionPaused(pen) ? "paused " : ""}${formatElapsedClock(sessionElapsedMs(pen, tick))}`,
        estimated: false,
        lit: true,
      }
    }
    if (LANE_ROWS.has(id)) {
      const lane = laneById.get(id)
      if (!lane || lane.kind === "empty") return { value: "—", when: "empty", estimated: false, lit: false }
      return {
        value: lane.name,
        when: lane.loggedAt ? formatLoggedMoment(lane.loggedAt, today) : "",
        estimated: lane.estimated,
        lit: lane.kind === "current",
      }
    }
    return lastOf(logRows[id as "intake" | "event" | "note" | "thought"])
  }

  const known = lanes.filter((lane) => lane.kind !== "empty").length
  const lane: ScopeStatusLane | null = openRow && LANE_ROWS.has(openRow) ? laneById.get(openRow) ?? null : null

  // The pet hops when a line lands.
  const lastCount = useRef(entries.length)
  useEffect(() => {
    if (entries.length > lastCount.current) {
      setCheer(true)
      const id = window.setTimeout(() => setCheer(false), 1800)
      lastCount.current = entries.length
      return () => window.clearTimeout(id)
    }
    lastCount.current = entries.length
  }, [entries.length])

  const mood: LcdPetMood = cheer ? "cheer" : work || pen ? "busy" : known === 0 ? "sleep" : "idle"
  const petLine =
    mood === "cheer"
      ? "got it!"
      : mood === "busy"
        ? "on it"
        : mood === "sleep"
          ? "what is now?"
          : known === 4
            ? "all caught up"
            : `${known} of 4 known`

  const openPage = useCallback(
    (id: RowId) => {
      setSelected(id)
      setOpenRow((current) => {
        if (current === id) return null
        if (LANE_ROWS.has(id)) {
          const next = laneById.get(id)
          setNowName(next && next.kind !== "empty" ? next.name : "")
        }
        return id
      })
      setToast("")
    },
    [laneById],
  )

  function walk(step: number) {
    const at = ROWS.findIndex((row) => row.id === selected)
    const next = ROWS[(at + step + ROWS.length) % ROWS.length].id
    setSelected(next)
    if (openRow) openPage(next)
  }

  /** Still: the lane's current value continues through this minute. */
  function still() {
    if (!LANE_ROWS.has(selected)) return
    const current = laneById.get(selected)
    if (!current || current.kind === "empty") {
      setToast("Nothing to keep yet. Press Enter to set it.")
      return
    }
    const wrote = applyScopeNowUpdate(selected, current.name, new Date(), "open")
    setToast(wrote ? `${current.scopeName}: still ${current.name}.` : "Could not save that.")
  }

  function clickMetrics() {
    rootRef.current?.querySelector<HTMLButtonElement>(".pap-metrics")?.click()
  }

  function onKey(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (isEditable(event.target)) return
    // Keys that belong to a control in the page (buttons, options) stay with it,
    // except the d-pad and digits.
    const k = event.key
    if (k === "ArrowDown") walk(1)
    else if (k === "ArrowUp") walk(-1)
    else if (k === "ArrowLeft") onPane("tracking")
    else if (k === "ArrowRight") onPane("plan")
    else if (k === "Enter" && !(event.target instanceof HTMLButtonElement && !event.target.dataset.papRow)) openPage(selected)
    else if (/^[0-9]$/.test(k)) {
      const row = ROWS.find((item) => item.key === k)
      if (row) openPage(row.id)
    } else if (k === "s" || k === "S") still()
    else if (k === "m" || k === "M") clickMetrics()
    else return
    event.preventDefault()
  }

  // Esc closes the page before the dialog. Radix listens on document in the
  // capture phase, so this listens on window, which comes first.
  useEffect(() => {
    if (!openRow) return
    function onEsc(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      const root = rootRef.current
      const target = event.target
      // Only when focus is in the clamshell. A dialog stacked on top keeps its Esc.
      if (!root || !(target instanceof Node) || !root.contains(target)) return
      // An open pen list inside the page closes itself first.
      if (root.querySelector('.pap-page [role="listbox"]')) return
      event.stopPropagation()
      event.preventDefault()
      setOpenRow(null)
      root.focus()
    }
    window.addEventListener("keydown", onEsc, true)
    return () => window.removeEventListener("keydown", onEsc, true)
  }, [openRow])

  const selectedRow = ROWS.find((row) => row.id === selected) ?? ROWS[0]
  const stillReady = LANE_ROWS.has(selected) && (laneById.get(selected)?.kind ?? "empty") !== "empty"
  const now = new Date(tick)

  return (
    <section
      ref={rootRef}
      className="pap"
      aria-label="Current moment"
      data-testid="htk-current-moment"
      data-pap-page-open={openRow ? "true" : "false"}
      tabIndex={-1}
      onKeyDown={onKey}
    >
      <div className="pap-lid">
        <div className="pap-lcd">
          <div className="pap-tabs" role="tablist" aria-label="Now">
            <span className="pap-tab is-static" aria-hidden>
              Now
            </span>
            {(["tracking", "plan"] as const).map((id) => (
              <button
                key={id}
                type="button" data-no95
                role="tab"
                id={`htk-tab-${id}`}
                aria-selected={pane === id}
                aria-controls="htk-panel"
                className="pap-tab"
                onClick={() => onPane(id)}
              >
                {id === "tracking" ? "Tracking" : "Plan"}
              </button>
            ))}
            <span className="pap-tabs-fill" />
            <LcdPet mood={mood} line={petLine} />
          </div>

          <div className="pap-title">
            <b>NOW {clockLabel(now)}</b>
            <span>{dateLabel(now)}</span>
            <span>
              {known} of 4 known · {pane === "plan" ? "upcoming" : "recent"}
            </span>
          </div>

          <div className="pap-strip">
            <div>
              day 8 ─ 24 · now {clockLabel(now)}
              <div className="pap-bar" aria-hidden>
                {bar.map((cell, i) => (
                  <i key={i} className={cell} />
                ))}
              </div>
              {untrackedCells > 0 ? `${untrackedCells * 30} min of today not tracked yet` : "today tracked so far"}
            </div>
            <div>
              lanes
              <div className="pap-bar pap-bar-4" aria-hidden>
                {lanes.map((item) => (
                  <i key={item.scopeId} className={item.kind === "current" ? "f" : item.kind === "last" ? "h" : ""} />
                ))}
              </div>
              {lanes.map((item) => item.scopeName.slice(0, 3).toLowerCase()).join(" · ")}
            </div>
            <div>
              clocks
              <div className="pap-bar pap-bar-2" aria-hidden>
                <i className={work ? (isSessionPaused(work) ? "h" : "f") : ""} />
                <i className={pen ? (isSessionPaused(pen) ? "h" : "f") : ""} />
              </div>
              {work || pen ? `${[work, pen].filter(Boolean).length} running` : "none running"}
            </div>
          </div>

          <div className="pap-table" role="list" aria-label="What is true now">
            <div className="pap-thead" aria-hidden>
              <span>#</span>
              <span>row</span>
              <span>now</span>
              <span>when</span>
              <span>n</span>
            </div>
            {ROWS.map((row) => {
              const view = viewOf(row.id)
              const lane = LANE_ROWS.has(row.id)
              return (
                <button
                  key={row.id}
                  type="button" data-no95
                  role="listitem"
                  className="pap-row htk-lane"
                  data-pap-row={row.id}
                  data-kind={lane ? laneById.get(row.id)?.kind : undefined}
                  data-testid={lane ? `htk-lane-${row.id}` : `pap-row-${row.id}`}
                  aria-current={selected === row.id ? "true" : undefined}
                  aria-expanded={openRow === row.id}
                  onClick={() => openPage(row.id)}
                >
                  <span className="pap-num">{row.key}</span>
                  <span className="pap-name">
                    <span className={`pap-dot${view.lit ? " is-lit" : ""}`} aria-hidden />
                    {row.label}
                  </span>
                  <span className="pap-val">
                    <EstMark estimated={view.estimated}>{view.value}</EstMark>
                  </span>
                  <span className="pap-when">
                    {view.when ? <EstMark estimated={view.estimated}>{view.when}</EstMark> : null}
                  </span>
                  <span className="pap-count">{view.count ? view.count : ""}</span>
                </button>
              )
            })}
          </div>

          {openRow ? (
            <div className="pap-page" aria-label={`${ROWS.find((row) => row.id === openRow)?.label} page`}>
              <div className="pap-page-head">
                <span>▸ {ROWS.find((row) => row.id === openRow)?.label.toUpperCase()}</span>
                <span>esc closes</span>
              </div>
              {openRow === "work" ? (
                <div className="htk-working trk95" data-testid="htk-working-now">
                  <WorkingNowStrip />
                </div>
              ) : openRow === "pen" ? (
                <div className="htk-working trk95">
                  <PenColorNowStrip scopeId="activity" />
                </div>
              ) : lane ? (
                <div className="htk-state-panel">
                  <UpdateState lane={lane} today={today} nowName={nowName} onName={setNowName} />
                </div>
              ) : openRow === "intake" ? (
                <div className="trk95 trk-logbook htk-logs">
                  <NowIntake dayKey={today} />
                </div>
              ) : (
                <div className="trk95 trk-logbook htk-logs">
                  <NowLogList
                    dayKey={today}
                    list={openRow as "event" | "note" | "thought"}
                    {...NOW_LOG_LISTS[openRow as "event" | "note" | "thought"]}
                  />
                </div>
              )}
            </div>
          ) : null}

          <div className="pap-foot">
            <span>{toast || "↑↓ walk · 1–0 jump · enter open · s still · m metrics"}</span>
            <span>
              {logRows.intake.length} intake · {logRows.event.length} events · {logRows.note.length + logRows.thought.length} notes
            </span>
          </div>
        </div>
        <div className="pap-brandline">
          <span>brain2 · personal now dictionary</span>
          <span>NW-2026</span>
        </div>
      </div>

      <div className="pap-hinge" aria-hidden />

      <div className="pap-deck">
        <div className="pap-grille" aria-hidden>
          {Array.from({ length: 48 }, (_, i) => (
            <i key={i} />
          ))}
        </div>

        <div className="pap-keys">
          <div className="pap-legend">row</div>
          <div className="pap-rank pap-r5">
            {ROWS.map((row) => (
              <button
                key={row.id}
                type="button" data-no95
                className={`pap-cap pap-latch${selected === row.id ? " is-on" : ""}`}
                aria-label={`Select ${row.label}`}
                aria-pressed={selected === row.id}
                onClick={() => openPage(row.id)}
              >
                <small>{row.key}</small>
                {row.short}
              </button>
            ))}
          </div>
          <div className="pap-legend">selected row · {selectedRow.label.toLowerCase()}</div>
          <div className="pap-rank pap-r4">
            <button type="button" data-no95 className="pap-cap is-primary" onClick={() => openPage(selected)}>
              <small>enter</small>
              {openRow === selected ? "Close" : "Open"}
            </button>
            <button
              type="button" data-no95
              className="pap-cap pap-sea"
              onClick={still}
              disabled={!stillReady}
              title="Keep this lane's value through now"
            >
              <small>s</small>
              Still
            </button>
            <MetricLoggerButton className="pap-cap pap-corn pap-metrics htk-metrics" />
            <button type="button" data-no95 className="pap-cap is-mod" onClick={() => setOpenRow(null)} disabled={!openRow}>
              <small>esc</small>
              Close page
            </button>
          </div>
        </div>

        <div className="pap-side">
          <div className="pap-dpad" role="group" aria-label="D-pad">
            <span />
            <button type="button" data-no95 className="pap-cap is-mod" aria-label="Previous row" onClick={() => walk(-1)}>
              ▲
            </button>
            <span />
            <button type="button" data-no95 className="pap-cap is-mod" aria-label="Tracking" onClick={() => onPane("tracking")}>
              ◀
            </button>
            <button type="button" data-no95 className="pap-cap pap-ok" aria-label="Open selected row" onClick={() => openPage(selected)}>
              OK
            </button>
            <button type="button" data-no95 className="pap-cap is-mod" aria-label="Plan" onClick={() => onPane("plan")}>
              ▶
            </button>
            <span />
            <button type="button" data-no95 className="pap-cap is-mod" aria-label="Next row" onClick={() => walk(1)}>
              ▼
            </button>
            <span />
          </div>
          <div className="pap-stylus" aria-hidden />
        </div>
      </div>
    </section>
  )
}
