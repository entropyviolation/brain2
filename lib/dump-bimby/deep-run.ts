/**
 * lib/dump-bimby/deep-run.ts — BIM chat's door for long messages: read, check, look at the computer, answer
 *
 * `tryDeep` takes a long personal message. A model reads it (`readWhole`), code checks every item (`deep-read.ts`), a
 * split of time is held against Mac activity (`deep-split.ts`), and one card is shown (`deep-plan.ts`). Nothing is
 * written until Accept. The TALK dial decides how much BIM says over the card. When the BIG setting puts a cloud model
 * first, it reads the message in one call; with "unsure" it is asked only when the local reading left sentences out.
 * With no model the rules still read feelings, the split and the plans, and the rest is kept in your words.
 *
 * `answerDeepAsk` reads a bare yes or no under a card's question.
 */
"use client"

import { withoutEcho } from "@/lib/bim-talk/more"
import type { TalkDial } from "@/lib/filing-bimby/reply"
import { useBimTalkDial } from "@/lib/filing-bimby/dial"
import { dropSaveClaim } from "@/lib/bim-flow/chat-lane"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { isCloudModel } from "@/lib/bim-flow/cloud"
import { ollamaCall, RESIDENT_MODEL, type ModelCall } from "@/lib/bim-flow/ollama"
import { snapshotFromStores } from "@/lib/bim-flow/store-snapshot"
import { appActivities, folderActivities } from "@/lib/close-names"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { pensInScope } from "@/lib/ingest/apply-tracking"
import { acceptEffect, rejectEffect } from "@/lib/report-bimby/decide"
import { gatherEvidence, keptVisits } from "@/lib/report-bimby/run"
import { useReportStore } from "@/lib/report-bimby/store"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { screenTimeOngoingDates, syncScreenTime } from "@/lib/screentime/sync"
import { useThoughtPatternStore, type PatternObservation } from "@/lib/thought-patterns/store"
import { useTaskStore } from "@/lib/task-store"
import { sentences } from "@/lib/thought-patterns/patterns"
import { buildDeepEffects, deepReply, openAsks, type DeepContext } from "./deep-plan"
import { checkDeep, chunks, DEEP_KINDS, DEEP_PASSES, deepSchema, deepSystem, looksLikeLongProse, readShares, tidyDeep, unread, type DeepItem, type DeepKind, type TimeShare } from "./deep-read"
import { readSplit, type SplitRead } from "./deep-split"
import { hasDeadlineGoal, looksLikeDump } from "./parse"
import { buildDumpPlan, storedForDump } from "./run"

/** A small model reads short parts well; a big one reads the message whole. */
const LOCAL_PART = 1400
const CLOUD_PART = 6000
/** Reading stops here and says what is left, so a very long message still gets its card inside the turn. */
const READ_LIMIT_MS = 110_000

export interface WholeRead {
  items: DeepItem[]
  dropped: string[]
  model: string
  calls: number
  ms: number
  /** Parts the clock ran out on, or that failed. */
  missedParts: number
  error?: string
}

/** One model reads the whole message, in parts it can hold. Throws nothing: a failure is on the result. */
export async function readWhole(text: string, model: string, call: ModelCall, limitMs = READ_LIMIT_MS): Promise<WholeRead> {
  const t0 = Date.now()
  const big = isCloudModel(model)
  const raw: DeepItem[] = []
  const dropped: string[] = []
  let calls = 0
  let missedParts = 0
  let error: string | undefined
  for (const part of chunks(text, big ? CLOUD_PART : LOCAL_PART)) {
    const passes: readonly (readonly DeepKind[])[] = big ? [DEEP_KINDS] : DEEP_PASSES
    let ok = false
    for (const kinds of passes) {
      if (Date.now() - t0 > limitMs) break
      try {
        calls++
        const out = await call({ model, system: deepSystem(kinds), user: `MESSAGE:\n${part}`, schema: deepSchema(kinds), maxTokens: big ? 2600 : 1100, temperature: 0 })
        const got = checkDeep(out, part)
        raw.push(...got.items)
        dropped.push(...got.dropped)
        ok = true
      } catch (e) {
        error = e instanceof Error ? e.message : String(e)
      }
    }
    if (!ok) missedParts++
  }
  // Again over the whole message: the same fact can be in two parts.
  const once = checkDeep({ items: raw }, text)
  const tidy = tidyDeep(once.items, text)
  return { items: tidy.items, dropped: [...dropped, ...once.dropped, ...tidy.dropped], model, calls, ms: Date.now() - t0, missedParts, ...(error ? { error } : {}) }
}

/** Sentences left out, as a share. A third or more means the reading was weak. */
const missShare = (text: string, items: readonly DeepItem[], shares: readonly TimeShare[]) => unread(text, items, shares).length / Math.max(1, sentences(text).length)

