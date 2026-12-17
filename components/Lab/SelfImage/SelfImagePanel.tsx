/**
 * components/Lab/SelfImage/SelfImagePanel.tsx — The Self-image by Me and face, over one day's Stream
 *
 * Slices S1 and S2 of `docs/BRAIN_MODEL_PLAN.md`. Top: every self-claim, rows by Me (material, each social
 * circle, spiritual), strongest first with their order, seen span, sources, and evidence count. Proposed claims are
 * marked. Face chips (told, shown, lived, unsaid, charged) are filters over each claim's sources (M1b,
 * `lib/modas/sources.ts`); a claim can pass several. Unsaid claims show only when that chip is picked (§17). Bottom: the Stream
 * for a day (`streamOf`), every source in one shape, with the address a claim cites. Faces say where a
 * belief came from; they never label you, and the unsaid face is never called anything else on screen.
 * `whole` is no longer a face (M1b).
 * Middle: open loops (S3) by kind, read from the last `LOOP_WINDOW_DAYS` of the Stream (`LoopsSheet.tsx`).
 * The Stream line marks a source `quiet` or `off` against its usual (the heartbeat, law 12).
 * Chats are pulled from the hub while this view is open (`useBimChatSync`), as BIM does.
 * Each claim has Right / Wrong keys, and the Corrections sheet lists what you corrected, closed claims, and topics
 * off limits (S4, `lib/correct/`).
 * The Calendar source (S14) has its own switch, off until turned on (`useStreamSourcesStore`). On, calendar events
 * join the Stream and the heartbeat, and "Read calendar" places the Calendar reader's proposed claims on the board.
 * Under the claims, the blind map (S11, `BlindMapSheet.tsx`): coverage by Me and face, and gaps in days per source,
 * from the same items and Stream range the loops read.
 * The Gardener sheet (S8, `lib/gardener/`) holds its switches and the card of tidy-ups.
 * The math sheet (M0, `MathSheet.tsx`) opens from a claim's Math key or "Show the math", and starts open when
 * Settings → Show the math is on. Strengths on the board use the person's half-life and K settings.
 * The Sensors sheet (M4, `SensorsSheet.tsx`) lists every sensor with its switch, weights, counts and math.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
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
import { heartbeat, streamCounts, streamOf, streamRange, type StreamSource } from "@/lib/stream/stream"
import { readLoops } from "@/lib/open-loops/loops"
import { decisionsFrom } from "@/lib/open-loops/keep"
import { LOOP_WINDOW_DAYS } from "@/lib/open-loops/run"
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

/** The readers that write claims, each with its switch (law 10). */
function Readers() {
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
      <button type="button" className="lf-key is-small" disabled={!told} onClick={() => setRan(runLine(placeToldFromLines(allBimLines())))}>
        Read past chat
      </button>
      {ran ? <span className="lf-dim lf-small">{ran}</span> : null}
    </div>
  )
}

/** The Calendar source (S14): one switch for its Stream rows and its reader, off until turned on. */
function CalendarSource() {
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
      <button type="button" className="lf-key is-small" disabled={!on} onClick={() => setRan(calendarRunLine(placeCalendarClaims()))}>
        Read calendar
      </button>
      {ran ? <span className="lf-dim lf-small">{ran}</span> : null}
    </div>
  )
}

