/**
 * lib/open-loops/keep.ts — Loops kept as self-claims, and what you decide about them
 *
 * Loops are compiled from the Stream on every read (`loops.ts`). Two things are kept, as Self-claim items through
 * the claim door (`placeClaim`, law 1), so they join the Self-image instead of a second store:
 *
 * - **Kept loops** (the Loop keeper, a switch): duties you keep saying, promises, asks, and expectations become
 *   `proposed` claims citing every line that said them. Their evidence links are their reasons (law 2).
 * - **Decisions**: Not a loop, Done, Right, Wrong, Keep. Each is a told claim (`held`), or a tombstone for Not a loop,
 *   so the same words never open a loop again (Learning II). `readLoops` takes them back as `decisions`.
 *
 * Kind map: intend, promise, asked, wait → `intends`; want → `wants`; wonder → `question`; expect → `expects`.
 * A loop with a person is `social:<person>`; a wonder is spiritual; the rest material.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { CLAIM_ATTR, CLAIM_TYPE_ID, type ClaimKind } from "@/lib/modas/claim-type"
import type { ClaimProposal } from "@/lib/modas/claim"
import { placeClaim, SELF_IMAGE_WRITER } from "@/lib/modas/self-image/place"
import { puttingOff, type LoopDecision, type OpenLoop } from "./loops"
import { recordOutcome } from "@/lib/modas/learning/outcome"

export const LOOP_ATTR = { key: "loopKey", kind: "loopKind", decision: "loopDecision", decidedAt: "loopDecidedAt" } as const

const CLAIM_KIND: Record<OpenLoop["kind"], ClaimKind> = {
  intend: "intends",
  promise: "intends",
  asked: "intends",
  wait: "intends",
  want: "wants",
  wonder: "question",
  expect: "expects",
}

const LEAD: Record<OpenLoop["kind"], string> = {
  intend: "Said I would",
  promise: "Promised",
  asked: "Asked to",
  wait: "Waiting on",
  want: "Wants",
  wonder: "Wondering",
  expect: "Expected",
}

interface LoopReaders {
  /** Loop keeper: open duties said twice, promises, asks and expectations become proposed self-claims. */
  keep: boolean
  /** Cues: BIM brings an open loop back once a day when its person or thing comes up in chat. */
  cues: boolean
  /** Loop keys already brought back today, with the day. */
  cued: Record<string, string>
  setKeep: (on: boolean) => void
  setCues: (on: boolean) => void
  markCued: (keys: string[], day: string) => void
}

export const useLoopReadersStore = create<LoopReaders>()(
  persist(
    (set) => ({
      keep: true,
      cues: true,
      cued: {},
      setKeep: (on) => set({ keep: on }),
      setCues: (on) => set({ cues: on }),
      markCued: (keys, day) =>
        set((s) => {
          // Only today's marks are worth keeping.
          const cued = Object.fromEntries(Object.entries(s.cued).filter(([, d]) => d === day))
          for (const k of keys) cued[k] = day
          return { cued }
        }),
    }),
    { name: persistKey("open-loop-readers"), storage: createCogsJSONStorage(), version: 1, partialize: (s) => ({ keep: s.keep, cues: s.cues, cued: s.cued }) },
  ),
)

/** The claim a loop is kept as. `by: told` for your decision, `derived` for the keeper. */
export function loopProposal(loop: OpenLoop, by: "told" | "derived"): ClaimProposal {
  const me = loop.with ? `social:${loop.with}` : loop.kind === "wonder" ? "spiritual" : "material"
  return {
    title: `${LEAD[loop.kind]}: ${loop.what}`,
    text: loop.what,
    me,
    kind: CLAIM_KIND[loop.kind],
    order: "said",
    by,
    supportedBy: loop.mentions.map((m) => m.address),
    seenFirst: loop.mentions[0]!.day,
    seenLast: loop.mentions.at(-1)!.day,
  }
}

/** Decisions held in the vault, by loop key. A rejected loop claim is Not a loop. */
export function decisionsFrom(items: readonly Pick<Task, "id" | "type" | "attributes">[]): Map<string, LoopDecision> {
  const out = new Map<string, LoopDecision>()
  for (const item of items) {
    if (item.type !== CLAIM_TYPE_ID) continue
    const a = (item.attributes ?? {}) as Record<string, unknown>
    const key = a[LOOP_ATTR.key]
    if (typeof key !== "string") continue
    const decided = a[LOOP_ATTR.decision]
    const at = typeof a[LOOP_ATTR.decidedAt] === "string" ? (a[LOOP_ATTR.decidedAt] as string) : ""
    if (a[CLAIM_ATTR.status] === "rejected") out.set(key, { decision: "not-a-loop", at, itemId: item.id })
    else if (decided === "done" || decided === "right" || decided === "wrong" || decided === "keep") out.set(key, { decision: decided, at, itemId: item.id })
  }
  return out
}

export const liveDecisions = () => decisionsFrom(useTaskStore.getState().tasks)

function stamp(itemId: string, loop: OpenLoop, extra: Record<string, unknown>) {
  const item = useTaskStore.getState().tasks.find((t) => t.id === itemId)
  if (!item) return
  const attributes = { ...(item.attributes ?? {}), [LOOP_ATTR.key]: loop.key, [LOOP_ATTR.kind]: loop.kind, ...extra }
  commitItemEdit(itemId, { attributes }, SELF_IMAGE_WRITER, undefined, loop.mentions.map((m) => m.address))
}

/** Your word on a loop. Written as a told claim; Not a loop leaves a tombstone. Returns the claim's id. */
export function decideLoop(loop: OpenLoop, decision: LoopDecision["decision"], now = new Date()): string | null {
  recordOutcome({ addresses: loop.mentions.map((m) => m.address), decision })
  const placed = placeClaim(loopProposal(loop, "told"), now)
  const id = "itemId" in placed && placed.itemId ? placed.itemId : "id" in placed ? placed.id : null
  if (!id) return null
  stamp(id, loop, {
    [LOOP_ATTR.decision]: decision,
    [LOOP_ATTR.decidedAt]: now.toISOString(),
    [CLAIM_ATTR.status]: decision === "not-a-loop" ? "rejected" : "held",
    [CLAIM_ATTR.by]: "told",
  })
  return id
}

/** Loops worth keeping without being asked: duties said on two days, promises, asks, and expectations. */
export function loopsToKeep(loops: readonly OpenLoop[]): OpenLoop[] {
  const again = new Set(puttingOff(loops).map((l) => l.id))
  return loops.filter((l) => again.has(l.id) || ((l.kind === "promise" || l.kind === "asked") && l.status === "open") || l.kind === "expect")
}

/** The Loop keeper. Idempotent: a kept loop is fed new mentions, a rejected one stays rejected. Returns how many it wrote. */
export function keepLoops(loops: readonly OpenLoop[], now = new Date()): number {
  if (!useLoopReadersStore.getState().keep) return 0
  const have = new Set(Object.keys(Object.fromEntries(liveDecisions())))
  let wrote = 0
  for (const loop of loopsToKeep(loops)) {
    try {
      const placed = placeClaim(loopProposal(loop, "derived"), now)
      if (placed.kind === "new" || placed.kind === "feed") {
        wrote += 1
        if (placed.kind === "new" && placed.itemId && !have.has(loop.key)) stamp(placed.itemId, loop, {})
      }
    } catch (e) {
      console.warn("[open-loops] keep", e)
    }
  }
  return wrote
}
