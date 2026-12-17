/**
 * components/Reviews/end/ThinkingTrialCard.tsx — The running ways-of-thinking trial
 *
 * On the week review. Two names, how many days have arrived, and the result.
 * Starting is the two picks and one key. The fortnight is stored in
 * `lib/thinking-trial/`.
 */
"use client"

import { useState } from "react"
import { formatLocalDateKey } from "@/lib/date-utils"
import { useFollowStore } from "@/lib/follow-through/store"
import { emptyLedger } from "@/lib/follow-through/types"
import { readTrial } from "@/lib/thinking-trial/result"
import { THINKING_STRATEGIES } from "@/lib/thinking-trial/strategies"
import { startThinkingTrial, useThinkingTrialStore } from "@/lib/thinking-trial/store"

export function ThinkingTrialCard() {
  const trial = useThinkingTrialStore((s) => s.trial)
  const intentions = useFollowStore((s) => s.intentions)
  const feelings = useFollowStore((s) => s.feelings)
  const [picked, setPicked] = useState<string[]>([])
  const today = formatLocalDateKey(new Date())
  const last = trial?.days[trial.days.length - 1]
  const running = !!trial && !!last && today <= last
  const read = trial ? readTrial(trial, { ...emptyLedger(), intentions, feelings }, today) : null

  const toggle = (id: string) => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 2 ? prev : [...prev, id]))
  }

  return (
    <section className="space-y-2" data-testid="thinking-trial">
      <h3 className="font-semibold text-sm">Ways of thinking</h3>
      {trial && read ? (
        <>
          <p className="text-sm">
            {THINKING_STRATEGIES.find((s) => s.id === trial.arms[0])?.name} and {THINKING_STRATEGIES.find((s) => s.id === trial.arms[1])?.name}. {read.daysSoFar} of {trial.days.length} days.
          </p>
          {read.today ? (
            <p className="text-sm">
              Today: {read.today}. {read.todayLine}
            </p>
          ) : null}
          <p className="text-sm">{read.gap.text}</p>
          {read.gap.evening ? <p className="text-sm text-muted-foreground">{read.gap.evening}</p> : null}
        </>
      ) : null}
      {running ? null : (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Two ways, one a day, for 14 days.</p>
          <div className="flex flex-wrap gap-2">
            {THINKING_STRATEGIES.map((strategy) => (
              <button
                key={strategy.id}
                type="button"
                className={picked.includes(strategy.id) ? "todo-cap is-mod" : "todo-cap"}
                aria-pressed={picked.includes(strategy.id)}
                title={strategy.line}
                onClick={() => toggle(strategy.id)}
              >
                {strategy.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="todo-cap"
            disabled={picked.length !== 2}
            onClick={() => {
              if (picked.length !== 2) return
              startThinkingTrial(picked[0]!, picked[1]!)
              setPicked([])
            }}
          >
            Start
          </button>
        </div>
      )}
    </section>
  )
}
