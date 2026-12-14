/**
 * components/Reviews/morning/TidyStep.tsx — The Gardener's tidy-ups as a morning step.
 *
 * Shown only when the Gardener is on and last night's card has tidy-ups (`morningTidyCard`,
 * `lib/gardener/ritual.ts`). Accept all, or open any to read its reason and Accept or No. Next skips the step
 * and leaves the card as it is. Accepts are one Undo step each (`lib/gardener/apply.ts`).
 */
"use client"

import { useState } from "react"
import { acceptTidyUps, dismissTidyUps, useGardenerStore } from "@/lib/gardener/store"
import { morningSleepLine } from "@/lib/sleep/run"
import { useSleepStore } from "@/lib/sleep/store"

export function TidyStep() {
  const card = useGardenerStore((s) => s.card)
  const [open, setOpen] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const ups = card?.tidyUps ?? []
  // The sleep report, one line, while sleep is on (`lib/sleep/`).
  const slept = useSleepStore((s) => (s.enabled && s.runs.length ? morningSleepLine() : null))

  const accept = (ids: string[]) => {
    const done = acceptTidyUps(ids)
    setNote(`${done.applied.length} applied${done.skipped.length ? `, ${done.skipped.length} changed since last night and left alone` : ""}. Undo puts them back.`)
  }

  if (!ups.length)
    return (
      <>
        <p className="mr-lede">All tidied.</p>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </>
    )
  return (
    <>
      {slept ? <p className="text-xs text-muted-foreground">{slept}</p> : null}
      <p className="mr-lede">{card!.headline}. The Gardener found these last night. Accept any, or go on and leave them on the card.</p>
      <div>
        <button type="button" className="rk-cap" onClick={() => accept(ups.map((t) => t.id))}>
          Accept all
        </button>
      </div>
      <ul className="grid gap-2">
        {ups.map((t) => (
          <li key={t.id} className="grid gap-1">
            <button type="button" className="text-left" aria-expanded={open === t.id} onClick={() => setOpen((o) => (o === t.id ? null : t.id))}>
              {t.line}
            </button>
            {open === t.id ? <span className="text-xs text-muted-foreground">{t.reason}</span> : null}
            <span className="flex gap-2">
              <button type="button" className="rk-cap" onClick={() => accept([t.id])}>
                Accept
              </button>
              <button type="button" className="rk-cap" onClick={() => dismissTidyUps([t.id])}>
                No
              </button>
            </span>
          </li>
        ))}
      </ul>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </>
  )
}
