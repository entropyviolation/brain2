/**
 * lib/lane-coverage/coverage.ts — The lane coverage board: per BIM chat lane, what tests it (pure)
 *
 * `docs/AGENT_LAB_TEST_PROPOSAL.md` §1, computed instead of written by hand. Per lane of
 * `lib/ingest/bim-lanes.ts`:
 * - **real**: labelled real lines that name this lane. A line names a lane by `expectedChatLane`, or by an
 *   `expectedLane` kind that only this lane takes (`KIND_LANES`, `exact`).
 * - **via**: labelled lines whose kind this lane shares with others ("shopping" is kitchen or grammar). They say
 *   the shape is tested, not that this lane is.
 * - **unit**: test titles in the files and folders `LANE_UNITS` names, read by the hub.
 * - **vote**: `bim-lane` swarm vote cases (`lib/swarm-vote/points.ts`) that expect this lane.
 * - **pass**: the newest scorecard's lane-right share on this lane's lines, by `expectedChatLane` when its rows
 *   carry one, else by its exact kinds, else (dim) by its shared kinds.
 * - **red**: no real line.
 *
 * The page (`components/Lab/BimTests/CoverageBoard.tsx`) only renders what this returns.
 */

export interface UnitRef {
  /** A test file, or a folder whose `*.test.ts(x)` files all count. */
  path: string
  /** Only titles matching this count (a shared file such as `bim-chat.test.ts`). */
  match?: RegExp
}

/** Where each lane's own unit tests live (§1's "unit" column). A lane with none is tested by the lane table only. */
export const LANE_UNITS: Record<string, UnitRef[]> = {
  hello: [{ path: "lib/ingest/greeting.test.ts" }],
  rename: [{ path: "lib/ingest/bim-chat.test.ts", match: /renam/i }],
  handoff: [{ path: "lib/ingest/bimby-handoff.test.ts" }],
  "graph-tell": [{ path: "lib/graph-bimby" }],
  commands: [{ path: "lib/commands-bimby" }],
  song: [{ path: "lib/ingest/apply-period-song.test.ts" }],
  "social-follow": [{ path: "lib/social-bimby" }],
  "follow-through": [{ path: "lib/follow-through" }],
  timer: [{ path: "lib/timer-bimby" }],
  "list-about": [{ path: "lib/list-show-bimby/about.test.ts" }],
  "list-show": [{ path: "lib/list-show-bimby" }],
  "item-show": [{ path: "lib/item-show-bimby" }],
  kitchen: [{ path: "lib/kitchen-bimby" }],
  "list-add": [{ path: "lib/list-add-bimby" }],
  "list-build": [{ path: "lib/list-build-bimby" }],
  "flight-file": [{ path: "lib/flight-bimby" }],
  room: [{ path: "lib/room-bimby" }],
  before: [{ path: "lib/before-bimby" }],
  dump: [{ path: "lib/dump-bimby" }],
  owed: [{ path: "lib/ingest/bim-owed.test.ts" }],
  "flight-ask": [{ path: "lib/flight-bimby", match: /ask|when|question/i }],
  food: [{ path: "lib/food-bimby" }],
  "day-log": [{ path: "lib/day-log-bimby" }],
  self: [{ path: "lib/ingest/bim-self.test.ts" }],
  remind: [{ path: "lib/ingest/bim-chat.test.ts", match: /remind/i }],
  coach: [{ path: "lib/coach-bimby" }],
  keep: [{ path: "lib/ingest/bim-keep.test.ts" }],
  mark: [{ path: "lib/ingest/bim-keep.test.ts", match: /mark|note that/i }],
  money: [{ path: "lib/ingest/bim-keep.test.ts", match: /money|spent|finance|\$/i }],
  day: [{ path: "lib/plan-bimby" }],
  stream: [{ path: "lib/stream-bimby" }],
  "person-tell": [{ path: "lib/graph-bimby/person-tell.store.test.ts" }, { path: "lib/graph-bimby/person-tell.test.ts" }],
  social: [{ path: "lib/social-bimby" }],
  texts: [{ path: "lib/ingest/bim-texts.test.ts" }],
  web: [{ path: "lib/bim-flow/web-ask.test.ts" }],
  fact: [{ path: "lib/ingest/bim-facts.test.ts" }],
  tell: [{ path: "lib/ingest/bim-tell.test.ts" }],
  wire: [{ path: "lib/wire-bimby" }],
  report: [{ path: "lib/report-bimby" }],
  grammar: [{ path: "lib/ingest/bim-grammar.test.ts" }],
  ladder: [{ path: "lib/ingest/bim-switchboard.test.ts" }],
}

