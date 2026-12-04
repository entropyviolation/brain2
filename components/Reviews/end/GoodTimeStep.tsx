/**
 * components/Reviews/end/GoodTimeStep.tsx — End rite: Good Time Journal
 *
 * Night: the day's entries (BIM `gt:` and this step), a one-line add with
 * engaged 1–5, energy −2..+2, and flow, and one AEIOU question under a
 * vague row whose answer saves onto that row.
 * Week and month: the reflection read (top engaging, top draining, flow,
 * activities that both gave and drained) and two questions, saved in
 * `PeriodReview.reflections` by the caller.
 *
 * Never a score. Data: `lib/life-design/store.ts`. Plan:
 * `docs/LIFE_DESIGN_PLAN.md` section 1.
 */
"use client"

import { useMemo, useState } from "react"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { dateFromPeriodKey, localDayKey, nextPeriodDate } from "@/lib/reviews-store"
import {
  energyLabel,
  entriesBetween,
  isVagueEntry,
  reflectGoodTime,
  sharpenQuestion,
  type GoodTimeEnergy,
  type GoodTimeEntry,
} from "@/lib/life-design/good-time"
import { useLifeDesignStore } from "@/lib/life-design/store"
import type { ReviewPeriod } from "@/lib/types"
import "./life-design.css"

const ENGAGE = [1, 2, 3, 4, 5]
const ENERGY: GoodTimeEnergy[] = [-2, -1, 0, 1, 2]

/** Entries inside the rite's period. */
export function useGoodTimeInPeriod(period: ReviewPeriod, periodKey: string): GoodTimeEntry[] {
  const all = useLifeDesignStore((s) => s.goodTime)
  return useMemo(() => {
    const from = dateFromPeriodKey(period, periodKey)
    return entriesBetween(all, from, nextPeriodDate(period, from))
  }, [all, period, periodKey])
}

function Marks({ entry }: { entry: GoodTimeEntry }) {
  return (
    <span className="ld-marks">
      {entry.engagement != null ? <span title="Engaged">E{entry.engagement}</span> : null}
      {entry.energy != null ? (
        <span title="Energy" data-sign={entry.energy > 0 ? "up" : entry.energy < 0 ? "down" : undefined}>
          {energyLabel(entry.energy)}
        </span>
      ) : null}
      {entry.flow ? <span title="Flow">FLOW</span> : null}
    </span>
  )
}

function EntryRow({ entry, seed }: { entry: GoodTimeEntry; seed: number }) {
  const update = useLifeDesignStore((s) => s.updateGoodTime)
  const remove = useLifeDesignStore((s) => s.removeGoodTime)
  const vague = isVagueEntry(entry)
  const ask = vague ? sharpenQuestion(entry, seed) : null
  const [answer, setAnswer] = useState("")
  return (
    <li className="ld-row">
      <div className="ld-row-head">
        <span className="ld-row-title">{entry.activity}</span>
        <Marks entry={entry} />
        <button
          type="button"
          className="rk-cap rst-own ld-x"
          aria-label={`Remove ${entry.activity}`}
          onClick={() => remove(entry.id)}
        >
          ×
        </button>
      </div>
      {entry.note ? <p className="ld-row-note">{entry.note}</p> : null}
      {ask ? (
        <div className="ld-sharpen">
          <span className="mr-carry-label">Sharper</span>
          <p className="ld-q">{ask.question}</p>
          <Input
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !answer.trim()) return
              e.preventDefault()
              update(entry.id, { aeiou: { ...entry.aeiou, [ask.key]: answer.trim() } })
              setAnswer("")
            }}
            onBlur={() => {
              if (!answer.trim()) return
              update(entry.id, { aeiou: { ...entry.aeiou, [ask.key]: answer.trim() } })
              setAnswer("")
            }}
            aria-label={ask.question}
            placeholder="One specific detail"
          />
        </div>
      ) : null}
    </li>
  )
}

