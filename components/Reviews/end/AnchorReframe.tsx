/**
 * components/Reviews/end/AnchorReframe.tsx — Anchor check on an unfinished rite row
 *
 * A task pushed 3 or more times (`totalPushes`, the same count as the To Do
 * notice dot) gets one line under its keys: "Pushed N times. Anchor?" Open
 * it for the Reframe BIMBY's three questions in place: the real goal, design
 * or gravity, then two other routes or the part you can still change.
 * Save keeps a reframe (`lib/reframe-bimby/store.ts`, source `ritual`) and
 * adds it to the task's note log tagged `notice`, which also quiets the dot.
 * The row's own keys (Done, Push, Missed) stay the choice.
 */
"use client"

import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { NOTICE_AFTER_PUSHES, totalPushes, withNoticeAnswer } from "@/lib/notice-dot"
import { readRoutes, summarizeReframe, type Reframe, type ReframeKind } from "@/lib/reframe-bimby/flow"
import { reframesForTask, useReframeStore } from "@/lib/reframe-bimby/store"
import { CAUSE_FOLLOW_UP } from "@/lib/life-design/dashboard"
import { useTaskStore } from "@/lib/task-store"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import "./life-design.css"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "review" } as const

export function AnchorReframe({ task }: { task: Task }) {
  const pushes = totalPushes(task)
  const all = useReframeStore((s) => s.reframes)
  const save = useReframeStore((s) => s.save)
  const updateTask = useTaskStore((s) => s.updateTask)
  const [open, setOpen] = useState(false)
  const [goal, setGoal] = useState("")
  const [kind, setKind] = useState<ReframeKind | undefined>()
  const [routes, setRoutes] = useState("")
  const [change, setChange] = useState("")
  if (pushes < NOTICE_AFTER_PUSHES) return null
  const last = reframesForTask(all, task.id).at(-1)

  const commit = () => {
    const now = new Date()
    const at = now.toISOString()
    const r: Reframe = {
      id: `rf-${now.getTime().toString(36)}-${task.id.slice(-4)}`,
      at,
      updatedAt: at,
      problem: itemTitle(task),
      ...(goal.trim() ? { goal: goal.trim() } : {}),
      ...(kind ? { kind } : {}),
      routes: kind === "design" ? readRoutes(routes) : [],
      ...(kind === "gravity" && change.trim() ? { change: change.trim() } : {}),
      step: "done",
      taskId: task.id,
      source: "ritual",
    }
    save(r)
    withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => updateTask(withNoticeAnswer(task, summarizeReframe(r), now)))
    setOpen(false)
    setGoal("")
    setKind(undefined)
    setRoutes("")
    setChange("")
  }

  return (
    <div className="ld-anchor">
      <div className="ld-anchor-line">
        <span className="ld-anchor-count">Pushed {pushes} times.</span>
        <button
          type="button"
          className="rk-cap rst-own ld-key"
          aria-expanded={open}
          aria-pressed={open}
          onClick={() => setOpen(!open)}
        >
          Anchor?
        </button>
      </div>
      {last && !open ? <p className="ld-row-note">{summarizeReframe(last)}</p> : null}
      {open ? (
        <div className="ld-sharpen">
          <p className="ld-q">
            Stuck on one answer? Restate the real goal, then look for other routes to it.
          </p>
          <Input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            aria-label="Real goal"
            placeholder="What is the real goal? What would having it give you?"
          />
          <div className="ld-keyrow" role="group" aria-label="Design or gravity">
            <span className="ld-keylabel">Can you change it?</span>
            {(["design", "gravity"] as ReframeKind[]).map((k) => (
              <button
                key={k}
                type="button"
                className="rk-cap rst-own ld-key"
                aria-pressed={kind === k}
                onClick={() => setKind(kind === k ? undefined : k)}
              >
                {k === "design" ? "Design" : "Gravity"}
              </button>
            ))}
          </div>
          {kind ? <p className="ld-q">{CAUSE_FOLLOW_UP[kind]}</p> : null}
          {kind === "design" ? (
            <Textarea
              value={routes}
              onChange={(e) => setRoutes(e.target.value)}
              rows={2}
              aria-label="Other routes"
              placeholder="Two other ways to get there, one per line. Silly ones count."
            />
          ) : null}
          {kind === "gravity" ? (
            <Input
              value={change}
              onChange={(e) => setChange(e.target.value)}
              aria-label="Part you can change"
              placeholder="Which part can you still change?"
            />
          ) : null}
          <button
            type="button"
            className="rk-cap rst-own"
            disabled={!goal.trim() && !kind}
            onClick={commit}
          >
            Keep reframe
          </button>
        </div>
      ) : null}
    </div>
  )
}
