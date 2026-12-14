/**
 * components/Operations/panels/OperationShopPanel.tsx — Options with vendor chips
 *
 * Each option is an Item: vendors, a price band, who it is for, and bought.
 * Not the grocery list.
 */
"use client"

import { useState } from "react"
import { useTaskStore } from "@/lib/task-store"
import { IsolatedInput } from "@/components/ui/isolated-text-field"
import { buildShopItem, readShopOption, shopOptions, shopVendorsWith, type ShopOption } from "@/lib/operation-shop"
import type { Task } from "@/lib/types"
import { linkChild, unlinkChild } from "../operation-actions"

function newId(): string {
  return `shop_${crypto.randomUUID()}`
}

function writeOption(operationId: string, current: Task | undefined, option: ShopOption) {
  const next = buildShopItem({
    id: option.id,
    operationId,
    name: option.name,
    vendors: option.vendors,
    priceBand: option.priceBand,
    forWhom: option.forWhom,
    bought: option.bought,
    now: current?.createdAt,
  })
  const store = useTaskStore.getState()
  if (current) store.updateTask({ ...current, ...next, id: current.id, createdAt: current.createdAt })
  else {
    store.addTask(next)
    linkChild(operationId, "related", next.id)
  }
}

function ShopRow({
  operationId,
  task,
  onOpenItem,
}: {
  operationId: string
  task: Task
  onOpenItem?: (id: string) => void
}) {
  const option = readShopOption(task)
  const [vendor, setVendor] = useState("")
  const save = (patch: Partial<ShopOption>) => writeOption(operationId, task, { ...option, ...patch })

  return (
    <li className="ops-res">
      <div className="ops-res-head">
        <label className="ops-check">
          <input
            type="checkbox"
            checked={option.bought}
            aria-label={`${option.name} bought`}
            onChange={(e) => save({ bought: e.target.checked })}
          />
          <span>Bought</span>
        </label>
        {onOpenItem ? (
          <button type="button" className="ops-item-hit ops-res-name" data-no95="" onClick={() => onOpenItem(option.id)}>
            {option.name}
          </button>
        ) : (
          <span className="ops-res-name">{option.name}</span>
        )}
        <button
          type="button"
          className="ops-btn ops-icon-btn"
          aria-label={`Remove ${option.name}`}
          onClick={() => {
            unlinkChild(operationId, "related", option.id)
            useTaskStore.getState().deleteTask(option.id)
          }}
        >
          ×
        </button>
      </div>
      <IsolatedInput
        value={option.name}
        onCommit={(value) => save({ name: value })}
        aria-label={`Name for ${option.name}`}
        className="ops-input"
      />
      <div className="ops-chip-row">
        {option.vendors.map((chip) => (
          <span key={chip} className="ops-chip">
            {chip}
            <button
              type="button"
              className="ops-chip-x"
              aria-label={`Remove ${chip}`}
              onClick={() => save({ vendors: shopVendorsWith(option.vendors, chip, false) })}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="ops-add-row">
        <input
          className="ops-input"
          value={vendor}
          onChange={(e) => setVendor(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            save({ vendors: shopVendorsWith(option.vendors, vendor, true) })
            setVendor("")
          }}
          placeholder="A place to buy this"
          aria-label={`Vendor for ${option.name}`}
        />
        <button
          type="button"
          className="ops-btn ops-keycap"
          data-no95=""
          disabled={!vendor.trim()}
          onClick={() => {
            save({ vendors: shopVendorsWith(option.vendors, vendor, true) })
            setVendor("")
          }}
        >
          Add vendor
        </button>
      </div>
      <IsolatedInput
        value={option.priceBand}
        onCommit={(value) => save({ priceBand: value })}
        placeholder="Price band"
        aria-label={`Price band for ${option.name}`}
        className="ops-input"
      />
      <IsolatedInput
        value={option.forWhom}
        onCommit={(value) => save({ forWhom: value })}
        placeholder="Who this is for"
        aria-label={`Who ${option.name} is for`}
        className="ops-input"
      />
    </li>
  )
}

export function OperationShopPanel({
  operation,
  onOpenItem,
}: {
  operation: Task
  onOpenItem?: (id: string) => void
}) {
  const tasks = useTaskStore((s) => s.tasks)
  const options = shopOptions(tasks, operation.id)
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const [name, setName] = useState("")

  const add = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    writeOption(operation.id, undefined, {
      id: newId(),
      name: trimmed,
      vendors: [],
      priceBand: "",
      forWhom: "",
      bought: false,
    })
    setName("")
  }

  return (
    <div className="ops-panel">
      <div className="ops-deck">
        <div className="ops-deck-head">Shop</div>
        <p className="ops-hint">Options for this operation. A vendor chip is one place to buy the thing. This is not the grocery list.</p>
        {options.length === 0 ? (
          <p className="ops-hint">No options yet.</p>
        ) : (
          <ul className="ops-res-list">
            {options.map((option) => {
              const task = byId.get(option.id)
              if (!task) return null
              return <ShopRow key={option.id} operationId={operation.id} task={task} onOpenItem={onOpenItem} />
            })}
          </ul>
        )}
      </div>
      <div className="ops-add-row">
        <input
          className="ops-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="Option"
          aria-label="New option"
        />
        <button type="button" className="ops-btn ops-btn-default ops-keycap is-primary" data-no95="" onClick={add} disabled={!name.trim()}>
          Add option
        </button>
      </div>
    </div>
  )
}
