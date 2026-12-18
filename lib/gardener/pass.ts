/**
 * lib/gardener/pass.ts — One night's Gardener pass: every job, one card
 *
 * Pure. Runs Merge, File, Link, Retire over one copy of the vault and folds what they propose into one
 * `GardenerCard` with a headline ("6 tidy-ups: 3 merges, 2 filings, 1 archive"). An item already in a proposed
 * merge is not also filed or linked the same night, so the card never asks two things of one item.
 */
import { filings } from "./file"
import { linkings, sameNameLinkings, unlinkings } from "./link"
import { itemMerges, listMerges } from "./merge"
import { retirements } from "./retire"
import { hunchLinkings } from "@/lib/hunches/find"
import { dayKey } from "./shared"
import { DEFAULT_PER_JOB, DEFAULT_RETIRE_DAYS, GARDENER_JOBS, type GardenerCard, type GardenerJob, type GardenerOptions, type GardenerWorld, type TidyUp } from "./types"

const NOUN: Record<GardenerJob, [string, string]> = {
  merge: ["merge", "merges"],
  file: ["filing", "filings"],
  link: ["link", "links"],
  retire: ["archive", "archives"],
}

export function headlineOf(counts: Record<GardenerJob, number>): string {
  const total = GARDENER_JOBS.reduce((n, j) => n + counts[j], 0)
  if (!total) return "Nothing to tidy."
  const parts = GARDENER_JOBS.filter((j) => counts[j]).map((j) => `${counts[j]} ${NOUN[j][counts[j] === 1 ? 0 : 1]}`)
  return `${total} tidy-up${total === 1 ? "" : "s"}: ${parts.join(", ")}`
}

/** Item ids a tidy-up touches (lists are not items). */
export function itemsOf(t: TidyUp): string[] {
  switch (t.kind) {
    case "merge-items":
      return [t.survivorId, ...t.discardedIds]
    case "file":
      return [t.itemId]
    case "link":
      return [t.sourceId, t.targetId]
    case "link-group":
      return [t.hubId, ...t.memberIds]
    case "unlink":
      return [t.sourceId]
    case "retire-project":
      return [t.itemId]
    default:
      return []
  }
}

export function runGardener(world: GardenerWorld, opts: GardenerOptions = {}): GardenerCard {
  const jobs = new Set(opts.jobs ?? GARDENER_JOBS)
  const perJob = opts.perJob ?? DEFAULT_PER_JOB
  const dismissed = new Set(world.dismissed ?? [])
  const tasks = world.tasks
  const lists = world.lists

  const merges: TidyUp[] = jobs.has("merge") ? [...itemMerges(tasks, dismissed), ...listMerges(lists, tasks, dismissed)].slice(0, perJob) : []
  const busy = new Set(merges.flatMap(itemsOf))
  const free = (t: TidyUp) => itemsOf(t).every((id) => !busy.has(id))

  const files = jobs.has("file") ? filings({ tasks, lists, whereVerdicts: world.whereVerdicts, now: world.now, dismissed }).filter(free).slice(0, perJob) : []
  for (const t of files) for (const id of itemsOf(t)) busy.add(id)
  // G9: a strong hunch (`lib/hunches/`) is offered as a link, after the fixes and before the densify links.
  const linkPool = jobs.has("link")
    ? [...unlinkings(tasks, dismissed), ...hunchLinkings(tasks, dismissed, world.now, opts.hunches), ...sameNameLinkings(tasks, dismissed), ...linkings(tasks, dismissed, perJob * 2)]
    : []
  const links = linkPool.filter((t, i) => linkPool.findIndex((o) => o.id === t.id) === i).filter(free).slice(0, perJob)
  const retires = jobs.has("retire") ? retirements({ tasks, lists, now: world.now, dismissed, retireDays: opts.retireDays ?? DEFAULT_RETIRE_DAYS }).filter(free).slice(0, perJob) : []

  const tidyUps = [...merges, ...files, ...links, ...retires]
  const counts = { merge: merges.length, file: files.length, link: links.length, retire: retires.length }
  return { day: dayKey(world.now), at: world.now.toISOString(), tidyUps, counts, headline: headlineOf(counts) }
}

/** The card again with some tidy-ups taken off (applied or dismissed). */
export function withoutTidyUps(card: GardenerCard, ids: ReadonlySet<string>): GardenerCard {
  const tidyUps = card.tidyUps.filter((t) => !ids.has(t.id))
  const counts = { merge: 0, file: 0, link: 0, retire: 0 }
  for (const t of tidyUps) counts[t.job] += 1
  return { ...card, tidyUps, counts, headline: headlineOf(counts) }
}
