/**
 * components/Lab/RuleLadder/RuleLadderLab.tsx — The door's moves, and a person accepting Survived
 *
 * Reads `GET /api/rule-ladder`. Accept posts `{ id }` and the card leaves the waiting list. A stronger model
 * is not a button here: that move is marked `model` and comes from a night with no person.
 */
"use client"

import { useEffect, useState } from "react"
import { LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"

const RUNG = ["Guess", "Survived", "Trusted", "Code", "Proven"]

interface Waiting {
  id: string
  name: string
  storeRung: number
  canJudge: boolean
}

interface Move {
  id: string
  name: string
  kind: string
  from: number
  to: number
  why: string
  by?: string
}

interface View {
  at?: string
  note?: string
  earned?: string
  waiting?: Waiting[]
  unproven?: { id: string; name: string; rung: number }[]
  contradicted?: { id: string; name: string; rung: number; evidence: number; against: number; note: string }[]
  moves?: Move[]
  error?: string
}

export function RuleLadderLab() {
  const [view, setView] = useState<View | null>(null)
  const [err, setErr] = useState("")

  async function load() {
    const res = await fetch("/api/rule-ladder")
    const body = (await res.json()) as View
    if (!res.ok) setErr(body.error || "The ladder did not answer.")
    setView(body)
  }

  useEffect(() => {
    let live = true
    load().catch((e) => {
      if (live) setErr(e instanceof Error ? e.message : "The ladder did not answer.")
    })
    return () => {
      live = false
    }
  }, [])

  async function accept(id: string) {
    setErr("")
    const res = await fetch("/api/rule-ladder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
    const body = (await res.json()) as View
    if (!res.ok) {
      setErr(body.error || "That card stayed where it was.")
      return
    }
    setView(body)
  }

  const waiting = view?.waiting ?? []
  const moves = view?.moves ?? []
  const unproven = view?.unproven ?? []
  const contradicted = view?.contradicted ?? []

  return (
    <LabFrame title="Rule ladder" note={view?.note || "One card per rule, and the rung the night's evidence allows."} data-ui-name="Rule ladder" data-ui-docs="lib/rule-ladder/README.md">
      <LabCols
        rail={
          <>
            <RailStep n={1} title="Waiting" em={String(waiting.length)}>
              A Survived card stays until a person accepts it. A stronger model may accept one on a night with no person, and that move is marked model.
            </RailStep>
            <RailStep n={2} title="Unproven" em={String(unproven.length)}>
              Trusted or Code, and no replay case yet. The door does not move them.
            </RailStep>
          </>
        }
      >
        <Plate lamp={waiting.length ? "wait" : "on"} word={waiting.length ? "Waiting" : "Clear"} sub={view?.earned || err || "No ladder yet."} />
        {err ? <p className="lf-k">{err}</p> : null}
        <Sheet k="Waiting for a judge">
          {waiting.length ? (
            <ul>
              {waiting.map((w) => (
                <li key={w.id}>
                  {w.name} <span className="lf-k">{w.id}</span>
                  {w.canJudge ? (
                    <button type="button" className="lf-key is-small" data-no95 onClick={() => accept(w.id)}>
                      Accept
                    </button>
                  ) : (
                    <span className="lf-k">Its room has not accepted it.</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing is waiting.</p>
          )}
        </Sheet>
        <Sheet k="Tonight's moves" aside={view?.at ? view.at.slice(0, 16).replace("T", " ") : undefined}>
          {moves.length ? (
            <ul>
              {moves.map((m) => (
                <li key={`${m.id}-${m.kind}-${m.to}`}>
                  {m.name} <span className="lf-k">{m.kind}</span> {RUNG[m.from]} → {RUNG[m.to]}
                  {m.by === "model" ? <span className="lf-k"> model</span> : null}. {m.why}
                </li>
              ))}
            </ul>
          ) : (
            <p>No moves in this file.</p>
          )}
        </Sheet>
        <Sheet k="Running with counterexamples">
          {contradicted.length ? (
            <ul>
              {contradicted.map((c) => (
                <li key={c.id}>
                  {c.name} <span className="lf-k">{RUNG[c.rung]}</span> {c.evidence} for, {c.against} against. {c.note}
                </li>
              ))}
            </ul>
          ) : (
            <p>None.</p>
          )}
        </Sheet>
        <Sheet k="Unproven" aside={String(unproven.length)}>
          {unproven.length ? (
            <ul>
              {unproven.map((c) => (
                <li key={c.id}>
                  <span className="lf-k">{c.id}</span> {RUNG[c.rung]}
                </li>
              ))}
            </ul>
          ) : (
            <p>Every running Trusted or Code card has a case.</p>
          )}
        </Sheet>
      </LabCols>
    </LabFrame>
  )
}
