"use client"

/**
 * components/Home/Tracking/tracking-log/food/order-detail.tsx — One saved order
 *
 * The meal plan lists orders by name. This is that order: name, place, at home
 * or eating out, and each line. Save writes the same order. Delete drops it
 * and any meal-plan slot that pointed at it.
 */

import { useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useKitchenStore } from "@/lib/kitchen-store"
import type { KitchenOrder, PlateLine } from "@/lib/kitchen-types"

export function OrderDetail({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const order = useKitchenStore((s) => s.orders.find((row) => row.id === orderId))
  const foods = useKitchenStore((s) => s.foods)
  const [name, setName] = useState(order?.name ?? "")
  const [place, setPlace] = useState(order?.place ?? "")
  const [where, setWhere] = useState<KitchenOrder["where"]>(order?.where ?? "home")
  const [lines, setLines] = useState<PlateLine[]>(order?.lines ?? [])

  const save = () => {
    if (!order || !name.trim()) return
    useKitchenStore.getState().saveOrder({ ...order, name: name.trim(), place: place.trim(), where, lines })
    onClose()
  }

  const remove = () => {
    const state = useKitchenStore.getState()
    for (const slot of state.plan) {
      if (slot.kind === "order" && slot.refId === orderId) state.removePlanSlot(slot.id)
    }
    state.removeOrder(orderId)
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="trk-food-dialog" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Order</DialogTitle>
        </DialogHeader>
        {order ? (
          <form
            className="trk-order-detail"
            onSubmit={(event) => {
              event.preventDefault()
              save()
            }}
          >
            <label>
              Name
              <input aria-label="Order name" value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label>
              Place
              <input aria-label="Order place" value={place} onChange={(event) => setPlace(event.target.value)} />
            </label>
            <label>
              Where
              <select aria-label="Eating where" value={where} onChange={(event) => setWhere(event.target.value === "out" ? "out" : "home")}>
                <option value="home">At home</option>
                <option value="out">Eating out</option>
              </select>
            </label>
            {lines.length ? (
              <ul>
                {lines.map((line, index) => {
                  const food = foods.find((row) => row.id === line.foodId)
                  return (
                    <li key={`${line.foodId}-${index}`}>
                      <span>{food?.name ?? "Food"}</span>
                      <label>
                        Grams
                        <input
                          aria-label={`Grams of ${food?.name ?? "food"}`}
                          type="number"
                          min={0}
                          value={line.grams}
                          onChange={(event) => {
                            const grams = Number(event.target.value)
                            setLines((rows) => rows.map((row, i) => (i === index ? { ...row, grams: Number.isFinite(grams) ? grams : row.grams } : row)))
                          }}
                        />
                      </label>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p>No foods on this order yet. Log it once and save it as usual.</p>
            )}
            <div className="trk-food-plate-actions">
              <button type="submit" data-no95="" className="trk-keycap" disabled={!name.trim()}>
                Save
              </button>
              <button type="button" data-no95="" className="trk-keycap" onClick={remove}>
                Delete
              </button>
            </div>
          </form>
        ) : (
          <p>That order is gone.</p>
        )}
      </DialogContent>
    </Dialog>
  )
}
