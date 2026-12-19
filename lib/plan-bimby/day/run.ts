/**
 * lib/plan-bimby/day/run.ts — BIM chat's door to the day plan
 *
 * `tryDay` is called by `sendToBim` (`lib/ingest/bim-chat.ts`). A message that lists the day becomes a
 * `DayPlan` in `useDayPlanStore` and a chat line pointing at it (`dayId`); the chat draws the card. While
 * that plan is live, a line that changes it ("pack will take 2 hours", "drop water plants", "done paint shelf")
 * or answers BIM's open question is taken here; anything else goes on to the rest of the chat. The rules
 * build the plan at once. With LLM on, a model then adds time guesses and guessed reasons in the background.
 * Nothing is written to To Do or the ledger until the person files or starts the plan.
 */
"use client"

import { readLikelyChoice, type LikelyChoice } from "@/lib/follow-through/likely"
import { dreadLine, realismLine } from "@/lib/follow-through/learn"
import { followLedger } from "@/lib/follow-through/store"
import { looksLikeVerb } from "@/lib/ingest/parse-message"
import { useTaskStore } from "@/lib/task-store"
import { matchTasks } from "../links"
import { usePlanRunStore } from "../store"
import { fileDay, rejectDay, startDayRun } from "./apply"
import { nextAsk, readDayAnswer, type DayQuestion } from "./ask"
import { applyLikely, forecastPlan } from "./likely"
import { estimateFor, type PastRun } from "./estimate"
import { pastRuns } from "./history"
import { thinkWithModel } from "./llm"
import { looksLikeDayPlan, readDay, wantsDayPlan } from "./read"
import { runningTimer, timerMs, type BimTimer } from "@/lib/timer-bimby/store"
import { defaultFrom, defaultUntil, dueDate, layout, orderDay, windowUntil } from "./schedule"
import { liveDayPlan, useDayPlanStore } from "./store"
import { finishDayItem } from "./track"
import { tweakDay } from "./tweak"
import { looksLikeDayUpdate, readDayUpdate, updateCard } from "./update"
import { looksLikeWebQuestion } from "@/lib/bim-flow/web-ask"
import { useReportStore } from "@/lib/report-bimby/store"
import { dayItemId, type DayItem, type DayPlan } from "./types"

export interface DayReply {
  text: string
  route: string
  dayId?: string
  /** An update read against the plan is a card of changes (`update.ts`), drawn by the Report card. */
  reportId?: string
  /** A question the message asked beside the list, for the Web BIMBY to answer in a line of its own. */
  webQuestion?: string
  choices?: { label: string; text: string }[]
}

/** BIM asked "tell me everything for today"; the next line is the list. In memory only. */
let awaitingList = false
/** A window said with the ask ("what should I do now? I have 40 minutes before soundcheck"), kept for the list that follows. */
let awaitingWindow: { until: string; said: string } | null = null