function ClaimCell({ claims, onMath }: { claims: BoardClaim[]; onMath: (id: string) => void }) {
  if (!claims.length) return <span className="si-none">·</span>
  return (
    <ul className="si-claims">
      {claims.map((c) => (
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
      <button type="button" className="lf-key is-small" aria-pressed={on === "all"} onClick={() => onPick("all")}>
        {`All ${counts.all}`}
      </button>
      {FACES.map((f) => (
        <button key={f} type="button" className="lf-key is-small" aria-pressed={on === f} title={FACE_NOTE[f]} onClick={() => onPick(f)}>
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

function SelfImageBody() {
  // BIM chats live on the hub; pull them as BIM does, so the Stream has every chat line.
  useBimChatSync()
  const tasks = useTaskStore((s) => s.tasks)
  const entries = useTimeTrackingStore((s) => s.entries)
  const scopes = useTimeTrackingStore((s) => s.scopes)
  const events = useIngestStore((s) => s.events)
  const statements = useBudgetStore((s) => s.statements)
  const calendarOn = useStreamSourcesStore((s) => s.calendar)
  const calendarEvents = useEventStore((s) => s.events)
  const calendar = calendarOn ? calendarEvents : undefined
  const openLines = useBimChatStore((s) => s.lines)
  const past = useBimChatStore((s) => s.past)
  const [day, setDay] = useState(() => formatLocalDateKey(new Date()))

  const claims = useMemo(() => tasks.filter((t) => t.type === CLAIM_TYPE_ID), [tasks])
  // The `self` moda is seeded on first read, so an empty vault shows an empty page of you.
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
  const openMath = (id: string | null) => {
    setMathClaim(id)
    setMathOpen(true)
  }

  const rows = useMemo(
    () => streamOf(day, { chat: allBimLines(), ingest: events, activity: allItemActivity(), entries, scopes, items: tasks, statements, calendar }),
    // Chat lines come from the store state; the two slices are listed so a new line redraws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, events, entries, scopes, tasks, statements, calendar, openLines, past],
  )
  const counts = streamCounts(rows)

  // One pass over the stores for the loop window; today's heartbeat comes from the same read.
  const range = useMemo(() => {
    const now = new Date()
    const to = formatLocalDateKey(now)
    const from = shiftDay(to, -LOOP_WINDOW_DAYS) ?? to
    return streamRange(from, to, { chat: allBimLines(), ingest: events, activity: allItemActivity(), entries, scopes, items: tasks, statements, calendar })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, entries, scopes, tasks, statements, calendar, openLines, past])
  // Your decisions live on self-claims, so a key press redraws through `tasks`.
  const [, redraw] = useState(0)
  const loops = useMemo(() => readLoops([...range.values()].flat(), new Date(), decisionsFrom(tasks)), [range, tasks])
  // Stream address → row text, so the math sheet quotes the row a claim stands on.
  const rowText = useMemo(() => {
    const out = new Map<string, string>()
    for (const list of range.values()) for (const r of list) out.set(r.address, r.text)
    return out
  }, [range])
  const beats = useMemo(() => {
    const out = new Map<StreamSource, string>()
    for (const b of heartbeat(range)) if (b.day === day && b.state !== "on") out.set(b.source, b.state)
    return out
  }, [range, day])

  return (
    <div className="lf-body si-body">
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
        <ModaPicker modas={modas} on={onModa} onPick={setModaKey} />
        <Readers />
        <CalendarSource />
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
              <tbody>
                {board.map((row) => (
                  <tr key={row.me}>
                    <th scope="row">{meLabel(row.me)}</th>
                    <td>
                      <ClaimCell claims={rowClaims(row, face)} onMath={openMath} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="lf-empty">
            <b>{modaTitle ? `Nothing about ${modaTitle} yet.` : "No self-claims yet."}</b>
            Claims come from readers of the Stream below and from what you tell BIM. Each one shows its reasons, when it
            was seen, and how strong the evidence is.
          </div>
        )}
      </Sheet>

      {mathOpen ? (
        <MathSheet items={claims} sources={tasks} settings={math} rows={rowText} pickedId={mathClaim} onPick={setMathClaim} onClose={() => setMathOpen(false)} />
      ) : null}

      <BlindMapSheet items={tasks} byDay={range} />
      <EpisodesSheet />
      <ChargeSheet items={tasks} byDay={range} loops={loops} />
      <SelvesSheet items={tasks} byDay={range} />
      <RunningSelfSheet />
      <SensorsSheet items={tasks} />

      <Sheet k="Corrections"aside="what you said was wrong, changed, scoped, or off limits">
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

      <Sheet k="Open loops" aside={`${loops.filter((l) => l.status === "open").length} open · last ${LOOP_WINDOW_DAYS} days`}>
        <LoopsSheetBody loops={loops} onDecide={() => redraw((n) => n + 1)} />
      </Sheet>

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
    </div>
  )
}
