/**
 * components/Reviews/morning/TidyStep.tsx — The Gardener's tidy-ups as a morning step.
 *
 * Shown only when the Gardener is on and last night's card has tidy-ups (`morningTidyCard`,
 * `lib/gardener/ritual.ts`). Accept all, or open any to read its reason and Accept or No. Next skips the step
 * and leaves the card as it is. Accepts are one Undo step each (`lib/gardener/apply.ts`). A writer the G5 tripwire
 * put on hold shows its line and a Turn back on key (`lib/graph-integrity/settings.ts`).
 */
"use client"

import { useState } from "react"
import { acceptTidyUps, dismissTidyUps, useGardenerStore } from "@/lib/gardener/store"
import { MorningSensors } from "@/components/Lab/SelfImage/SensorsSheet"
import { morningSleepLine } from "@/lib/sleep/run"
import { useSleepStore } from "@/lib/sleep/store"
import { useGraphIntegrityStore } from "@/lib/graph-integrity/settings"

export function TidyStep() {
  const card = useGardenerStore((s) => s.card)
  const [open, setOpen] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const ups = card?.tidyUps ?? []
  // The sleep report, one line, while sleep is on (`lib/sleep/`).
  const slept = useSleepStore((s) => (s.enabled && s.runs.length ? morningSleepLine() : null))
  // G5: a writer the tripwire put on hold, with the key to turn it back on.
  const paused = useGraphIntegrityStore((s) => s.paused)
  const resume = useGraphIntegrityStore((s) => s.resume)
  const holds = Object.values(paused).map((t) => (
    <p key={t.writer} className="text-xs text-muted-foreground">
      Auto-apply is off for {t.writer}. {t.line}{" "}
      <button type="button" className="rk-cap" onClick={() => resume(t.writer)}>
        Turn back on
      </button>
    </p>
  ))

  const accept = (ids: string[]) => {
    const done = acceptTidyUps(ids)
    setNote(`${done.applied.length} applied${done.skipped.length ? `, ${done.skipped.length} changed since last night and left alone` : ""}. Undo puts them back.`)
  }

  if (!ups.length)
    return (
      <>
        {holds}
        <MorningSensors />
        <p className="mr-lede">All tidied.</p>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </>
    )
  return (
    <>
      {slept ? <p className="text-xs text-muted-foreground">{slept}</p> : null}
      <MorningSensors />
      {holds}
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
