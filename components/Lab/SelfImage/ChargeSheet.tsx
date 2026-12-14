/**
 * components/Lab/SelfImage/ChargeSheet.tsx — Charge: Threads where the counts stand out from your own baseline
 *
 * Slice S7 (`docs/BRAIN_MODEL_PLAN.md` §8, `lib/charge/`). Behind its own switch, off until turned on. On, a table
 * of Threads with their indicator counts, charge, and rank, charged ones first and marked. Each charged Thread
 * shows the counted sentence its claim says. Place claims writes them as `charged` face claims; Your word keeps a
 * why you type as a told claim. The sheet reads the items, Stream range, and loops the panel already has; chat with
 * BIM's lines, feelings, and the Overcome log come from their stores. Each row's Math key shows its charge term by
 * term (`ChargeMath`, M0).
 */
"use client"

import { useMemo, useState } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
import { chargeProposal, whysByThread } from "@/lib/charge/claims"
import { INDICATORS, type ChargeInput, type Indicator } from "@/lib/charge/indicators"
import { forgetChargeCache, liveSideInput, peopleAndItems, placeChargedClaims, tellWhy, type ChargePlaceCount } from "@/lib/charge/run"
import { chargeBoard, MIN_BASELINE, type ChargeRow } from "@/lib/charge/score"
import { useChargeStore } from "@/lib/charge/store"
import type { OpenLoop } from "@/lib/open-loops/loops"
import type { ClaimItemLike } from "@/lib/self-image/claim"
import type { StreamRow } from "@/lib/stream/stream"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { ChargeMath } from "./MathSheet"

const LABEL: Record<Indicator, string> = { left: "Came up", skipped: "Skipped", repeats: "Repeats", slips: "Edits", carry: "After", affect: "Affect" }
const NOTE: Record<Indicator, string> = {
  left: "Days it came up while not done",
  skipped: "BIM questions about it with no answer on it",
  repeats: "Days past the first the same plan was said",
  slips: "Hand edits on its items",
  carry: "Times a low rating or a short night followed within a day",
  affect: "Lines in caps or with !!, and Overcome logs",
}
const KIND: Record<ChargeRow["thread"]["kind"], string> = { loop: "loop", person: "person", item: "to-do" }

const SHOWN = 24

function placedLine(c: ChargePlaceCount): string {
  const parts = [`${c.placed} placed`, `${c.updated} updated`, `${c.same} unchanged`]
  if (c.tombstone) parts.push(`${c.tombstone} marked Wrong before`)
  if (c.refused) parts.push(`${c.refused} refused`)
  return parts.join(" · ")
}

