/**
 * lib/bim-scorecard/areas.ts — Floors per area: no area may lose a case it once got right (pure)
 *
 * A card's totals hide trades: a fix that wins three lines for `kitchen` can lose two for `before`, and the lane
 * total still goes up. So every card is cut into areas, and each area keeps the cases it has ever got right:
 *
 * - the checks: `lane`, `action`, `clean`, `chat lane`, `store diff`, `no silent drop`
 * - each coarse lane (`lane:todo`), each chat lane (`chat:kitchen`), each field (`field:mood`)
 * - each conversation skill (`convo:undo`) and all conversation turns (`convo turns`)
 * - the judge (`judge`), and each judged lane (`judge:dump`)
 *
 * `areaCases` reads which case ids pass and fail in each area. `checkFloors` compares them with the saved floors and
 * names every area that lost a case it had passed, with the lines. `raiseFloors` adds the new passes; a loss stays in
 * the floor (and keeps failing) until it is fixed or accepted by hand (`acceptLoss`). Cases are matched by id, so a
 * set that grows does not move a floor, and a line taken out of the set is not a loss.
 *
 * The floors of the private runs live in `data/bim-scorecards/floors/` (gitignored); the committed sets' in
 * `floors-committed.json`. Model areas (`MODEL_AREAS`, and every area of an LLM-on run) are reported, never failed:
 * a model's answer moves from run to run.
 */

import type { SavedCard } from "./card"
import { FIELDS } from "./fields"

export interface AreaCases {
  pass: string[]
  fail: string[]
}

export interface AreaFloor {
  /** Every case id this area has got right, ever, minus losses accepted by hand. */
  passing: string[]
  /** The best right share seen, for the printout. */
  best: number
  of: number
  at: string
}

export interface Floors {
  version: 1
  source: string
  variant: string
  updatedAt: string
  areas: Record<string, AreaFloor>
}

export interface AreaLoss {
  area: string
  /** Cases right at the floor and wrong now. */
  lost: { id: string; text: string }[]
  now: { right: number; of: number }
  best: number
  /** A model area: reported, not failed. */
  soft: boolean
}

/** Areas graded by a model, reported but never failed. */
export const MODEL_AREAS = /^judge(:|$)/

type Row = SavedCard["rows"][number]

const add = (out: Record<string, AreaCases>, area: string, id: string, ok: boolean) => {
  const a = (out[area] ??= { pass: [], fail: [] })
  ;(ok ? a.pass : a.fail).push(id)
}

/** Which case ids pass and fail in each area of one card. Pure. */
export function areaCases(card: Pick<SavedCard, "rows" | "kind">): Record<string, AreaCases> {
  const out: Record<string, AreaCases> = {}
  for (const r of card.rows as Row[]) {
    if (card.kind === "convo" || r.convo) {
      add(out, "convo turns", r.id, r.actionRight)
      for (const t of r.convo?.tags ?? []) add(out, `convo:${t}`, r.id, r.actionRight)
      if (r.chatLane || r.checks?.some((c) => c.name === "chat lane")) {
        const want = r.checks?.find((c) => c.name === "chat lane")?.want
        if (want) add(out, `chat:${want}`, r.id, r.checks!.find((c) => c.name === "chat lane")!.ok)
      }
      if (r.writeChecks) add(out, "store diff", r.id, !!r.writeRight)
    } else {
      add(out, "lane", r.id, r.laneRight)
      add(out, "action", r.id, r.actionRight)
      add(out, "clean", r.id, !r.invented.length)
      add(out, `lane:${r.expected}`, r.id, r.laneRight && r.actionRight)
      if (r.expectedChatLane) {
        add(out, "chat lane", r.id, !!r.chatLaneRight)
        add(out, `chat:${r.expectedChatLane}`, r.id, !!r.chatLaneRight)
      }
      if (r.writeRight !== undefined) add(out, "store diff", r.id, r.writeRight)
      for (const f of FIELDS) if (r.fieldsExpected?.includes(f)) add(out, `field:${f}`, r.id, !!r.fieldsCaught?.includes(f))
      add(out, "no silent drop", r.id, !r.silentDrop)
    }
    if (r.judge) {
      add(out, "judge", r.id, r.judge.verdict === "pass")
      add(out, `judge:${r.convo ? (r.convo.tags[0] ?? "convo") : r.expected}`, r.id, r.judge.verdict === "pass")
    }
  }
  return out
}

