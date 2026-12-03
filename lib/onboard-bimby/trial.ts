/**
 * lib/onboard-bimby/trial.ts — A test run of the first-run walk, on your own account
 *
 * Say the test phrase (`TRIAL_PHRASE`) in BIM chat to see setup exactly as a new person would, without a test
 * account. The phrase is nonsense on purpose, so nobody says it by accident.
 *
 * Nothing you already have is changed or removed:
 * - The walk you had (status, step, profile, cards) is copied aside and put back when the test ends.
 * - The name step never removes your "My name is …" note; the about step never replaces a home you already set;
 *   the coach step never changes your coach text times.
 * - Everything else is additive (`apply.ts` skips what is already there).
 *
 * At the end ("finish", the last step, or "stop setup") BIM asks: keep what the test added, or take it back.
 * "keep test" and "discard test" end it at any point. Take-back removes only the writes the test made.
 */
"use client"

import { useTaskStore } from "@/lib/task-store"
import { undoCreated } from "./apply"
import { offerText } from "./script"
import { useSetupStore, type Created, type WalkSnapshot } from "./store"

/** The test phrase. A whole line, any case. */
export const TRIAL_PHRASE = "asfgahefgeriuvgeurfasgre"

const S = () => useSetupStore.getState()
const route = (what: string) => `SETUP · test · ${what} · code`
const clean = (s: string) => s.toLowerCase().replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim()

export function isTrialPhrase(text: string): boolean {
  return clean(text) === TRIAL_PHRASE
}

export function inTrial(): boolean {
  return !!S().trial
}

function snapshot(): WalkSnapshot {
  const st = S()
  return {
    status: st.status,
    step: st.step,
    awaiting: st.awaiting,
    openId: st.openId,
    profile: st.profile,
    proposals: st.proposals,
    history: st.history,
    startedAt: st.startedAt,
    finishedAt: st.finishedAt,
  }
}

/** Start (or start again) a test run: the walk aside, then the first-run offer as a new person sees it. */
export function startTrial(now: Date) {
  const had = S().trial
  const trial = had ? { ...had, ending: false } : { startedAt: now.getTime(), backup: snapshot(), created: [], lists: [] }
  S().reset()
  S().set({ trial, status: "offered" })
  return {
    text: [
      had ? "Test run, from the top." : "Test run of the first-run walk.",
      "Your data is safe: nothing you have is changed or removed. At the end you choose to keep what the test added or take it back (\"keep test\" or \"discard test\" any time).",
      "",
      offerText(),
    ].join("\n"),
    route: route("welcome"),
    choices: [
      { label: "let's go", text: "let's go" },
      { label: "tour the app", text: "tour" },
      { label: "discard test", text: "discard test" },
    ],
  }
}

/** Writes made during a test run, so take-back can find them. */
export function noteTrialWrites(created: Created[], listsBefore?: Set<string>) {
  const t = S().trial
  if (!t) return
  const lists = listsBefore ? useTaskStore.getState().lists.map((l) => l.id).filter((id) => !listsBefore.has(id)) : []
  if (!created.length && !lists.length) return
  S().set({ trial: { ...t, created: [...t.created, ...created], lists: [...t.lists, ...lists] } })
}

export const listIds = () => new Set(useTaskStore.getState().lists.map((l) => l.id))

/** The question at the end of a test run, added to the finish or stop reply. */
export function trialEndAsk<R extends { text: string; choices?: { label: string; text: string }[] }>(reply: R): R {
  const t = S().trial
  if (!t) return reply
  S().set({ trial: { ...t, ending: true } })
  const n = t.created.length
  return {
    ...reply,
    text: `${reply.text}\n\nThat was a test run. ${n ? `It added ${n} ${n === 1 ? "thing" : "things"}.` : "It added nothing."} Keep ${n === 1 ? "it" : "them"}, or take ${n === 1 ? "it" : "them"} back? Your own data stays either way.`,
    choices: [
      { label: "keep test", text: "keep test" },
      { label: "discard test", text: "discard test" },
    ],
  }
}

/** "undo" during a test took these back already; take-back no longer counts them. */
export function forgetTrialWrites(created: Created[]) {
  const t = S().trial
  if (!t) return
  const gone = new Set(created.map((c) => `${c.store}:${c.id}`))
  S().set({ trial: { ...t, created: t.created.filter((c) => !gone.has(`${c.store}:${c.id}`)) } })
}

const KEEP = /^(keep test|keep (the )?test( run)?|keep it|keep them|keep all|keep)$/
const DISCARD = /^(discard test|discard (the )?test( run)?|take (it|them|that) back|throw (it|them) away|discard|end test|delete test)$/

/**
 * A line during a test run that ends it. "keep test" / "discard test" work any time; "keep" / "take it back" once
 * the walk has ended. Null otherwise.
 */
export function tryTrialEnd(text: string) {
  const t = S().trial
  if (!t) return null
  const s = clean(text)
  const keep = KEEP.test(s) && (t.ending || s.includes("test"))
  const discard = DISCARD.test(s) && (t.ending || s.includes("test"))
  if (!keep && !discard) return null
  let removed = 0
  let listsGone = 0
  if (discard) {
    removed = undoCreated(t.created)
    const tasks = useTaskStore.getState()
    for (const id of t.lists) {
      if (tasks.lists.some((l) => l.id === id) && !useTaskStore.getState().tasks.some((x) => x.lists?.includes(id))) {
        useTaskStore.getState().deleteList(id)
        listsGone++
      }
    }
  }
  // The walk you had before the test comes back.
  S().set({ ...t.backup, trial: undefined })
  const text2 = keep
    ? `Test over. Kept what it added (${t.created.length} ${t.created.length === 1 ? "thing" : "things"}). Your setup is back where it was.`
    : `Test over. Took back ${removed} ${removed === 1 ? "thing" : "things"}${listsGone ? ` and ${listsGone} empty ${listsGone === 1 ? "list" : "lists"}` : ""} the test added. Nothing else was touched; your setup is back where it was.`
  return { text: text2, route: route(keep ? "kept" : "taken back") }
}