/** The crew's reading: its first model, then the cloud rung when "unsure" and the first was weak, then the local one when a cloud call failed. */
async function readWithCrew(text: string, shares: readonly TimeShare[], signal?: AbortSignal): Promise<WholeRead | null> {
  const crew = await chatCrew().catch(() => null)
  if (!crew) return null
  const rungs = [...new Set([crew.extract[0] ?? crew.main, ...crew.extract.filter(isCloudModel)])]
  let best: WholeRead | null = null
  for (const [n, model] of rungs.entries()) {
    if (n > 0 && best && !best.missedParts && missShare(text, best.items, shares) < 0.34) break
    const got = await readWhole(text, model, ollamaCall(model, signal), n ? 45_000 : READ_LIMIT_MS)
    if (!best || got.items.length > best.items.length) best = got
  }
  if (best && !best.calls) return null
  if (best?.missedParts && isCloudModel(best.model) && !isPhoneWebStorage()) {
    const local = await readWhole(text, RESIDENT_MODEL, ollamaCall(RESIDENT_MODEL, signal), 70_000)
    if (local.items.length > best.items.length) return { ...local, error: best.error }
  }
  return best
}

const within = <T,>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))])

/** The split against this computer's activity, with Screen Time brought up to date first. */
async function splitNow(shares: readonly TimeShare[], now: Date): Promise<SplitRead | null> {
  if (!shares.length) return null
  await within(syncScreenTime({ now, dates: screenTimeOngoingDates(now) }), 5000)
  const got = await within(gatherEvidence(await keptVisits(), now), 12_000)
  return readSplit(shares, got?.evidence ?? null, [...folderActivities(), ...appActivities()], now.getTime())
}

function context(): DeepContext {
  const snap = snapshotFromStores()
  const tasks = useTaskStore.getState().tasks
  return {
    tasks: storedForDump().tasks,
    people: (snap.people ?? []).map((p) => {
      const relation = tasks.find((t) => t.id === p.id)?.personProfile?.relation?.trim()
      return { name: p.title, ...(relation ? { relation } : {}) }
    }),
    places: pensInScope("location").map((p) => p.name),
  }
}

const TALK_SYSTEM =
  "You are BIM, inside one person's own tracking app. They told you a lot at once. A card under your reply already lists what was found, so do not list it. " +
  "Reply the way a friend who was listening does: two to five plain sentences. They know what they said, so never tell it back to them, and no sentence starts with You did, You are, You have or You felt. " +
  "Say what you make of it: what seems to weigh most, how two things they said pull on each other, or which idea stands out and why. " +
  "Never flatter, no exclamation marks, no emoji, no lecture, no advice unless they asked. Never explain their character, motives or mind. State no new fact about their life; a reading of it is a guess, so word it as one. Never say you saved or logged anything. " +
  "Refer to people as the message does. Never use he, she, him, her, his or hers for anyone. " +
  "Then questions: up to two, specific, about what is unclear or worth knowing (who someone is, what something is for, what they want from it). Never ask what CHECKS already asks. JSON only."
const TALK_SCHEMA = { type: "object", properties: { say: { type: "string", maxLength: 900 }, questions: { type: "array", maxItems: 2, items: { type: "string", maxLength: 160 } } }, required: ["say", "questions"] }

/** The `chat` stop's reply, written by the model that read it. Null leaves the plain one. */
async function talkOver(text: string, plan: ReportPlan, model: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const asks = openAsks(plan).slice(0, 1).map((e) => e.ask!)
    const out = (await ollamaCall(model, signal)({ model, system: TALK_SYSTEM, user: [asks.length ? `CHECKS:\n${asks.join("\n")}` : "", `MESSAGE:\n${text.slice(0, 5000)}`].filter(Boolean).join("\n\n"), schema: TALK_SCHEMA, maxTokens: 420, temperature: 0.5 })) as { say?: string; questions?: unknown }
    const say = withoutEcho(dropSaveClaim(String(out?.say ?? "").trim()), [text])
    if (!say) return null
    const qs = Array.isArray(out.questions) ? out.questions.filter((q): q is string => typeof q === "string" && /\?\s*$/.test(q) && !say.includes(q)) : []
    // The card's own check comes last, so a bare yes or no answers it.
    return [say, [...qs, ...asks].join(" ")].filter(Boolean).join("\n\n")
  } catch {
    return null
  }
}

export interface DeepReply {
  text: string
  reportId: string
  route: string
}

