/**
 * lib/phone-sync/write.ts — Put phone records into the vault
 *
 * The one door every reader uses. Matches each party to People I Know, makes
 * the person's pen on iPhone Texts / iPhone Calls (same ids as the BIM
 * `text:` / `call:` verbs, so a hand-sent text and a synced one share a pen),
 * and adds the rows. Re-applying the same records adds nothing.
 */
import { formatLocalDateKey } from "@/lib/date-utils"
import { personPhoneNumbers, personRecords } from "@/lib/people-i-know"
import { useTaskStore } from "@/lib/task-store"
import {
  PEN_PALETTE,
  defaultIphoneCallsScope,
  defaultIphoneTextsScope,
  findIphoneCallsScope,
  findIphoneTextsScope,
  useTimeTrackingStore,
  type TrackPen,
  type TrackScope,
} from "@/lib/time-tracking-store"
import { CALL_BLOCK_DAYS, linkCallsToActivity, withCallPen } from "./call-blocks"
import { normalizeHandle } from "./handles"
import { phonePenId } from "./ids"
import { matchPerson, type PhonePerson } from "./people"
import { relinkPhonePens } from "./person-links"
import { mergePhoneEntries, recordToEntries } from "./to-entries"
import type { PhoneRecord } from "./types"

export interface ApplyPhoneResult {
  read: number
  written: number
  skipped: number
}

/** People I Know as the matcher wants them. */
export function phonePeople(): PhonePerson[] {
  const { tasks, lists } = useTaskStore.getState()
  return personRecords(tasks, lists).map((task) => ({
    id: task.id,
    name: task.title || task.description || task.id,
    nicknames: task.personProfile?.nicknames,
    phones: personPhoneNumbers(task),
    emails: task.personProfile?.emails,
  }))
}

function hashPenColor(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return PEN_PALETTE[hash % PEN_PALETTE.length]
}

function ensureScope(scopes: TrackScope[], find: (s: TrackScope[]) => TrackScope | undefined, make: () => TrackScope) {
  const hit = find(scopes)
  if (hit) return { scope: hit, scopes }
  const scope = make()
  return { scope, scopes: [...scopes, scope] }
}

export const DEFAULT_TEXT_DAYS = 30

/**
 * Texts older than `textDays` stay in the disk archive only. Tracking lives in
 * localStorage (~5 MB for every key), and years of texts would fill it. Calls
 * are few, so they always count. `textDays` 0 keeps every text out.
 */
export function inTrackWindow(record: PhoneRecord, now: number, textDays: number): boolean {
  if (record.type !== "message") return true
  return textDays > 0 && record.at >= now - textDays * 86_400_000
}

/** Days of texts Tracking keeps, from `BRAIN2_PHONE_SYNC_TEXT_DAYS` (default 30). */
export function textDaysFromEnv(raw: string | undefined): number {
  const n = Number(raw)
  return raw !== undefined && raw.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : DEFAULT_TEXT_DAYS
}

export interface ApplyPhoneOptions {
  textDays?: number
  now?: number
}

/** Apply records to the tracking store. `people` defaults to People I Know. */
export function applyPhoneRecords(
  all: readonly PhoneRecord[],
  people: readonly PhonePerson[] = phonePeople(),
  { textDays = DEFAULT_TEXT_DAYS, now = Date.now() }: ApplyPhoneOptions = {},
): ApplyPhoneResult {
  const records = all.filter((record) => inTrackWindow(record, now, textDays))
  const outside = all.length - records.length
  if (records.length === 0) {
    const painted = paintCallBlocks(now)
    return { read: all.length, written: painted, skipped: outside }
  }
  const state = useTimeTrackingStore.getState()
  let scopes = state.scopes
  const texts = ensureScope(scopes, findIphoneTextsScope, defaultIphoneTextsScope)
  scopes = texts.scopes
  const calls = ensureScope(scopes, findIphoneCallsScope, defaultIphoneCallsScope)
  scopes = calls.scopes

  const newPens = new Map<string, TrackPen[]>()
  const penFor = (record: PhoneRecord, scopeId: string): string => {
    const match = matchPerson(record.party, people)
    const scope = scopes.find((s) => s.id === scopeId)
    const pending = newPens.get(scopeId) ?? []
    // A person's linked pen wins over the name, so a rename keeps one pen.
    const personId = match.status === "unknown" ? undefined : match.personId
    const linked = personId ? [...(scope?.pens ?? []), ...pending].find((p) => p.personId === personId) : undefined
    const id = linked?.id ?? phonePenId(scopeId === calls.scope.id ? "call" : "text", match.name)
    if (!scope?.pens.some((p) => p.id === id) && !pending.some((p) => p.id === id)) {
      // A name match does not prove the number is theirs, so only a number match or an unknown keeps it.
      const handle = match.status === "name" ? "" : normalizeHandle(record.party.handle)
      pending.push({
        id,
        name: match.name,
        color: hashPenColor(id),
        lastUsedAt: Date.now(),
        ...(personId ? { personId } : {}),
        ...(handle ? { handle } : {}),
      })
      newPens.set(scopeId, pending)
    }
    return id
  }

  const targets = { textsScopeId: texts.scope.id, callsScopeId: calls.scope.id, penFor }
  const incoming = records.flatMap((record) => recordToEntries(record, targets))
  const merged = mergePhoneEntries(state.entries, state.removedEntryIds ?? [], incoming)
  if (merged.added === 0 && newPens.size === 0 && scopes === state.scopes) {
    return { read: all.length, written: 0, skipped: merged.skipped + outside }
  }
  const nextScopes = relinkPhonePens(
    scopes.map((scope) => {
      const add = newPens.get(scope.id)
      return add?.length ? { ...scope, pens: [...scope.pens, ...add] } : scope
    }),
    people,
  )
  useTimeTrackingStore.setState({ entries: merged.entries, scopes: nextScopes })
  const painted = paintCallBlocks(now)
  return { read: all.length, written: merged.added + painted, skipped: merged.skipped + outside }
}

/**
 * Link answered calls from the last `CALL_BLOCK_DAYS` to Activity, once each
 * (`call-blocks.ts`): a Phone call block on free minutes, the Phone call pen
 * shared onto blocks already there. Runs every sync, so every new call is
 * linked within a minute of reaching the Mac. Returns the rows changed.
 */
export function paintCallBlocks(now = Date.now()): number {
  const state = useTimeTrackingStore.getState()
  const calls = findIphoneCallsScope(state.scopes)
  if (!calls) return 0
  const placed = withCallPen(state.scopes)
  if (!placed) return 0
  const names = new Map(calls.pens.map((p) => [p.id, p.name]))
  const linked = linkCallsToActivity({
    entries: state.entries,
    removedEntryIds: state.removedEntryIds ?? [],
    callsScopeId: calls.id,
    activityScopeId: placed.scopeId,
    penId: placed.penId,
    nameFor: (penId) => names.get(penId) ?? "",
    sinceDate: formatLocalDateKey(new Date(now - CALL_BLOCK_DAYS * 86_400_000)),
  })
  if (linked.entries === state.entries) return 0
  useTimeTrackingStore.setState({ entries: linked.entries, scopes: placed.scopes })
  // A call newly marked linked is a change worth flushing, even with nothing painted.
  return Math.max(linked.added, 1)
}