export function buildDayPlan(
  text: string,
  now: Date,
  past: readonly PastRun[] = [],
  openTasks: Parameters<typeof matchTasks>[1] = [],
  window: { until: string; said: string } | null = null,
): DayPlan | null {
  const read = readDay(text)
  if (!read.items.length) return null
  const ids = read.items.map(() => dayItemId())
  const items: DayItem[] = read.items.map((r, i) => {
    const match = matchTasks({ title: r.title }, openTasks, 1)[0]
    return {
      id: ids[i]!,
      title: r.title,
      said: r.said,
      tier: r.tier,
      urgent: r.urgent,
      subtasks: r.subtasks,
      ...(r.note ? { note: r.note } : {}),
      estimate: estimateFor(r.title, r.minutes, past),
      why: "",
      ifNot: "",
      blocker: "",
      ...(r.after !== undefined ? { after: ids[r.after]! } : {}),
      ...(r.due && dueDate(r.due, now) ? { due: { said: r.due, date: dueDate(r.due, now)! } } : {}),
      reasons: r.reasons.length ? r.reasons : ["On your list, with no weight given."],
      ...(match ? { taskId: match.taskId, taskTitle: match.title, useTask: true } : {}),
    }
  })
  const fromHistory = items.filter((i) => i.estimate.source === "history").length
  const said = items.filter((i) => i.estimate.source === "said").length
  const trace = [...read.trace, `Estimates: ${fromHistory} from your own past tasks, ${said} from your words, ${items.length - fromHistory - said} rough guesses to check.`]
  const linked = items.filter((i) => i.taskId)
  if (linked.length) trace.push(`Already on your lists: ${linked.map((i) => `"${i.taskTitle}"`).join(", ")}. Filing moves those to today instead of making copies.`)
  const from = defaultFrom(now, text)
  if (!from && now.getHours() < 5) trace.push("You said it runs now (staying up), so the rows start now, not after sleep.")
  if (from) trace.push(`It is ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}, so the rows start at ${from}, after sleep. Change the start on the card.`)
  // "I have 40 minutes before soundcheck": the plan ends there, not at 23:00.
  const span = windowUntil(text, now) ?? window
  if (span) trace.push(`You said "${span.said}", so the plan ends at ${span.until}. What does not fit shows past the line.`)
  return { id: `dayplan-${now.getTime().toString(36)}`, text, at: now.toISOString(), until: span?.until ?? defaultUntil(now), ...(from && !span ? { from } : {}), items: orderDay(items), remarks: read.remarks, trace, asked: [], revisions: 0 }
}

/** Open the next question on the plan and return it. */
function ask(planId: string): DayQuestion | null {
  const plan = useDayPlanStore.getState().plans[planId]
  const q = plan ? nextAsk(plan) : null
  useDayPlanStore.getState().patch(planId, (p) => ({ ...p, asking: q ? { itemId: q.itemId, key: q.key } : undefined }))
  return q
}

/** The model's notes, merged by item id so an edit or a reorder made meanwhile is kept. */
async function think(planId: string, past: readonly PastRun[], now: Date): Promise<void> {
  const store = useDayPlanStore.getState()
  const snapshot = store.plans[planId]
  if (!snapshot) return
  let line = "No model answered, so the rough guesses stand."
  try {
    const thought = await thinkWithModel(snapshot, past, now)
    if (thought) {
      const byId = new Map(thought.items.map((i) => [i.id, i]))
      const known = new Set(snapshot.items.map((i) => i.id))
      useDayPlanStore.getState().patch(planId, (p) => ({
        ...p,
        model: thought.model,
        items: [
          ...p.items.map((i) => {
            const m = byId.get(i.id)
            if (!m) return i
            const rough = i.estimate.source === "rule" || i.estimate.source === "default"
            return { ...i, ...(rough && m.estimate.source === "model" ? { estimate: m.estimate } : {}), ...(m.guess && !i.guess ? { guess: m.guess } : {}) }
          }),
          ...thought.items.filter((i) => !known.has(i.id)),
        ],
      }))
      line = `Model ${thought.model}: ${thought.timed} time guess${thought.timed === 1 ? "" : "es"}${thought.added.length ? `, noticed ${thought.added.join(", ")}` : ""}${thought.dropped.length ? `; dropped ${thought.dropped.length} answer${thought.dropped.length === 1 ? "" : "s"} that failed the checks` : ""}. Its reasons are guesses until you keep them.`
    }
  } catch (error) {
    line = `The model step failed (${error instanceof Error ? error.message : String(error)}); the rough guesses stand.`
  }
  useDayPlanStore.getState().patch(planId, (p) => ({ ...p, thinking: false, trace: [...p.trace, line] }))
}

function fitLines(plan: DayPlan, now: Date): string {
  return layout(plan, now).lines.join(" ")
}

/** A thing for a plan that was not read from one message: To Do items and answers from the Today BIMBY. */
export interface DaySeed {
  title: string
  tier: DayItem["tier"]
  /** The open task it is. Filing updates it instead of making a copy. */
  taskId?: string
  minutes?: number
  note?: string
  reason: string
  resistance?: number
}

