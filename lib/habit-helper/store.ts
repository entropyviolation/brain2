/**
 * lib/habit-helper/store.ts — The Habits BIMBY's chat: lines, the changes each proposes, what was decided
 *
 * Per device, in `localStorage` (`habithelper-chat-v1`), outside the vault. A BIMBY line carries its
 * proposals (each `accepted` or `dismissed`, or still open) and its asks (a clause two habits fit; the
 * person picks one, then code computes the proposal). Opening the chat once a day lists today's unmet
 * habits with a nudge each and asks the first why-question; each answer asks the next, at most
 * `flow.ask.maxQuestions` a day. Nothing reaches the habits until Accept. A bulk delete ("delete all existing
 * habits") is asked "are you sure?" and waits in `pendingPurge`; only a typed yes deletes.
 */
"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { dateKey } from "@/lib/tracking-helper/clock"
import type { AcceptGrade } from "@/lib/accept-grade"
import { applyProposals, applyPurge, buildContext, purgeData } from "./accept"
import type { PendingPurge } from "./purge"
import { computeItem, editProposal, reviseProposal, type ProposalPatch } from "./compute"
import { loadFlow } from "./flow"
import { nudges, whyQueue } from "./history"
import type { PendingSpan } from "./evidence"
import { bimLogs } from "./logs"
import { habitsBimbyBlueprint } from "@/lib/agents/adapters/habit-helper"
import { infoText, isInfoRequest } from "@/lib/agents/info"
import { runHabitsBimby, type PendingWhy } from "./run"
import type { Tagged } from "./tags"
import { learnNotTitle, loadSubjectMemory } from "./subject"
import type { Ask, HabitRoute, Proposal, TraceStage } from "./types"

export type Decision = "accepted" | "dismissed"

export interface BimbyLine {
  id: string
  who: "you" | "bimby"
  text: string
  at: string
  route?: HabitRoute
  proposals?: Proposal[]
  decided?: Record<string, Decision>
  /** Rows accepted with the Neutral key (`lib/accept-grade.ts`): written, never a good example. */
  grades?: Record<string, AcceptGrade>
  asks?: Ask[]
  /** Ask id → the habit picked. */
  chosen?: Record<string, string>
  /** Kept so an ask can be computed after the pick. */
  tagged?: Pick<Tagged, "tags" | "clauses">
  /** This line is a why-question. */
  why?: PendingWhy
  /** Open the Reasons view on this habit. */
  reasonsFor?: string
  /** The words came from BIM chat ("tell habits bimby …"). */
  fromBim?: boolean
  /** Proposal id → the Book item its Accept logged pages on, so the row can open that Book. */
  books?: Record<string, string>
  model?: string
  ms?: number
  trace?: TraceStage[]
}

interface BimbyState {
  lines: BimbyLine[]
  busy: boolean
  pending: PendingWhy | null
  /** A session found in the BIM log with one end known, waiting for the other. */
  pendingSpan: PendingSpan | null
  /** "Delete all … habits" asked "are you sure?" and waits for a yes (`purge.ts`). */
  pendingPurge: PendingPurge | null
  /** Why-questions asked, with the day they were asked on. */
  asked: { habitId: string; day: string; on: string }[]
  /** The day the opening nudges were last shown. */
  greetedOn: string | null
  open: () => void
  /** `llm: false` (BIM chat with LLM off) runs the rules alone: no model is asked. */
  send: (text: string, opts?: { fromBim?: boolean; llm?: boolean }) => Promise<void>
  edit: (lineId: string, proposalId: string, raw: string) => void
  /** Change any part of a row (habit, day, state, amount, text, reason, times) before Accept. */
  revise: (lineId: string, proposalId: string, patch: ProposalPatch) => void
  /** `grade` "ok" is the Neutral accept: the same write, marked so it is never learned from as right. */
  accept: (lineId: string, ids?: string[], grade?: AcceptGrade) => string
  dismiss: (lineId: string, proposalId: string) => void
  /** These words were not a book: the row logs no pages on a Book, and the words are never read as a title again. */
  notABook: (lineId: string, proposalId: string) => void
  choose: (lineId: string, askId: string, habitId: string) => void
  clear: () => void
}

let seq = 0
const newId = () => `hh-${Date.now().toString(36)}-${++seq}`
const MAX_LINES = 60
/** Open habits listed on open; the most specific nudges come first. */
const OPEN_SHOWN = 6
const nowIso = () => new Date().toISOString()