/**
 * The labelled kinds (`expectedLane` in `real-lines.labelled.jsonl` and the line sets) and the lanes that take
 * them. `exact`: only this lane takes the kind, so a line of it is a real line of the lane.
 */
export const KIND_LANES: Record<string, { lanes: string[]; exact?: boolean }> = {
  chat: { lanes: ["hello", "ladder"] },
  command: { lanes: ["commands", "ladder"] },
  shopping: { lanes: ["kitchen", "grammar"] },
  list: { lanes: ["list-add", "list-show", "ladder"] },
  paste: { lanes: ["flight-file", "ladder"] },
  "plan-day": { lanes: ["dump", "day"] },
  intake: { lanes: ["food", "grammar"] },
  track: { lanes: ["stream", "grammar"] },
  todo: { lanes: ["keep", "grammar"] },
  mood: { lanes: ["grammar"] },
  ask: { lanes: ["list-show", "flight-ask", "ladder"] },
  tell: { lanes: ["tell", "person-tell", "fact"] },
  build: { lanes: ["wire"], exact: true },
  handoff: { lanes: ["handoff"], exact: true },
  money: { lanes: ["money"], exact: true },
  social: { lanes: ["social"], exact: true },
  texts: { lanes: ["texts"], exact: true },
  web: { lanes: ["web"], exact: true },
  habit: { lanes: ["habit-auto"], exact: true },
  link: { lanes: ["ladder"] },
  meta: { lanes: ["ladder"] },
  log: { lanes: ["ladder"] },
  thought: { lanes: ["ladder"] },
  dream: { lanes: ["ladder"] },
  photo: { lanes: ["ladder"] },
  correct: { lanes: ["ladder"] },
}

/** Lab pages that exercise a lane (§1's "lab" column). */
export const LANE_LABS: Record<string, string> = {
  "graph-tell": "/lab/node-detail",
  money: "/lab/finance-bimby",
  day: "/lab/plan-bimby",
  "habit-auto": "/lab/habit-helper",
  "resistance-outcome": "/lab/overcome",
  resistance: "/lab/overcome",
  ladder: "/lab/bim-flow",
}

export interface LabelledIn {
  text?: string
  expectedLane: string
  /** The lane itself, when a set names it (S1 regression replay). */
  expectedChatLane?: string
}

export interface CardIn {
  at?: string
  variant?: string
  llm?: boolean
  file?: string
  byLane: Record<string, { n: number; lane: number }>
  rows?: { expectedChatLane?: string; laneRight: boolean }[]
}

export interface CoverageInput {
  lanes: readonly { id: string; cost: string }[]
  labelled: readonly LabelledIn[]
  /** Test titles per test file path, as the hub read them. */
  unitTitles: Record<string, string[]>
  voteCases: readonly { expected: string }[]
  card?: CardIn | null
}

export interface LanePass {
  right: number
  n: number
  /** `lane`: rows that name the lane; `kind`: this lane's own kinds; `via`: kinds it shares. */
  from: "lane" | "kind" | "via"
}

