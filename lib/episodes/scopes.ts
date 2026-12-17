/**
 * lib/episodes/scopes.ts — What Episodes give other readers: days, scopes, and past Episodes of a kind (pure)
 *
 * For the accommodate step (S9, §7): `episodeScopesFor(claim)` lists the contexts to try first ("only during
 * trips"), each with how much of the claim's evidence falls inside it and the lift over the claim's whole span.
 * For rehearsal (§14): `pastEpisodesOfKind`. For the predictors: `episodesOn(day)`, a reason to stop expecting
 * routine. Episodes you marked Nothing give nothing.
 */
import type { ItemLink } from "@/lib/types"
import { addDays } from "./detect"
import { DEFAULT_THRESHOLD, type DayScore, type Episode, type EpisodeKind } from "./types"

/** An Episode that counts: proposed or named, not Nothing. */
export const episodeCounts = (e: Episode): boolean => e.status !== "nothing"

/** Your kind if you gave one, else the rule's suggestion. */
export const episodeKindOf = (e: Episode): EpisodeKind => e.kind ?? e.suggestedKind

/** The name to show: yours, else a proposed one, else nothing. */
export const episodeLabel = (e: Episode): string | undefined => e.name ?? e.proposedName

/** How a reader grows a run that is still open on the last looked-at day. */
export interface EpisodeRead {
  /** Last day a pass scored. A run ending here covers the next morning. */
  lastLooked?: string | null
  scores?: readonly DayScore[]
  /** A scored day under this is plain and ends the edge. Default is the detector's 1.5. */
  threshold?: number
}

/**
 * Episodes covering `day`. A run that still ends on `lastLooked` also covers the next morning,
 * before tonight's pass. A plain scored day ends that edge. A dark day does not. The stored
 * span is unchanged.
 */
export function episodesOn(day: string, episodes: readonly Episode[], read: EpisodeRead = {}): Episode[] {
  const inSpan = episodes.filter((e) => episodeCounts(e) && e.from <= day && day <= e.to)
  if (inSpan.length || !read.lastLooked || day !== addDays(read.lastLooked, 1)) return inSpan
  const threshold = read.threshold ?? DEFAULT_THRESHOLD
  const morning = read.scores?.find((s) => s.day === day)
  if (morning && !morning.dark && morning.score < threshold) return []
  return episodes.filter((e) => episodeCounts(e) && e.to === read.lastLooked)
}

/** Past Episodes of the same kind, ended before `before`, newest first. For rehearsal to read forward from. */
export function pastEpisodesOfKind(kind: EpisodeKind, episodes: readonly Episode[], before?: string): Episode[] {
  return episodes
    .filter((e) => episodeCounts(e) && episodeKindOf(e) === kind && (!before || e.to < before))
    .sort((a, b) => (a.to < b.to ? 1 : -1))
}

/**
 * Past Episodes you gave this same name, ended before `before`, newest first.
 * A proposed name does not count. The name stays in your data.
 */
export function pastEpisodesNamed(name: string, episodes: readonly Episode[], before?: string): Episode[] {
  const key = name.trim().toLowerCase()
  if (!key) return []
  return episodes
    .filter((e) => episodeCounts(e) && e.name?.trim().toLowerCase() === key && (!before || e.to < before))
    .sort((a, b) => (a.to < b.to ? 1 : -1))
}

const DAY_AT = /@(\d{4}-\d{2}-\d{2})$/

/** The days a claim's evidence fell on: the `@day` of each address, else its seen span's ends. */
export function claimDays(claim: { evidence?: readonly Pick<ItemLink, "targetId">[]; seenFirst?: string; seenLast?: string }): string[] {
  const days = new Set<string>()
  for (const link of claim.evidence ?? []) {
    const m = DAY_AT.exec(link.targetId)
    if (m) days.add(m[1]!)
  }
  if (!days.size) for (const d of [claim.seenFirst, claim.seenLast]) if (d) days.add(d)
  return [...days].sort()
}

export interface EpisodeScope {
  /** `episode-kind:trip` or `episode:<id>`. A claim's `index` can carry it. */
  key: string
  /** "only during trips", "only during Spring tour". */
  label: string
  kind: EpisodeKind
  episodeIds: string[]
  /** Evidence days inside the scope, and of all evidence days. */
  inside: number
  of: number
  /** Share inside over the share of the claim's span the scope covers. Over 1: the claim leans on the scope. */
  lift: number
}

const KIND_PLURAL: Record<EpisodeKind, string> = { trip: "trips", sick: "sick spells", crunch: "crunches", holiday: "holidays", change: "changes" }

/**
 * Scopes to try for a claim, best first: by Episode kind, then by single Episode. A scope is offered when at least
 * `minInside` evidence days and `minShare` of them fall inside it. Days are the claim's evidence days
 * (`claimDays`), or pass them.
 */
export function episodeScopesFor(
  claim: { evidence?: readonly Pick<ItemLink, "targetId">[]; seenFirst?: string; seenLast?: string } | { days: readonly string[] },
  episodes: readonly Episode[],
  opts: { minInside?: number; minShare?: number } = {},
): EpisodeScope[] {
  const days = "days" in claim ? [...claim.days].sort() : claimDays(claim)
  if (!days.length) return []
  const minInside = opts.minInside ?? 2
  const minShare = opts.minShare ?? 0.6
  const first = days[0]!
  const last = days[days.length - 1]!
  let spanLen = 0
  for (let d = first; d <= last && spanLen < 4000; d = addDays(d, 1)) spanLen++
  const live = episodes.filter(episodeCounts)
  const covered = (group: readonly Episode[]) => {
    let n = 0
    for (let d = first; d <= last && n < 4000; d = addDays(d, 1)) if (group.some((e) => e.from <= d && d <= e.to)) n++
    return n
  }
  const scope = (key: string, label: string, kind: EpisodeKind, group: Episode[]): EpisodeScope | null => {
    const inside = days.filter((d) => group.some((e) => e.from <= d && d <= e.to)).length
    if (inside < minInside || inside / days.length < minShare) return null
    const base = Math.max(1, covered(group)) / Math.max(1, spanLen)
    return { key, label, kind, episodeIds: group.map((e) => e.id), inside, of: days.length, lift: inside / days.length / base }
  }
  const out: EpisodeScope[] = []
  const kinds = new Set(live.map(episodeKindOf))
  for (const kind of kinds) {
    const s = scope(`episode-kind:${kind}`, `only during ${KIND_PLURAL[kind]}`, kind, live.filter((e) => episodeKindOf(e) === kind))
    if (s) out.push(s)
  }
  for (const e of live) {
    const s = scope(`episode:${e.id}`, `only during ${episodeLabel(e) ?? `${e.from} to ${e.to}`}`, episodeKindOf(e), [e])
    if (s) out.push(s)
  }
  return out.sort((a, b) => b.inside / b.of - a.inside / a.of || b.lift - a.lift)
}