export async function tryDeep(text: string, now: Date, opts: { llm?: boolean; signal?: AbortSignal; dial?: TalkDial } = {}): Promise<DeepReply | null> {
  const dump = looksLikeDump(text) && !hasDeadlineGoal(text)
  const prose = looksLikeLongProse(text)
  if (!prose && !(dump && opts.llm)) return null
  const t0 = Date.now()
  const dial = opts.dial ?? useBimTalkDial.getState().dial
  const shares = readShares(text)
  const [read, split] = await Promise.all([opts.llm ? readWithCrew(text, shares, opts.signal) : null, splitNow(shares, now)])
  opts.signal?.throwIfAborted()
  // No model answered: a dump of plans keeps its own rules card (`tryDump`).
  if (!read?.items.length && dump) return null
  const items = read?.items.length ? read.items : tidyDeep([], text).items
  if (!items.length && !shares.length) return null

  const id = `deep_${now.getTime().toString(36)}`
  const rules = buildDumpPlan(text, now, storedForDump())
  // The rules' plans carry amend, urgency and clocks, so they stay. Their briefs and "the rest" are what the model read.
  const fromRules = rules.plan.effects.filter((e) => e.kind === "pattern" || (dump && !e.leftover)).map((e): Omit<Effect, "id" | "status"> => ({ ...e, group: e.kind === "pattern" ? "Patterns" : "Plans" }))
  const covered = dump ? rules.plan.effects.filter((e) => e.kind !== "pattern" && !e.leftover).map((e) => `${e.title} ${e.evidence.join(" ")}`) : []
  const drafts = [...buildDeepEffects(text, items, shares, split, context(), now, covered), ...fromRules]
  const at = (g?: string) => ORDER.indexOf(g ?? "")
  const effects = drafts
    .map((d, n) => ({ d, n }))
    .sort((a, b) => at(a.d.group) - at(b.d.group) || a.n - b.n)
    .map(({ d }, n): Effect => ({ ...d, ...(d.kind === "pattern" ? { ref: `${id}-${d.ref}` } : {}), id: `${id}-${n}`, status: "pending" }))
  const plan: ReportPlan = {
    id,
    text,
    at: now.toISOString(),
    trace: [
      read?.items.length ? `${read.model} read ${sentences(text).length} sentences in ${read.calls} call${read.calls === 1 ? "" : "s"}, ${(read.ms / 1000).toFixed(1)} s. ${read.items.length} things kept, each with the words it rests on.` : `Read by rules only${read?.error ? `: the model failed (${read.error.slice(0, 120)})` : opts.llm ? ": no model answered" : ": LLM is off"}. Feelings, the time split and plans are found; the rest is kept in your words.`,
      ...(read?.missedParts ? [`${read.missedParts} part${read.missedParts === 1 ? "" : "s"} of the message not read by the model. ${read.missedParts === 1 ? "It is" : "They are"} under Not sorted.`] : []),
      ...(shares.length ? [split?.window ? `Time split held against Screen Time, Chrome and file changes since ${new Date(split.window.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.` : "No recent activity on this computer to hold the time split against."] : []),
      ...(read?.dropped.length ? [`Left out: ${read.dropped.slice(0, 8).join("; ")}.`] : []),
    ],
    effects,
  }
  const obs = rules.hits.map((h, i): PatternObservation => ({ ...h, id: `${id}-${rules.plan.id}-p${i}`, at: now.toISOString(), source: "bim-dump", planId: id, status: "proposed" }))
  if (obs.length) useThoughtPatternStore.getState().add(obs)
  useReportStore.getState().put(plan)
  const talked = dial === "chat" && read?.items.length ? await talkOver(text, plan, read.model, opts.signal) : null
  return {
    text: talked ?? deepReply(items, shares, split, plan, dial),
    reportId: id,
    route: `LONG-READ · ${read?.items.length ? read.model : "rules"} · ${((Date.now() - t0) / 1000).toFixed(1)}s`,
  }
}

const ORDER: readonly string[] = ["Feelings and thoughts", "Right now", "People", "What happened", "Plans", "Ideas", "Food, drink, shopping", "Patterns", "Not sorted"]

const YES = /^(?:yes|yep|yeah|yup|ya|y|correct|right|that'?s right|i am)[.!]*$/i
const NO = /^(?:no|nope|nah|n|wrong|not right|i'?m not)[.!]*$/i

/** "yes" or "no" under a card whose reply ended in one of its questions: that change is saved or set aside. */
export async function answerDeepAsk(text: string, last: { text: string; reportId?: string; asksCard?: string } | undefined): Promise<{ text: string; route: string; about?: string } | null> {
  const t = text.trim()
  const yes = YES.test(t)
  const card = last?.reportId ?? last?.asksCard
  if ((!yes && !NO.test(t)) || !last || !card) return null
  const plan = useReportStore.getState().plans[card]
  const effect = plan && openAsks(plan).find((e) => last.text.trim().endsWith(e.ask!))
  if (!plan || !effect) return null
  if (yes) await acceptEffect(plan.id, effect.id)
  else rejectEffect(plan.id, effect.id)
  const done = useReportStore.getState().plans[plan.id]?.effects.find((e) => e.id === effect.id)
  const next = openAsks(useReportStore.getState().plans[plan.id]!)[0]
  const head = done?.status === "failed" ? `That did not save: ${done.result}` : yes ? "Saved." : "Left out."
  return { text: next && useBimTalkDial.getState().dial !== "log" ? `${head} ${next.ask}` : head, route: "LONG-READ · answer · code", ...(next ? { about: plan.id } : {}) }
}