/** 11/30/2026, as the person writes dates. */
const usDate = (iso: string) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`
}

/**
 * The cell's change note: how it was accepted, where, and the person's whole message word for word, with the day
 * it was said. "Accepted from BIM chat, in your own words: “…” on 11/30/2026".
 */
export function acceptNote(lines: BimbyLine[], lineId: string, grade: AcceptGrade): string | undefined {
  const i = lines.findIndex((l) => l.id === lineId)
  if (i < 0) return undefined
  const said = lines.slice(0, i).reverse().find((l) => l.who === "you")
  const where = lines[i]!.fromBim ? "BIM chat" : "the Habits chat"
  const how = grade === "ok" ? "Neutrally accepted" : "Accepted"
  return said ? `${how} from ${where}, in your own words: “${said.text}” on ${usDate(said.at)}` : `${how} from ${where}`
}

export const openProposals = (l: BimbyLine) => (l.proposals ?? []).filter((p) => !l.decided?.[p.id])
export const openAsks = (l: BimbyLine) => (l.asks ?? []).filter((a) => !l.chosen?.[a.id])

/** The next why-question as a BIMBY line, or null when today's are used up or none is due. */
function nextWhy(state: Pick<BimbyState, "asked">): { line: BimbyLine; pending: PendingWhy; asked: BimbyState["asked"] } | null {
  const flow = loadFlow()
  const today = dateKey(new Date())
  const todays = state.asked.filter((a) => a.on === today)
  if (todays.length >= flow.ask.maxQuestions) return null
  const q = whyQueue(buildContext(), flow, todays)[0]
  if (!q) return null
  const pending = { habitId: q.habitId, day: q.day }
  return { line: { id: newId(), who: "bimby", text: `${q.text} (Your words are saved as written. “skip” passes.)`, at: nowIso(), why: pending }, pending, asked: [...state.asked.filter((a) => a.on === today), { ...pending, on: today }] }
}

export const useHabitsBimby = create<BimbyState>()(
  persist(
    (set, get) => ({
      lines: [],
      busy: false,
      pending: null,
      pendingSpan: null,
      pendingPurge: null,
      asked: [],
      greetedOn: null,

      open: () => {
        const today = dateKey(new Date())
        if (get().greetedOn === today) return
        const list = nudges(buildContext())
        const shown = list.slice(0, OPEN_SHOWN)
        const rest = list.length - shown.length
        const text = list.length
          ? `Still open today (${list.length}):\n${shown.map((n) => `• ${n.habit}: ${n.text}`).join("\n")}${rest ? `\n…and ${rest} more. Ask “what's left today?” for all of them.` : ""}`
          : "Every daily habit is done or marked for today."
        const greet: BimbyLine = { id: newId(), who: "bimby", text, at: nowIso(), route: "nudge" }
        const why = get().pending ? null : nextWhy(get())
        set((s) => ({ greetedOn: today, lines: [...s.lines, greet, ...(why ? [why.line] : [])].slice(-MAX_LINES), ...(why ? { pending: why.pending, asked: why.asked } : {}) }))
      },

      send: async (raw, opts) => {
        const text = raw.trim()
        if (!text || get().busy) return
        set((s) => ({ busy: true, lines: [...s.lines, { id: newId(), who: "you" as const, text, at: nowIso() }].slice(-MAX_LINES) }))
        const t0 = Date.now()
        // "info" is answered from the Blueprint and runs nothing else.
        if (isInfoRequest(text)) {
          set((s) => ({ busy: false, lines: [...s.lines, { id: newId(), who: "bimby" as const, text: infoText(habitsBimbyBlueprint(), { href: "/lab/habit-helper" }), at: nowIso(), ms: Date.now() - t0 }].slice(-MAX_LINES) }))
          return
        }
        try {
          const flow = loadFlow()
          const crew = opts?.llm === false ? null : await chatCrew().catch(() => null)
          const ladder = flow.match.ladder.length ? flow.match.ladder : crew?.extract ?? []
          const ctx = buildContext()
          // Words handed over from BIM chat are a message of their own, never the answer to a question open here.
          const fromBim = !!opts?.fromBim
          // An audit should not offer a row that is already waiting for Accept.
          const knownUnlogged = get().lines.flatMap((l) => openProposals(l).filter((p) => p.day).map((p) => `${p.habitId}:${p.day}`))
          // A bulk delete's yes may come from BIM chat too (`lib/ingest/bimby-handoff.ts`), so it is offered either way.
          const run = await runHabitsBimby({ text, flow, ctx, call: crew ? ollamaCall(crew.main) : null, ladder, pending: fromBim ? null : get().pending, pendingSpan: fromBim ? null : get().pendingSpan, logs: bimLogs(), memory: loadSubjectMemory(), purge: purgeData(), pendingPurge: get().pendingPurge, knownUnlogged })
          // Only a typed yes to "are you sure?" deletes, and only the habits named in the question.
          if (run.purgeConfirmed) {
            const names = applyPurge(run.purgeConfirmed.ids)
            run.reply = names.length
              ? `Deleted ${names.length} ${names.length === 1 ? "habit" : "habits"} and every cell ${names.length === 1 ? "it held" : "they held"}. ${run.purgeConfirmed.builtIn || run.purgeConfirmed.neverDone ? "The rest are as they were." : "The habit list is empty: add new ones from the Habits page, or tell me what to track."}`
              : "Those habits were already gone. Nothing was deleted."
          } else if (run.purgeDropped && run.route !== "purge-reply") {
            run.reply = `(The delete was dropped. Nothing was deleted.)\n${run.reply}`
          }
          const line: BimbyLine = {
            id: newId(),
            who: "bimby",
            text: run.reply,
            at: nowIso(),
            route: run.route,
            proposals: run.proposals,
            decided: {},
            asks: run.asks,
            chosen: {},
            ...(run.asks.length ? { tagged: { tags: run.tags, clauses: (run.trace.find((t) => t.stage === "tag")?.output as Tagged | undefined)?.clauses ?? [] } } : {}),
            ...(run.reasonsFor ? { reasonsFor: run.reasonsFor } : {}),
            ...(fromBim ? { fromBim: true } : {}),
            model: run.model,
            ms: Date.now() - t0,
            trace: run.trace,
          }
          const answered = run.route === "answer"
          const after = answered ? { ...get(), pending: null } : get()
          const why = answered ? nextWhy(after) : null
          set((s) => ({
            busy: false,
            pendingSpan: run.pendingSpan ?? (fromBim ? s.pendingSpan : null),
            pendingPurge: run.purgeAsked ? { ...run.purgeAsked, ...(fromBim ? { fromBim: true } : {}) } : null,
            lines: [...s.lines, line, ...(why ? [why.line] : [])].slice(-MAX_LINES),
            ...(answered ? { pending: why?.pending ?? null } : {}),
            ...(why ? { asked: why.asked } : {}),
          }))
        } catch (err) {
          set((s) => ({ busy: false, lines: [...s.lines, { id: newId(), who: "bimby" as const, text: `That failed: ${err instanceof Error ? err.message : "error"}.`, at: nowIso() }].slice(-MAX_LINES) }))
        }
      },

      edit: (lineId, proposalId, raw) =>
        set((s) => ({ lines: s.lines.map((l) => (l.id === lineId ? { ...l, proposals: l.proposals?.map((p) => (p.id === proposalId ? editProposal(p, raw) : p)) } : l)) })),

      revise: (lineId, proposalId, patch) => {
        const ctx = buildContext()
        set((s) => ({ lines: s.lines.map((l) => (l.id === lineId ? { ...l, proposals: l.proposals?.map((p) => (p.id === proposalId ? reviseProposal(p, patch, ctx) : p)) } : l)) }))
      },

      accept: (lineId, ids, grade = "good") => {
        const line = get().lines.find((l) => l.id === lineId)
        if (!line) return ""
        const pick = openProposals(line).filter((p) => !ids || ids.includes(p.id))
        const note = acceptNote(get().lines, lineId, grade)
        const result = applyProposals(pick, { lineId, noteOf: () => note })
        set((s) => ({ lines: s.lines.map((l) => (l.id === lineId ? { ...l, decided: { ...l.decided, ...Object.fromEntries(result.wrote.map((id) => [id, "accepted" as const])) }, ...(grade === "ok" ? { grades: { ...l.grades, ...Object.fromEntries(result.wrote.map((id) => [id, grade])) } } : {}), ...(result.books ? { books: { ...l.books, ...result.books } } : {}) } : l)) }))
        return result.message
      },

      notABook: (lineId, proposalId) => {
        const raw = get().lines.find((l) => l.id === lineId)?.proposals?.find((p) => p.id === proposalId)?.book?.raw
        if (raw) learnNotTitle(raw)
        get().revise(lineId, proposalId, { book: null })
      },

      dismiss: (lineId, proposalId) => set((s) => ({ lines: s.lines.map((l) => (l.id === lineId ? { ...l, decided: { ...l.decided, [proposalId]: "dismissed" as const } } : l)) })),

      choose: (lineId, askId, habitId) => {
        const line = get().lines.find((l) => l.id === lineId)
        const ask = line?.asks?.find((a) => a.id === askId)
        if (!line || !ask || !line.tagged) return
        const p = computeItem({ ...ask.item, habit: habitId }, { ...line.tagged, marked: "" }, buildContext())
        set((s) => ({
          lines: s.lines.map((l) =>
            l.id === lineId
              ? { ...l, chosen: { ...l.chosen, [askId]: habitId }, proposals: typeof p === "string" ? l.proposals : [...(l.proposals ?? []).filter((x) => x.id !== p.id), p], text: typeof p === "string" && p ? `${l.text}\n${p}` : l.text }
              : l,
          ),
        }))
      },

      clear: () => set({ lines: [], pending: null, pendingSpan: null, pendingPurge: null, greetedOn: null }),
    }),
    {
      name: "habithelper-chat-v1",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ lines: s.lines.map(({ trace: _t, ...l }) => l), pending: s.pending, pendingSpan: s.pendingSpan, pendingPurge: s.pendingPurge, asked: s.asked, greetedOn: s.greetedOn }),
    },
  ),
)

/** Changes and asks sent from BIM chat that still wait for Accept, a pick, or dismiss. */
export function awaitingFromBim(lines: BimbyLine[]): number {
  return lines.reduce((n, l) => (l.fromBim ? n + openProposals(l).length + openAsks(l).length : n), 0)
}
