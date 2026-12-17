/**
 * components/Reviews/StartRitualDialog.tsx — Start / planning ritual (week–year)
 *
 * Plans the coming period: undone from the last period, priorities, must-dos,
 * intentions, and a concrete plan. Persists on `PeriodReview.start`.
 * Day start stays on MorningReview (sun). Shell: `.hpp95`.
 */
"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ArrowRight, Check } from "lucide-react"
import { RitualSunIcon } from "@/components/Icons"
import { useTaskStore } from "@/lib/task-store"
import { withItemWriteSource } from "@/lib/item-write-source"
import type { PeriodStartRitual, ReviewPeriod, Task } from "@/lib/types"
import {
  dateFromPeriodKey,
  periodLabel,
  useReviewsStore,
} from "@/lib/reviews-store"
import { startRitualPhase } from "@/lib/rituals"
import { previousKeyFor, tasksScheduledInPeriod } from "@/lib/ingest/apply-ritual"
import { pushFieldsForReviewPeriod } from "@/lib/services/review-service"
import { unfinishedTasksForRitual } from "@/lib/ritual-unfinished"
import { isDone } from "@/lib/completion-status"
import { itemTitle } from "@/lib/item-utils"
import { isClearedFromWork } from "@/lib/completion-status"
import { taskIsPrioritized, taskIsRequired, tasksWithCommitment } from "@/lib/todo-commitment"
import { CommitmentMarkList } from "@/components/Reviews/CommitmentMarkList"
import { RitualStepper, useRitualStep, type RitualStep } from "@/components/Reviews/RitualSteps"
import { LookAheadSection, type LookAheadTarget } from "@/components/Reviews/LookAheadSection"
import { StringListEditor } from "@/components/Reviews/morning/StringListEditor"
import { PlanLogGlimpse } from "@/components/Reviews/PlanLogGlimpse"
import { openItemDetailPopup } from "@/lib/points-ledger-nav"
import { childPlanTargets, logStartPlans, ownPlanTarget, startPlanLabel } from "@/lib/start-plans"