/** A day plan from things already known, laid out like one read from a message. Null with nothing to plan. */
export function planFromSeeds(seeds: readonly DaySeed[], now: Date, opts: { text: string; from?: string; until?: string; remarks?: string[]; past?: readonly PastRun[] }): DayPlan | null {
  if (!seeds.length) return null
  const past = opts.past ?? []
  const titles = new Map(useTaskStore.getState().tasks.map((t) => [t.id, t.title ?? ""]))
  const items: DayItem[] = seeds.map((s) => ({
    id: dayItemId(),
    title: s.title,
    said: s.title,
    tier: s.tier,
    urgent: false,
    subtasks: [],
    ...(s.note ? { note: s.note } : {}),
    estimate: estimateFor(s.title, s.minutes, past),
    why: "",
    ifNot: "",
    blocker: "",
    ...(s.resistance !== undefined ? { resistance: s.resistance } : {}),
    reasons: [s.reason],
    ...(s.taskId ? { taskId: s.taskId, taskTitle: titles.get(s.taskId) || s.title, useTask: true } : {}),
  }))
  const from = opts.from ?? defaultFrom(now)
  const fromHistory = items.filter((i) => i.estimate.source === "history").length
  const trace = [
    `Made from what you answered: ${items.filter((i) => i.taskId).length} from To Do, ${items.filter((i) => !i.taskId).length} said in chat.`,
    `Estimates: ${fromHistory} from your own past tasks, ${items.length - fromHistory} rough guesses to check.`,
  ]
  return { id: `dayplan-${now.getTime().toString(36)}`, text: opts.text, at: now.toISOString(), until: opts.until ?? defaultUntil(now), ...(from ? { from } : {}), items: orderDay(items), remarks: opts.remarks ?? [], trace, asked: [], revisions: 0 }
}

/** The Today BIMBY's door: put a plan made from seeds on a card, with the same reply and questions as `start`. */
export function startDayFromSeeds(seeds: readonly DaySeed[], now: Date, opts: { llm: boolean; text: string; from?: string; until?: string; remarks?: string[]; lead?: string }): DayReply | null {
  // `lead` starts the reply's first sentence in place of "I read that as".
  const t0 = Date.now()
  const past = pastRuns()
  const plan = planFromSeeds(seeds, now, { ...opts, past })
  if (!plan) return null
  return present(plan, past, now, opts.llm, t0, opts.lead)
}

/**
 * "before then", "until the countdown ends": the end of the countdown running now, as the plan's window. Null when
 * the words point at no time or no countdown is running. A clock said in the words wins (`windowUntil`).
 */
export function countdownWindow(text: string, now: Date, timer: BimTimer | null = runningTimer()): { until: string; said: string } | null {
  if (!timer?.minutes || timer.pausedAt) return null
  const said = /\b(?:before|until|till|til|by)\s+(?:then|that|(?:the|my)\s+(?:timer|countdown|alarm)(?:\s+(?:ends|is up|goes off|runs out))?)\b/i.exec(text)
  if (!said) return null
  const left = timerMs(timer, now.getTime()).left ?? 0
  if (left <= 60_000) return null
  const end = new Date(now.getTime() + left)
  if (end.getDate() !== now.getDate()) return null
  return { until: hhmmOf(end), said: `${said[0].trim()} (your countdown ends ${hhmmOf(end)})` }
}

function start(text: string, now: Date, llm: boolean, window: { until: string; said: string } | null = null): DayReply | null {
  const t0 = Date.now()
  window = window ?? countdownWindow(text, now)
  const past = pastRuns()
  const open = useTaskStore.getState().tasks.filter((t) => !t.completed)
  const plan = buildDayPlan(text, now, past, open, window)
  if (!plan) return null
  return present(plan, past, now, llm, t0)
}

