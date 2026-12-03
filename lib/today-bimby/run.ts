/**
 * lib/today-bimby/run.ts — BIM chat's `today` lane
 *
 * "What is overall the plan for today?" gets the brief (`brief.ts`) and the first question about the day.
 * The line right after a Today question is its answer, in any words (`ask.ts`); the next question follows.
 * "make the plan", "that's it", or the last answer hands everything to the Plan BIMBY's day card
 * (`startDayFromSeeds`), which then asks its own questions about each must. Nothing is written to To Do until
 * the card is filed. While a day plan card is already live, the brief shows it and asks only what to add.
 */
"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { looksLikeVerb } from "@/lib/ingest/parse-message"
import { liveDayPlan } from "@/lib/plan-bimby/day/store"
import { startDayFromSeeds } from "@/lib/plan-bimby/day/run"
import { askIntent, choicesFor, FINISH, MAKE_CHOICE, nextQuestion, openSession, readAnswer, remarksOf, thingsOf } from "./ask"
import { composeBrief } from "./brief"
import { gatherToday } from "./gather"
import type { TodaySession } from "./types"

/** A session left this long is over; "make the plan" after it starts nothing. */
export const TODAY_TTL_MS = 3 * 60 * 60 * 1000

type TodayState = { session: TodaySession | null; set: (s: TodaySession | null) => void }

export const useTodaySession = create<TodayState>()(
  persist((set) => ({ session: null, set: (session) => set({ session }) }), {
    name: "bimchat-today",
    storage: createJSONStorage(() => localStorage),
  }),
)

export interface TodayReply {
  text: string
  route: string
  dayId?: string
  choices?: { label: string; text: string }[]
}

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

function liveSession(now: Date): TodaySession | null {
  const s = useTodaySession.getState().session
  if (!s || s.closed || s.day !== isoOf(now) || now.getTime() - new Date(s.at).getTime() > TODAY_TTL_MS) return null
  return s
}

/** Ask the next question, or make the plan when none is left. */
function advance(session: TodaySession, now: Date, llm: boolean, noted: string, t0: number): TodayReply {
  const next = nextQuestion(session)
  if (next) {
    useTodaySession.getState().set(next.session)
    return {
      text: [noted, next.text].filter(Boolean).join("\n\n"),
      route: `TODAY · ask ${next.key} · code · ${((Date.now() - t0) / 1000).toFixed(1)}s`,
      choices: choicesFor(next.key, next.session),
    }
  }
  return finish(session, now, llm, noted, t0)
}

function finish(session: TodaySession, now: Date, llm: boolean, noted: string, t0: number): TodayReply {
  useTodaySession.getState().set({ ...session, closed: true, asking: undefined, askedText: undefined })
  const live = liveDayPlan(now)
  // A plan card was already live: what was said goes onto it as words the day lane reads ("also …").
  if (session.hadPlan && live && !live.rejected) {
    const adds = session.adds.map((a) => a.title)
    return {
      text: [noted, adds.length ? `Say "also ${adds[0]}" for each one to put it on the plan card, or type them into the card's box.` : "The plan card above is still the plan. Change it in words: \"drop …\", \"… is a must\", \"until 11pm\", \"file the plan\"."].filter(Boolean).join("\n\n"),
      route: "TODAY · plan live · code",
      dayId: live.id,
    }
  }
  const things = thingsOf(session)
  if (!things.length) {
    return {
      text: [noted, "There is nothing to plan yet: To Do is empty and nothing was named. Tell me what is on your mind for today in one breath and I will lay it out."].filter(Boolean).join("\n\n"),
      route: "TODAY · empty · code",
    }
  }
  const reply = startDayFromSeeds(things, now, {
    llm,
    text: session.said.join("\n") || "What is the plan for today?",
    ...(session.from ? { from: session.from } : {}),
    ...(session.until ? { until: session.until } : {}),
    remarks: remarksOf(session),
    lead: "Here is the plan:",
  })
  if (!reply) return { text: noted || "I could not make a plan from that.", route: "TODAY · empty · code" }
  const low = session.energy !== undefined && session.energy <= 1 ? "Energy is low, so the musts go first and the rest is if time; letting the if-time things go today is fine." : ""
  return {
    text: [noted, low, reply.text].filter(Boolean).join("\n\n"),
    route: `TODAY → ${reply.route} · ${((Date.now() - t0) / 1000).toFixed(1)}s`,
    ...(reply.dayId ? { dayId: reply.dayId } : {}),
    ...(reply.choices?.length ? { choices: reply.choices } : {}),
  }
}

/**
 * The lane body. The ask itself, the answer to an open Today question, or "make the plan" while a session is
 * live. Null for anything else, so the line goes on to the other lanes.
 */
export function tryToday(text: string, now = new Date(), opts: { llm?: boolean; lastBim?: string } = {}): TodayReply | null {
  const t = text.trim()
  if (!t) return null
  const t0 = Date.now()
  const llm = !!opts.llm

  if (askIntent(t)) {
    const src = gatherToday(now)
    const brief = composeBrief(src, now)
    const session = openSession(src, now)
    const next = nextQuestion(session)
    useTodaySession.getState().set(next?.session ?? session)
    const lead = src.plan ? "" : "Answer in any words; skip any question, or say \"make the plan\" whenever you have said enough."
    return {
      text: [brief, lead, next?.text ?? ""].filter(Boolean).join("\n\n"),
      route: `TODAY · brief · code · ${((Date.now() - t0) / 1000).toFixed(1)}s`,
      ...(next ? { choices: choicesFor(next.key, next.session) } : { choices: [MAKE_CHOICE] }),
    }
  }

  const session = liveSession(now)
  if (!session) return null
  if (FINISH.test(t) && !session.asking) return finish(session, now, llm, "", t0)
  if (!session.asking) return null
  // Only the line right after the question is its answer; anything later is its own line.
  const fresh = !opts.lastBim || !session.askedText || opts.lastBim.trim().includes(session.askedText)
  if (!fresh || looksLikeVerb(t, now)) {
    useTodaySession.getState().set({ ...session, asking: undefined, askedText: undefined })
    return null
  }
  const read = readAnswer(session, t)
  if (read.finish) return finish(read.session, now, llm, "", t0)
  return advance(read.session, now, llm, read.noted, t0)
}
