/**
 * components/Operations/panels/OperationPeoplePanel.tsx — People I Know on this hub
 *
 * Rows are person items. Gift ideas use `lib/gift-ideas.ts` when someone adds one.
 */
"use client"

import { useState } from "react"
import { useTaskStore } from "@/lib/task-store"
import { addGiftIdeaOnList, ensureGiftIdeasForPerson } from "@/lib/gift-ideas"
import { createPerson, ensurePeopleIKnowList, personNamed, personRecords } from "@/lib/people-i-know"
import { giftFacetRows, peopleOnOperation, personWithOperation } from "@/lib/operation-people-board"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import { linkChild, unlinkChild } from "../operation-actions"

function filePerson(operationId: string, person: Task) {
  const next = personWithOperation(person, operationId, true)
  const store = useTaskStore.getState()
  if (store.tasks.some((task) => task.id === person.id)) store.updateTask(next)
  else store.addTask(next)
  linkChild(operationId, "related", person.id)
}

export function OperationPeoplePanel({
  operation,
  onOpenItem,
}: {
  operation: Task
  onOpenItem?: (id: string) => void
}) {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const rows = peopleOnOperation(tasks, operation.id)
  const candidates = personRecords(tasks, lists).filter((person) => !rows.some((row) => row.id === person.id))
  const [picked, setPicked] = useState("")
  const [name, setName] = useState("")
  const [giftDrafts, setGiftDrafts] = useState<Record<string, string>>({})

  const addPicked = () => {
    const person = tasks.find((task) => task.id === picked)
    if (!person) return
    filePerson(operation.id, person)
    setPicked("")
  }

  const addNamed = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    const existing = personNamed(trimmed)
    if (existing) filePerson(operation.id, existing)
    else {
      const listId = ensurePeopleIKnowList()
      filePerson(operation.id, createPerson(trimmed, listId))
    }
    setName("")
  }

  const remove = (person: Task) => {
    useTaskStore.getState().updateTask(personWithOperation(person, operation.id, false))
    unlinkChild(operation.id, "related", person.id)
  }

  const addGift = (person: Task) => {
    const text = (giftDrafts[person.id] ?? "").trim()
    if (!text) return
    ensureGiftIdeasForPerson(person)
    addGiftIdeaOnList(person.id, text)
    setGiftDrafts((prev) => ({ ...prev, [person.id]: "" }))
  }

  return (
    <div className="ops-panel">
      <div className="ops-deck">
        <div className="ops-deck-head">People</div>
        <p className="ops-hint">People I Know on this operation. A gift idea goes on that person's gift list.</p>
        {rows.length === 0 ? (
          <p className="ops-hint">No one on this operation yet.</p>
        ) : (
          <ul className="ops-res-list">
            {rows.map((person) => {
              const gifts = giftFacetRows(person, lists, tasks)
              const label = itemTitleOrUntitled(person)
              return (
                <li key={person.id} className="ops-res">
                  <div className="ops-res-head">
                    {onOpenItem ? (
                      <button type="button" className="ops-item-hit ops-res-name" data-no95="" onClick={() => onOpenItem(person.id)}>
                        {label}
                      </button>
                    ) : (
                      <span className="ops-res-name">{label}</span>
                    )}
                    <button type="button" className="ops-btn ops-icon-btn" aria-label={`Remove ${label} from this operation`} onClick={() => remove(person)}>
                      ×
                    </button>
                  </div>
                  {gifts.length > 0 ? (
                    <ul className="ops-res-list">
                      {gifts.map((gift) => (
                        <li key={gift.id} className="ops-hint">
                          {gift.text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="ops-hint">No gift ideas yet.</p>
                  )}
                  <div className="ops-add-row">
                    <input
                      className="ops-input"
                      value={giftDrafts[person.id] ?? ""}
                      onChange={(e) => setGiftDrafts((prev) => ({ ...prev, [person.id]: e.target.value }))}
                      onKeyDown={(e) => e.key === "Enter" && addGift(person)}
                      placeholder="Gift idea"
                      aria-label={`Gift idea for ${label}`}
                    />
                    <button type="button" className="ops-btn ops-keycap" data-no95="" onClick={() => addGift(person)} disabled={!(giftDrafts[person.id] ?? "").trim()}>
                      Add gift
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <div className="ops-add-row">
        <select className="ops-input" value={picked} onChange={(e) => setPicked(e.target.value)} aria-label="Person to add">
          <option value="">People I Know</option>
          {candidates.map((person) => (
            <option key={person.id} value={person.id}>
              {itemTitleOrUntitled(person)}
            </option>
          ))}
        </select>
        <button type="button" className="ops-btn ops-keycap" data-no95="" onClick={addPicked} disabled={!picked}>
          Add
        </button>
        <input
          className="ops-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addNamed()}
          placeholder="New person"
          aria-label="New person"
        />
        <button type="button" className="ops-btn ops-btn-default ops-keycap is-primary" data-no95="" onClick={addNamed} disabled={!name.trim()}>
          Add person
        </button>
      </div>
    </div>
  )
}
