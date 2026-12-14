/**
 * lib/charge/run.ts — Charge from the live stores: `chargeOf`, place charged claims, and your word on why
 *
 * Reads `CHARGE_WINDOW_DAYS` of the Stream in one pass, BIM chat with BIM's own lines (for questions skipped), the
 * open loops, the people list, to-dos, follow-through feelings, and the Overcome log. The board is kept for a
 * minute so one chat turn or one ranking reads once. Off (`useChargeStore`), nothing is read and every answer is
 * empty. Never throws into a caller: a failed read is an empty board.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { allBimLines } from "@/lib/ingest/bim-chat"
import { itemTitle } from "@/lib/item-utils"
import { useFollowStore } from "@/lib/follow-through/store"
import { liveLoops } from "@/lib/open-loops/run"
import { useOvercomeStore } from "@/lib/overcome-bimby/store"
import { personRecords } from "@/lib/people-i-know"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { placeClaim, SELF_IMAGE_WRITER } from "@/lib/modas/self-image/place"
import { liveStreamRange } from "@/lib/stream/read"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { CHARGE_ATTR, chargeClaimFor, chargePlan, whyProposal } from "./claims"
import type { ChargeInput } from "./indicators"
import { chargeBoard, chargeIn, type ChargeBoard } from "./score"
import { useChargeStore } from "./store"

/** Days of Stream the indicators read. The open-loop window, so a loop and its charge agree. */
export const CHARGE_WINDOW_DAYS = 120
const DAY_MS = 86_400_000

const EMPTY: ChargeBoard = { baseline: { threads: 0, median: { left: 0, skipped: 0, repeats: 0, slips: 0, carry: 0, affect: 0 }, spread: { left: 1, skipped: 1, repeats: 1, slips: 1, carry: 1, affect: 1 } }, rows: [] }

let cache: { at: number; board: ChargeBoard } | null = null

export function forgetChargeCache() {
  cache = null
}

/** People (not you) and to-dos from the task store, in the shapes the counter reads. */
export function peopleAndItems(tasks: readonly Task[], lists: Parameters<typeof personRecords>[1]): Pick<ChargeInput, "people" | "items"> {
  const people = personRecords(tasks as Task[], lists)
    .filter((p) => !p.personProfile?.self)
    .map((p) => ({ id: p.id, name: (itemTitle(p) || "").trim() }))
    .filter((p) => p.name)
  return { people, items: tasks.map((t) => ({ id: t.id, title: t.title, type: t.type, completed: t.completed })) }
}

/** The non-Stream parts of the input, from their stores. */
export function liveSideInput(): Pick<ChargeInput, "chat" | "feelings" | "overcome"> {
  return {
    chat: allBimLines(),
    feelings: useFollowStore.getState().feelings,
    overcome: useOvercomeStore.getState().log.map((e) => ({ id: e.id, at: e.at, said: e.said, task: e.reading.task })),
  }
}

export function liveChargeBoard(now = new Date()): ChargeBoard {
  if (!useChargeStore.getState().on) return EMPTY
  if (cache && Math.abs(now.getTime() - cache.at) < 60_000) return cache.board
  try {
    const { tasks, lists } = useTaskStore.getState()
    const from = formatLocalDateKey(new Date(now.getTime() - CHARGE_WINDOW_DAYS * DAY_MS))
    const rows = [...liveStreamRange(from, formatLocalDateKey(now)).values()].flat()
    const board = chargeBoard({ rows, loops: liveLoops(now), ...peopleAndItems(tasks, lists), ...liveSideInput() })
    cache = { at: now.getTime(), board }
    return board
  } catch (e) {
    console.warn("[charge] read", e)
    return EMPTY
  }
}

/**
 * A Thread's charge (`loop:<key>`, `person:<id>`, `item:<id>`), 0 when off or unknown. The ask budget (S10) and
 * the Council (S12) rank by it.
 */
export function chargeOf(threadKey: string, now = new Date()): number {
  return chargeIn(liveChargeBoard(now), threadKey)
}

export interface ChargePlaceCount {
  placed: number
  updated: number
  same: number
  tombstone: number
  refused: number
}

/** Write a counted claim for every charged Thread. Null when the reader is off. */
export function placeChargedClaims(now = new Date(), board = liveChargeBoard(now)): ChargePlaceCount | null {
  if (!useChargeStore.getState().on) return null
  const count: ChargePlaceCount = { placed: 0, updated: 0, same: 0, tombstone: 0, refused: 0 }
  const claims = useTaskStore.getState().tasks.filter((t) => t.type === CLAIM_TYPE_ID)
  for (const step of chargePlan(claims, board.rows)) {
    if (step.kind === "same") count.same += 1
    else if (step.kind === "tombstone") count.tombstone += 1
    else if (step.kind === "update") {
      commitItemEdit(step.id, step.patch, SELF_IMAGE_WRITER, "derived", step.proposal.supportedBy)
      count.updated += 1
    } else {
      const done = placeClaim(step.proposal, now)
      const id = "itemId" in done ? done.itemId : undefined
      if (done.kind === "new" && id) {
        stamp(id, { [CHARGE_ATTR.thread]: step.key }, step.proposal.supportedBy)
        count.placed += 1
      } else if (done.kind === "tombstone") count.tombstone += 1
      else count.refused += 1
    }
  }
  return count
}

function stamp(id: string, extra: Record<string, string | boolean>, derivedFrom: readonly string[]) {
  const item = useTaskStore.getState().tasks.find((t) => t.id === id)
  if (!item) return
  commitItemEdit(id, { attributes: { ...(item.attributes ?? {}), ...extra } }, SELF_IMAGE_WRITER, undefined, derivedFrom)
}

/** Your word on why a Thread is charged: a told claim, held. Returns its id, or null when nothing was written. */
export function tellWhy(threadKey: string, why: string, now = new Date(), board = liveChargeBoard(now)): string | null {
  const row = board.rows.find((r) => r.thread.key === threadKey)
  if (!row) return null
  const tasks = useTaskStore.getState().tasks
  const charged = chargeClaimFor(tasks, threadKey)
  const proposal = whyProposal(row, why, charged?.id, formatLocalDateKey(now))
  if (!proposal) return null
  const done = placeClaim(proposal, now)
  const id = "itemId" in done && done.itemId ? done.itemId : "id" in done ? done.id : null
  if (!id || done.kind === "tombstone") return null
  stamp(id, { [CHARGE_ATTR.thread]: threadKey, [CHARGE_ATTR.why]: true, [CLAIM_ATTR.status]: "held" }, proposal.supportedBy)
  return id
}
