/**
 * lib/time-tracking-store.ts — TimeGrid-style life tracker
 *
 * A color-grid tracker modeled after the Brain2 "TimeGrid". The user paints the
 * day with a "pen"; pens are grouped into independent *scopes* (Activity,
 * Location, Mood) so the same minute can be labeled along several dimensions,
 * each viewed and edited separately. This is the primary capture surface — what
 * the header Now popup and the Home → Tracking tab render.
 *
 * Writes that change time, pens, or tags push onto `lib/action-history.ts` so
 * Cmd/Ctrl-Z can reverse a stroke. Selection and cell-size changes do not.
 *
 * ## Minutes, not slots
 *
 * Time is stored as **intervals** (`lib/time-entries.ts`), not a fixed array of
 * 15-minute slots. That buys minute-accurate tracking without paying for 1440
 * mostly-empty cells per scope per day, and it gives every painted block an
 * identity — so it can be listed, renamed, split, and deleted in the Activity Log
 * instead of being just a color. `gridStep` controls how coarsely the grid draws
 * and paints (1/5/10/15/30 min); it never changes what is stored.
 *
 * ## Three ways to label a minute
 *
 * - **Pen** — the label itself. One **primary** pen per minute per scope (grid
 *   color), plus optional **secondaries** that still feed tags/habits. A pen
 *   may sit under other pens in the same view (`parentIds`, display parent
 *   mirrored on `parentId`): "walk to the beach" can count as both Exercise
 *   and Out. Painting always writes the specific pen; `displayDepth` follows
 *   the first parent (`lib/pen-tree.ts`). A pen may also carry
 *   **actionFormats** that log a Done-today row when a block is painted.
 * - **Variant / detail** — a finer cut *within* a pen ("Exercise" → Walk, Gym).
 *   Several may be true at once. Each detail is also a pen that **counts as**
 *   this one (`PenVariant.penId` + `parentId`), so the chip list and the tree
 *   stay the same set. Overlapping labels stay on the block; the child pen is
 *   how that detail rolls up. A detail may instead point at a pen in **another
 *   view** (`PenVariant.scopeId`): Activity "Hanging out" broken down by Company
 *   people. That detail is a label only — no counts-as link crosses views, and
 *   its name and color follow the other view's pen.
 * - **Tag** — a cross-scope label from a shared library. Tags join Tracking to
 *   the Habits tab: a daily habit links tags and every minute painted with a
 *   matching pen counts toward its goal (`lib/tracked-time.ts` rolls up per tag,
 *   `lib/habit-tracking-sync.ts` writes the result).
 *
 * A stroke is **certain** unless the block is marked `precision: "estimated"`.
 * Data can drop assumed time. Done items and imports that are already
 * estimated confirm into a normal block; the hatch is the assumption.
 *
 * Persisted to localStorage under `brain2-timegrid-store`. Persist **v15**
 * turns on `enableCycleTracking` only when an older blob omitted the key.
 * A new store is created at v15 with the flag false and does not take that
 * branch. `cycleDetailsOpen` is the privacy latch on that same blob (default
 * closed). A missing key stays closed, so it does not take a persist version.
 * Persist **v14**
 * copies each `parentId` into `parentIds` and keeps `parentId` as the display
 * parent. Persist **v13**
 * links each detail to the pen that counts as its parent (`PenVariant.penId`),
 * so Walk under Exercise and a Walk pen are one fact. **v12**
 * appends **iPhone Screen Time**, **iPhone Calls**, and **iPhone Texts**
 * (Telegram / Shortcuts pings, not Apple export or CallKit) without switching
 * `activeScopeId`. **v11** appends the **Screen Time** view
 * (ActivityWatch meaning, not a window watcher) without switching
 * `activeScopeId`. **v10** folds infinite day/week into one
 * `infiniteScroll` flag. **v9** adds hidden pens, untracked-gap notes, and
 * confirmed Day Log events. **v8** snaps the active view back to one that
 * actually has paint when the current view is empty (a leftover "Add view" was
 * hiding every date). **v7** stamps `lastUsedAt` from existing paint so Recent
 * sort works on older vaults. v6 adds the Company view, pen parents, and
 * per-view display depth. v5 added `dayNotes`. Bottom notes live in
 * `lib/day-notes-persist.ts` (`brain2-tracking-day-notes`) as an append log so a
 * hub pick of this blob cannot wipe the scratch pad. This persist blob does not
 * rewrite `dayNotes` on every submit. Persist merge and `lib/vault-guard.js`
 * overlay that dedicated map onto a richer hub of entries. Screen Time prefs
 * live in `lib/screentime/prefs.ts` (`brain2-screentime-prefs`), not this blob.
 * Target: MongoDB `timeIntervals` collection (see docs/SPEC_MAPPING.md §12).
 */
"use client"

// The parts live in `lib/time-tracking-store-parts/` (types, scopes, migrate, pens). This file stays the one public door.
export * from "@/lib/time-tracking-store-parts/types"
export * from "@/lib/time-tracking-store-parts/scopes"
export * from "@/lib/time-tracking-store-parts/migrate"
export * from "@/lib/time-tracking-store-parts/pens"

import { rid } from "@/lib/time-tracking-store-parts/ids"

import { withoutLinksTo, TIME_TRACKING_PERSIST_VERSION, scopesWithDetails, syncOneScope, withoutVariantIds, migrate } from "@/lib/time-tracking-store-parts/migrate"

import { TAG_PALETTE, scopesWithRecoveredPens, defaultTags, normalizeName, defaultScopes } from "@/lib/time-tracking-store-parts/scopes"

import { TrackPen, TrackScope, TimeTrackingState } from "@/lib/time-tracking-store-parts/types"

