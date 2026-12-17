/**
 * components/Lab/SelfImage/SelfImagePanel.tsx — The Self-image, one section at a time
 *
 * Picture opens first: claims by Me (material, each person, spiritual), proposed rows first, face chips as filters.
 * Record, Shape, and Night stay unmounted until opened, and the span read runs after paint. That is what keeps the
 * page answering: the old stack built 120 days of Stream and every sheet on the first paint, then again on each
 * chat pull.
 * The Read strip (30 days, 120, 6 months, 1 year, all time, or two dates) is the window for Read chat, Read
 * calendar, the day's place in the record, open loops, the blind map, episodes, charge, and the Mirror. Chat in
 * that window is included. Faces say where a claim came from; they never label you.
 */
"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Plate, Sheet } from "@/components/Lab/LabFrame"
import { useBimChatSync } from "@/lib/bim-chat-sync/sync"
import { formatLocalDateKey } from "@/lib/date-utils"
import { allItemActivity } from "@/lib/item-activity"
import { allBimLines, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useBudgetStore } from "@/lib/budget-store"
import { useEventStore } from "@/lib/event-store"
import { useStreamSourcesStore } from "@/lib/stream/sources-store"
import { placeCalendarClaims, type CalendarRunCount } from "@/lib/modas/self-image/calendar-run"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { CLAIM_TYPE_ID, FACES, type Face } from "@/lib/modas/claim-type"
import { claimsOfModa, meCircle, meRoot, selfImageBoard, type BoardClaim, type BoardRow } from "@/lib/modas/claim"
import { listModas, SELF, type Moda } from "@/lib/modas/moda-type"
import { ensureSelfModa } from "@/lib/modas/moda-run"
import { shiftDay } from "@/lib/graph/vault-graph"
import { heartbeat, streamCounts, streamOf, streamRange, type StreamRow, type StreamSource, type StreamVault } from "@/lib/stream/stream"
import { readLoops } from "@/lib/open-loops/loops"
import { decisionsFrom } from "@/lib/open-loops/keep"
import { LoopsSheetBody } from "./LoopsSheet"
import { CorrectionsSheetBody } from "./CorrectionsSheet"
import { BlindMapSheet } from "./BlindMapSheet"
import { GardenerSheetBody } from "./GardenerSheet"
import { SleepSheetBody } from "./SleepSheet"
import { WritersSheetBody } from "./WritersSheet"
import { HunchesSheetBody } from "./HunchesSheet"
import { ReviewerSheetBody } from "./ReviewerSheet"
import { MathSheet } from "./MathSheet"
import { useClaimMathSettings } from "@/lib/modas/math-settings"
import { useTodoPrefs } from "@/components/Home/ToDo/todo-prefs"
import { EpisodesSheet } from "./EpisodesSheet"
import { ChargeSheet } from "./ChargeSheet"
import { SelvesSheet } from "./SelvesSheet"
import { RunningSelfSheet } from "./RunningSelfSheet"
import { SensorsSheet } from "./SensorsSheet"
import { markClaim } from "@/lib/correct/apply"
import { placeToldFromLines, useSelfImageReadersStore, type ToldRunCount } from "@/lib/modas/self-image/told-run"
import { earliestChatDay, inSpan, SPAN_PRESETS, spanBounds, type SpanId } from "./read-span"
import "./self-image.css"

const FACE_LABEL: Record<Face, string> = {
  told: "Told",
  shown: "Shown",
  lived: "Lived",
  unsaid: "Unsaid",
  charged: "Charged",
}

const FACE_NOTE: Record<Face, string> = {
  told: "You said it",
  shown: "What you show others",
  lived: "What the record counts",
  unsaid: "Lived, never told",
  charged: "Where the feeling is",
}

const SOURCE_LABEL: Record<StreamSource, string> = {
  chat: "said",
  ingest: "hub",
  text: "texts",
  spend: "spends",
  block: "blocks",
  activity: "edits",
  item: "items",
  calendar: "calendar",
}

