/**
 * lib/inbox-bimby/store.ts — Suggestions and the shared queue
 *
 * A suggestion is advice, not data: it is never written onto the task. Acting on one
 * (`apply.ts`) is what changes the task. Suggestions are kept for this session only,
 * since the Inbox changes fast and an old suggestion is more often wrong than helpful.
 * The queue lives here (not in a component), so closing the dialog does not stop a pass.
 */
"use client"

import { create } from "zustand"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { embedScores, ollamaCall } from "@/lib/bim-flow/ollama"
import { useTaskStore } from "@/lib/task-store"
import { escalate } from "@/lib/bim-flow/crew"
import type { World } from "@/lib/lists-helper/types"
import { COMMAND_SCHEMA, COMMAND_SYSTEM, commandFromModel, commandPrompt, readInboxCommand, type CommandRead } from "./command"
import { helpTask } from "./suggest"
import type { HelperSuggestion } from "./types"

interface HelperState {
  suggestions: Record<string, HelperSuggestion>
  /** `pending`: ideas showing word matches that the model has not read yet. */
  run: { done: number; total: number; failed: number; current: string | null; pending: string[]; model?: string } | null
  drop: (taskId: string) => void
  clear: () => void
}

let stopFlag = false

export const useInboxHelperStore = create<HelperState>()((set) => ({
  suggestions: {},
  run: null,
  drop: (taskId) =>
    set((s) => {
      const { [taskId]: _gone, ...rest } = s.suggestions
      return { suggestions: rest }
    }),
  clear: () => set({ suggestions: {} }),
}))

/** Most ideas one pass will read. A model call each; the person can run it again. */
export const HELPER_BATCH = 25

/**
 * The model that reads each idea: the smallest installed (the `route` rung, a 3b), one rung only.
 * Measured 2026-12-02: a 14b took ~30 s an idea (plus ~26 s to load) and the `pick` ladder climbed to
 * the 30b whenever an idea had no match; the 3b answers in ~2 s. Choosing from a 32-row shortlist
 * does not need the big model, and the word matches are already on screen while it reads.
 */
export function readerModel(crew: { route: string[]; pick: string[]; main: string } | null): string | null {
  if (!crew) return null
  return crew.route[0] ?? crew.pick[0] ?? crew.main ?? null
}

/**
 * Two passes. First, word matches for every idea at once (no model, instant). Then the model reads
 * each in turn and replaces its row. Stop keeps what is on screen. A no-op while a pass is running.
 */
export async function runInboxHelper(ids: string[]): Promise<void> {
  const st = useInboxHelperStore
  if (st.getState().run) return
  const todo = ids.slice(0, HELPER_BATCH)
  if (!todo.length) return
  stopFlag = false
  const first = useTaskStore.getState()
  const quick: Record<string, HelperSuggestion> = {}
  for (const id of todo) {
    const task = first.tasks.find((t) => t.id === id && t.stage === "inbox")
    if (!task) continue
    try {
      quick[id] = await helpTask({ task, tasks: first.tasks, lists: first.lists, call: null, ladder: [], rulesOnly: true })
    } catch {
      /* the model pass still tries */
    }
  }
  st.setState((s) => ({
    suggestions: { ...s.suggestions, ...quick },
    run: { done: 0, total: todo.length, failed: 0, current: null, pending: [...todo] },
  }))
  const crew = await chatCrew().catch(() => null)
  const model = readerModel(crew)
  if (!crew || !model) {
    st.setState({ run: null })
    return
  }
  st.setState((s) => ({ run: s.run && { ...s.run, model } }))
  for (const id of todo) {
    if (stopFlag) break
    const { tasks, lists } = useTaskStore.getState()
    const task = tasks.find((t) => t.id === id && t.stage === "inbox")
    let ok = true
    if (task) {
      st.setState((s) => ({ run: s.run && { ...s.run, current: id } }))
      try {
        const sug = await helpTask({
          task,
          tasks,
          lists,
          call: ollamaCall(crew.main),
          ladder: [model],
          embed: (q, texts) => embedScores(q, texts),
        })
        // A model that found nothing keeps the word matches already shown.
        if (sug.by === "model" || !quick[id]) st.setState((s) => ({ suggestions: { ...s.suggestions, [id]: sug } }))
      } catch {
        ok = false
      }
    }
    st.setState((s) => ({
      run: s.run && { ...s.run, done: s.run.done + 1, failed: s.run.failed + (ok ? 0 : 1), pending: s.run.pending.filter((x) => x !== id) },
    }))
  }
  st.setState({ run: null })
}

export function stopInboxHelper(): void {
  stopFlag = true
}

/**
 * Read a typed command. Code first (`readInboxCommand`); only a line the code found no list in
 * goes to the `pick` ladder, and its slots go through the same resolvers.
 */
export async function readInboxCommandLine(text: string, world: World): Promise<CommandRead> {
  const byRules = readInboxCommand(text, world)
  if (byRules.ok || !byRules.unread) return byRules
  const crew = await chatCrew().catch(() => null)
  if (!crew?.pick?.length) return byRules
  try {
    const { out } = await escalate<unknown>(
      ollamaCall(crew.main),
      crew.pick,
      { system: COMMAND_SYSTEM, user: commandPrompt(text, world), schema: COMMAND_SCHEMA, maxTokens: 120 },
      (o) => (commandFromModel(o, text, world).ok ? null : "no list or type it could name"),
    )
    const read = commandFromModel(out, text, world)
    return read.ok ? read : byRules
  } catch {
    return byRules
  }
}
