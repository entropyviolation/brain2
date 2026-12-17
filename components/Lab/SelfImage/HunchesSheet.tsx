/**
 * components/Lab/SelfImage/HunchesSheet.tsx — The hunches shelf (graph integrity G9)
 *
 * Thin patterns, counted, with when they were first and last seen. A hunch never writes structure. Seen often
 * enough, it is offered once on the Gardener's card as a link; a No there is remembered. Not seen for a while, it
 * reads retired and its claim stays in history. `lib/hunches/`.
 */
"use client"

import { hunchShelf } from "@/lib/hunches/run"
import { useGardenerStore } from "@/lib/gardener/store"
import { hunchOptionsNow, useGraphIntegrityStore } from "@/lib/graph-integrity/settings"
import { useTaskStore } from "@/lib/task-store"

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="lf-switch">
      <span>{label} </span>
      <input type="number" min={1} step={1} aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export function HunchesSheetBody() {
  // Subscribed so the shelf redraws when the vault, the thresholds or the Gardener's Nos change.
  useTaskStore((s) => s.tasks)
  useGardenerStore((s) => s.dismissed)
  const hunches = useGraphIntegrityStore((s) => s.hunches)
  const setHunches = useGraphIntegrityStore((s) => s.setHunches)
  const shelf = hunchShelf()
  const o = hunchOptionsNow()
  return (
    <div className="si-garden">
      <p className="lf-dim lf-small">
        {`Patterns too thin to file. Kept as weak claims from ${o.minCount} sightings; offered as a link on the Gardener's card from ${o.promoteAt}; retired after ${o.retireDays} days unseen. People who show up on the same items, and a person who keeps showing up at a place.`}
      </p>
      <div className="lf-row">
        <NumberField label="Sightings to keep" value={hunches?.minCount ?? o.minCount} onChange={(v) => setHunches({ minCount: v })} />
        <NumberField label="Sightings to offer" value={hunches?.promoteAt ?? o.promoteAt} onChange={(v) => setHunches({ promoteAt: v })} />
        <NumberField label="Days until retired" value={hunches?.retireDays ?? o.retireDays} onChange={(v) => setHunches({ retireDays: v })} />
        <NumberField label="Days looked back" value={hunches?.lookbackDays ?? o.lookbackDays} onChange={(v) => setHunches({ lookbackDays: v })} />
      </div>
      {shelf.length ? (
        <ul className="si-claims">
          {shelf.map((h) => (
            <li key={h.key} title={`Seen on: ${h.evidence.join(", ")}`}>
              <span className="si-text">
                {h.kind === "place" ? `${h.names[0]} keeps showing up at ${h.names[1]}` : `${h.names[0]} and ${h.names[1]} show up together`}
              </span>
              <span className="si-meta">
                {h.count}× · {h.firstSeen === h.lastSeen ? h.firstSeen : `${h.firstSeen} to ${h.lastSeen}`} · {h.standing}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="lf-empty">No hunches yet. They come from people who show up on the same items, or at the same place.</div>
      )}
    </div>
  )
}