import { mergePenState } from "@/lib/pen-merge"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage, registerPersistRehydrator } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { getDayNotesPersist, hydrateDayNotesFromStorage, mergeDayNotes, seedDayNotesPersist, setDayNotePersist } from "@/lib/day-notes-persist"
import { DEFAULT_GRID_STEP, DEFAULT_WEEK_STEP, MINUTES_PER_DAY, clearWrappingRange, entriesForDay, mergeAdjacent, moveEntry, normalizeIds, normalizeSecondaryPenIds, paintWrappingRange, splitEntry, wrappingSlices, untrackedNoteKey, type GridSpan, type GridStep, type TimeEntry, type TimeEntryCreator, type TrackingPrecision, type WeekStep } from "@/lib/time-entries"
import { assignParents, penParentIds, wouldCycle, type DisplayDepth } from "@/lib/pen-tree"
import { type PenSortMode } from "@/lib/pen-sort"
import { applyPenLinks, attachCompanion as attachCompanionTo, mirrorCrossViewDetails, type CompanionTarget, type PenLink } from "@/lib/entry-links"
import { isRestoring, rememberWorld } from "@/lib/action-history"
import { BUILTIN_PEN_LEVELS, scopeLevels } from "@/lib/pen-levels"
import { keepCoordOnRename } from "@/lib/pen-place"
import { scrubDeletedCatalogTag } from "@/lib/catalog-tag-scrub"
import { normalizeTag } from "@/lib/links"
import { compactMoodReading } from "@/lib/mood-reading"
import { compactNowObjectives } from "@/lib/now-objective"
import { compactSpend } from "@/lib/spend"
import { withCallPen } from "@/lib/phone-sync/call-blocks"
import { removeWithCall, retimeWithCall } from "@/lib/phone-sync/call-link"
import { currentItemWriteClient, peekItemWriteAttribution } from "@/lib/item-write-source"

export type { PenLink, CompanionTarget } from "@/lib/entry-links"

export { MINUTES_PER_DAY, type GridSpan, type GridStep, type TimeEntry, type TimeEntryKind, type TrackingPrecision, type WeekStep } from "@/lib/time-entries"
export type { DisplayDepth } from "@/lib/pen-tree"
export type { PenSortMode } from "@/lib/pen-sort"

/** Who is writing right now: the open write frame (BIM, LLM Accept), else a hand stroke on this shell. */
function creatorNow(): TimeEntryCreator {
  const frame = peekItemWriteAttribution()
  const client = frame?.client ?? currentItemWriteClient()
  return { surface: frame?.surface ?? "user", ...(client ? { client } : {}) }
}

// ---- store ------------------------------------------------------------------

const REMOVED_ENTRY_CAP = 4000

/**
 * Persist merge: drop ids the live grid has tombstoned and no longer holds.
 * A stale blob from before Cmd+Z still contains the block; the tombstone is
 * the word that it stays gone.
 */
function mergeTrackedEntries(
  persisted: TimeEntry[] | undefined,
  currentEntries: TimeEntry[],
  currentRemoved: string[] | undefined,
  persistedRemoved: string[] | undefined,
): { entries: TimeEntry[]; removedEntryIds: string[] } {
  const live = new Set(currentEntries.map((entry) => entry.id))
  const tombstones = new Set((currentRemoved ?? []).filter((id) => !live.has(id)))
  const persistedGone = new Set(persistedRemoved ?? [])
  // The blob is the base, so a tombstoned undo stays gone even when the blob
  // still holds that block. A live row the blob has not heard of yet stays
  // too: a late rehydrate used to replace the grid with the older snapshot
  // and drop a text that had just been logged.
  const fromBlob = (persisted ?? currentEntries).filter((entry) => !tombstones.has(entry.id))
  const have = new Set(fromBlob.map((entry) => entry.id))
  const extras = currentEntries.filter(
    (entry) => !have.has(entry.id) && !tombstones.has(entry.id) && !persistedGone.has(entry.id),
  )
  const entries = extras.length === 0 ? fromBlob : [...fromBlob, ...extras]
  const kept = new Set(entries.map((entry) => entry.id))
  const removed = new Set<string>([...(persistedRemoved ?? []), ...(currentRemoved ?? [])])
  for (const id of tombstones) removed.add(id)
  for (const id of kept) removed.delete(id)
  const removedEntryIds =
    removed.size > REMOVED_ENTRY_CAP ? [...removed].slice(removed.size - REMOVED_ENTRY_CAP) : [...removed]
  return { entries, removedEntryIds }
}

/** Remember ids this edit dropped so a later union cannot paint the block back. */
function dropping(
  state: { entries: TimeEntry[]; removedEntryIds?: string[] },
  entries: TimeEntry[],
): { entries: TimeEntry[]; removedEntryIds: string[] } {
  const live = new Set(entries.map((entry) => entry.id))
  const removed = new Set(state.removedEntryIds ?? [])
  for (const entry of state.entries) {
    if (!live.has(entry.id)) removed.add(entry.id)
  }
  for (const id of live) removed.delete(id)
  const removedEntryIds = removed.size > REMOVED_ENTRY_CAP ? [...removed].slice(removed.size - REMOVED_ENTRY_CAP) : [...removed]
  return { entries, removedEntryIds }
}

