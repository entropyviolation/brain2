/**
 * The proven core (R6, `docs/RULE_LADDER_PLAN.md`): laws 1, 2 and 4 as exhaustive checks on the real code. Law 3
 * (a rule never blocks a save) runs through the stores in `core.store.test.ts`. Demo fiction only.
 */
import { describe, expect, it } from "vitest"
import { FLOWS } from "@/lib/bim-flow/flows"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { runMessage } from "@/lib/bim-flow/run-flow"
import type { VaultSnapshot } from "@/lib/bim-flow/vault-search"
import { correctionChanges, derivedRecords } from "@/lib/correct/plan"
import { CHAT_LANES, runLanes, type LaneDef, type LaneGuard } from "@/lib/ingest/bim-lanes"
import { readClaim, type SelfClaim } from "@/lib/modas/claim"
import { CLAIM_ATTR } from "@/lib/modas/claim-type"
import { everyPath, subsets } from "./core"
import { correctionReach, CORRECT_WRITER_NAME, type ReachItem, type ReachRow } from "./reach"

describe("everyPath", () => {
  it("runs every reachable decision sequence once, and skips options a path never meets", async () => {
    // A gate (2), and only on yes a route (3): 1 + 3 paths, not 2 × 3.
    const paths = await everyPath((choose) => (choose(2) === 0 ? `yes-${choose(3)}` : "no"))
    expect(paths.map((p) => p.result)).toEqual(["yes-0", "yes-1", "yes-2", "no"])
  })
  it("fails loudly past its cap", async () => {
    await expect(everyPath((choose) => choose(10) + choose(10), 50)).rejects.toThrow(/more than 50 paths/)
  })
})

const EMPTY: VaultSnapshot = { items: [], lists: [], habits: [], scopes: [], skipListIds: new Set() }

describe("law 1: the gate graph always ends", () => {
  const byId = new Map(FLOWS.map((d) => [d.id, d]))
  for (const def of FLOWS) {
    it(`${def.id}: every decision path ends, and no node runs twice`, async () => {
      const flow = def.build()
      const paths = await everyPath(async (choose) => {
        // The model is the only thing that decides a port: a gate's yes or no, a route's pick or none.
        const call: ModelCall = async (req) => {
          const props = (req.schema as { properties?: Record<string, { enum?: string[]; items?: { enum?: string[] } }> }).properties ?? {}
          if (props.answer?.enum) return { answer: props.answer.enum[choose(props.answer.enum.length)] }
          const keys = props.routes?.items?.enum
          if (keys) return { routes: [keys[choose(keys.length)]] }
          return {}
        }
        const run = await runMessage(flow, { id: "m", text: "x", at: "2026-12-16T12:00:00.000Z", prior: [] }, call, EMPTY, undefined, undefined, [], (id) => byId.get(id as never)?.build())
        return run.steps.map((s) => s.nodeId)
      })
      expect(paths.length).toBeGreaterThan(0)
      for (const { result } of paths) {
        expect(new Set(result).size).toBe(result.length)
        expect(result.length).toBeLessThanOrEqual(flow.nodes.length)
      }
    })
  }
})

describe("law 2: every line gets exactly one outcome", () => {
  const ids = CHAT_LANES.map((l) => l.id)
  const guards: LaneGuard[] = ["tell-open", "question-open", "verb"]
  type Act = "pass" | "throw" | "answer"

  it("the real lane runner gives the first unguarded answering lane, for every first lane and every guard state", async () => {
    let runs = 0
    for (const held of subsets(guards))
      for (let k = 0; k < ids.length; k++)
        for (const before of ["pass", "throw", "mixed"] as const) {
          const act = (i: number): Act => (i >= k ? "answer" : before === "mixed" ? (i % 2 ? "throw" : "pass") : before)
          const bodies = Object.fromEntries(
            ids.map((id, i) => [
              id,
              () => {
                const a = act(i)
                if (a === "throw") throw new Error("lane broke")
                return a === "answer" ? id : null
              },
            ]),
          ) as never
          const hit = await runLanes(CHAT_LANES, bodies, {}, { is: (g) => held.includes(g) })
          const want = (CHAT_LANES as readonly LaneDef[]).find((l, i) => i >= k && !l.skipWhen?.some((g) => held.includes(g)))
          expect(hit?.lane).toBe(want?.id)
          runs += 1
        }
    expect(runs).toBe(8 * ids.length * 3)
  })

  it("the catch-all has no guard, so some lane always answers while it answers", () => {
    expect(CHAT_LANES.at(-1)?.id).toBe("ladder")
    expect((CHAT_LANES.at(-1) as { skipWhen?: unknown }).skipWhen).toBeUndefined()
  })

  it("a throwing catch-all is one outcome: the body ran once, and a caller must not run it again", async () => {
    let runs = 0
    const catchAll: { error?: unknown } = {}
    const bodies = Object.fromEntries(
      ids.map((id) => [
        id,
        () => {
          if (id !== "ladder") return null
          runs += 1
          throw new Error("router down")
        },
      ]),
    ) as never
    expect(await runLanes(CHAT_LANES, bodies, {}, { is: () => false, catchAll })).toBeNull()
    expect(runs).toBe(1)
    expect(catchAll.error).toBeInstanceOf(Error)
    // sendLine and a fan-out part return this error instead of calling the ladder body again.
    if (!catchAll.error) runs += 1
    expect(runs).toBe(1)
  })
})

