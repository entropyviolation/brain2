/**
 * lib/gardener/types.ts — The Gardener's tidy-ups and the one morning card
 *
 * A tidy-up is a proposal, never a write. Each carries a reason you can read and a stable id, so a dismissal
 * sticks and the same tidy-up is never asked twice. `lib/gardener/apply.ts` is the only place one is written.
 */
import type { HunchOptions } from "@/lib/hunches/find"
import type { Folder, List, Task } from "@/lib/types"
import type { WhereVerdict } from "@/lib/ingest/bim-where"

export type GardenerJob = "merge" | "file" | "link" | "retire"

export const GARDENER_JOBS: readonly GardenerJob[] = ["merge", "file", "link", "retire"]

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
  /** "Where does this go" answers from BIM chat (`lib/ingest/bim-where.ts`). */
  whereVerdicts?: readonly WhereVerdict[]
  /** Tidy-up ids the person said no to. */
  dismissed?: readonly string[]
  now: Date
}

export interface GardenerOptions {
  /** Jobs that run. Missing = all four. */
  jobs?: readonly GardenerJob[]
  /** Most tidy-ups one job may leave on the card. */
  perJob?: number
  /** A list or project untouched this many days is asked about. */
  retireDays?: number
  /** G9: the person's hunch thresholds. Missing: the defaults in `DEFAULT_HUNCH_OPTIONS`. */
  hunches?: HunchOptions
}

export const DEFAULT_PER_JOB = 12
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