export interface LaneCoverage {
  id: string
  cost: string
  real: number
  via: number
  viaKinds: string[]
  unit: number
  unitFiles: string[]
  vote: number
  lab?: string
  pass?: LanePass
  red: boolean
}

export interface CoverageBoard {
  rows: LaneCoverage[]
  totals: {
    lanes: number
    red: number
    redModel: number
    noUnit: number
    noVote: number
    realLines: number
  }
}

/** Every unit path the board reads, for the hub's query. */
export const unitPaths = (): string[] => [...new Set(Object.values(LANE_UNITS).flatMap((refs) => refs.map((r) => r.path)))]

const under = (file: string, path: string) => file === path || file.startsWith(`${path.replace(/\/$/, "")}/`)

export function laneCoverage(input: CoverageInput): CoverageBoard {
  const seen = new Set<string>()
  const lines = input.labelled.filter((l) => {
    const key = `${(l.text ?? "").trim().toLowerCase()}|${l.expectedLane}|${l.expectedChatLane ?? ""}`
    if (!l.text) return true
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const files = Object.keys(input.unitTitles)
  const cardRowsByLane = new Map<string, { right: number; n: number }>()
  for (const r of input.card?.rows ?? []) {
    if (!r.expectedChatLane) continue
    const s = cardRowsByLane.get(r.expectedChatLane) ?? { right: 0, n: 0 }
    s.n++
    if (r.laneRight) s.right++
    cardRowsByLane.set(r.expectedChatLane, s)
  }

  const rows = input.lanes.map((lane): LaneCoverage => {
    let real = 0
    let via = 0
    const viaKinds = new Set<string>()
    for (const l of lines) {
      if (l.expectedChatLane) {
        if (l.expectedChatLane === lane.id) real++
        continue
      }
      const k = KIND_LANES[l.expectedLane]
      if (!k?.lanes.includes(lane.id)) continue
      if (k.exact) real++
      else {
        via++
        viaKinds.add(l.expectedLane)
      }
    }

    let unit = 0
    const unitFiles = new Set<string>()
    for (const ref of LANE_UNITS[lane.id] ?? []) {
      for (const f of files) {
        if (!under(f, ref.path)) continue
        const n = ref.match ? input.unitTitles[f]!.filter((t) => ref.match!.test(t)).length : input.unitTitles[f]!.length
        if (n) {
          unit += n
          unitFiles.add(f)
        }
      }
    }

    const vote = input.voteCases.filter((c) => c.expected === lane.id).length

    let pass: LanePass | undefined
    const direct = cardRowsByLane.get(lane.id)
    if (direct?.n) pass = { ...direct, from: "lane" }
    else if (input.card) {
      const sum = (exact: boolean) => {
        let right = 0
        let n = 0
        for (const [kind, s] of Object.entries(input.card!.byLane)) {
          const k = KIND_LANES[kind]
          if (!k?.lanes.includes(lane.id) || !!k.exact !== exact) continue
          right += s.lane
          n += s.n
        }
        return { right, n }
      }
      const own = sum(true)
      const shared = own.n ? null : sum(false)
      if (own.n) pass = { ...own, from: "kind" }
      else if (shared?.n) pass = { ...shared, from: "via" }
    }

    return {
      id: lane.id,
      cost: lane.cost,
      real,
      via,
      viaKinds: [...viaKinds].sort(),
      unit,
      unitFiles: [...unitFiles].sort(),
      vote,
      ...(LANE_LABS[lane.id] ? { lab: LANE_LABS[lane.id] } : {}),
      ...(pass ? { pass } : {}),
      red: real === 0,
    }
  })

  return {
    rows,
    totals: {
      lanes: rows.length,
      red: rows.filter((r) => r.red).length,
      redModel: rows.filter((r) => r.red && r.cost !== "code").length,
      noUnit: rows.filter((r) => !r.unit).length,
      noVote: rows.filter((r) => !r.vote).length,
      realLines: lines.length,
    },
  }
}
