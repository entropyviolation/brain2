/**
 * lib/gardener/types.ts — The Gardener's tidy-ups and the one morning card
 *
 * A tidy-up is a proposal, never a write. Each carries a reason you can read and a stable id, so a dismissal
 * sticks and the same tidy-up is never asked twice. `lib/gardener/apply.ts` is the only place one is written.
 */
import type { HunchOptions } from "@/lib/hunches/find"
import type { CalendarEvent, Folder, List, Task } from "@/lib/types"
import type { PairVerdict } from "./same"
import type { WhereVerdict } from "@/lib/ingest/bim-where"

export type GardenerJob = "merge" | "date" | "project" | "file" | "link" | "retire"

export const GARDENER_JOBS: readonly GardenerJob[] = ["merge", "date", "project", "file", "link", "retire"]

interface Base {
  /** Stable across nights: the same proposal gets the same id. */
  id: string
  job: GardenerJob
  /** One plain line: what changes. */
  line: string
  /** Why code thinks so. Never empty. */
  reason: string
}

export type TidyUp =
  | (Base & { kind: "merge-items"; job: "merge"; survivorId: string; discardedIds: string[] })
  | (Base & { kind: "merge-lists"; job: "merge"; survivorId: string; discardedIds: string[] })
  /** The words name a day the item does not hold (`dates.ts`). */
  | (Base & { kind: "set-date"; job: "date"; itemId: string; field: "scheduledDate" | "deadline"; date: string })
  | (Base & { kind: "make-event"; job: "date"; itemId: string; date: string; time?: string })
  /** Something to do before a calendar event. */
  | (Base & { kind: "to-event"; job: "date"; itemId: string; eventId: string })
  | (Base & { kind: "event-note"; job: "date"; itemId: string; eventId: string })
  /** Loose to-dos that name a project go on its list (`project.ts`). */
  | (Base & { kind: "to-project"; job: "project"; itemIds: string[]; projectId: string })
  | (Base & { kind: "file"; job: "file"; itemId: string; listId: string })
  | (Base & { kind: "link"; job: "link"; sourceId: string; relation: string; targetId: string })
  /** Same name, separate logs (a walk, a glass of water). Linked, not folded into one item. */
  | (Base & { kind: "link-group"; job: "link"; hubId: string; memberIds: string[]; relation: "related" })
  /** G8: take off a link whose target is gone, or a link from an item to itself. */
  | (Base & { kind: "unlink"; job: "link"; sourceId: string; linkId: string; targetId: string })
  | (Base & { kind: "retire-list"; job: "retire"; listId: string; lastTouched: string })
  | (Base & { kind: "retire-project"; job: "retire"; itemId: string; lastTouched: string })

export type TidyUpKind = TidyUp["kind"]

/** What one night's pass reads. Pure data: the client layer fills it from the stores. */
export interface GardenerWorld {
  tasks: readonly Task[]
  lists: readonly List[]
  folders?: readonly Folder[]
  events?: readonly CalendarEvent[]
  /** The Same-thing BIMBY's labels, by `pairKey` (`judge.ts`). */
  verdicts?: Readonly<Record<string, PairVerdict>>
  /** "Where does this go" answers from BIM chat (`lib/ingest/bim-where.ts`). */
  whereVerdicts?: readonly WhereVerdict[]
  /** Tidy-up ids the person said no to. */
  dismissed?: readonly string[]
  now: Date
}

export interface GardenerOptions {
  /** Jobs that run. Missing = all of them. */
  jobs?: readonly GardenerJob[]
  /** Most tidy-ups one job may leave on the card. */
  perJob?: number
  /** A list or project untouched this many days is asked about. */
  retireDays?: number
  /** G9: the person's hunch thresholds. Missing: the defaults in `DEFAULT_HUNCH_OPTIONS`. */
  hunches?: HunchOptions
}

export const DEFAULT_PER_JOB = 8
/** "Archive this?" is the least useful question on the card, so few of them, last. */
export const RETIRE_PER_CARD = 2
export const DEFAULT_RETIRE_DAYS = 120

export interface GardenerCard {
  /** Local day key the pass ran for. */
  day: string
  at: string
  tidyUps: TidyUp[]
  counts: Record<GardenerJob, number>
  /** "6 tidy-ups: 3 merges, 2 filings, 1 archive". */
  headline: string
}
