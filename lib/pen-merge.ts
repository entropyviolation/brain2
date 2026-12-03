/**
 * lib/pen-merge.ts — Turn two pens in one view into one, for good.
 *
 * `mergePenState` is pure: it takes the tracking state's scopes, entries,
 * hidden pens and selection, and returns them with `dropId` folded into
 * `keepId`. The Pen library's Merge dialog picks which face survives (name,
 * color, photograph, level, place) and passes it as `face`.
 *
 * What moves to the kept pen:
 * - every block painted with the dropped pen (primary, secondary, talking);
 * - every pen that counted as the dropped pen;
 * - details in other pens that pointed at the dropped pen, and their ticks
 *   on blocks (a duplicate detail folds into the kept one);
 * - standing links to the dropped pen, from any view;
 * - the dropped pen's own tags, details, links, fields, action formats and
 *   parents (a union; nothing that would make a cycle).
 *
 * Both pens must live in the same view. A cross-view merge is **Planned**.
 */
import { assignParents, penParentIds } from "@/lib/pen-tree"
import { normalizeIds, type TimeEntry } from "@/lib/time-entries"
import type { PenVariant, TrackPen, TrackScope } from "@/lib/time-tracking-store"

/** The parts of a pen the Merge dialog lets you choose between. */
export type PenFace = Partial<Pick<TrackPen, "name" | "color" | "image" | "levelId" | "place" | "variantLabel" | "personId" | "handle">>

export interface PenMergeInput {
  scopes: TrackScope[]
  entries: TimeEntry[]
  hiddenPenIds: Record<string, string[]>
  selectedPenId: string | null
  selectedVariantIds: string[]
}

export interface PenMergeResult extends PenMergeInput {
  /** Old detail id → the detail id it folded into. */
  variantRemap: Record<string, string>
  /** Blocks rewritten. */
  movedEntries: number
}

function uniqBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of items) {
    const k = key(item)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(item)
  }
  return out
}

function swap(id: string, dropId: string, keepId: string): string {
  return id === dropId ? keepId : id
}

/** Every pen under `rootId` (counts-as children, any depth). */
function descendants(pens: readonly TrackPen[], rootId: string): Set<string> {
  const out = new Set<string>()
  const stack = [rootId]
  while (stack.length) {
    const id = stack.pop()!
    for (const pen of pens) {
      if (out.has(pen.id)) continue
      if (penParentIds(pen).includes(id)) {
        out.add(pen.id)
        stack.push(pen.id)
      }
    }
  }
  return out
}

/** A pen's detail list with `dropId` repointed to `keepId`; duplicates fold, and the remap says where. */
function foldVariants(
  variants: PenVariant[] | undefined,
  matches: (v: PenVariant) => boolean,
  keepId: string,
  remap: Record<string, string>,
): PenVariant[] | undefined {
  if (!variants?.length) return variants
  const out: PenVariant[] = []
  for (const raw of variants) {
    const v = matches(raw) ? { ...raw, penId: keepId } : raw
    const twin = v.penId
      ? out.find((o) => o.penId === v.penId && (o.scopeId ?? "") === (v.scopeId ?? ""))
      : out.find((o) => !o.penId && o.name.trim().toLowerCase() === v.name.trim().toLowerCase())
    if (twin) {
      remap[v.id] = twin.id
      continue
    }
    out.push(v)
  }
  return out.length ? out : undefined
}

