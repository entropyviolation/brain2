/**
 * lib/onboard-bimby/store.ts — Where the setup chat is, and the cards it proposed
 *
 * Per device (`localStorage` `brain2-onboard-bimby`), like BIM's transcript. What setup writes lands in the vault
 * stores (notes, goals, habits, To Do, lists); this keeps only the walk itself: the step, the profile the copy is
 * tailored from, and each card's rows with what Add created, so "undo" can take a card back.
 */
"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import type { FocusId, GoalHorizon, HabitFreq } from "./parse"

export type RowKind = "focus" | "objective" | "belief" | "goal" | "habit" | "todo" | "list-item" | "person"
export type TodoWhen = "today" | "tomorrow" | "week" | "month"

export interface SetupRow {
  id: string
  kind: RowKind
  text: string
  checked: boolean
  /** Goal horizon, habit frequency or To Do day, editable on the card. */
  when?: GoalHorizon | HabitFreq | TodoWhen
  /** The list a list item goes on, editable on the card. */
  list?: string
  /** Why the row starts unchecked ("you already have this habit"). */
  note?: string
}

/** One thing Add wrote, so undo can remove it. */
export interface Created {
  store: "habit" | "task" | "goal" | "objective" | "note"
  id: string
}

export interface Proposal {
  id: string
  step: string
  rows: SetupRow[]
  status: "open" | "added" | "skipped"
  created: Created[]
}

export interface SetupProfile {
  name?: string
  focus: FocusId[]
  about?: string
  home?: string
}

/** The walk itself, copied aside when a test run starts and put back when it ends. */
export interface WalkSnapshot {
  status: SetupState["status"]
  step: number
  awaiting: SetupState["awaiting"]
  openId?: string
  profile: SetupProfile
  proposals: Record<string, Proposal>
  history: SetupState["history"]
  startedAt?: number
  finishedAt?: number
}

/**
 * A test run of the first-run walk on your own account (`trial.ts`). `backup` is the walk as it was; `created` is
 * every write the test made, so "take it back" removes those and nothing else.
 */
export interface SetupTrial {
  startedAt: number
  backup: WalkSnapshot
  created: Created[]
  /** Lists the test made (a list answer naming a new list). Removed on take-back only while empty. */
  lists: string[]
  /** The walk finished or stopped; the next line is keep or take back. */
  ending?: boolean
}

export interface SetupState {
  /** `offered`: the first-run welcome asked "shall we?"; the next line starts setup or steps it aside. */
  status: "new" | "offered" | "active" | "paused" | "done"
  step: number
  /** The answer turned into a card waits for Add or Skip. */
  awaiting: "answer" | "confirm"
  /** The open card, while `awaiting` is "confirm". */
  openId?: string
  profile: SetupProfile
  proposals: Record<string, Proposal>
  /** Steps finished, in order, with the card each one filed (for "back" and "undo"). */
  history: { step: number; proposalId?: string; created: Created[] }[]
  startedAt?: number
  finishedAt?: number
  /** Set while a test run is going (`trial.ts`). */
  trial?: SetupTrial
  /**
   * The BIM chat (`useBimChatStore.openId`) the walk lives in. An active or offered walk owns lines only there; every
   * other chat, and Telegram, is answered as usual. "setup" or "resume setup" in another chat moves it there.
   */
  chatId?: string
  set: (patch: Partial<Omit<SetupState, "set" | "putProposal" | "patchRow" | "addRows" | "reset">>) => void
  putProposal: (p: Proposal) => void
  patchRow: (proposalId: string, rowId: string, patch: Partial<SetupRow>) => void
  addRows: (proposalId: string, rows: SetupRow[]) => void
  reset: () => void
}

const EMPTY = {
  status: "new" as const,
  step: 0,
  awaiting: "answer" as const,
  profile: { focus: [] as FocusId[] },
  proposals: {} as Record<string, Proposal>,
  history: [] as SetupState["history"],
}

/** Cards kept. Older finished ones are dropped first; the open one always stays. */
const PROPOSAL_CAP = 60

export const useSetupStore = create<SetupState>()(
  persist(
    (set) => ({
      ...EMPTY,
      set: (patch) => set(patch),
      putProposal: (p) =>
        set((s) => {
          const all = { ...s.proposals, [p.id]: p }
          const ids = Object.keys(all)
          if (ids.length > PROPOSAL_CAP) {
            for (const id of ids.slice(0, ids.length - PROPOSAL_CAP)) if (id !== s.openId && id !== p.id) delete all[id]
          }
          return { proposals: all }
        }),
      patchRow: (proposalId, rowId, patch) =>
        set((s) => {
          const p = s.proposals[proposalId]
          if (!p || p.status !== "open") return {}
          return { proposals: { ...s.proposals, [proposalId]: { ...p, rows: p.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)) } } }
        }),
      addRows: (proposalId, rows) =>
        set((s) => {
          const p = s.proposals[proposalId]
          if (!p || p.status !== "open") return {}
          return { proposals: { ...s.proposals, [proposalId]: { ...p, rows: [...p.rows, ...rows] } } }
        }),
      reset: () => set({ ...EMPTY, profile: { focus: [] }, proposals: {}, history: [], openId: undefined, startedAt: undefined, finishedAt: undefined, trial: undefined, chatId: undefined }),
    }),
    { name: "brain2-onboard-bimby", version: 1, storage: createJSONStorage(() => localStorage) },
  ),
)

let seq = 0
export const setupId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`
