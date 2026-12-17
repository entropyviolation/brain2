/**
 * components/ItemDetail/type-views/FormulationDetail.tsx — The sentence, its sheet, and what it would open
 *
 * A formulation or a belief shows the strength sheet (addresses, stance, the
 * weight each line carried and its origin, keep and undo counts with dates) and can end without losing its dates. A
 * source lists what still cites it. A task shows what finishing it would open,
 * and offers to finish a summary parent whose parts are all done.
 */
"use client"

import { useMemo, useState } from "react"
import { explainBeliefStrength } from "@/lib/belief-strength"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { isEvidenceRelation } from "@/lib/links"
import { formatLocalDateKey } from "@/lib/date-utils"
import { formatUsualDuration, usualDurationMinutes } from "@/lib/estimated-values"
import { BELIEF_TYPE_ID, SOURCE_TYPE_ID } from "@/lib/second-brain-types"
import {
  FORMULATION_TYPE_ID,
  endSentence,
  readFormulation,
  sentenceHolds,
} from "@/lib/graph/formulation"
import { finishParentOffer, opensIfFinished } from "@/lib/graph/offers"
import { sourceAddress, whatReadsSource } from "@/lib/graph/source-node"
import { sourceRecord, strengthSheetLines } from "@/lib/graph/strength-sheet"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"

function Sheet({ task, tasks }: { task: Task; tasks: Task[] }) {
  const [open, setOpen] = useState(false)
  const today = formatLocalDateKey(new Date())
  const lines = useMemo(() => {
    const explained = explainBeliefStrength(task, tasks, task.links ?? [], { asOf: today })
    const addresses = [...new Set((task.links ?? []).filter((link) => isEvidenceRelation(link.relation)).map((link) => link.targetId))]
    const records = addresses.map((address) => sourceRecord(tasks, address, today, task.id))
    return strengthSheetLines(explained, records)
  }, [task, tasks, today])
  return (
    <div>
      <button type="button" className="todo-cap" onClick={() => setOpen((value) => !value)}>
        {open ? "Hide the sheet" : "Show the sheet"}
      </button>
      {open ? (
        <ul>
          {lines.map((line, index) => (
            <li key={`${index}-${line}`}>{line}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

export function FormulationDetail({ task }: { task: Task }) {
  const tasks = useTaskStore((s) => s.tasks)
  const today = formatLocalDateKey(new Date())
  const kind = task.type
  const sentence = kind === FORMULATION_TYPE_ID ? readFormulation(task) : null
  const showSheet = kind === FORMULATION_TYPE_ID || kind === BELIEF_TYPE_ID
  const showReaders = kind === SOURCE_TYPE_ID || kind === FORMULATION_TYPE_ID || kind === BELIEF_TYPE_ID
  const readers = showReaders ? whatReadsSource(tasks.filter((row) => row.id !== task.id), kind === SOURCE_TYPE_ID ? sourceAddress({ itemId: task.id }) : task.id) : []
  const holds = sentenceHolds(task, today)
  if (!showSheet && !showReaders) return null
  const end = () => {
    const next = endSentence(task, today)
    commitItemEdit(task.id, { attributes: next.attributes }, { surface: "item-detail", actor: "person", name: "End formulation" })
  }
  return (
    <section aria-label="Formulation">
      {sentence ? (
        <p>
          {sentence.role === "inference" ? "Inference" : "Belief"}
          {sentence.author ? ` · ${sentence.author}` : " · you"}
          {sentence.stated ? ` · stated ${sentence.stated}` : ""}
          {sentence.until ? ` · ended ${sentence.until}` : ""}
        </p>
      ) : null}
      {showSheet ? <Sheet task={task} tasks={tasks} /> : null}
      {readers.length ? (
        <ul>
          {readers.map((row) => (
            <li key={row.id}>
              {row.title} · {row.how}
              {row.last ? ` · ${row.last}` : ""}
            </li>
          ))}
        </ul>
      ) : kind === SOURCE_TYPE_ID ? (
        <p>Nothing else cites this yet.</p>
      ) : null}
      {showSheet && holds ? (
        <button type="button" className="todo-cap" onClick={end}>
          End it, keep the dates
        </button>
      ) : null}
    </section>
  )
}

export function TaskReach({ task }: { task: Task }) {
  const tasks = useTaskStore((s) => s.tasks)
  const [sampleOpen, setSampleOpen] = useState(false)
  const opens = opensIfFinished(task.id, tasks)
  const parent = task.parentTaskId ? tasks.find((row) => row.id === task.parentTaskId) : undefined
  const offer = parent ? finishParentOffer(parent, tasks) : null
  const usual = usualDurationMinutes(tasks, task)
  if (!opens.length && !offer && !usual) return null
  const finish = () => {
    if (!parent) return
    commitItemEdit(parent.id, { completed: true, completedDate: new Date() }, { surface: "item-detail", actor: "person", name: "Finish parent" })
  }
  return (
    <section aria-label="What this opens">
      {opens.length ? (
        <p>
          Finishing this would open {opens.map((row) => row.title).join(", ")}.
        </p>
      ) : null}
      {offer ? (
        <p>
          {offer}{" "}
          <button type="button" className="todo-cap" onClick={finish}>
            Finish it
          </button>
        </p>
      ) : null}
      {usual ? (
        <p>
          <button type="button" className="todo-cap" onClick={() => setSampleOpen((value) => !value)}>
            {formatUsualDuration(usual)}
          </button>
          {sampleOpen ? (
            <ul>
              {usual.sample.map((row, index) => (
                <li key={`${row.id}-${index}`}>
                  {row.title} · {row.minutes} min
                </li>
              ))}
            </ul>
          ) : null}
        </p>
      ) : null}
    </section>
  )
}