export function mergePenState(
  input: PenMergeInput,
  scopeId: string,
  keepId: string,
  dropId: string,
  face: PenFace = {},
  now = Date.now(),
): PenMergeResult {
  const scope = input.scopes.find((s) => s.id === scopeId)
  const keep = scope?.pens.find((p) => p.id === keepId)
  const drop = scope?.pens.find((p) => p.id === dropId)
  if (!scope || !keep || !drop || keepId === dropId) {
    return { ...input, variantRemap: {}, movedEntries: 0 }
  }

  const variantRemap: Record<string, string> = {}

  // Parents: a union, minus either pen and minus anything under the kept pen (no cycles).
  const below = new Set([...descendants(scope.pens, keepId), ...descendants(scope.pens, dropId)])
  const parents = [...penParentIds(keep), ...penParentIds(drop)].filter(
    (id) => id !== keepId && id !== dropId && !below.has(id),
  )

  const ownVariants = foldVariants(
    [...(keep.variants ?? []), ...(drop.variants ?? [])].filter((v) => v.penId !== keepId && v.penId !== dropId),
    () => false,
    keepId,
    variantRemap,
  )

  const merged: TrackPen = assignParents(
    {
      ...keep,
      ...face,
      tags: (() => {
        const all = [...new Set([...(keep.tags ?? []), ...(drop.tags ?? [])])]
        return all.length ? all : undefined
      })(),
      variants: ownVariants,
      links: (() => {
        const all = uniqBy([...(keep.links ?? []), ...(drop.links ?? [])], (l) => `${l.scopeId}:${l.penId}`).filter(
          (l) => !(l.scopeId === scopeId && (l.penId === keepId || l.penId === dropId)),
        )
        return all.length ? all : undefined
      })(),
      fields: (() => {
        const all = uniqBy([...(keep.fields ?? []), ...(drop.fields ?? [])], (f) => f.id)
        return all.length ? all : undefined
      })(),
      actionFormats: (() => {
        const all = uniqBy([...(keep.actionFormats ?? []), ...(drop.actionFormats ?? [])], (f) => f.template.trim())
        return all.length ? all : undefined
      })(),
      moduleFeed: keep.moduleFeed ?? drop.moduleFeed,
      variantLabel: face.variantLabel ?? keep.variantLabel ?? drop.variantLabel,
      place: (() => {
        const place = face.place ?? keep.place ?? drop.place
        if (!place) return undefined
        // Both pens' GPS spots stay, so a visit to either lands on the merged pen.
        const coords = uniqBy([...(keep.place?.coords ?? []), ...(drop.place?.coords ?? [])], (c) => `${c.lat},${c.lng}`)
        return coords.length ? { ...place, coords } : place
      })(),
      lastUsedAt: Math.max(keep.lastUsedAt ?? 0, drop.lastUsedAt ?? 0) || undefined,
      editedAt: now,
    },
    parents,
  )
  if (!merged.tags) delete merged.tags
  for (const key of ["image", "levelId", "place", "personId", "handle", "variantLabel", "moduleFeed"] as const) {
    if (merged[key] === undefined) delete merged[key]
  }

  const scopes = input.scopes.map((s) => {
    if (s.id !== scopeId) {
      // Another view: a cross-view detail or a standing link to the dropped pen now names the kept one.
      let touched = false
      const pens = s.pens.map((p) => {
        const hitsVariant = p.variants?.some((v) => v.scopeId === scopeId && v.penId === dropId)
        const hitsLink = p.links?.some((l) => l.scopeId === scopeId && l.penId === dropId)
        if (!hitsVariant && !hitsLink) return p
        touched = true
        const next: TrackPen = { ...p }
        if (hitsVariant) {
          next.variants = foldVariants(
            p.variants?.map((v) =>
              v.scopeId === scopeId && v.penId === dropId ? { ...v, name: merged.name, color: merged.color } : v,
            ),
            (v) => v.scopeId === scopeId && v.penId === dropId,
            keepId,
            variantRemap,
          )
        }
        if (hitsLink) {
          next.links = uniqBy(
            p.links!.map((l) => (l.scopeId === scopeId && l.penId === dropId ? { ...l, penId: keepId } : l)),
            (l) => `${l.scopeId}:${l.penId}`,
          )
        }
        return next
      })
      return touched ? { ...s, pens } : s
    }
    const pens: TrackPen[] = []
    for (const p of s.pens) {
      if (p.id === dropId) continue
      if (p.id === keepId) {
        pens.push(merged)
        continue
      }
      let next = p
      const ids = penParentIds(p)
      if (ids.includes(dropId)) {
        next = assignParents(next, [...new Set(ids.map((id) => swap(id, dropId, keepId)))].filter((id) => id !== p.id))
      }
      if (p.variants?.some((v) => v.penId === dropId && !v.scopeId)) {
        next = {
          ...next,
          variants: foldVariants(
            next.variants?.map((v) => (v.penId === dropId && !v.scopeId ? { ...v, name: merged.name, color: merged.color } : v)),
            (v) => v.penId === dropId && !v.scopeId,
            keepId,
            variantRemap,
          ),
        }
      }
      if (p.links?.some((l) => l.scopeId === scopeId && l.penId === dropId)) {
        next = {
          ...next,
          links: uniqBy(
            next.links!.map((l) => (l.scopeId === scopeId && l.penId === dropId ? { ...l, penId: keepId } : l)),
            (l) => `${l.scopeId}:${l.penId}`,
          ),
        }
      }
      pens.push(next)
    }
    return { ...s, pens }
  })

  const remapVariants = (ids: string[] | undefined) =>
    ids?.length ? normalizeIds(ids.map((id) => variantRemap[id] ?? id)) : ids

  let movedEntries = 0
  const entries = input.entries.map((e) => {
    const linkHit = e.scopeId !== scopeId && e.variantIds?.some((id) => variantRemap[id])
    if (e.scopeId !== scopeId) {
      if (!linkHit) return e
      return { ...e, variantIds: remapVariants(e.variantIds) }
    }
    const hits =
      e.penId === dropId ||
      e.secondaryPenIds?.includes(dropId) ||
      e.talkingPenIds?.includes(dropId) ||
      e.variantIds?.some((id) => variantRemap[id])
    if (!hits) return e
    movedEntries += 1
    const penId = swap(e.penId, dropId, keepId)
    const next: TimeEntry = { ...e, penId }
    if (e.secondaryPenIds) {
      next.secondaryPenIds = normalizeIds(e.secondaryPenIds.map((id) => swap(id, dropId, keepId)).filter((id) => id !== penId))
    }
    if (e.talkingPenIds) next.talkingPenIds = normalizeIds(e.talkingPenIds.map((id) => swap(id, dropId, keepId)))
    if (e.variantIds) next.variantIds = remapVariants(e.variantIds)
    return next
  })

  const hidden = new Set(input.hiddenPenIds[scopeId] ?? [])
  // Kept pen stays hidden only if both were hidden.
  const bothHidden = hidden.has(keepId) && hidden.has(dropId)
  hidden.delete(dropId)
  if (!bothHidden) hidden.delete(keepId)
  const hiddenPenIds = { ...input.hiddenPenIds, [scopeId]: [...hidden] }

  return {
    scopes,
    entries,
    hiddenPenIds,
    selectedPenId: input.selectedPenId === dropId ? keepId : input.selectedPenId,
    selectedVariantIds: normalizeIds(input.selectedVariantIds.map((id) => variantRemap[id] ?? id)) ?? [],
    variantRemap,
    movedEntries,
  }
}
