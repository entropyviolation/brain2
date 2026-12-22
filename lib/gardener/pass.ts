/**
 * lib/gardener/pass.ts — One night's Gardener pass: every job, one card
 *
 * Pure. Runs Merge, Date, Project, File, Link, Retire over one copy of the vault and folds what they propose into one
 * `GardenerCard` with a headline ("6 tidy-ups: 3 merges, 2 filings, 1 archive"). An item already in a proposed
 * merge is not also filed or linked the same night, so the card never asks two things of one item. The card leads with
 * what brings things together; fixes to broken links and "archive this?" come last and few (`RETIRE_PER_CARD`).
 */
import { datings } from "./dates"
import { filings } from "./file"
import { linkings, relatedLinkings, sameNameLinkings, unlinkings } from "./link"
import { itemMerges, listMerges } from "./merge"
import { gatherings } from "./project"
import { retirements } from "./retire"
import { hunchLinkings } from "@/lib/hunches/find"
import { dayKey, isRealItem } from "./shared"
import { DEFAULT_PER_JOB, DEFAULT_RETIRE_DAYS, GARDENER_JOBS, RETIRE_PER_CARD, type GardenerCard, type GardenerJob, type GardenerOptions, type GardenerWorld, type TidyUp } from "./types"

/** Broken-link fixes are housekeeping: a few a night, after the links worth making. */
const UNLINK_PER_CARD = 3
/** Same-name logs are linked one name a night: true, but rarely what you were looking for. */
const SAME_NAME_PER_CARD = 1

const NOUN: Record<GardenerJob, [string, string]> = {
  merge: ["merge", "merges"],
  date: ["date", "dates"],
  project: ["project gathering", "project gatherings"],
  file: ["filing", "filings"],
  link: ["link", "links"],
  retire: ["archive", "archives"],
}

export function headlineOf(counts: Record<GardenerJob, number>): string {
  // A card kept from before a job existed has no count for it.
  const total = GARDENER_JOBS.reduce((n, j) => n + (counts[j] ?? 0), 0)
  if (!total) return "Nothing to tidy."
  const parts = GARDENER_JOBS.filter((j) => counts[j]).map((j) => `${counts[j]} ${NOUN[j][counts[j] === 1 ? 0 : 1]}`)
  return `${total} tidy-up${total === 1 ? "" : "s"}: ${parts.join(", ")}`
}

/** Item ids a tidy-up touches (lists are not items). */
export function itemsOf(t: TidyUp): string[] {
  switch (t.kind) {
    case "merge-items":
      return [t.survivorId, ...t.discardedIds]
    case "to-project":
      return t.itemIds
    case "set-date":
    case "make-event":
    case "to-event":
    case "event-note":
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
  const tasks = world.tasks.filter(isRealItem)
  const lists = world.lists

  const merges: TidyUp[] = jobs.has("merge") ? [...itemMerges(tasks, dismissed, world.verdicts), ...listMerges(lists, tasks, dismissed)].slice(0, perJob) : []
  const busy = new Set(merges.flatMap(itemsOf))
  const free = (t: TidyUp) => itemsOf(t).every((id) => !busy.has(id))

  const take = (ups: TidyUp[], limit = perJob) => {
    const kept: TidyUp[] = []
    for (const t of ups) {
      if (kept.length >= limit) break
      if (!free(t)) continue
      kept.push(t)
      for (const id of itemsOf(t)) busy.add(id)
    }
    return kept
  }
  const dates = jobs.has("date") ? take(datings({ tasks, events: world.events, now: world.now, dismissed })) : []
  const projects = jobs.has("project") ? take(gatherings({ tasks, lists, dismissed })) : []
  const files = jobs.has("file") ? filings({ tasks, lists, whereVerdicts: world.whereVerdicts, now: world.now, dismissed }).filter(free).slice(0, perJob) : []
  for (const t of files) for (const id of itemsOf(t)) busy.add(id)
  // G9: a strong hunch (`lib/hunches/`) is offered as a link, after the fixes and before the densify links.
  const linkPool = jobs.has("link")
    ? [...relatedLinkings(tasks, dismissed, world.verdicts), ...hunchLinkings(tasks, dismissed, world.now, opts.hunches), ...sameNameLinkings(tasks, dismissed).slice(0, SAME_NAME_PER_CARD), ...linkings(tasks, dismissed, perJob * 2)]
    : []
  const joins = linkPool.filter((t, i) => linkPool.findIndex((o) => o.id === t.id) === i).filter(free).slice(0, perJob)
  // A target may be a row the app keeps, so broken links are read against everything, not only real items.
  const links = [...joins, ...(jobs.has("link") ? unlinkings(world.tasks, dismissed).slice(0, UNLINK_PER_CARD) : [])]
  const retires = jobs.has("retire") ? retirements({ tasks, lists, now: world.now, dismissed, retireDays: opts.retireDays ?? DEFAULT_RETIRE_DAYS }).filter(free).slice(0, Math.min(perJob, RETIRE_PER_CARD)) : []

  const tidyUps = [...merges, ...dates, ...projects, ...files, ...links, ...retires]
  const counts = { merge: merges.length, date: dates.length, project: projects.length, file: files.length, link: links.length, retire: retires.length }
  return { day: dayKey(world.now), at: world.now.toISOString(), tidyUps, counts, headline: headlineOf(counts) }
}

/** The card again with some tidy-ups taken off (applied or dismissed). */
export function withoutTidyUps(card: GardenerCard, ids: ReadonlySet<string>): GardenerCard {
  const tidyUps = card.tidyUps.filter((t) => !ids.has(t.id))
  const counts = { merge: 0, date: 0, project: 0, file: 0, link: 0, retire: 0 }
  for (const t of tidyUps) counts[t.job] += 1
  return { ...card, tidyUps, counts, headline: headlineOf(counts) }
}

const JOB_ORDER = new Map(GARDENER_JOBS.map((j, i) => [j, i]))

/** The card with more tidy-ups, each beside the others of its job. */
export function withTidyUps(card: GardenerCard, more: readonly TidyUp[]): GardenerCard {
  const tidyUps = [...card.tidyUps, ...more].sort((a, b) => JOB_ORDER.get(a.job)! - JOB_ORDER.get(b.job)!)
  return withoutTidyUps({ ...card, tidyUps }, new Set())
}