export function ChargeSheet({
  items,
  byDay,
  loops,
  side,
}: {
  items: readonly ClaimItemLike[]
  byDay: ReadonlyMap<string, readonly StreamRow[]>
  loops: readonly OpenLoop[]
  /** Chat, feelings and the Overcome log; tests pass them, the lab reads their stores. */
  side?: Pick<ChargeInput, "chat" | "feelings" | "overcome">
}) {
  const on = useChargeStore((s) => s.on)
  const setOn = useChargeStore((s) => s.setOn)
  const lists = useTaskStore((s) => s.lists)
  const [note, setNote] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [why, setWhy] = useState("")
  const [math, setMath] = useState<string | null>(null)

  const board = useMemo(() => {
    if (!on) return null
    const rows = [...byDay.values()].flat()
    return chargeBoard({ rows, loops, ...peopleAndItems(items as Task[], lists), ...(side ?? liveSideInput()) })
  }, [on, byDay, loops, items, lists, side])
  const whys = useMemo(() => whysByThread(items), [items])
  const charged = board?.rows.filter((r) => r.charged) ?? []

  const place = () => {
    if (!board) return
    const c = placeChargedClaims(new Date(), board)
    forgetChargeCache()
    setNote(c ? placedLine(c) : null)
  }
  const keepWhy = (row: ChargeRow) => {
    if (!board) return
    const id = tellWhy(row.thread.key, why, new Date(), board)
    setNote(id ? `Kept your word on "${row.thread.title}" as a told claim.` : "Nothing kept.")
    setWhy("")
    setOpen(null)
  }

  const aside = !on ? "off" : board && board.baseline.threads < MIN_BASELINE ? `${board.baseline.threads} Threads · too few for a baseline` : `${charged.length} charged of ${board?.baseline.threads ?? 0} Threads`

  return (
    <Sheet k="Charge" aside={aside}>
      <div className="lf-row si-readers">
        <label className="lf-switch">
          <input type="checkbox" checked={on} onChange={(e) => (forgetChargeCache(), setOn(e.target.checked))} />
          <span>
            <b>Charge</b>
            <span className="lf-dim"> · counts per Thread against your own baseline: came up and left, questions skipped, plans repeated, edits, what followed, caps. Counts only, never why.</span>
          </span>
        </label>
        <button type="button" className="lf-key is-small" disabled={!on || !charged.length} onClick={place}>
          Place claims
        </button>
      </div>

      {!board ? (
        <div className="lf-empty">Off. Nothing is counted, and the ask budget and Council read no charge.</div>
      ) : !board.rows.length ? (
        <div className="lf-empty">No Threads came up in this window.</div>
      ) : (
        <div className="si-scroll">
          <table className="lf-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Thread</th>
                {INDICATORS.map((k) => (
                  <th key={k} title={NOTE[k]} className="si-num">
                    {LABEL[k]}
                  </th>
                ))}
                <th className="si-num">Charge</th>
              </tr>
            </thead>
            <tbody>
              <tr className="lf-dim">
                <td />
                <td className="lf-small">your usual (median)</td>
                {INDICATORS.map((k) => (
                  <td key={k} className="si-num lf-small">
                    {board.baseline.median[k]}
                  </td>
                ))}
                <td />
              </tr>
              {board.rows.slice(0, SHOWN).map((row) => {
                const sentence = row.charged ? chargeProposal(row)?.text : null
                const told = whys.get(row.thread.key)
                return (
                  <tr key={row.thread.key} className={row.charged ? "is-charged" : undefined}>
                    <td className="si-num">{row.rank}</td>
                    <td>
                      <span className="si-text">
                        {row.charged ? <b>{row.thread.title}</b> : row.thread.title}
                      </span>
                      <span className="si-meta">
                        {KIND[row.thread.kind]}
                        {row.seenFirst ? ` · ${row.seenFirst} to ${row.seenLast}` : ""} · {row.evidence.length} {row.evidence.length === 1 ? "reason" : "reasons"}
                        {row.charged ? " · charged" : ""}
                      </span>
                      {sentence ? <span className="si-meta">{sentence}</span> : null}
                      {told?.length ? <span className="si-meta">Your word: {told.at(-1)}</span> : null}
                      <span className="lf-row si-keys">
                        <button type="button" className="lf-key is-small" aria-pressed={math === row.thread.key} onClick={() => setMath((m) => (m === row.thread.key ? null : row.thread.key))}>
                          Math
                        </button>
                      </span>
                      {math === row.thread.key ? <ChargeMath thread={row} baseline={board.baseline} /> : null}
                      {row.charged ? (
                        open === row.thread.key ? (
                          <span className="lf-row si-keys">
                            <input className="si-day" value={why} placeholder="Why, in your words" aria-label={`Why, in your words: ${row.thread.title}`} onChange={(e) => setWhy(e.target.value)} />
                            <button type="button" className="lf-key is-small" disabled={!why.trim()} onClick={() => keepWhy(row)}>
                              Keep
                            </button>
                          </span>
                        ) : (
                          <span className="lf-row si-keys">
                            <button type="button" className="lf-key is-small" onClick={() => (setOpen(row.thread.key), setWhy(""))}>
                              Your word
                            </button>
                          </span>
                        )
                      ) : null}
                    </td>
                    {INDICATORS.map((k) => (
                      <td key={k} className="si-num">
                        {row.above.includes(k) ? <b>{row.counts[k]}</b> : row.counts[k]}
                      </td>
                    ))}
                    <td className="si-num">{row.charge.toFixed(2)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {note ? <p className="lf-dim lf-small">{note}</p> : null}
    </Sheet>
  )
}
