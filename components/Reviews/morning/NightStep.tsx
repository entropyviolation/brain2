/**
 * components/Reviews/morning/NightStep.tsx — Last night.
 *
 * Carry from the night ritual, the All nighter checkbox (one word, no notes), fell-asleep and wake
 * clocks (`morning-bedtime`, `morning-waketime`), and the dream journal.
 */
import { Moon } from "lucide-react"
import { ClockPicker } from "@/components/ui/clock-picker/clock-picker"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { NightCarry } from "@/lib/ritual-carry"
import { sleepClockEstimateBasis, type SleepClockSource } from "@/lib/estimated-values"
import type { Goal } from "@/lib/types"

export function NightStep({
  carry,
  goals,
  allNighter,
  setAllNighterLocal,
  bedTime,
  bedEstSource,
  setBedTime,
  setBedEstSource,
  wakeTime,
  wakeEstSource,
  setWakeTime,
  setWakeEstSource,
  dream,
  setDream,
  nightSummary,
}: {
  carry: NightCarry
  goals: Goal[]
  allNighter: boolean
  setAllNighterLocal: (next: boolean) => void
  bedTime: string
  bedEstSource: SleepClockSource | null
  setBedTime: (value: string) => void
  setBedEstSource: (source: SleepClockSource | null) => void
  wakeTime: string
  wakeEstSource: SleepClockSource | null
  setWakeTime: (value: string) => void
  setWakeEstSource: (source: SleepClockSource | null) => void
  dream: string
  setDream: (value: string) => void
  nightSummary: string
}) {
  return (
    <>
      {(carry.wakeReminder || carry.tomorrowMatters || carry.focusGoalIds.length > 0) && (
        <section className="mr-carry" data-testid="morning-carry">
          {carry.wakeReminder ? (
            <div>
              <p className="mr-carry-label">From last night</p>
              <p className="text-sm whitespace-pre-wrap">{carry.wakeReminder}</p>
            </div>
          ) : null}
          {carry.tomorrowMatters ? (
            <div>
              <p className="mr-carry-label">What matters most today</p>
              <p className="text-sm whitespace-pre-wrap">{carry.tomorrowMatters}</p>
            </div>
          ) : null}
          {carry.focusGoalIds.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Focus:{" "}
              {carry.focusGoalIds
                .map((id) => goals.find((goal) => goal.id === id)?.title)
                .filter(Boolean)
                .join(", ")}
            </p>
          ) : null}
        </section>
      )}
      <label className="mr-allnight">
        <input type="checkbox" checked={allNighter} onChange={(e) => setAllNighterLocal(e.target.checked)} />
        <span>All nighter</span>
      </label>

      {!allNighter && (
        <>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["morning-bedtime", "Fell asleep", bedTime, bedEstSource, "asleep", setBedTime, setBedEstSource],
                ["morning-waketime", "Wake time", wakeTime, wakeEstSource, "awake", setWakeTime, setWakeEstSource],
              ] as const
            ).map(([id, label, value, est, kind, set, setEst]) => (
              <div key={id} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label className="font-semibold text-sm" htmlFor={id}>
                    {label}
                  </Label>
                  {est ? (
                    <span
                      className="trk-est inline-flex items-center rounded px-1.5 py-px text-[10px] font-medium uppercase tracking-wide"
                      title={sleepClockEstimateBasis(est, kind)}
                    >
                      est.
                    </span>
                  ) : null}
                </div>
                <div className={est ? "flex items-center gap-1.5" : undefined}>
                  {est ? <span className="text-sm font-bold text-slate-600" aria-hidden>~</span> : null}
                  <ClockPicker
                    id={id}
                    value={value}
                    onChange={(v) => {
                      setEst(null)
                      set(v)
                    }}
                  />
                </div>
              </div>
            ))}
            <p className="col-span-2 -mt-1 text-xs text-muted-foreground">{nightSummary}</p>
          </div>

          <section className="space-y-2">
            <Label className="font-semibold text-sm flex items-center gap-1">
              <Moon className="h-4 w-4" />
              Dream journal
            </Label>
            <Textarea
              value={dream}
              onChange={(e) => setDream(e.target.value)}
              rows={3}
              placeholder="Anything you remember…"
            />
          </section>
        </>
      )}
    </>
  )
}
