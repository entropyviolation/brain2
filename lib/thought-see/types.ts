/**
 * lib/thought-see/types.ts — A line, its vector, and one night's picture of both
 *
 * Vectors are keyed by line id. Cluster names and CBT-style tags are proposals.
 * The map is PCA in two dimensions (`pca2` in `lib/idea-swarm/vec.ts`).
 */

export const THOUGHT_TAGS = [
  "all-or-nothing",
  "catastrophising",
  "should-statements",
  "mind-reading",
  "planning",
  "next-action",
  "curiosity",
  "gratitude",
] as const

export type ThoughtTag = (typeof THOUGHT_TAGS)[number]

/** One short line the person already wrote. */
export type ThoughtLine = {
  id: string
  at: string
  /** Local or calendar `YYYY-MM-DD`. */
  day: string
  text: string
}

export type ThoughtPoint = {
  id: string
  day: string
  at: string
  x: number
  y: number
  cluster: number
  /** The line, so the lab can show it after the device chat has dropped it. Absent on a book from before this. */
  text?: string
}

export type ThoughtCluster = {
  index: number
  /** Medoid line id. A person's rename is stored under this key. */
  key: string
  count: number
  proposed?: string
  x: number
  y: number
}

/** What the Lab page draws. Names on the clusters are proposals until a rename is stored beside them. */
export type ThoughtSnapshot = {
  night: string
  from: string
  to: string
  k: number
  silhouette: number
  clusters: ThoughtCluster[]
  points: ThoughtPoint[]
  /** Line ids in the window, embedded or not. The tag counter reads these. */
  lineIds: string[]
  embedded: number
  /** Set when the local embedder was absent or returned nothing. No vector is invented. */
  skipped?: string
  modelCalls: number
  /** The window this book read: days, or "all". Absent on a book from before this, which read 90 days. */
  lookback?: number | "all"
}

export type ThoughtMeta = {
  snapshot: ThoughtSnapshot | null
  /** Line id → proposed tags. The night writes these. The lab counts them and does not edit them. */
  tags: Record<string, ThoughtTag[]>
  /** Line id → labels the person set on the lab page. The night keeps them and does not read them as features. */
  labels: Record<string, ThoughtTag[]>
  /** Cluster key (medoid line id) → the person's name. Wins over `proposed`. */
  renames: Record<string, string>
  /**
   * How many clusters the person asked for. Absent means the night still picks k
   * by silhouette, from 2 to 8. The map's `snapshot.k` is how many landed.
   */
  chosenK?: number
  /** The window the person picked. Absent means 90 days. The night reads it too. */
  lookback?: number | "all"
}