function present(plan: DayPlan, past: readonly PastRun[], now: Date, llm: boolean, t0: number, lead?: string): DayReply {
  const forecast = forecastPlan(plan, followLedger(), now)
  if (forecast) {
    plan.trace.push(forecast.slips.length ? `Likely day: about ${forecast.about} of ${forecast.n}. ${forecast.slips.length} named to move.` : `Likely day: about ${forecast.about} of ${forecast.n}. It already looks like a day you finish.`)
  }
  useDayPlanStore.getState().put({
    ...plan,
    thinking: llm,
    ...(forecast
      ? {
          likely: {
            shown: true,
            expected: forecast.expected,
            n: forecast.n,
            slips: forecast.slips.map(({ itemId, title, move, hour }) => ({ itemId, title, move, ...(hour !== undefined ? { hour } : {}) })),
          },
        }
      : {}),
  })
  if (llm) void think(plan.id, past, now)
  const count = (tier: DayItem["tier"]) => plan.items.filter((i) => i.tier === tier).length
  const weights = [count("must") ? `${count("must")} must` : "", count("important") ? `${count("important")} important` : "", count("rest") ? `${count("rest")} if there is time` : ""].filter(Boolean).join(", ")
  const urgent = plan.items.filter((i) => i.urgent).length
  const dues = [...new Set(plan.items.flatMap((i) => (i.due ? [i.due.said] : [])))]
  const n = plan.items.length
  const things = `${n} thing${n === 1 ? "" : "s"}`
  const day = plan.from ? `today, starting ${plan.from} after you sleep` : now.getHours() < 5 ? "today, starting now" : "the rest of today"
  const firstLine = [
    `${lead ?? "I read that as"} ${things} for ${day}: ${weights}${urgent === n && n > 1 ? ", all as soon as you can" : ""}.`,
    dues.length ? `${dues.length === 1 && plan.items.every((i) => i.due) ? (n === 1 ? "It is" : "All are") : "Some are"} due by ${dues.map((d) => (/week/.test(d) ? `the end of ${d}` : d)).join(" or ")} at the latest; filing sets that as the deadline.` : "",
    // With a model coming, the times on the card will change, so the reply does not quote numbers that go stale.
    llm ? "The card has the times and whether it fits; it updates when the model's guesses come in." : fitLines(plan, now),
  ].filter(Boolean).join(" ")
  const realism = realismLine(followLedger(), plan.items.length)
  const q = ask(plan.id)
  const webQuestion = plan.remarks.find((r) => looksLikeWebQuestion(`${r}?`))
  const choices = [...(q?.choices ?? []), ...(forecast?.choices ?? [])]
  const text2 = [
    firstLine,
    realism ?? "",
    forecast?.text ?? "",
    `Every row is editable: the time, the weight, the order, and the reasons. Nothing is on To Do until you file it.`,
    webQuestion ? `I am looking up "${webQuestion}" and will answer under this.` : "",
    q?.text ?? "",
  ].filter(Boolean).join("\n\n")
  return { text: text2, route: `DAY · rules · ${((Date.now() - t0) / 1000).toFixed(1)}s`, dayId: plan.id, ...(webQuestion ? { webQuestion: `${webQuestion}?` } : {}), ...(choices.length ? { choices } : {}) }
}