export const useTimeTrackingStore = create<TimeTrackingState>()(
  persist(
    (set, get) => ({
      scopes: scopesWithDetails(defaultScopes()),
      tags: defaultTags(),
      entries: [],
      removedEntryIds: [],
      dayNotes: {},
      untrackedNotes: {},
      hiddenPenIds: {},
      infiniteScroll: false,
      confirmedEventIds: [],
      enableCycleTracking: false,
      cycleDetailsOpen: false,
      gridStep: DEFAULT_GRID_STEP,
      gridSpan: "day",
      weekStep: DEFAULT_WEEK_STEP,
      activeScopeId: "activity",
      selectedPenId: null,
      selectedVariantIds: [],
      penSort: "recent",

      setActiveScope: (id) => {
        const scope = get().scopes.find((s) => s.id === id)
        set({ activeScopeId: id, selectedPenId: scope?.pens[0]?.id ?? null, selectedVariantIds: [] })
      },
      // Variants belong to a pen, so switching pens drops the selection rather
      // than silently carrying Carl over onto "Work".
      setSelectedPen: (id) => set({ selectedPenId: id, selectedVariantIds: [] }),
      setPenSort: (mode) => set({ penSort: mode }),
      setGridStep: (step) => set({ gridStep: step }),
      setGridSpan: (span) => set({ gridSpan: span }),
      setWeekStep: (step) => set({ weekStep: step }),
      setSelectedVariants: (ids) => set({ selectedVariantIds: [...new Set(ids)] }),
      toggleSelectedVariant: (id) =>
        set((state) => ({
          selectedVariantIds: state.selectedVariantIds.includes(id)
            ? state.selectedVariantIds.filter((v) => v !== id)
            : [...state.selectedVariantIds, id],
        })),

      addScope: (name) => {
        rememberWorld("add scope")
        set((state) => {
          const penId = rid("pen")
          const scope: TrackScope = {
            id: rid("scope"),
            name,
            pens: [{ id: penId, name: "Default", color: "#6366f1" }],
          }
          // Stay on the current view. Switching here hid every painted date
          // behind an empty Default pen (see persist v8 / restoreOccupiedScope).
          return { scopes: [...state.scopes, scope] }
        })
      },
      removeScope: (id) => {
        rememberWorld("remove scope")
        set((state) => ({
          scopes: state.scopes
            .filter((s) => s.id !== id)
            .map((s) => ({ ...s, pens: s.pens.map((p) => withoutLinksTo(p, (l) => l.scopeId === id)) })),
          ...dropping(
            state,
            state.entries.filter((e) => e.scopeId !== id),
          ),
          activeScopeId: state.activeScopeId === id ? state.scopes[0]?.id ?? "" : state.activeScopeId,
        }))
      },
      renameScope: (id, name) => {
        rememberWorld("rename scope")
        set((state) => ({ scopes: state.scopes.map((s) => (s.id === id ? { ...s, name } : s)) }))
      },
      setScopeDisplayDepth: (scopeId, depth) => {
        set((state) => ({
          scopes: state.scopes.map((s) => (s.id === scopeId ? { ...s, displayDepth: depth } : s)),
        }))
      },
      setScopeDepthLabels: (scopeId, labels) => {
        set((state) => ({
          scopes: state.scopes.map((s) => (s.id === scopeId ? { ...s, depthLabels: labels } : s)),
        }))
      },

      setScopeLevels: (scopeId, levels) => {
        rememberWorld("edit levels")
        set((state) => ({
          scopes: state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            const ids = new Set(levels.map((level) => level.id))
            return {
              ...s,
              levels,
              pens: s.pens.map((pen) => {
                if (!pen.levelId || ids.has(pen.levelId)) return pen
                const { levelId: _dropped, ...rest } = pen
                return rest
              }),
            }
          }),
        }))
      },

      setPenLevel: (scopeId, penId, levelId) => {
        rememberWorld("set pen level")
        set((state) => ({
          scopes: state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            // Writing the built-in list down keeps a level the person picked from vanishing.
            const levels = s.levels ?? scopeLevels(s)
            return {
              ...s,
              levels,
              pens: s.pens.map((pen) => {
                if (pen.id !== penId) return pen
                if (levelId) return { ...pen, levelId, editedAt: Date.now() }
                const { levelId: _dropped, ...rest } = pen
                // A built-in level (Alone / Together) needs an explicit "none" to clear.
                return BUILTIN_PEN_LEVELS[pen.id] ? { ...rest, levelId: "", editedAt: Date.now() } : { ...rest, editedAt: Date.now() }
              }),
            }
          }),
        }))
      },

      // A nameless pen is invisible in the palette and unusable everywhere else,
      // so refuse to make one rather than leaving a blank swatch behind.
      addPen: (scopeId, pen) => {
        const name = String(pen?.name ?? "").trim()
        if (!name) return ""
        rememberWorld("add pen")
        const id = rid("pen")
        const at = Date.now()
        set((state) => ({
          scopes: state.scopes.map((s) =>
            s.id === scopeId ? { ...s, pens: [...s.pens, { ...pen, name, id, lastUsedAt: at }] } : s,
          ),
        }))
        return id
      },
      updatePen: (scopeId, pen) => {
        rememberWorld("update pen")
        // A renamed coordinate pen keeps its spot (`keepCoordOnRename`), so iPhone
        // visits and `gps:` there land on the new name from then on.
        const prev = get().scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === pen.id)
        const next = { ...keepCoordOnRename(prev, pen), editedAt: Date.now() }
        set((state) => ({
          scopes: state.scopes.map((s) => {
            if (s.id !== scopeId) {
              // A cross-view detail in another view mirrors this pen's name and color.
              if (!s.pens.some((p) => p.variants?.some((v) => v.scopeId === scopeId && v.penId === pen.id))) return s
              return {
                ...s,
                pens: s.pens.map((p) =>
                  p.variants?.some((v) => v.scopeId === scopeId && v.penId === pen.id)
                    ? {
                        ...p,
                        variants: p.variants.map((v) =>
                          v.scopeId === scopeId && v.penId === pen.id ? { ...v, name: next.name, color: next.color } : v,
                        ),
                      }
                    : p,
                ),
              }
            }
            return {
              ...s,
              pens: s.pens.map((p) => {
                if (p.id === pen.id) return next
                if (!p.variants?.some((variant) => variant.penId === pen.id)) return p
                return {
                  ...p,
                  variants: p.variants.map((variant) =>
                    variant.penId === pen.id ? { ...variant, name: next.name, color: next.color } : variant,
                  ),
                }
              }),
            }
          }),
        }))
      },
      removePen: (scopeId, penId) => {
        rememberWorld("remove pen")
        set((state) => {
          const orphanParent = state.scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === penId)?.parentId
          const stripped = state.scopes.map((s) => ({
            ...s,
            pens: (s.id === scopeId ? s.pens.filter((p) => p.id !== penId) : s.pens).map((p) => {
              const next = withoutLinksTo(p, (l) => l.penId === penId)
              const variants = next.variants?.filter((variant) => variant.penId !== penId)
              const withoutDetail = variants?.length ? { ...next, variants } : { ...next, variants: undefined }
              if (s.id !== scopeId) return withoutDetail
              const ids = penParentIds(withoutDetail).filter((id) => id !== penId)
              if (withoutDetail.parentId === penId && orphanParent && !ids.includes(orphanParent)) {
                return assignParents(withoutDetail, [orphanParent, ...ids])
              }
              return assignParents(withoutDetail, ids)
            }),
          }))
          const synced = syncOneScope(stripped, scopeId)
          const gone = new Set(synced.droppedVariantIds)
          return {
            scopes: synced.scopes,
            // Time painted with a deleted pen is time that did not happen
            // when it was the primary. A secondary mention is dropped, not the block.
            entries: withoutVariantIds(
              state.entries
                .filter((e) => e.penId !== penId)
                .map((e) =>
                  e.secondaryPenIds?.includes(penId)
                    ? { ...e, secondaryPenIds: normalizeIds(e.secondaryPenIds.filter((id) => id !== penId)) }
                    : e,
                ),
              synced.droppedVariantIds,
            ),
            selectedPenId: state.selectedPenId === penId ? null : state.selectedPenId,
            selectedVariantIds: state.selectedVariantIds.filter((id) => !gone.has(id)),
          }
        })
      },
      mergePens: (scopeId, keepId, dropId, face) => {
        if (keepId === dropId) return 0
        rememberWorld("merge pens")
        let moved = 0
        set((state) => {
          const result = mergePenState(
            {
              scopes: state.scopes,
              entries: state.entries,
              hiddenPenIds: state.hiddenPenIds,
              selectedPenId: state.selectedPenId,
              selectedVariantIds: state.selectedVariantIds,
            },
            scopeId,
            keepId,
            dropId,
            face,
          )
          moved = result.movedEntries
          const synced = syncOneScope(result.scopes, scopeId)
          return {
            scopes: synced.scopes,
            entries: withoutVariantIds(result.entries, synced.droppedVariantIds),
            hiddenPenIds: result.hiddenPenIds,
            selectedPenId: result.selectedPenId,
            selectedVariantIds: result.selectedVariantIds.filter((id) => !synced.droppedVariantIds.includes(id)),
          }
        })
        return moved
      },
      setPenParent: (scopeId, penId, parentId) => {
        get().setPenParents(scopeId, penId, parentId ? [parentId] : [])
      },
      setPenParents: (scopeId, penId, parentIds) => {
        const scope = get().scopes.find((s) => s.id === scopeId)
        if (!scope) return
        const clean: string[] = []
        for (const id of parentIds) {
          if (!id || id === penId || clean.includes(id)) continue
          if (!scope.pens.some((pen) => pen.id === id)) continue
          if (wouldCycle(scope.pens, penId, id)) continue
          clean.push(id)
        }
        rememberWorld("set pen parents")
        set((state) => {
          const nested = state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            return {
              ...s,
              pens: s.pens.map((p) => (p.id === penId ? assignParents(p, clean) : p)),
            }
          })
          const synced = syncOneScope(nested, scopeId)
          const gone = new Set(synced.droppedVariantIds)
          return {
            scopes: synced.scopes,
            entries: withoutVariantIds(state.entries, synced.droppedVariantIds),
            selectedVariantIds: state.selectedVariantIds.filter((id) => !gone.has(id)),
          }
        })
      },

      addVariant: (scopeId, penId, name, color) => {
        const trimmed = name.trim()
        if (!trimmed) return ""
        const pen = get().scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === penId)
        const existing = pen?.variants?.find((v) => normalizeName(v.name) === normalizeName(trimmed))
        if (existing) return existing.id
        rememberWorld("add variant")
        const id = rid("var")
        set((state) => {
          const withVariant = state.scopes.map((s) =>
            s.id !== scopeId
              ? s
              : {
                  ...s,
                  pens: s.pens.map((p) =>
                    p.id !== penId
                      ? p
                      : {
                          ...p,
                          variants: [
                            ...(p.variants ?? []),
                            {
                              id,
                              name: trimmed,
                              color: color || TAG_PALETTE[(p.variants?.length ?? 0) % TAG_PALETTE.length],
                            },
                          ],
                        },
                  ),
                },
          )
          const synced = syncOneScope(withVariant, scopeId)
          const gone = new Set(synced.droppedVariantIds)
          return {
            scopes: synced.scopes,
            entries: withoutVariantIds(state.entries, synced.droppedVariantIds),
            selectedVariantIds: state.selectedVariantIds.filter((variantId) => !gone.has(variantId)),
          }
        })
        return id
      },
      addCrossViewDetail: (scopeId, penId, targetScopeId, targetPenId) => {
        if (!scopeId || !targetScopeId || scopeId === targetScopeId) return ""
        const state = get()
        const owner = state.scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === penId)
        const target = state.scopes.find((s) => s.id === targetScopeId)?.pens.find((p) => p.id === targetPenId)
        if (!owner || !target) return ""
        const existing = owner.variants?.find((v) => v.scopeId === targetScopeId && v.penId === targetPenId)
        if (existing) return existing.id
        rememberWorld("add cross-view detail")
        const id = rid("var")
        set((current) => ({
          scopes: current.scopes.map((s) =>
            s.id !== scopeId
              ? s
              : {
                  ...s,
                  pens: s.pens.map((p) =>
                    p.id !== penId
                      ? p
                      : {
                          ...p,
                          variants: [
                            ...(p.variants ?? []),
                            { id, name: target.name, color: target.color, penId: target.id, scopeId: targetScopeId },
                          ],
                        },
                  ),
                },
          ),
        }))
        return id
      },
      addPenGroup: (scopeId, name, color, memberIds) => {
        const trimmed = name.trim()
        const scope = get().scopes.find((s) => s.id === scopeId)
        if (!trimmed || !scope) return ""
        const members = [...new Set(memberIds)].filter((id) => scope.pens.some((p) => p.id === id))
        if (members.length < 2) return ""
        rememberWorld("name pen group")
        const groupId = rid("pen")
        const at = Date.now()
        set((state) => {
          const grouped = state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            const pens = [...s.pens, { id: groupId, name: trimmed, color, lastUsedAt: at } as TrackPen]
            return {
              ...s,
              pens: pens.map((p) => {
                if (!members.includes(p.id) || wouldCycle(pens, p.id, groupId)) return p
                // Keep every existing counts-as parent; the group is one more.
                return assignParents(p, [...penParentIds(p), groupId])
              }),
            }
          })
          const synced = syncOneScope(grouped, scopeId)
          const gone = new Set(synced.droppedVariantIds)
          return {
            scopes: synced.scopes,
            entries: withoutVariantIds(state.entries, synced.droppedVariantIds),
            selectedVariantIds: state.selectedVariantIds.filter((id) => !gone.has(id)),
          }
        })
        return groupId
      },
      updateVariant: (scopeId, penId, variant) => {
        rememberWorld("update variant")
        const name = variant.name.trim()
        set((state) => ({
          scopes: state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            return {
              ...s,
              pens: s.pens.map((p) => {
                if (p.id === penId) {
                  return {
                    ...p,
                    variants: (p.variants ?? []).map((v) => (v.id === variant.id ? { ...variant, name: variant.name } : v)),
                  }
                }
                if (variant.penId && p.id === variant.penId) {
                  return {
                    ...p,
                    name: name || p.name,
                    color: variant.color || p.color,
                    editedAt: Date.now(),
                  }
                }
                return p
              }),
            }
          }),
        }))
      },
      removeVariant: (scopeId, penId, variantId) => {
        rememberWorld("remove variant")
        set((state) => {
          const linkedPenId = state.scopes
            .find((s) => s.id === scopeId)
            ?.pens.find((p) => p.id === penId)
            ?.variants?.find((v) => v.id === variantId)?.penId
          return {
          scopes: state.scopes.map((s) => ({
            ...s,
            pens: s.pens.map((p) => {
              const unlinked =
                s.id === scopeId && linkedPenId && p.id === linkedPenId && penParentIds(p).includes(penId)
                  ? assignParents(p, penParentIds(p).filter((id) => id !== penId))
                  : p
              const base =
                s.id === scopeId && unlinked.id === penId
                  ? { ...unlinked, variants: (unlinked.variants ?? []).filter((v) => v.id !== variantId) }
                  : unlinked
              // Another pen's link may pre-tick this variant; that half of the
              // rule is gone, but the link itself still means something.
              if (!base.links?.some((l) => l.variantIds?.includes(variantId))) return base
              return {
                ...base,
                links: base.links.map((l) =>
                  l.variantIds?.includes(variantId)
                    ? { ...l, variantIds: l.variantIds.filter((v) => v !== variantId) }
                    : l,
                ),
              }
            }),
          })),
          // The time itself survives; it just loses that label.
          entries: state.entries.map((e) =>
            e.variantIds?.includes(variantId)
              ? { ...e, variantIds: normalizeIds(e.variantIds.filter((v) => v !== variantId)) }
              : e,
          ),
          selectedVariantIds: state.selectedVariantIds.filter((v) => v !== variantId),
        }
        })
      },

      addTag: (name, color) => {
        // Same normalize rule as edit / done-count: trim, collapse spaces, casefold.
        const trimmed = name.trim().replace(/\s+/g, " ")
        if (!trimmed) return ""
        const key = normalizeTag(trimmed)
        const existing = get().tags.find((t) => normalizeTag(t.name) === key)
        if (existing) return existing.id
        rememberWorld("add tag")
        const id = rid("tag")
        set((state) => ({
          tags: [
            ...state.tags,
            { id, name: trimmed, color: color || TAG_PALETTE[state.tags.length % TAG_PALETTE.length] },
          ],
        }))
        return id
      },
      updateTag: (tag) => {
        rememberWorld("update tag")
        set((state) => ({ tags: state.tags.map((t) => (t.id === tag.id ? tag : t)) }))
      },
      removeTag: (id) => {
        rememberWorld("remove tag")
        set((state) => ({
          tags: state.tags.filter((t) => t.id !== id),
          scopes: state.scopes.map((s) => ({
            ...s,
            pens: s.pens.map((p) => (p.tags?.includes(id) ? { ...p, tags: p.tags.filter((t) => t !== id) } : p)),
          })),
          // Blocks that carried the tag on their own keep their time; a deleted
          // tag must not linger as a dangling id on them either.
          entries: state.entries.map((e) =>
            e.tagIds?.includes(id) ? { ...e, tagIds: normalizeIds(e.tagIds.filter((t) => t !== id)) } : e,
          ),
        }))
        // Habits + operations: one scrub (lib/catalog-tag-scrub.ts).
        scrubDeletedCatalogTag(id)
      },
      setPenTags: (scopeId, penId, tagIds) => {
        rememberWorld("set pen tags")
        set((state) => ({
          scopes: state.scopes.map((s) =>
            s.id === scopeId
              ? { ...s, pens: s.pens.map((p) => (p.id === penId ? { ...p, tags: [...new Set(tagIds)] } : p)) }
              : s,
          ),
        }))
      },
      setPenLinks: (scopeId, penId, links) => {
        rememberWorld("set pen links")
        set((state) => ({
          scopes: state.scopes.map((s) =>
            s.id === scopeId
              ? { ...s, pens: s.pens.map((p) => (p.id === penId ? { ...p, links: links.length ? links : undefined } : p)) }
              : s,
          ),
        }))
      },

      attachCompanion: (entryId, target, options) => {
        rememberWorld("attach companion")
        set((state) => {
          const entry = state.entries.find((e) => e.id === entryId)
          if (!entry) return state
          return dropping(state, attachCompanionTo(state.entries, entry, target, options ?? {}, () => rid("te")))
        })
      },

      mirrorDetails: (window) => {
        set((state) => {
          const next = mirrorCrossViewDetails(state.entries, state.scopes, window, () => rid("te"), (scopeId, penId) => {
            const scope = state.scopes.find((s) => s.id === scopeId)
            const pen = scope?.pens.find((p) => p.id === penId)
            return penId === "co-alone" || (pen?.name.trim().toLowerCase() === "alone")
          })
          const same = next.length === state.entries.length && next.every((e, i) => e === state.entries[i])
          return same ? state : dropping(state, next)
        })
      },

      paintMinutes: (date, scopeId, startMin, endMin, penId, variantIds, spanId, precision, extras) => {
        // A restore is the last word for this stroke. A session tick or a
        // subscriber that paints again in the same turn would put the block back.
        if (isRestoring()) return
        rememberWorld(penId ? "paint" : "erase")
        set((state) => {
          if (!penId) {
            return dropping(state, clearWrappingRange(state.entries, date, scopeId, startMin, endMin, () => rid("te")))
          }
          const painted = paintWrappingRange(
            state.entries,
            {
              date,
              scopeId,
              penId,
              startMin,
              endMin,
              variantIds,
              spanId,
              precision: precision === "estimated" ? "estimated" : undefined,
              title: extras?.title,
              notes: extras?.notes,
              kind: extras?.kind,
              startEventId: extras?.startEventId,
              endEventId: extras?.endEventId,
              tagIds: extras?.tagIds,
              secondaryPenIds: extras?.secondaryPenIds,
              endDate: extras?.endDate,
              estimateOf: extras?.estimateOf,
              moodReading: extras?.moodReading,
              eventKind: extras?.eventKind,
              intakeClass: extras?.intakeClass,
              clockCertainty: extras?.clockCertainty,
              spendAmount: extras?.spendAmount,
              spendOn: extras?.spendOn,
              spendSource: extras?.spendSource,
              taskId: extras?.taskId,
              stepId: extras?.stepId,
              nowObjectives: extras?.nowObjectives,
              createdBy: creatorNow(),
            },
            () => rid("te"),
          )
          // Standing links fire on the stroke, not on the whole day: painting
          // one block must not reach back and fill in around older ones.
          // A discrete event is one minute, not "until midnight" — equal clocks
          // on an interval mean end of day, and that reading must not fan links
          // out from a point.
          const slices =
            extras?.kind === "instant" ? [] : wrappingSlices(date, startMin, endMin, extras?.endDate)
          let next = painted
          for (const entry of painted) {
            if (entry.scopeId !== scopeId) continue
            const hit = slices.some(
              (slice) =>
                entry.date === slice.date &&
                entry.endMin > slice.startMin &&
                entry.startMin < slice.endMin,
            )
            if (!hit) continue
            next = applyPenLinks(next, state.scopes, entry, () => rid("te"))
          }
          return { ...dropping(state, next), scopes: stampPenUse(state.scopes, scopeId, penId) }
        })
      },

      clearDay: (date, scopeId) => {
        rememberWorld("clear day")
        set((state) =>
          dropping(
            state,
            state.entries.filter((e) => e.date !== date || e.scopeId !== scopeId),
          ),
        )
      },

      updateEntry: (id, patch, wrapEndDate) => {
        rememberWorld("edit block")
        const before = get().entries.find((e) => e.id === id)
        // A retimed phone call moves its other side too (`lib/phone-sync/call-link.ts`).
        const followCall = () => {
          const after = before && get().entries.find((e) => e.id === id)
          if (!before || !after) return
          const entries = get().entries
          const next = retimeWithCall(entries, before, after)
          if (next !== entries) set({ entries: next })
        }
        set((state) => {
          const target = state.entries.find((e) => e.id === id)
          if (!target) return state
          const next = { ...target, ...patch, id: target.id }
          if ("precision" in patch && patch.precision !== "estimated") delete next.precision
          if ("eventKind" in patch) {
            const slug = typeof patch.eventKind === "string" ? patch.eventKind.trim() : ""
            if (slug) next.eventKind = slug
            else delete next.eventKind
          }
          if ("intakeClass" in patch) {
            if (patch.intakeClass === "food" || patch.intakeClass === "drink" || patch.intakeClass === "drug") {
              next.intakeClass = patch.intakeClass
            } else delete next.intakeClass
          }
          if ("spanLock" in patch) {
            if (patch.spanLock === "start" || patch.spanLock === "end" || patch.spanLock === "duration") {
              next.spanLock = patch.spanLock
            } else delete next.spanLock
          }
          if ("durationEstimated" in patch) {
            if (patch.durationEstimated) next.durationEstimated = true
            else delete next.durationEstimated
          }
          if ("clockCertainty" in patch) {
            // Fuzzy edges (start/endCertainty) say how sure the clocks are. They never decide "assumed".
            const edges = "startCertainty" in patch || "endCertainty" in patch
            if (patch.clockCertainty === "estimated") {
              next.clockCertainty = "estimated"
              if (!edges) next.precision = "estimated"
            } else if (patch.clockCertainty === "unknown") {
              next.clockCertainty = "unknown"
              if (!("precision" in patch) && !edges) delete next.precision
            } else {
              delete next.clockCertainty
              if (!("precision" in patch) && !edges) delete next.precision
            }
          }
          if ("moodReading" in patch) {
            const packed = compactMoodReading(patch.moodReading)
            if (packed) next.moodReading = packed
            else delete next.moodReading
          }
          if ("nowObjectives" in patch) {
            const packed = compactNowObjectives(patch.nowObjectives)
            if (packed) next.nowObjectives = packed
            else delete next.nowObjectives
          }
          if ("spendAmount" in patch || "spendOn" in patch || "spendSource" in patch) {
            const packed = compactSpend({
              spendAmount: "spendAmount" in patch ? patch.spendAmount : next.spendAmount,
              spendOn: "spendOn" in patch ? patch.spendOn : next.spendOn,
              spendSource: "spendSource" in patch ? patch.spendSource : next.spendSource,
            })
            if (packed) {
              next.spendAmount = packed.spendAmount
              next.spendOn = packed.spendOn
              next.spendSource = packed.spendSource
              next.eventKind = "spend"
              next.title = packed.spendOn
            } else {
              delete next.spendAmount
              delete next.spendOn
              delete next.spendSource
            }
          }
          if (patch.variantIds !== undefined) next.variantIds = normalizeIds(patch.variantIds)
          if (patch.tagIds !== undefined) next.tagIds = normalizeIds(patch.tagIds)
          if (patch.secondaryPenIds !== undefined || patch.penId !== undefined) {
            next.secondaryPenIds = normalizeSecondaryPenIds(next.penId, next.secondaryPenIds)
          }
          // Bounds moved → go through moveEntry so it clears what it lands on.
          if (
            next.startMin !== target.startMin ||
            next.endMin !== target.endMin ||
            next.date !== target.date ||
            wrapEndDate
          ) {
            const wraps = wrappingSlices(next.date, next.startMin, next.endMin, wrapEndDate)
            const withoutSiblings =
              target.spanId
                ? state.entries.filter((e) => e.id === id || e.spanId !== target.spanId)
                : state.entries
            if (wraps.length > 1) {
              return dropping(
                state,
                paintWrappingRange(
                  withoutSiblings.filter((e) => e.id !== id),
                  {
                    date: next.date,
                    scopeId: next.scopeId,
                    penId: next.penId,
                    startMin: next.startMin,
                    endMin: next.endMin,
                    endDate: wrapEndDate,
                    variantIds: next.variantIds,
                    tagIds: next.tagIds,
                    secondaryPenIds: next.secondaryPenIds,
                    title: next.title,
                    notes: next.notes,
                    project: next.project,
                    books: next.books,
                    pages: next.pages,
                    fieldValues: next.fieldValues,
                    spanId: target.spanId,
                    precision: next.precision,
                    moodReading: next.moodReading,
                    eventKind: next.eventKind,
                    intakeClass: next.intakeClass,
                    clockCertainty: next.clockCertainty,
                  },
                  () => rid("te"),
                ),
              )
            }
            const moved = moveEntry(
              withoutSiblings.map((e) =>
                e.id === id ? { ...next, startMin: target.startMin, endMin: target.endMin } : e,
              ),
              id,
              next.startMin,
              next.endMin,
              () => rid("te"),
            )
            return dropping(
              state,
              moved.map((e) => (e.id === id ? { ...e, date: next.date } : e)),
            )
          }
          return {
            ...dropping(
              state,
              mergeAdjacent(
                state.entries.map((e) => (e.id === id ? next : e)),
                target.date,
                target.scopeId,
              ),
            ),
            ...(next.penId !== target.penId ? { scopes: stampPenUse(state.scopes, next.scopeId, next.penId) } : {}),
          }
        })
        followCall()
      },

      layerEntries: (add, removeIds = []) => {
        if (isRestoring() || (!add.length && !removeIds.length)) return []
        rememberWorld("paint")
        const added = add.map((entry) => ({ ...entry, id: rid("te"), createdBy: entry.createdBy ?? creatorNow() }))
        const drop = new Set(removeIds)
        set((state) => ({
          ...dropping(state, [...state.entries.filter((e) => !drop.has(e.id)), ...added]),
          scopes: added.reduce((scopes, e) => stampPenUse(scopes, e.scopeId, e.penId), state.scopes),
        }))
        return added.map((e) => e.id)
      },

      removeEntry: (id) => {
        rememberWorld("delete block")
        set((state) => {
          const target = state.entries.find((e) => e.id === id)
          if (!target) return state
          // A phone call's row and its Activity side go together (`lib/phone-sync/call-link.ts`).
          const withCall = removeWithCall(state.entries, target, withCallPen(state.scopes)?.penId)
          if (withCall) return dropping(state, withCall)
          if (target.spanId) {
            return dropping(
              state,
              state.entries.filter((e) => e.spanId !== target.spanId),
            )
          }
          return dropping(
            state,
            state.entries.filter((e) => e.id !== id),
          )
        })
      },

      splitEntryAt: (id, atMin) => {
        rememberWorld("split block")
        set((state) => dropping(state, splitEntry(state.entries, id, atMin, () => rid("te"))))
      },

      moveEntryTo: (id, startMin, endMin) => {
        rememberWorld("move block")
        set((state) => dropping(state, moveEntry(state.entries, id, startMin, endMin, () => rid("te"))))
      },

      setDayNoteSecret: (date, secret) => {
        set((state) => {
          const { [date]: _was, ...rest } = state.secretDayNotes ?? {}
          return { secretDayNotes: secret ? { ...rest, [date]: true as const } : rest }
        })
      },

      setDayNotes: (date, text) => {
        // Dedicated key first — the timegrid blob can lose this jot on hub pick.
        setDayNotePersist(date, text)
        set((state) => {
          const current = state.dayNotes ?? {}
          if (!text) {
            if (!(date in current)) return state
            const { [date]: _dropped, ...rest } = current
            return { dayNotes: rest }
          }
          if (current[date] === text) return state
          return { dayNotes: { ...current, [date]: text } }
        })
      },

      setUntrackedNote: (date, scopeId, startMin, endMin, text) => {
        const key = untrackedNoteKey(date, scopeId, startMin, endMin)
        set((state) => {
          const current = state.untrackedNotes ?? {}
          if (!text.trim()) {
            if (!(key in current)) return state
            const { [key]: _dropped, ...rest } = current
            return { untrackedNotes: rest }
          }
          return { untrackedNotes: { ...current, [key]: text } }
        })
      },

      toggleHiddenPen: (scopeId, penId) => {
        set((state) => {
          const current = state.hiddenPenIds[scopeId] ?? []
          const hidden = current.includes(penId)
            ? current.filter((id) => id !== penId)
            : [...current, penId]
          return {
            hiddenPenIds: { ...state.hiddenPenIds, [scopeId]: hidden },
            selectedPenId: state.selectedPenId === penId ? null : state.selectedPenId,
          }
        })
      },

      setInfiniteScroll: (value) => set({ infiniteScroll: value }),
      setEnableCycleTracking: (value) => set({ enableCycleTracking: value }),
      setCycleDetailsOpen: (value) => set({ cycleDetailsOpen: value }),
      confirmEventId: (id) =>
        set((state) =>
          state.confirmedEventIds.includes(id) ? state : { confirmedEventIds: [...state.confirmedEventIds, id] },
        ),

      entriesFor: (date, scopeId) => entriesForDay(get().entries, date, scopeId),
    }),
    {
      name: persistKey("timegrid-store"),
      version: TIME_TRACKING_PERSIST_VERSION,
      storage: createCogsJSONStorage(),
      migrate: (persisted, version) => migrate(persisted, version) as TimeTrackingState,
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<TimeTrackingState>
        // A late rehydrate (hub follow-up, popout) must not paint an id the live
        // grid just undid. Tombstones live on `removedEntryIds`; the blob may
        // still be the pre-undo copy.
        const tracked = mergeTrackedEntries(
          persisted.entries,
          currentState.entries,
          currentState.removedEntryIds,
          persisted.removedEntryIds,
        )
        const scopes = scopesWithRecoveredPens(persisted.scopes ?? currentState.scopes, tracked.entries)
        return {
          ...currentState,
          ...persisted,
          ...(scopes ? { scopes } : {}),
          entries: tracked.entries,
          removedEntryIds: tracked.removedEntryIds,
          // Dedicated `brain2-tracking-day-notes` wins over an empty hub blob.
          // In-memory notes (typed during a hub wait) still overlay an empty
          // persist snapshot. Empty current keys never wipe a stored jot.
          dayNotes: mergeDayNotes(persisted.dayNotes, currentState.dayNotes, getDayNotesPersist()),
          untrackedNotes: { ...(persisted.untrackedNotes ?? {}), ...(currentState.untrackedNotes ?? {}) },
        }
      },
      partialize: (state) => {
        const { dayNotes: _notes, ...rest } = state
        return rest
      },
      onRehydrateStorage: () => (state) => {
        if (!state) return
        void hydrateDayNotesFromStorage().then(() => {
          seedDayNotesPersist(state.dayNotes)
          const dedicated = getDayNotesPersist()
          if (Object.keys(dedicated).length === 0) return
          const merged = mergeDayNotes(state.dayNotes, undefined, dedicated)
          if (JSON.stringify(merged) === JSON.stringify(useTimeTrackingStore.getState().dayNotes ?? {})) return
          useTimeTrackingStore.setState({ dayNotes: merged })
        })
      },
    },
  ),
)

