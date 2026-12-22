/**
 * lib/ingest/apply-capture.ts — Inbox / Quick Add via the existing capture pipeline
 *
 * Same shorthand as desktop Quick Add: colon paths create the list,
 * `folder: all: item` files on that folder's All Items, schedule
 * words stay in the title, and `-p` / `-plain` stores the line as written.
 */
import { parseSmartCapture } from "@/lib/smart-parse"
import { buildCapturedTask, ensureCaptureTarget, type CaptureMutators } from "@/lib/capture-target"
import { useTaskStore } from "@/lib/task-store"
import { useGraphInboxStore } from "@/lib/graph/graph-inbox-store"
import { extractFromLine } from "@/lib/graph/extract/vault-extract"
import { askOnce, nearDuplicate, parkTomorrowOffer, plannedMinutesOn } from "@/lib/graph/offers"
import { allRelations } from "@/lib/relation-registry"
import { PERSON_TYPE_ID } from "@/lib/person-types"
import type { CaptureOrigin } from "@/lib/types"
import type { GraphProposal } from "@/lib/graph/proposal-schema"
import type { ApplyResult } from "./types"

export function taskStoreMutators(): CaptureMutators {
  const s = useTaskStore.getState()
  return {
    lists: s.lists,
    folders: s.folders,
    addList: s.addList,
    addFolder: s.addFolder,
    addListToFolder: s.addListToFolder,
    updateList: s.updateList,
    updateFolder: s.updateFolder,
  }
}

/**
 * A status or a bug note ("bug: the timer face freezes", "status: merch is at the printer", "the app crashed when I
 * tapped save") reports how things are; it is not a plan for a day. _2026-12-21:_ those got "Park the next line on
 * tomorrow?" under them.
 */
const STATUS_OR_BUG =
  /^(?:bug|bugs|issue|status|fyi|heads up|update|progress|note to self)\b|\b(?:bug|crash(?:ed|es|ing)?|broken|broke|glitch\w*|error|freez\w*|frozen|doesn'?t work|does not work|isn'?t working|not working|stopped working|won'?t (?:load|open|save)|is (?:done|finished|shipped|live|at|in|still)|still (?:working on|waiting|in progress))\b/i

export const isStatusOrBug = (text: string) => STATUS_OR_BUG.test(text.trim())

export function applyCapture(
  text: string,
  opts?: { sendToInbox?: boolean; now?: Date; origin?: CaptureOrigin },
): ApplyResult {
  const trimmed = text.trim()
  if (!trimmed) {
    return { status: "error", kind: "capture", reply: "Nothing to capture." }
  }

  const sendToInbox = opts?.sendToInbox ?? true
  const { suggestion } = parseSmartCapture(trimmed, { now: opts?.now })
  const target = ensureCaptureTarget(suggestion, taskStoreMutators)
  const task = buildCapturedTask({
    suggestion,
    fallbackText: trimmed,
    sendToInbox,
    target,
    folders: useTaskStore.getState().folders,
    now: opts?.now,
    origin: opts?.origin,
  })
  const now = opts?.now ?? new Date()
  const tasks = useTaskStore.getState().tasks
  const personIds = new Set(tasks.filter((row) => row.type === PERSON_TYPE_ID).map((row) => row.id))
  const dup = nearDuplicate(task.description || trimmed, tasks)
  const gap = askOnce(task, tasks, personIds)
  if (gap) {
    const prev = Array.isArray(task.attributes?.askedGaps) ? task.attributes.askedGaps.filter((part): part is string => typeof part === "string") : []
    task.attributes = { ...task.attributes, askedGaps: [...prev, gap.key] }
  }
  const earlier: number[] = []
  for (let i = 1; i <= 14; i++) {
    const day = new Date(now)
    day.setDate(day.getDate() - i)
    earlier.push(plannedMinutesOn(tasks, day))
  }
  const park = isStatusOrBug(trimmed) ? null : parkTomorrowOffer(plannedMinutesOn(tasks, now), earlier)
  useTaskStore.getState().addTask(task)
  const proposals: GraphProposal[] = extractFromLine(trimmed, tasks, allRelations(), now, { selfId: task.id })
  if (dup) {
    proposals.push({
      id: `near:${task.id}:${dup.id}`,
      kind: "link",
      sourceId: task.id,
      relation: "same-as",
      targetId: dup.id,
      origin: "extract:near-title",
      reason: `“${task.description.trim() || trimmed}” is close to “${dup.title}”.`,
      createdAt: now.toISOString(),
      status: "open",
    })
  }
  if (proposals.length) useGraphInboxStore.getState().addProposals(proposals)
  const title = task.description.trim() || trimmed
  const where = task.monkeyBrain ? "Monkey brain" : sendToInbox ? "Inbox" : target.list?.name ?? "All Items"
  const notes = [dup ? `Already have “${dup.title}”.` : "", gap?.question ?? "", park ?? ""].filter(Boolean)
  return {
    status: "ok",
    kind: "capture",
    reply: notes.length ? `${where}: ${title}. ${notes.join(" ")}` : `${where}: ${title}`,
    summary: `Captured “${title}” → ${where}`,
    itemIds: [task.id],
  }
}