const share = (a: AreaCases) => (a.pass.length + a.fail.length ? a.pass.length / (a.pass.length + a.fail.length) : 0)

/**
 * Every area that lost a case it had passed, worst first. `soft` marks a loss that must not fail the run: a model
 * area, or any area when `llm` (the whole run leaned on a model). Pure.
 */
export function checkFloors(card: Pick<SavedCard, "rows" | "kind" | "llm">, floors: Floors | null): AreaLoss[] {
  if (!floors) return []
  const now = areaCases(card)
  const text = new Map((card.rows as Row[]).map((r) => [r.id, r.text]))
  const losses: AreaLoss[] = []
  for (const [area, floor] of Object.entries(floors.areas)) {
    const cur = now[area]
    if (!cur) continue
    const failing = new Set(cur.fail)
    const lost = floor.passing.filter((id) => failing.has(id)).map((id) => ({ id, text: text.get(id) ?? "" }))
    if (lost.length) losses.push({ area, lost, now: { right: cur.pass.length, of: cur.pass.length + cur.fail.length }, best: floor.best, soft: card.llm || MODEL_AREAS.test(area) })
  }
  return losses.sort((a, b) => Number(a.soft) - Number(b.soft) || b.lost.length - a.lost.length || a.area.localeCompare(b.area))
}

/** The floors after this card: every pass added, the best share kept. Losses stay in. Pure. */
export function raiseFloors(floors: Floors | null, card: Pick<SavedCard, "rows" | "kind" | "source" | "variant" | "at">): Floors {
  const now = areaCases(card)
  const areas: Record<string, AreaFloor> = { ...(floors?.areas ?? {}) }
  for (const [area, cur] of Object.entries(now)) {
    const was = areas[area]
    const passing = [...new Set([...(was?.passing ?? []), ...cur.pass])].sort()
    const s = share(cur)
    areas[area] = { passing, best: Math.max(was?.best ?? 0, Math.round(s * 1000) / 1000), of: cur.pass.length + cur.fail.length, at: !was || s > was.best ? card.at : was.at }
  }
  return { version: 1, source: card.source, variant: card.variant, updatedAt: card.at, areas }
}

/** Take lost cases out of their floors on purpose (a label was wrong, the behavior changed by design). Pure. */
export function acceptLoss(floors: Floors, losses: readonly AreaLoss[]): Floors {
  const areas = { ...floors.areas }
  for (const l of losses) {
    const drop = new Set(l.lost.map((x) => x.id))
    if (areas[l.area]) areas[l.area] = { ...areas[l.area]!, passing: areas[l.area]!.passing.filter((id) => !drop.has(id)) }
  }
  return { ...floors, areas }
}

/** One line per area, for the printout: right of total now, the best seen, and the losses. Pure. */
export function formatAreas(card: Pick<SavedCard, "rows" | "kind">, floors: Floors | null, losses: readonly AreaLoss[]): string {
  const now = areaCases(card)
  const lost = new Map(losses.map((l) => [l.area, l]))
  const lines = Object.entries(now)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([area, c]) => {
      const n = c.pass.length + c.fail.length
      const best = floors?.areas[area]?.best
      const l = lost.get(area)
      return `  ${area.padEnd(28)} ${String(c.pass.length).padStart(4)}/${String(n).padEnd(4)} ${String(Math.round(share(c) * 100)).padStart(3)}%${best !== undefined ? `  best ${Math.round(best * 100)}%` : ""}${l ? `  LOST ${l.lost.length}${l.soft ? " (model, reported)" : ""}` : ""}`
    })
  const detail = losses.flatMap((l) => [`  ${l.soft ? "~" : "✗"} ${l.area}: lost ${l.lost.length}`, ...l.lost.slice(0, 6).map((x) => `      ${x.id}  “${x.text.slice(0, 70)}”`)])
  return [`areas (${lines.length})`, ...lines, ...(detail.length ? ["", "lost since the floor:", ...detail] : [])].join("\n")
}

/** The floors file name for a run: one per line set and variant. Pure. */
export const floorsFile = (source: string, variant: string) => `${source.replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").slice(0, 80)}.${variant}.json`