registerPersistRehydrator(persistKey("timegrid-store"), () => useTimeTrackingStore.persist.rehydrate())

// A restore tombstones the block, then a subscriber may setState the pre-undo
// entries back (sleep derive, screen time, a stale closure). The id is still
// in `removedEntryIds`, so that write is not the last word — drop it. Redo
// clears the tombstone in the same setState, so the block stays.
useTimeTrackingStore.subscribe((state) => {
  const removed = state.removedEntryIds
  if (!removed?.length) return
  const dead = new Set(removed)
  if (!state.entries.some((entry) => dead.has(entry.id))) return
  useTimeTrackingStore.setState({
    entries: state.entries.filter((entry) => !dead.has(entry.id)),
  })
})

// ---- helpers ----------------------------------------------------------------

function stampPenUse(scopes: TrackScope[], scopeId: string, penId: string, at = Date.now()): TrackScope[] {
  return scopes.map((scope) =>
    scope.id !== scopeId
      ? scope
      : {
          ...scope,
          pens: scope.pens.map((pen) => (pen.id === penId ? { ...pen, lastUsedAt: at } : pen)),
        },
  )
}

/**
 * Append instants in one store write and stamp each pen once.
 * Does not push undo — the caller already has a step, or does not want one.
 */
export function appendTrackingInstants(added: readonly TimeEntry[]): void {
  if (added.length === 0 || isRestoring()) return
  useTimeTrackingStore.setState((state) => {
    let scopes = state.scopes
    const seen = new Set<string>()
    for (const entry of added) {
      const key = `${entry.scopeId}:${entry.penId}`
      if (seen.has(key)) continue
      seen.add(key)
      scopes = stampPenUse(scopes, entry.scopeId, entry.penId)
    }
    return { ...dropping(state, state.entries.concat(added)), scopes }
  })
}
