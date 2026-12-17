/**
 * components/Bim/block-check-in.tsx — Four taps when a follow-through block has ended
 *
 * Energy, mood, pull, push, each 0–4, and one optional line. It sits on the day card, in the same
 * glass as the plan. Saving writes one feeling on the follow-through ledger (`recordCheckIn`).
 */
"use client"

import { useState } from "react"
import type { CheckInTap } from "@/lib/follow-through/check-in"
import type { Scale } from "@/lib/follow-through/types"

const SCALES: { key: keyof Pick<CheckInTap, "energy" | "mood" | "pull" | "push">; label: string }[] = [
  { key: "energy", label: "Energy" },
  { key: "mood", label: "Mood" },
  { key: "pull", label: "Pull" },
  { key: "push", label: "Push" },
]

const LEVELS: Scale[] = [0, 1, 2, 3, 4]

export function BlockCheckIn({
  what,
  onSave,
  onLater,
}: {
  what: string
  onSave: (tap: CheckInTap) => void
  onLater: () => void
}) {
  const [tap, setTap] = useState<Partial<Pick<CheckInTap, "energy" | "mood" | "pull" | "push">>>({})
  const [note, setNote] = useState("")
  const ready = SCALES.every((s) => tap[s.key] !== undefined)
  return (
    <form
      className="dc-check"
      aria-label={`Check-in after ${what}`}
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready) return
        onSave({ energy: tap.energy!, mood: tap.mood!, pull: tap.pull!, push: tap.push!, note })
      }}
    >
      <p className="dc-basis">After {what}</p>
      {SCALES.map((s) => (
        <div key={s.key} className="dc-check-scale" role="group" aria-label={s.label}>
          <span>{s.label}</span>
          {LEVELS.map((n) => (
            <button key={n} type="button" data-no95 aria-pressed={tap[s.key] === n} onClick={() => setTap((cur) => ({ ...cur, [s.key]: n }))}>
              {n}
            </button>
          ))}
        </div>
      ))}
      <input aria-label="Note" value={note} maxLength={160} placeholder="One line, if you want" onChange={(e) => setNote(e.target.value.replace(/\n/g, " "))} />
      <div className="rc-actions">
        <button type="submit" data-no95 disabled={!ready}>Save</button>
        <button type="button" data-no95 onClick={onLater}>Not now</button>
      </div>
    </form>
  )
}
