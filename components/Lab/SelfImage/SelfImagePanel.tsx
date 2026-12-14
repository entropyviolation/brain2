/**
 * components/Lab/SelfImage/SelfImagePanel.tsx — The Self-image by Me and face, over one day's Stream
 *
 * Slices S1 and S2 of `docs/BRAIN_MODEL_PLAN.md`. Top: every self-claim, rows by Me (material, each social
 * circle, spiritual), columns by face (told, shown, lived, unsaid, charged, whole). Each cell lists claims
 * strongest first with their order, seen span, and evidence count. Proposed claims are marked. Bottom: the Stream
 * for a day (`streamOf`), every source in one shape, with the address a claim cites. Read-only. Faces say where a
 * belief came from; they never label you, and the unsaid face is never called anything else on screen.
 * Chats are pulled from the hub while this view is open (`useBimChatSync`), as BIM does.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
import { useBimChatSync } from "@/lib/bim-chat-sync/sync"
import { formatLocalDateKey } from "@/lib/date-utils"
import { allItemActivity } from "@/lib/item-activity"
import { allBimLines, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { CLAIM_TYPE_ID, FACES, type Face } from "@/lib/self-image/claim-type"
import { meCircle, meRoot, selfImageBoard, type BoardClaim } from "@/lib/self-image/claim"
import { shiftDay } from "@/lib/graph/vault-graph"
import { streamCounts, streamOf, type StreamSource } from "@/lib/stream/stream"
import { placeToldFromLines, useSelfImageReadersStore, type ToldRunCount } from "@/lib/self-image/told-run"
import "./self-image.css"

const FACE_LABEL: Record<Face, string> = {
  told: "Told",
  shown: "Shown",
  lived: "Lived",
  unsaid: "Unsaid",
  charged: "Charged",
  whole: "Whole",
}

const FACE_NOTE: Record<Face, string> = {
  told: "You said it",
  shown: "What you show others",
  lived: "What the record counts",
  unsaid: "Lived, never told",
  charged: "Where the feeling is",
  whole: "The direction",
}

const SOURCE_LABEL: Record<StreamSource, string> = {
  chat: "said",
  ingest: "texted",
  block: "blocks",
  activity: "edits",
  item: "items",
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

function ClaimCell({ claims }: { claims: BoardClaim[] }) {
  if (!claims.length) return <span className="si-none">·</span>
  return (
    <ul className="si-claims">
      {claims.map((c) => (
        <li key={c.id} className={c.status === "proposed" ? "is-proposed" : undefined} title={c.text}>
          <span className="si-bar" style={{ width: `${Math.round(Math.abs(c.strength - 0.5) * 200)}%` }} aria-hidden />
          <span className="si-text">{c.title}</span>
          <span className="si-meta">
            {c.order} · {c.kind}
            {c.index !== "always" ? ` · in ${c.index}` : ""} · {span(c)} · {c.evidence.length} {c.evidence.length === 1 ? "reason" : "reasons"} ·{" "}
            {c.strength.toFixed(2)}
            {c.status === "proposed" ? " · proposed" : ""}
          </span>
        </li>
      ))}
    </ul>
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
  const openLines = useBimChatStore((s) => s.lines)
  const past = useBimChatStore((s) => s.past)
  const [day, setDay] = useState(() => formatLocalDateKey(new Date()))

  const claims = useMemo(() => tasks.filter((t) => t.type === CLAIM_TYPE_ID), [tasks])
  const board = useMemo(() => selfImageBoard(claims, new Date(), tasks), [claims, tasks])

  const rows = useMemo(
    () => streamOf(day, { chat: allBimLines(), ingest: events, activity: allItemActivity(), entries, scopes, items: tasks }),
    // Chat lines come from the store state; the two slices are listed so a new line redraws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, events, entries, scopes, tasks, openLines, past],
  )
  const counts = streamCounts(rows)

  return (
    <div className="lf-body si-body">
      <Sheet k="Self-image" aside={`${claims.length} ${claims.length === 1 ? "claim" : "claims"} · by Me and face`}>
        <Readers />
        {board.length ? (
          <div className="si-scroll">
            <table className="lf-table si-board">
              <thead>
                <tr>
                  <th>Me</th>
                  {FACES.map((f) => (
                    <th key={f} title={FACE_NOTE[f]}>
                      {FACE_LABEL[f]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {board.map((row) => (
                  <tr key={row.me}>
                    <th scope="row">{meLabel(row.me)}</th>
                    {FACES.map((f) => (
                      <td key={f}>
                        <ClaimCell claims={row.faces[f]} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="lf-empty">
            <b>No self-claims yet.</b>
            Claims come from readers of the Stream below and from what you tell BIM. Each one shows its reasons, when it
            was seen, and how strong the evidence is.
          </div>
        )}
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
            .map((s) => `${counts[s]} ${SOURCE_LABEL[s]}`)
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
