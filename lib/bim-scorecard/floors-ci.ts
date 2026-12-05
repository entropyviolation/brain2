/**
 * lib/bim-scorecard/floors-ci.ts — The area floors of the committed sets, checked in CI (vitest only)
 *
 * `gate.test.ts` (the line fixtures) and `convos.test.ts` (the conversations) call `holdFloors` with their LLM-off
 * card. It fails on any area that lost a case it had passed (`areas.ts`), naming the area and the lines. The floors
 * are `floors-committed.json`; `BIM_FLOORS_WRITE=1` raises them to the run (do it in the change that fixes a line).
 */
import fs from "node:fs"
import path from "node:path"
import { expect } from "vitest"
import { checkFloors, formatAreas, raiseFloors, type Floors } from "./areas"
import type { SavedCard } from "./card"

const FILE = path.join(__dirname, "floors-committed.json")

const readAll = (): Record<string, Floors> => (fs.existsSync(FILE) ? (JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, Floors>) : {})

export function holdFloors(set: string, card: SavedCard): void {
  const all = readAll()
  const floors = all[set] ?? null
  const losses = checkFloors(card, floors)
  if (process.env.BIM_FLOORS_WRITE === "1") {
    all[set] = raiseFloors(floors, { ...card, source: set, at: card.at })
    const sorted = Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]!]))
    fs.writeFileSync(FILE, `${JSON.stringify(sorted, null, 1)}\n`)
  }
  if (process.env.BIM_SCORECARD_PRINT || losses.length) process.stdout.write(`floors ${set}\n${formatAreas(card, floors, losses)}\n`)
  const hard = losses.filter((l) => !l.soft)
  expect(hard.map((l) => `${l.area}: lost ${l.lost.map((x) => `“${x.text.slice(0, 50)}”`).join(", ")}`), `${set}: an area lost a case it had passed`).toEqual([])
  if (!floors && process.env.BIM_FLOORS_WRITE !== "1") expect.soft(floors, `${set}: no committed floors yet, run with BIM_FLOORS_WRITE=1`).not.toBeNull()
}
