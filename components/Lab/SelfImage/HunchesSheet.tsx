/**
 * components/Lab/SelfImage/HunchesSheet.tsx — The hunches shelf (graph integrity G9)
 *
 * Thin patterns, counted, with when they were first and last seen. A hunch never writes structure. Seen often
 * enough, it is offered once on the Gardener's card as a link; a No there is remembered. Not seen for a while, it
 * reads retired and its claim stays in history. `lib/hunches/`.
 */
"use client"

import { DEFAULT_HUNCH_OPTIONS } from "@/lib/hunches/find"
import { hunchShelf } from "@/lib/hunches/run"
import { useGardenerStore } from "@/lib/gardener/store"
import { useTaskStore } from "@/lib/task-store"

export function HunchesSheetBody() {
  // Subscribed so the shelf redraws when the vault or the Gardener's Nos change; `hunchShelf` reads both stores.
  useTaskStore((s) => s.tasks)
  useGardenerStore((s) => s.dismissed)
  const shelf = hunchShelf()
  const o = DEFAULT_HUNCH_OPTIONS
  return (
    <div className="si-garden">
      <p className="lf-dim lf-small">
        {`Patterns too thin to file. Kept as weak claims from ${o.minCount} sightings; offered as a link on the Gardener's card from ${o.promoteAt}; retired after ${o.retireDays} days unseen.`}
      </p>
      {shelf.length ? (
        <ul className="si-claims">
          {shelf.map((h) => (
            <li key={h.key} title={`Seen on: ${h.evidence.join(", ")}`}>
              <span className="si-text">
                {h.names[0]} and {h.names[1]} show up together
              </span>
              <span className="si-meta">
                {h.count}× · {h.firstSeen === h.lastSeen ? h.firstSeen : `${h.firstSeen} to ${h.lastSeen}`} · {h.standing}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="lf-empty">No hunches yet. They come from people who show up on the same items.</div>
      )}
    </div>
  )
}