/** Keep / Use / Change. The choice stays on the plan. Use rewrites the rows, then the open question continues. */
function settleLikely(live: DayPlan, choice: LikelyChoice, now: Date): DayReply {
  const chosenAt = now.toISOString()
  if (choice === "change") {
    useDayPlanStore.getState().patch(live.id, (p) => ({ ...p, asking: undefined, likely: { ...p.likely!, choice, chosenAt } }))
    return { text: "Say the change: drop something, shorten it, or move it.", route: "DAY · likely · change", dayId: live.id }
  }
  if (choice === "use") {
    const forecast = forecastPlan(live, followLedger(), now)
    if (forecast?.slips.length) {
      const applied = applyLikely(live, forecast)
      useDayPlanStore.getState().put({
        ...applied.plan,
        likely: {
          shown: true,
          expected: forecast.expected,
          n: forecast.n,
          slips: forecast.slips.map(({ itemId, title, move, hour }) => ({ itemId, title, move, ...(hour !== undefined ? { hour } : {}) })),
          choice,
          chosenAt,
          dropped: applied.dropped,
        },
      })
      const q = ask(applied.plan.id)
      return {
        text: [applied.said, fitLines(applied.plan, now), q?.text ?? ""].filter(Boolean).join("\n\n"),
        route: "DAY · likely · use",
        dayId: live.id,
        ...(q ? { choices: q.choices } : {}),
      }
    }
  }
  useDayPlanStore.getState().patch(live.id, (p) => ({ ...p, likely: { ...p.likely!, choice: "keep", chosenAt } }))
  const plan = useDayPlanStore.getState().plans[live.id] ?? live
  const q = plan.asking ? nextAsk(plan) : null
  return { text: ["Kept as it is.", q?.text ?? ""].filter(Boolean).join("\n\n"), route: "DAY · likely · keep", dayId: live.id, ...(q ? { choices: q.choices } : {}) }
}

const hhmmOf = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`

/** Read an update against the live plan into a card of changes. Null when it changes nothing. */
function update(live: DayPlan, text: string, now: Date): DayReply | null {
  const t0 = Date.now()
  const since = hhmmOf(new Date(live.heardAt ?? live.at))
  const read = readDayUpdate(live, text, { since, now })
  if (!read.changes.length) return null
  const card = updateCard(live.id, text, now, read)
  useReportStore.getState().put(card)
  useDayPlanStore.getState().patch(live.id, (p) => ({ ...p, heardAt: now.toISOString() }))
  const count = (op: string) => read.changes.filter((c) => c.op === op).length
  const lines = read.changes.filter((c) => c.op === "line").length
  const parts = [count("add") ? `${count("add")} to add` : "", count("done") + read.changes.filter((c) => c.op === "add" && c.doneAt).length ? `${count("done") + read.changes.filter((c) => c.op === "add" && c.doneAt).length} done` : "", count("feel") ? `${count("feel")} feeling${count("feel") === 1 ? "" : "s"}` : "", lines ? `${lines} for Tracking, Notes or Shopping` : ""].filter(Boolean)
  const text2 = [
    `I read that as an update to today's plan: ${parts.join(", ")}. Nothing changes until you accept each one; edit a field first if it is off.`,
    read.heard.length ? `${read.heard.length} line${read.heard.length === 1 ? "" : "s"} I heard but did not file (they are in "how I read it").` : "",
  ].filter(Boolean).join("\n\n")
  return { text: text2, route: `DAY · update · rules · ${((Date.now() - t0) / 1000).toFixed(1)}s`, dayId: live.id, reportId: card.id }
}

