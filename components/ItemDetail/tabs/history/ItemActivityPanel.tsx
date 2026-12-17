/**
 * Item detail History well — Explorer sunken list of what changed, when.
 */
"use client"

import { useEffect, useState } from "react"
import { formatHistoryLine, ITEM_ACTIVITY_STORAGE_KEY, listItemActivity, type ItemActivityEntry } from "@/lib/item-activity"
import { fetchLedgerRows, mergeLedgerRows } from "@/lib/ledger-sync"
import "@/components/ItemDetail/chrome/item-detail-chrome.css"

export function ItemActivityPanel({ itemId }: { itemId: string }) {
  const [entries, setEntries] = useState<ItemActivityEntry[]>(() => listItemActivity(itemId))

  useEffect(() => {
    // G2b: the vault keeps every row; the cache here is capped. Both, once each, newest first.
    let vault: ItemActivityEntry[] = []
    let live = true
    const refresh = () => setEntries(vault.length ? mergeLedgerRows(listItemActivity(itemId), vault).reverse() : listItemActivity(itemId))
    refresh()
    void fetchLedgerRows<ItemActivityEntry>("item-activity").then((rows) => {
      if (!live) return
      vault = rows.filter((r) => r.itemId === itemId)
      if (vault.length) refresh()
    })
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === ITEM_ACTIVITY_STORAGE_KEY || e.key === "cogs-item-activity") refresh()
    }
    window.addEventListener("storage", onStorage)
    window.addEventListener(ITEM_ACTIVITY_STORAGE_KEY, refresh)
    window.addEventListener("cogs-item-activity", refresh)
    return () => {
      live = false
      window.removeEventListener("storage", onStorage)
      window.removeEventListener(ITEM_ACTIVITY_STORAGE_KEY, refresh)
      window.removeEventListener("cogs-item-activity", refresh)
    }
  }, [itemId])

  return (
    <section className="item-activity" aria-label="Item history">
      <h3 className="item-activity-caption">History</h3>
      <p className="item-activity-hint">One line when this item is created, and one line each time it changes. Append-only — not undo.</p>
      <div className="item-activity-well" role="list">
        {entries.length === 0 ? (
          <p className="item-activity-empty">No changes recorded yet.</p>
        ) : (
          entries.map((entry) => (
            <article key={entry.id} className="item-activity-row" role="listitem">
              <p className="item-activity-summary">{formatHistoryLine(entry)}</p>
            </article>
          ))
        )}
      </div>
    </section>
  )
}
