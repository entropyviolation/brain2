/**
 * lib/told-bimby/run.ts — Lane `told`: a long "told" line filed much further than a log line
 *
 * Code only, so it works with LLM off. One lane, three readers, one undo step each:
 * - "mostly working on X this whole time" logs a work block (`applyWork`).
 * - "launch A, B and C before New York" sets launch deadlines to the trip's departure day, and asks
 *   once when no flight or trip matches (`applyLaunch`, `waitingLaunch`).
 * - a story about a past day becomes one Report card (`storyPlan`): the story on that day's Day Log,
 *   a note per person named, and each lesson as a reminder.
 *
 * `read.ts` parses, `apply.ts` writes. `tryTold` is the lane body; null leaves the line to the next lane.
 */
"use client"

import { findDay } from "@/lib/ingest/bim-tell"
import { bareDay } from "@/lib/head-list-bimby/read"
import { itemTitle } from "@/lib/item-utils"
import { personRecords } from "@/lib/people-i-know"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTaskStore } from "@/lib/task-store"
import { applyLaunch, applyWork, storyDay, storyPlan, tripDeparture, type ToldReply } from "./apply"
import { readLaunchBefore, readPastDayStory, readWorkBlock, type LaunchRead } from "./read"

/** How long a launch clarification waits for the day. */
export const TOLD_WAIT_MS = 30 * 60_000

let waitingLaunch: { launch: LaunchRead; at: number } | null = null

export function resetToldForTests(): void {
  waitingLaunch = null
}

/** People in People I Know, by name, so a story can match who it names. */
function knownPeople(): string[] {
  const { tasks, lists } = useTaskStore.getState()
  return personRecords(tasks, lists).map((p) => itemTitle(p)).filter(Boolean)
}

/** The lane body. Null leaves the line for the next lane. */
export function tryTold(text: string, now = new Date()): ToldReply | null {
  const t = text.trim()
  if (!t) return null
  if (waitingLaunch && now.getTime() - waitingLaunch.at > TOLD_WAIT_MS) waitingLaunch = null
  if (waitingLaunch && bareDay(t)) {
    const hit = findDay(t, now, "future")
    if (hit) return applyLaunch(waitingLaunch.launch, { title: waitingLaunch.launch.place, date: hit.iso, from: "fact" }, now)
  }

  const work = readWorkBlock(t)
  if (work) return applyWork(work, now)

  const launch = readLaunchBefore(t)
  if (launch) {
    const day = tripDeparture(launch.place, now)
    if (day) return applyLaunch(launch, day, now)
    waitingLaunch = { launch, at: now.getTime() }
    return { text: `I found nothing for ${launch.place} on your flights or trips. What day does it leave? Say it ("the 23rd") and I'll set that as the launch deadline.`, route: "TOLD · launch · asked · code" }
  }

  const story = readPastDayStory(t, now, knownPeople())
  if (story) {
    const day = storyDay(story, now)
    if (!day) return null
    const plan = storyPlan(story, day, now)
    useReportStore.getState().put(plan)
    const who = story.people.length ? `, a note on each person named (${story.people.join(", ")})` : ""
    const lessons = story.lessons.length ? ", and each lesson as a reminder" : ""
    return {
      text: `I read that as a story about ${day.date} (${day.why}). One card proposes ${plan.effects.length} changes: the story on that day's Day Log${who}${lessons}. Nothing is saved until you accept.`,
      route: "TOLD · story · card · code",
      reportId: plan.id,
      evidence: plan.trace,
    }
  }
  return null
}