export async function tryDay(text: string, now = new Date(), opts: { llm?: boolean; lastBim?: string } = {}): Promise<DayReply | null> {
  const t = text.trim()
  if (!t) return null
  if (awaitingList) {
    awaitingList = false
    const window = awaitingWindow
    awaitingWindow = null
    if (!/\?\s*$/.test(t) && !looksLikeVerb(t, now) && readDay(t).items.length) return start(t, now, !!opts.llm, window)
  }
  const live = liveDayPlan(now)
  // A long update about the day ("update on this plan- …") is changes to the plan, not a new plan and not a stream.
  if (live && looksLikeDayUpdate(live, t) && (!looksLikeDayPlan(t) || /\bupdate/i.test(t))) {
    const updated = update(live, t, now)
    if (updated) return updated
  }
  if (looksLikeDayPlan(t)) return start(t, now, !!opts.llm)

  if (live) {
    if (live.likely?.shown && !live.likely.choice) {
      const choice = readLikelyChoice(t)
      if (choice) return settleLikely(live, choice, now)
    }
    const store = useDayPlanStore.getState()
    // A change to the plan, said in chat.
    const tw = tweakDay(live, t, pastRuns())
    if (tw) {
      const reply = (said: string, extra: Partial<DayReply> = {}): DayReply => ({ text: said, route: "DAY · tweak · code", dayId: live.id, ...extra })
      if (tw.act?.kind === "file") return reply(fileDay(live.id, now).message)
      if (tw.act?.kind === "start") return reply(startDayRun(live.id, now).message)
      if (tw.act?.kind === "reject") {
        rejectDay(live.id)
        return { text: "Okay, that plan is set aside. Nothing was filed from it that was not already filed.", route: "DAY · tweak · code" }
      }
      if (tw.act?.kind === "done" || tw.act?.kind === "play") {
        const item = live.items.find((i) => i.id === (tw.act as { itemId: string }).itemId)!
        const run = usePlanRunStore.getState().run
        const row = run && run.id === live.runId ? run.items.find((i) => i.id === item.id) : undefined
        if (tw.act.kind === "play") {
          if (!row) return reply("Start the plan first, then I can put a row on the clock.")
          usePlanRunStore.getState().play(item.id, now)
          return reply(`"${item.title}" is on the clock.`)
        }
        if (row) {
          usePlanRunStore.getState().complete(item.id, now)
          const effects = usePlanRunStore.getState().run?.items.find((i) => i.id === item.id)?.effects ?? []
          return reply(`Done: "${item.title}". ${effects.at(-1) ?? ""}`.trim())
        }
        if (!live.filed) return reply("File or start the plan first, so there is a task to check off.")
        return reply(`Done: "${item.title}". ${finishDayItem(live, item, 0, now) ?? "It was already done."}`)
      }
      store.put(tw.plan)
      return reply(`${tw.said} ${fitLines(tw.plan, now)}`)
    }
    // The answer to BIM's open question. Only right after BIM asked it; a command is never an answer.
    if (live.asking) {
      const fresh = !opts.lastBim || /\?\s*(?:My guess:[\s\S]*)?$/.test(opts.lastBim.trim())
      if (!fresh) store.patch(live.id, (p) => ({ ...p, asking: undefined }))
      else if (!looksLikeVerb(t, now)) {
        const ans = readDayAnswer(live, t)
        if (ans) {
          store.put(ans.plan)
          const item = ans.plan.items.find((i) => i.id === live.asking!.itemId)
          const dread = live.asking.key === "resistance" && item?.resistance !== undefined ? dreadLine(followLedger(), item.resistance) : null
          const q = ask(live.id)
          const done = !q && !ans.plan.quiet ? "That is every reason I wanted to ask about. File the plan when it looks right, or start it." : ""
          return { text: [ans.noted, dread ?? "", q?.text ?? done].filter(Boolean).join("\n\n") || "Skipped.", route: "DAY · answer · code", ...(q ? { choices: q.choices } : {}) }
        }
      }
    }
  }
  if (wantsDayPlan(t)) {
    awaitingList = true
    awaitingWindow = windowUntil(t, now)
    if (awaitingWindow) {
      return {
        text: `You have until ${awaitingWindow.until}. Tell me what is on your mind for that time, in one breath, and say which things must happen. I will fit what I can before ${awaitingWindow.until} and show what does not fit.`,
        route: "DAY · ask · code",
      }
    }
    return { text: "Tell me everything on your mind for the rest of today, in one breath. Say which things must happen and which are important, and I will lay it out with time estimates for you to edit.", route: "DAY · ask · code" }
  }
  return null
}

/** The card's tweak box: the same rules as a chat line. False when the words changed nothing. */
export function reviseDay(planId: string, instruction: string, now = new Date()): string | null {
  const plan = useDayPlanStore.getState().plans[planId]
  if (!plan) return null
  const tw = tweakDay(plan, instruction, pastRuns())
  if (!tw) return null
  if (tw.act?.kind === "file") return fileDay(planId, now).message
  if (tw.act?.kind === "start") return startDayRun(planId, now).message
  if (tw.act) return null
  useDayPlanStore.getState().put(tw.plan)
  return tw.said
}