function meLabel(me: string): string {
  const root = meRoot(me)
  if (root === "social") return `Social · ${meCircle(me) ?? "everyone"}`
  return root === "material" ? "Material" : "Spiritual"
}

function clock(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

function span(c: BoardClaim): string {
  if (c.seenFirst && c.seenLast && c.seenFirst !== c.seenLast) return `${c.seenFirst} → ${c.seenLast}`
  return c.seenLast ?? c.seenFirst ?? "undated"
}

function runLine(c: ToldRunCount): string {
  if (!c.read) return "No told lines found in chat on this device."
  const parts = [`${c.placed} new`, `${c.fed} fed`, `${c.same} already held`]
  if (c.tombstone) parts.push(`${c.tombstone} rejected before`)
  if (c.refused) parts.push(`${c.refused} refused`)
  return `${c.read} told ${c.read === 1 ? "line" : "lines"}: ${parts.join(", ")}.`
}

function calendarRunLine(c: CalendarRunCount | null): string {
  if (!c) return "Calendar is off."
  if (!c.read) return "No routine, people or plan in the calendar yet."
  const parts = [`${c.placed} new`, `${c.fed} fed`, `${c.same} already held`]
  if (c.tombstone) parts.push(`${c.tombstone} rejected before`)
  if (c.refused) parts.push(`${c.refused} refused`)
  return `${c.read} calendar ${c.read === 1 ? "claim" : "claims"}: ${parts.join(", ")}. New ones are proposed.`
}

/** The readers that write claims, each with its switch (law 10). Chat is limited to the span. */
function Readers({ from, to }: { from: string; to: string }) {
  const told = useSelfImageReadersStore((s) => s.told)
  const setTold = useSelfImageReadersStore((s) => s.setTold)
  const [ran, setRan] = useState<string | null>(null)
  return (
    <div className="lf-row si-readers">
      <label className="lf-switch">
        <input type="checkbox" checked={told} onChange={(e) => setTold(e.target.checked)} />
        <span>
          <b>Told reader</b>
          <span className="lf-dim"> · {"\u201cI love …\u201d, \u201cI value …\u201d, \u201cI always …\u201d"} said in BIM chat become told claims, citing the line.</span>
        </span>
      </label>
      <button
        type="button"
        className="lf-key is-small"
        disabled={!told}
        onClick={() => setRan(runLine(placeToldFromLines(allBimLines().filter((l) => inSpan(l.at, from, to)))))}
      >
        Read chat
      </button>
      {ran ? <span className="lf-dim lf-small">{ran}</span> : null}
    </div>
  )
}

/** The Calendar source (S14): one switch for its Stream rows and its reader, off until turned on. */
function CalendarSource({ from }: { from: string }) {
  const on = useStreamSourcesStore((s) => s.calendar)
  const setOn = useStreamSourcesStore((s) => s.setCalendar)
  const [ran, setRan] = useState<string | null>(null)
  return (
    <div className="lf-row si-readers">
      <label className="lf-switch">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>
          <b>Calendar source</b>
          <span className="lf-dim"> · Calendar events join the Stream; routines, people seen, and plans ahead become proposed claims, citing their days.</span>
        </span>
      </label>
      <button type="button" className="lf-key is-small" disabled={!on} onClick={() => setRan(calendarRunLine(placeCalendarClaims(new Date(), from)))}>
        Read calendar
      </button>
      {ran ? <span className="lf-dim lf-small">{ran}</span> : null}
    </div>
  )
}

function ClaimCell({ claims, onMath }: { claims: BoardClaim[]; onMath: (id: string) => void }) {
  if (!claims.length) return <span className="si-none">·</span>
  const ordered = [...claims].sort((a, b) => (a.status === "proposed" ? 0 : 1) - (b.status === "proposed" ? 0 : 1) || b.strength - a.strength)
  return (
    <ul className="si-claims">
      {ordered.map((c) => (
        <li key={c.id} className={c.status === "proposed" ? "is-proposed" : undefined} title={c.recheck ? `${c.text}\n${c.recheck}` : c.text}>
          <span className="si-bar" style={{ width: `${Math.round(Math.abs(c.strength - 0.5) * 200)}%` }} aria-hidden />
          <span className="si-text">{c.title}</span>
          <span className="si-meta">
            {c.order} · {c.kind}
            {c.sources.length ? ` · from ${c.sources.join(", ")}` : ""}
            {c.index !== "always" ? ` · in ${c.index}` : ""} · {span(c)} · {c.evidence.length} {c.evidence.length === 1 ? "reason" : "reasons"} ·{" "}
            {c.strength.toFixed(2)}
            {c.status === "proposed" ? " · proposed" : ""}
            {c.recheck ? " · to recheck" : ""}
            {c.tier === "private" ? " · private" : ""}
          </span>
          {/* Right / Wrong (§11): Right holds it, Wrong makes it a tombstone and rechecks what stands on it. One undo each. */}
          <span className="lf-row si-keys">
            {c.status === "proposed" ? (
              <button type="button" className="lf-key is-small" onClick={() => markClaim(c.id, "right")}>
                Right
              </button>
            ) : null}
            <button type="button" className="lf-key is-small" onClick={() => markClaim(c.id, "wrong")}>
              Wrong
            </button>
            <button type="button" className="lf-key is-small" title="Show the math behind this strength" onClick={() => onMath(c.id)}>
              Math
            </button>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** All, or one face. A face is a filter over sources (M1b), not a column a claim is filed in. */
type FaceFilter = Face | "all"

/** Face chips: pick one to see only the claims that pass it, with a count of how many do. */
function FaceChips({ on, counts, onPick }: { on: FaceFilter; counts: Record<FaceFilter, number>; onPick: (f: FaceFilter) => void }) {
  return (
    <div className="lf-row si-faces" role="group" aria-label="Filter by face">
      <button type="button" className={`lf-key is-small${on === "all" ? " is-go" : ""}`} aria-pressed={on === "all"} onClick={() => onPick("all")}>
        {`All ${counts.all}`}
      </button>
      {FACES.map((f) => (
        <button key={f} type="button" className={`lf-key is-small${on === f ? " is-go" : ""}`} aria-pressed={on === f} title={FACE_NOTE[f]} onClick={() => onPick(f)}>
          {`${FACE_LABEL[f]} ${counts[f]}`}
        </button>
      ))}
    </div>
  )
}

/** The claims a row shows under a filter. All leaves unsaid-only claims in: they are lived claims first. */
function rowClaims(row: BoardRow, face: FaceFilter): BoardClaim[] {
  return face === "all" ? row.all : row.faces[face]
}

/**
 * Whose page the board shows (M2): you first, then each subject Brain2 holds a page for. Hidden while you are the
 * only one. The word "moda" stays out of the UI.
 */
function ModaPicker({ modas, on, onPick }: { modas: readonly Moda[]; on: string; onPick: (key: string) => void }) {
  if (modas.length < 2) return null
  return (
    <div className="lf-row si-modas" role="group" aria-label="What Brain2 knows about">
      {modas.map((m) => {
        const key = m.kind === "self" ? SELF : m.id
        return (
          <button key={m.id} type="button" className="lf-key is-small" aria-pressed={on === key} onClick={() => onPick(key)}>
            {m.kind === "self" ? "You" : m.title}
          </button>
        )
      })}
    </div>
  )
}

/** Stores and today's date are the browser's, so nothing renders on the server. */
export function SelfImagePanel() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted ? <SelfImageBody /> : <div className="lf-body si-body" />
}

const SECTIONS = [
  { id: "picture", label: "Picture", note: "Claims by what they concern. A dashed row is still proposed." },
  { id: "record", label: "Record", note: "One day of the record, and open loops across the span. Chat is included." },
  { id: "shape", label: "Shape", note: "Coverage, episodes, charge, selves, and the running self, over the span." },
  { id: "night", label: "Night", note: "Corrections, and what runs after you stop: gardener, sleep, writers, hunches, reviewer, sensors." },
] as const

type SectionId = (typeof SECTIONS)[number]["id"]

const ME_BANDS = [
  { root: "material", label: "Material" },
  { root: "social", label: "People" },
  { root: "spiritual", label: "Spiritual" },
] as const

interface SpanPack {
  key: string
  vault: StreamVault
  range: Map<string, StreamRow[]>
}

function readVault(): StreamVault {
  const time = useTimeTrackingStore.getState()
  const calendarOn = useStreamSourcesStore.getState().calendar
  return {
    chat: allBimLines(),
    ingest: useIngestStore.getState().events,
    activity: allItemActivity(),
    entries: time.entries,
    scopes: time.scopes,
    items: useTaskStore.getState().tasks,
    statements: useBudgetStore.getState().statements,
    calendar: calendarOn ? useEventStore.getState().events : undefined,
  }
}

/**
 * The long read. It stays off the Picture, and it runs after paint so the page can answer a click first.
 * Chat length is the subscription, not the line arrays: a hub pull that changes nothing does not read again.
 */
function SpanRead({ from, to, children }: { from: string; to: string; children: (pack: SpanPack) => ReactNode }) {
  const chatN = useBimChatStore((s) => s.lines.length)
  const pastN = useBimChatStore((s) => s.past.length)
  const tail = useBimChatStore((s) => s.lines[s.lines.length - 1]?.id ?? "")
  const eventsN = useIngestStore((s) => s.events.length)
  const entriesN = useTimeTrackingStore((s) => s.entries.length)
  const tasksN = useTaskStore((s) => s.tasks.length)
  const statementsN = useBudgetStore((s) => s.statements.length)
  const calendarOn = useStreamSourcesStore((s) => s.calendar)
  const calendarN = useEventStore((s) => s.events.length)
  const key = `${from}|${to}|${chatN}|${pastN}|${tail}|${eventsN}|${entriesN}|${tasksN}|${statementsN}|${calendarOn}|${calendarN}`
  const [pack, setPack] = useState<SpanPack | null>(null)
  useEffect(() => {
    let gone = false
    const id = window.setTimeout(() => {
      const vault = readVault()
      if (!gone) setPack({ key, vault, range: streamRange(from, to, vault) })
    }, 0)
    return () => {
      gone = true
      window.clearTimeout(id)
    }
  }, [key, from, to])
  const live = pack?.key === key ? pack : null
  if (!live) return <p className="lf-dim lf-small">Reading {from} → {to}, including chat.</p>
  return children(live)
}

function Picture({
  board,
  face,
  faceCounts,
  setFace,
  onMath,
}: {
  board: BoardRow[]
  face: FaceFilter
  faceCounts: Record<FaceFilter, number>
  setFace: (f: FaceFilter) => void
  onMath: (id: string) => void
}) {
  const bands = ME_BANDS.map((b) => ({ ...b, rows: board.filter((r) => (meRoot(r.me) ?? "spiritual") === b.root) })).filter((b) => b.rows.length)
  return (
    <>
      <p className="lf-dim lf-small si-legend">{face === "all" ? "Material, people, and spiritual. A face is where a claim came from." : FACE_NOTE[face]}</p>
      {board.length ? <FaceChips on={face} counts={faceCounts} onPick={setFace} /> : null}
      {board.length ? (
        <div className="si-scroll">
          <table className="lf-table si-board">
            <thead>
              <tr>
                <th>Me</th>
                <th title={face === "all" ? undefined : FACE_NOTE[face]}>{face === "all" ? "Claims" : FACE_LABEL[face]}</th>
              </tr>
            </thead>
            {bands.map((band) => (
              <tbody key={band.root}>
                <tr className="si-band">
                  <th colSpan={2} scope="colgroup">
                    {band.label}
                  </th>
                </tr>
                {band.rows.map((row) => (
                  <tr key={row.me}>
                    <th scope="row">{band.root === "social" ? meLabel(row.me) : ""}</th>
                    <td>
                      <ClaimCell claims={rowClaims(row, face)} onMath={onMath} />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      ) : null}
    </>
  )
}

function RecordView({ pack, tasks, label }: { pack: SpanPack; tasks: ReturnType<typeof useTaskStore.getState>["tasks"]; label: string }) {
  const [day, setDay] = useState(() => formatLocalDateKey(new Date()))
  const [, redraw] = useState(0)
  const rows = useMemo(() => streamOf(day, pack.vault), [day, pack])
  const counts = streamCounts(rows)
  const beats = useMemo(() => {
    const out = new Map<StreamSource, string>()
    for (const b of heartbeat(pack.range)) if (b.day === day && b.state !== "on") out.set(b.source, b.state)
    return out
  }, [pack, day])
  const loops = useMemo(() => readLoops([...pack.range.values()].flat(), new Date(), decisionsFrom(tasks)), [pack, tasks])
  return (
    <>
      <Sheet
        k="Stream"
        aside={
          <span className="lf-row">
            <button type="button" className="lf-key is-small" onClick={() => setDay((d) => shiftDay(d, -1) ?? d)}>
              Prev
            </button>
            <input className="si-day" type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" />
            <button type="button" className="lf-key is-small" onClick={() => setDay((d) => shiftDay(d, 1) ?? d)}>
              Next
            </button>
          </span>
        }
      >
        <p className="lf-dim lf-small si-counts">
          {rows.length} rows ·{" "}
          {(Object.keys(SOURCE_LABEL) as StreamSource[])
            .map((s) => `${counts[s]} ${SOURCE_LABEL[s]}${beats.has(s) ? ` (${beats.get(s)})` : ""}`)
            .join(" · ")}
        </p>
        {rows.length ? (
          <div className="si-scroll si-stream">
            <table className="lf-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Source</th>
                  <th>Order</th>
                  <th>Row</th>
                  <th>Address</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="si-num">
                      {clock(r.at)}
                      {r.endMin != null && r.startMin != null ? `–${String(Math.floor(r.endMin / 60)).padStart(2, "0")}:${String(r.endMin % 60).padStart(2, "0")}` : ""}
                    </td>
                    <td>
                      <span className="lf-chip">{SOURCE_LABEL[r.source]}</span>
                    </td>
                    <td className="lf-dim">{r.order}</td>
                    <td>
                      {r.text}
                      {r.kind ? <span className="lf-dim lf-small"> · {r.kind}</span> : null}
                    </td>
                    <td className="lf-dim lf-small si-addr">{r.address}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="lf-empty">
            <b>Nothing on {day}.</b>
            No chat lines, texts, blocks, or edits that day.
          </div>
        )}
      </Sheet>
      <Sheet k="Open loops" aside={`${loops.filter((l) => l.status === "open").length} open · ${label}`}>
        <LoopsSheetBody loops={loops} onDecide={() => redraw((n) => n + 1)} />
      </Sheet>
    </>
  )
}

function ShapeView({ pack, tasks, label }: { pack: SpanPack; tasks: ReturnType<typeof useTaskStore.getState>["tasks"]; label: string }) {
  const days = useMemo(() => [...pack.range.keys()], [pack])
  const loops = useMemo(() => readLoops([...pack.range.values()].flat(), new Date(), decisionsFrom(tasks)), [pack, tasks])
  return (
    <>
      <BlindMapSheet items={tasks} byDay={pack.range} />
      <EpisodesSheet byDay={pack.range} />
      <ChargeSheet items={tasks} byDay={pack.range} loops={loops} />
      <SelvesSheet items={tasks} byDay={pack.range} days={days} spanLabel={label} />
      <RunningSelfSheet />
    </>
  )
}

function NightView({ claims, tasks }: { claims: ReturnType<typeof useTaskStore.getState>["tasks"]; tasks: ReturnType<typeof useTaskStore.getState>["tasks"] }) {
  return (
    <>
      <Sheet k="Corrections" aside="what you said was wrong, changed, scoped, or off limits">
        <CorrectionsSheetBody items={claims} />
      </Sheet>
      <Sheet k="Gardener" aside="one card of tidy-ups each morning · accept all or open any">
        <GardenerSheetBody />
      </Sheet>
      <Sheet k="Sleep" aside="the night as stages · one report, model calls and cost per stage">
        <SleepSheetBody />
      </Sheet>
      <Sheet k="Writers" aside="each BIMBY's track record · the tripwire · undo a run">
        <WritersSheetBody />
      </Sheet>
      <Sheet k="Hunches" aside="thin patterns, counted · never filed until you say yes">
        <HunchesSheetBody />
      </Sheet>
      <Sheet k="Reviewer" aside="Claude reads each day and week whole · hunches and questions to answer">
        <ReviewerSheetBody />
      </Sheet>
      <SensorsSheet items={tasks} />
    </>
  )
}

function SelfImageBody() {
  // BIM chats live on the hub; pull them as BIM does. This does not subscribe, so a pull does not rebuild the picture.
  useBimChatSync()
  const tasks = useTaskStore((s) => s.tasks)
  const claims = useMemo(() => tasks.filter((t) => t.type === CLAIM_TYPE_ID), [tasks])
  useEffect(() => void ensureSelfModa(), [])
  const modas = useMemo(() => listModas(tasks), [tasks])
  const [modaKey, setModaKey] = useState<string>(SELF)
  const onModa = modaKey === SELF || modas.some((m) => m.id === modaKey) ? modaKey : SELF
  const modaClaims = useMemo(() => claimsOfModa(claims, onModa, modas), [claims, onModa, modas])
  const modaTitle = onModa === SELF ? null : (modas.find((m) => m.id === onModa)?.title ?? null)
  const math = useClaimMathSettings()
  const board = useMemo(() => selfImageBoard(modaClaims, new Date(), tasks, math), [modaClaims, tasks, math])
  const [face, setFace] = useState<FaceFilter>("all")
  const faceCounts = useMemo(() => {
    const out = { all: 0, ...Object.fromEntries(FACES.map((f) => [f, 0])) } as Record<FaceFilter, number>
    for (const row of board) {
      out.all += row.all.length
      for (const f of FACES) out[f] += row.faces[f].length
    }
    return out
  }, [board])
  const { showMath } = useTodoPrefs()
  const [mathOpen, setMathOpen] = useState(showMath)
  const [mathClaim, setMathClaim] = useState<string | null>(null)
  const [rowText, setRowText] = useState<Map<string, string>>(() => new Map())
  const openMath = (id: string | null) => {
    setMathClaim(id)
    setMathOpen(true)
  }
  const [section, setSection] = useState<SectionId>("picture")
  const [spanId, setSpanId] = useState<SpanId>("120")
  const [today] = useState(() => formatLocalDateKey(new Date()))
  const [customFrom, setCustomFrom] = useState(() => shiftDay(today, -29) ?? today)
  const [customTo, setCustomTo] = useState(today)
  const bounds = useMemo(() => {
    const earliest = spanId === "all" ? earliestChatDay(allBimLines()) : null
    return spanBounds({ id: spanId, today, customFrom, customTo, earliest })
  }, [spanId, today, customFrom, customTo])
  const chatCount = useMemo(() => allBimLines().filter((l) => inSpan(l.at, bounds.from, bounds.to)).length, [bounds.from, bounds.to])
  useEffect(() => {
    if (!mathOpen) return
    let gone = false
    const id = window.setTimeout(() => {
      const out = new Map<string, string>()
      for (const list of streamRange(bounds.from, bounds.to, readVault()).values()) for (const row of list) out.set(row.address, row.text)
      if (!gone) setRowText(out)
    }, 0)
    return () => {
      gone = true
      window.clearTimeout(id)
    }
  }, [mathOpen, bounds.from, bounds.to])
  const held = board.reduce((n, row) => n + row.all.filter((c) => c.status !== "proposed").length, 0)
  const proposed = board.reduce((n, row) => n + row.all.filter((c) => c.status === "proposed").length, 0)

  return (
    <div className="lf-body si-body">
      <div className="si-span">
        <div className="lf-row si-faces">
          <span className="lf-k">Read</span>
          {SPAN_PRESETS.map((p) => (
            <button key={p.id} type="button" className={`lf-key is-small${spanId === p.id ? " is-go" : ""}`} aria-pressed={spanId === p.id} onClick={() => setSpanId(p.id)}>
              {p.label}
            </button>
          ))}
          {spanId === "dates" ? (
            <>
              <input className="si-day" type="date" value={customFrom} aria-label="From" onChange={(e) => e.target.value && setCustomFrom(e.target.value)} />
              <input className="si-day" type="date" value={customTo} aria-label="To" onChange={(e) => e.target.value && setCustomTo(e.target.value)} />
            </>
          ) : null}
        </div>
        <p className="lf-dim lf-small si-legend">
          {bounds.label} · {chatCount} chat {chatCount === 1 ? "line" : "lines"}
        </p>
        <Readers from={bounds.from} to={bounds.to} />
        <CalendarSource from={bounds.from} />
      </div>

      <nav className="lf-tabs si-sections" aria-label="Self-image sections">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" className={section === s.id ? "is-on" : undefined} aria-pressed={section === s.id} onClick={() => setSection(s.id)}>
            {s.label}
          </button>
        ))}
      </nav>
      <p className="lf-dim lf-small si-legend">{SECTIONS.find((s) => s.id === section)?.note}</p>

      {section === "picture" ? (
        <Sheet
          k="Self-image"
          aside={
            <span className="lf-row">
              <span>{`${modaClaims.length} ${modaClaims.length === 1 ? "claim" : "claims"}${modaTitle ? ` about ${modaTitle}` : ""} · by Me, filtered by face`}</span>
              {!mathOpen ? (
                <button type="button" className="lf-key is-small" onClick={() => openMath(mathClaim)}>
                  Show the math
                </button>
              ) : null}
            </span>
          }
        >
          {board.length ? (
            <Plate lamp={proposed ? "split" : "on"} word={proposed ? `${proposed} waiting` : `${held} held`} sub={`${held} held · ${proposed} proposed`} />
          ) : null}
          <ModaPicker modas={modas} on={onModa} onPick={setModaKey} />
          {board.length ? (
            <Picture board={board} face={face} faceCounts={faceCounts} setFace={setFace} onMath={openMath} />
          ) : (
            <div className="lf-empty">
              <b>{modaTitle ? `Nothing about ${modaTitle} yet.` : "No self-claims yet."}</b>
              Claims come from the readers above and from what you tell BIM. Each one shows its reasons, when it was seen, and how strong the evidence is.
            </div>
          )}
        </Sheet>
      ) : null}

      {mathOpen && section === "picture" ? (
        <MathSheet items={claims} sources={tasks} settings={math} rows={rowText} pickedId={mathClaim} onPick={setMathClaim} onClose={() => setMathOpen(false)} />
      ) : null}

      {section === "record" || section === "shape" ? (
        <SpanRead from={bounds.from} to={bounds.to}>
          {(pack) =>
            section === "record" ? (
              <RecordView pack={pack} tasks={tasks} label={bounds.label} />
            ) : (
              <ShapeView pack={pack} tasks={tasks} label={bounds.label} />
            )
          }
        </SpanRead>
      ) : null}

      {section === "night" ? <NightView claims={claims} tasks={tasks} /> : null}
    </div>
  )
}