describe("law 4: a correction reaches every record that held the belief", () => {
  const AT = "2026-12-16T12:00:00.000Z"
  const TODAY = "2026-12-16"
  type World = { stands: Record<"c2" | "c3", string[]>; from: Record<"r1" | "r2" | "c2" | "c3", string[]>; status: Record<"c2" | "c3", string>; r1Done: boolean; kind: "wrong" | "changed" }

  const claim = (id: string, status: string, standsOn: string[]): ReachItem => ({ id, type: "claim", title: id, attributes: { [CLAIM_ATTR.status]: status, [CLAIM_ATTR.standsOn]: standsOn, [CLAIM_ATTR.text]: id } })

  function check(w: World): { holding: string[]; spilled: string[]; how: string[] } {
    const items: ReachItem[] = [claim("c1", "held", []), claim("c2", w.status.c2, w.stands.c2), claim("c3", w.status.c3, w.stands.c3), { id: "r1", title: "r1", completed: w.r1Done }, { id: "r2", title: "r2" }]
    const ledger: Record<string, ReachRow[]> = {}
    for (const [id, from] of Object.entries(w.from)) if (from.length) ledger[id] = [{ at: "2026-12-01T00:00:00.000Z", derivedFrom: from }]
    const claims = items.map(readClaim).filter((c): c is SelfClaim => !!c)
    const read = { kind: w.kind, topic: "c1", words: ["c1"] }
    const changes = correctionChanges(read, claims, TODAY, ["c1"])
    const derived = derivedRecords(changes, items, ledger, claims, w.kind, TODAY)
    // Apply as `applyCorrection` does: set the attributes, one ledger row per write by the Correct BIMBY.
    const after = items.map((i) => ({ ...i, attributes: { ...(i.attributes ?? {}) } }))
    for (const ch of [...changes, ...derived]) {
      const it = after.find((i) => i.id === ch.id)!
      Object.assign(it.attributes!, ch.set)
      ;(ledger[ch.id] ??= []).push({ at: AT, attribution: { name: CORRECT_WRITER_NAME } })
    }
    const rep = correctionReach({ id: "said", corrects: ["c1"], at: AT }, after, ledger, TODAY)
    const reached = new Set(["c1", ...rep.reached.map((r) => r.id)])
    const pre = new Map(claims.map((c) => [c.id, c.status]))
    const how = rep.holding.map((h) => `${h.id} by ${h.edge} from ${h.via}${pre.get(h.via) === "rejected" ? " (already a tombstone)" : ""}${pre.has(h.id) ? "" : ""}`)
    return { how, holding: rep.holding.map((h) => h.id), spilled: [...changes, ...derived].map((c) => c.id).filter((id) => !reached.has(id)) }
  }

  it("in every world of three claims and two records, nothing still holds and nothing outside the reach changes", () => {
    const standsAll = subsets(["c1", "c3"]).flatMap((s2) => subsets(["c1", "c2"]).map((s3) => ({ c2: s2, c3: s3 })))
    const fromAll = subsets(["c1", "c2", "c3", "r2"]).flatMap((r1) =>
      subsets(["c1", "c2", "c3", "r1"]).flatMap((r2) => subsets(["r1"]).flatMap((c2) => subsets(["r2"]).map((c3) => ({ r1, r2, c2, c3 })))),
    )
    const breaks: { w: World; holding: string[]; spilled: string[]; how: string[] }[] = []
    let worlds = 0
    for (const s of standsAll)
      for (const f of fromAll)
        for (const st2 of ["held", "rejected"])
          for (const st3 of ["held", "rejected"])
            for (const r1Done of [false, true])
              for (const kind of ["wrong", "changed"] as const) {
                const w: World = { stands: s, from: f, status: { c2: st2, c3: st3 }, r1Done, kind }
                const got = check(w)
                worlds += 1
                if (got.holding.length || got.spilled.length) breaks.push({ w, ...got })
              }
    expect(worlds).toBe(16 * 1024 * 16)
    // Two gaps this check found in `madeFrom` (`lib/correct/plan.ts`) on 2026-12-16, fixed the same day:
    // - stands-on-after-derived: a claim that stands on a claim the ledger walk reached was never marked to recheck.
    // - through-dead: the ledger walk went on through a claim that was already dead, and marked what was made from it.
    const kind = (b: (typeof breaks)[number]) =>
      !b.holding.length && b.spilled.length ? "through-dead" : !b.spilled.length && b.how.every((h) => h.includes("stands-on") || b.how.some((x) => x.includes("stands-on"))) ? "stands-on-after-derived" : "other"
    const counts: Record<string, number> = {}
    for (const b of breaks) counts[kind(b)] = (counts[kind(b)] ?? 0) + 1
    expect(breaks.filter((b) => kind(b) === "other").slice(0, 3)).toEqual([])
    expect(counts).toEqual({})
  })
})