function AddRow({ periodKey }: { periodKey: string }) {
  const add = useLifeDesignStore((s) => s.addGoodTime)
  const [activity, setActivity] = useState("")
  const [engagement, setEngagement] = useState<number | undefined>()
  const [energy, setEnergy] = useState<GoodTimeEnergy | undefined>()
  const [flow, setFlow] = useState(false)

  const save = () => {
    if (!activity.trim()) return
    const now = new Date()
    // A past night's entry sits at noon of that day, so it stays in that day.
    const at = localDayKey(now) === periodKey ? now : new Date(`${periodKey}T12:00:00`)
    add({
      activity: activity.trim(),
      at: at.toISOString(),
      ...(engagement != null ? { engagement } : {}),
      ...(energy != null ? { energy } : {}),
      ...(flow ? { flow } : {}),
      source: "ritual",
    })
    setActivity("")
    setEngagement(undefined)
    setEnergy(undefined)
    setFlow(false)
  }

  return (
    <div className="ld-add">
      <Input
        value={activity}
        onChange={(e) => setActivity(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            save()
          }
        }}
        aria-label="Activity"
        placeholder="What was it? Be specific."
      />
      <div className="ld-keyrow" role="group" aria-label="Engaged">
        <span className="ld-keylabel">Engaged</span>
        {ENGAGE.map((n) => (
          <button
            key={n}
            type="button"
            className="rk-cap rst-own ld-key"
            aria-pressed={engagement === n}
            onClick={() => setEngagement(engagement === n ? undefined : n)}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="ld-keyrow" role="group" aria-label="Energy">
        <span className="ld-keylabel">Energy</span>
        {ENERGY.map((n) => (
          <button
            key={n}
            type="button"
            className="rk-cap rst-own ld-key"
            aria-pressed={energy === n}
            onClick={() => setEnergy(energy === n ? undefined : n)}
          >
            {energyLabel(n)}
          </button>
        ))}
        <button
          type="button"
          className="rk-cap rst-own ld-key ld-flow"
          aria-pressed={flow}
          onClick={() => setFlow(!flow)}
        >
          Flow
        </button>
      </div>
      <button type="button" className="rk-cap rst-own" disabled={!activity.trim()} onClick={save}>
        Add
      </button>
    </div>
  )
}

function ReflectList({ label, rows, empty }: { label: string; rows: GoodTimeEntry[]; empty: string }) {
  return (
    <div className="lb-block">
      <span className="mr-carry-label">{label}</span>
      {rows.length ? (
        <ul className="ld-mini">
          {rows.map((e) => (
            <li key={e.id}>
              <span className="ld-row-title">{e.activity}</span>
              <Marks entry={e} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="lb-text ld-empty">{empty}</p>
      )}
    </div>
  )
}

export function GoodTimeStep({
  period,
  periodKey,
  more = "",
  change = "",
  onMore,
  onChange,
}: {
  period: ReviewPeriod
  periodKey: string
  more?: string
  change?: string
  onMore?: (value: string) => void
  onChange?: (value: string) => void
}) {
  const entries = useGoodTimeInPeriod(period, periodKey)

  if (period === "day") {
    return (
      <section className="space-y-3">
        <p className="mr-lede">
          What engaged you today, and what gave or took energy? One specific line beats ten vague ones. Text BIM{" "}
          <code>gt:</code> in the day to log as you go.
        </p>
        {entries.length ? (
          <ul className="ld-list">
            {entries.map((e, i) => (
              <EntryRow key={e.id} entry={e} seed={i} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing logged for this day yet.</p>
        )}
        <AddRow periodKey={periodKey} />
      </section>
    )
  }

  const r = reflectGoodTime(entries)
  const unit = period === "quarter" ? "season" : period
  return (
    <section className="space-y-3">
      <p className="mr-lede">
        Read the {unit}&apos;s Good Time Journal for patterns and surprises. A compass, not a score.
      </p>
      <div className="lb-tally" aria-label="Good time this period">
        <span><b>{r.count}</b> entries</span>
        <span><b>{r.flow.length}</b> flow</span>
        <span><b>{r.mixed.length}</b> mixed</span>
        <span><b>{r.vague.length}</b> vague</span>
      </div>
      {r.count === 0 ? (
        <p className="text-sm text-muted-foreground">
          No entries this {unit}. Log a few with <code>gt:</code> or on the Night rite, then look again.
        </p>
      ) : (
        <div className="lb-grid">
          <ReflectList label="Most engaging" rows={r.topEngaging} empty="No engagement ratings." />
          <ReflectList label="Most draining" rows={r.topDraining} empty="Nothing drained you." />
          <ReflectList label="Flow" rows={r.flow} empty="No flow marked." />
          {r.mixed.length ? (
            <div className="lb-block">
              <span className="mr-carry-label">Surprises</span>
              <ul className="ld-mini">
                {r.mixed.map((m) => (
                  <li key={m.activity}>
                    <span className="ld-row-title">{m.activity}</span>
                    <span className="ld-marks">
                      <span data-sign="up">gave {m.gave}</span>
                      <span data-sign="down">drained {m.drained}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">What would you do more of?</p>
        <Textarea value={more} onChange={(e) => onMore?.(e.target.value)} rows={2} aria-label="Do more of" />
      </div>
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          What would you change around the draining ones? Move it next to something that gives, do it rested, change
          the place, or change how it is done.
        </p>
        <Textarea
          value={change}
          onChange={(e) => onChange?.(e.target.value)}
          rows={2}
          aria-label="Change around the draining ones"
        />
      </div>
    </section>
  )
}