export function StartRitualDialog({
  open,
  period,
  periodKey,
  onClose,
}: {
  open: boolean
  period: ReviewPeriod
  periodKey: string
  onClose: () => void
}) {
  const tasks = useTaskStore((s) => s.tasks)
  const updateTask = useTaskStore((s) => s.updateTask)
  const existing = useReviewsStore((s) => s.getStartRitual(period, periodKey))
  const replaceStartRitual = useReviewsStore((s) => s.replaceStartRitual)

  const [priorities, setPriorities] = useState(existing?.priorities ?? "")
  const [mustDo, setMustDo] = useState(existing?.mustDo ?? "")
  const [undoneNotes, setUndoneNotes] = useState(existing?.undoneNotes ?? "")
  const [summary, setSummary] = useState(existing?.summary ?? "")
  const [nextPlans, setNextPlans] = useState(existing?.nextPlans ?? "")
  const [childPlans, setChildPlans] = useState<Record<string, string>>(existing?.childPlans ?? {})
  const [gratitude, setGratitude] = useState<string[]>(
    existing?.gratitude?.length ? existing.gratitude : [""],
  )
  const [pulled, setPulled] = useState<string[]>(existing?.pulledTaskIds ?? [])
  const [requiredIds, setRequiredIds] = useState<string[]>(() =>
    openTasksNow()
      .filter((task) => taskIsRequired(task, period, periodKey))
      .map((task) => task.id),
  )
  const [prioritizedIds, setPrioritizedIds] = useState<string[]>(() =>
    openTasksNow()
      .filter((task) => taskIsPrioritized(task, period, periodKey))
      .map((task) => task.id),
  )

  function openTasksNow(): Task[] {
    return tasksScheduledInPeriod(useTaskStore.getState().tasks, period, periodKey).filter(
      (task) => !task.hiddenFromTodo && !isClearedFromWork(task),
    )
  }

  const lastPeriodKey = useMemo(() => previousKeyFor(period, periodKey), [period, periodKey])

  const undone = useMemo(
    () => unfinishedTasksForRitual(tasks, period, lastPeriodKey),
    [tasks, period, lastPeriodKey],
  )

  const periodTasks = useMemo(
    () =>
      tasksScheduledInPeriod(tasks, period, periodKey).filter(
        (task) => !task.hiddenFromTodo && !isClearedFromWork(task),
      ),
    [tasks, period, periodKey],
  )

  const stampMarks = () => {
    const list = openTasksNow()
    const changed = tasksWithCommitment(
      useTaskStore.getState().tasks,
      period,
      periodKey,
      list.map((task) => task.id),
      requiredIds,
      prioritizedIds,
    )
    withItemWriteSource({ surface: "review" }, () => {
      for (const next of changed) updateTask(next)
    })
  }

  const pullIntoPeriod = (task: Task) => {
    withItemWriteSource({ surface: "review" }, () => updateTask({ ...task, ...pushFieldsForReviewPeriod(task, period, lastPeriodKey) }))
    setPulled((p) => [...new Set([...p, task.id])])
  }

  const buildSlice = (completed: boolean, planLogged = existing?.planLogged): PeriodStartRitual => ({
    completed,
    priorities: priorities.trim() || undefined,
    mustDo: mustDo.trim() || undefined,
    undoneNotes: undoneNotes.trim() || undefined,
    summary: summary.trim() || undefined,
    nextPlans: nextPlans.trim() || undefined,
    childPlans: Object.values(childPlans).some((t) => t.trim()) ? childPlans : undefined,
    planLogged: planLogged && Object.keys(planLogged).length ? planLogged : undefined,
    gratitude: gratitude.map((g) => g.trim()).filter(Boolean),
    pulledTaskIds: pulled.length ? pulled : undefined,
    source: "desktop",
  })

  const submittedRef = useRef(false)
  const baselineRef = useRef("")
  const snapshot = () =>
    JSON.stringify({ priorities, mustDo, undoneNotes, summary, nextPlans, childPlans, gratitude, pulled, requiredIds, prioritizedIds })

  useEffect(() => {
    baselineRef.current = snapshot()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, periodKey])

  const handleSaveProgress = () => {
    stampMarks()
    replaceStartRitual(period, periodKey, buildSlice(existing?.completed === true))
    baselineRef.current = snapshot()
  }

  const handleSave = () => {
    submittedRef.current = true
    stampMarks()
    // Plans reach the Plan tab only on Finish, so a half-typed step is never logged.
    const logged = logStartPlans({
      period,
      periodKey,
      own: nextPlans,
      children: childPlans,
      logged: existing?.planLogged,
    })
    replaceStartRitual(period, periodKey, buildSlice(true, logged))
    onClose()
  }

  const dismiss = () => {
    if (!submittedRef.current && snapshot() !== baselineRef.current) handleSaveProgress()
    submittedRef.current = true
    onClose()
  }

  const [visited, setVisited] = useState<string[]>([])
  const ownPlan = ownPlanTarget(period, periodKey)
  const innerTargets = useMemo(() => childPlanTargets(period, periodKey), [period, periodKey])
  const innerWord = period === "week" ? "days" : period === "month" ? "weeks" : period === "quarter" ? "months" : "seasons"
  const unitName = period === "quarter" ? "season" : period
  const periodStart = dateFromPeriodKey(period, periodKey)
  const monthKeyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
  const dueDays = period === "week" ? 7 : period === "month" ? 31 : period === "quarter" ? 92 : 366
  // Seasons are not a schedule slot; "this season" lands on its first month.
  const lookTarget: LookAheadTarget =
    period === "week"
      ? { period: "week", key: periodKey, label: "This week" }
      : period === "year"
        ? { period: "year", key: periodKey, label: "This year" }
        : { period: "month", key: monthKeyOf(periodStart), label: "This month" }
  const lookNow = periodStart.getTime() > Date.now() ? periodStart : new Date()
  const stepDefs: (RitualStep & { body: ReactNode })[] = [
    {
      id: "undone",
      label: `Undone from last ${unitName}`,
      answered: undone.length === 0 || undone.every((t) => pulled.includes(t.id) || isDone(t)) || !!undoneNotes.trim(),
      body: (
        <section className="space-y-3">
          <p className="mr-lede">
            {undone.length === 0
              ? `Nothing left undone from last ${unitName}.`
              : `${undone.length} left from last ${unitName}. Bring them in, or note what you leave behind.`}
          </p>
          {undone.length === 0 ? (
            <p className="rv-undone-empty">Clean slate.</p>
          ) : (
            <ol className="rv-undone">
              {undone.map((task, i) => {
                const isIn = pulled.includes(task.id)
                const done = isDone(task)
                return (
                  <li
                    key={task.id}
                    className="rv-undone-row"
                    data-pulled={isIn ? "true" : undefined}
                    data-done={done ? "true" : undefined}
                    onClick={() => openItemDetailPopup(task.id)}
                  >
                    <span className="rv-undone-num" aria-hidden>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <button type="button" className="rv-undone-title rst-own" title={`Open ${itemTitle(task)}`}>
                      {itemTitle(task)}
                    </button>
                    {done ? (
                      <span className="rv-undone-in">
                        <Check aria-hidden />
                        Done
                      </span>
                    ) : isIn ? (
                      <span className="rv-undone-in">
                        <Check aria-hidden />
                        In
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="rk-cap rst-own"
                        aria-label={`Bring ${itemTitle(task)} into this ${unitName}`}
                        title={`Bring into this ${unitName}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          pullIntoPeriod(task)
                        }}
                      >
                        Bring
                        <ArrowRight aria-hidden />
                      </button>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
          <label className="rv-undone-notes">
            <span>Left behind</span>
            <Textarea
              value={undoneNotes}
              onChange={(e) => setUndoneNotes(e.target.value)}
              rows={2}
              placeholder="Anything to remember about what stays behind…"
            />
          </label>
        </section>
      ),
    },
    ...(period === "week"
      ? [
          {
            id: "ahead",
            label: "This month",
            answered: visited.includes("ahead"),
            body: (
              <LookAheadSection
                key="ahead"
                mode="lists"
                now={lookNow}
                target={lookTarget}
                lists={[{ title: "This month", period: "month", key: monthKeyOf(periodStart) }]}
              />
            ),
          },
        ]
      : []),
    {
      id: "due",
      label: `Due this ${unitName}`,
      answered: visited.includes("due"),
      body: <LookAheadSection key="due" mode="due" now={lookNow} target={lookTarget} dueDays={dueDays} />,
    },
    {
      id: "overdue",
      label: "Overdue",
      answered: visited.includes("overdue"),
      body: <LookAheadSection key="overdue" mode="overdue" now={lookNow} target={lookTarget} />,
    },
    {
      id: "priorities",
      label: "Priorities",
      answered: !!priorities.trim(),
      body: (
        <section className="space-y-2">
          <Label className="mr-lede">What matters most this {period}?</Label>
          <Textarea
            value={priorities}
            onChange={(e) => setPriorities(e.target.value)}
            rows={3}
            placeholder="What matters most — 3 to 5 lines…"
          />
        </section>
      ),
    },
    {
      id: "must",
      label: "Required",
      answered: !!mustDo.trim() || requiredIds.length > 0 || prioritizedIds.length > 0,
      body: (
        <>
          <section className="space-y-2">
            <Label className="mr-lede">Required outcomes</Label>
            <Textarea
              value={mustDo}
              onChange={(e) => setMustDo(e.target.value)}
              rows={2}
              placeholder="Required outcomes for this period…"
            />
          </section>
          <section className="space-y-2">
            <Label className="font-semibold text-sm">Mark assigned tasks</Label>
            <p className="text-xs text-muted-foreground">
              Everything on this {period}&apos;s to-do list is assigned. Required must be done and moves to the
              Required list. Prioritized stays on Assigned and is marked.
            </p>
            {periodTasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing assigned to this {period} yet.</p>
            ) : (
              <CommitmentMarkList
                tasks={periodTasks}
                requiredIds={requiredIds}
                prioritizedIds={prioritizedIds}
                marks="both"
                onToggle={(kind, id) => {
                  if (kind === "required") {
                    setRequiredIds((ids) =>
                      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
                    )
                  } else {
                    setPrioritizedIds((ids) =>
                      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
                    )
                  }
                }}
              />
            )}
          </section>
        </>
      ),
    },
    {
      id: "intentions",
      label: "Intentions",
      answered: !!summary.trim(),
      body: (
        <section className="space-y-2">
          <Label className="mr-lede">What do you want from this {period}?</Label>
          <Textarea
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            rows={2}
            placeholder="Tone, focus, how you want to feel…"
          />
        </section>
      ),
    },
    {
      id: "plan",
      label: "Plan",
      answered: !!nextPlans.trim(),
      body: (
        <section className="space-y-2">
          <Label className="mr-lede">A concrete plan for the {unitName} ahead</Label>
          <p className="text-xs text-muted-foreground">
            {ownPlan
              ? `On Finish this is added to Plan → ${ownPlan.label} as ${startPlanLabel(period)}. Optional.`
              : "The year has no plan log on the Plan tab. Plan its seasons on the next step. Optional."}
          </p>
          <Textarea
            value={nextPlans}
            onChange={(e) => setNextPlans(e.target.value)}
            rows={3}
            placeholder="Concrete plan for the period ahead…"
          />
          {ownPlan ? <PlanLogGlimpse period={ownPlan.period} periodKey={ownPlan.key} heading={`Plan tab · ${ownPlan.label}`} /> : null}
        </section>
      ),
    },
    {
      id: "inner",
      label: `Plan the ${innerWord}`,
      answered: innerTargets.some((t) => !!childPlans[t.id]?.trim()),
      body: (
        <section className="space-y-3">
          <p className="mr-lede">Plan the {innerWord} inside this {unitName}. Optional.</p>
          <p className="text-xs text-muted-foreground">
            On Finish each one is added to its own Plan log as {startPlanLabel(period)}.
          </p>
          {innerTargets.map((t) => (
            <label key={t.id} className="rv-child-plan">
              <span>{t.label}</span>
              <Textarea
                aria-label={`Plan for ${t.label}`}
                value={childPlans[t.id] ?? ""}
                onChange={(e) => setChildPlans((prev) => ({ ...prev, [t.id]: e.target.value }))}
                rows={2}
                placeholder="Optional"
              />
              <PlanLogGlimpse period={t.period} periodKey={t.key} heading="Plan tab" />
            </label>
          ))}
        </section>
      ),
    },
    {
      id: "gratitude",
      label: "Gratitude",
      answered: gratitude.some((g) => !!g.trim()),
      body: (
        <section className="space-y-2">
          <p className="mr-lede">What are you grateful for, going into this {unitName}?</p>
          <StringListEditor values={gratitude} onChange={setGratitude} placeholder="I'm grateful for…" enterAdvances />
        </section>
      ),
    },
  ]
  const [stepIndex, setStepIndex] = useRitualStep(
    `brain2-ritual-step:start:${period}:${periodKey}`,
    stepDefs.length,
    () => 0,
  )

  const currentStepId = stepDefs[stepIndex]?.id
  useEffect(() => {
    if (currentStepId && ["ahead", "due", "overdue"].includes(currentStepId))
      setVisited((v) => (v.includes(currentStepId) ? v : [...v, currentStepId]))
  }, [currentStepId])

  /** Moving between questions writes progress, the same as Save progress. */
  const goStep = (next: number) => {
    if (!submittedRef.current && snapshot() !== baselineRef.current) handleSaveProgress()
    setStepIndex(next)
  }

  const phase = startRitualPhase(existing)

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) dismiss() }}>
      <DialogContent
        className="hpp95 hpp95-dialog sm:max-w-2xl max-h-[88vh] overflow-hidden flex flex-col"
        data-ui-name="Start ritual"
        data-ui-docs="components/Reviews/README.md"
        // Item detail opens over the ritual (a row tap); working in it must not close the ritual.
        onInteractOutside={(e) => {
          const target = e.target as Element | null
          if (target?.closest?.('[role="dialog"], [data-radix-popper-content-wrapper]')) e.preventDefault()
        }}
      >
        <DialogHeader className="hpp-caption">
          <div className="hpp-caption-mark">
            <span className="hpp-power-lamp" aria-hidden />
            <DialogTitle className="flex items-center gap-2 capitalize">
              <RitualSunIcon className="h-5 w-5" />
              {period} Start ritual
              {phase === "partial" ? (
                <span className="text-xs font-normal text-muted-foreground">· in progress</span>
              ) : null}
            </DialogTitle>
          </div>
          <DialogDescription className="hpp-caption-lead">
            Plan {periodLabel(period, periodKey)}
          </DialogDescription>
        </DialogHeader>

        <div className="hpp-body flex-1 min-h-0">
          <RitualStepper
            tone="dawn"
            steps={stepDefs}
            index={stepIndex}
            onStep={goStep}
            finishLabel="Finish"
            onFinish={handleSave}
          >
            {stepDefs[stepIndex]?.body}
          </RitualStepper>
        </div>

        <div className="rst-actions">
          <button type="button" className="rk-cap rst-own" onClick={dismiss}>
            Close
          </button>
          <button type="button" className="rk-cap rst-own" data-plastic="mod" onClick={handleSaveProgress}>
            Save progress
          </button>
          <button type="button" className="rk-cap rst-own" data-plastic="ink" onClick={handleSave}>
            Submit
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
