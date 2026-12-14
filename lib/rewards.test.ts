import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import {
  addDays,
  perkPeriod,
  perkUsed,
  programValue,
  readCredit,
  readPerk,
  readProgram,
  readStatement,
  rewardsAttention,
  rewardsTotals,
  transferCheck,
  type RewardsCredit,
  type RewardsPerk,
  type RewardsProgram,
} from "@/lib/rewards"
import { buildModuleTemplate } from "@/lib/module-templates"

const TODAY = "2026-12-13"

function program(over: Partial<RewardsProgram> = {}): RewardsProgram {
  return {
    id: "p1",
    name: "Sky Miles",
    kind: "Airline",
    balance: 10000,
    unit: "miles",
    cpp: 1.2,
    member: "",
    tier: "",
    loginUrl: "",
    username: "",
    passwordWhere: "",
    expires: null,
    expiryRule: "",
    checkedOn: TODAY,
    ...over,
  }
}

function credit(over: Partial<RewardsCredit> = {}): RewardsCredit {
  return { id: "c1", title: "Flight", program: "Sky Miles", expected: 2000, earnedOn: null, postBy: null, posted: false, reference: "", ...over }
}

function perk(over: Partial<RewardsPerk> = {}): RewardsPerk {
  return { id: "k1", title: "Ride credit", program: "", value: 15, resets: "Monthly", dueBy: null, usedOn: null, ...over }
}

describe("reading items", () => {
  it("reads attributes with loose numbers and dates", () => {
    const t = { id: "x", title: "Hotel", attributes: { balance: "12,500", cpp: 0.6, expires: "2027-01-02T00:00" } } as unknown as Task
    const p = readProgram(t)
    expect(p.balance).toBe(12500)
    expect(p.expires).toBe("2027-01-02")
    expect(p.unit).toBe("points")
    expect(readCredit({ id: "c", title: "x", attributes: { posted: true } } as unknown as Task).posted).toBe(true)
    expect(readPerk({ id: "k", title: "x", attributes: { resets: "Weekly" } } as unknown as Task).resets).toBe("Once")
  })
})

describe("value", () => {
  it("prices a balance at its cents per point", () => {
    expect(programValue(program())).toBe(120)
    expect(programValue(program({ cpp: null }))).toBeNull()
  })

  it("totals value, pending points, and open perk value", () => {
    const t = rewardsTotals(
      [program(), program({ id: "p2", cpp: null })],
      [credit(), credit({ id: "c2", posted: true })],
      [perk(), perk({ id: "k2", usedOn: "2026-12-02" })],
      TODAY,
    )
    expect(t).toEqual({ programs: 2, value: 120, unvalued: 1, pendingPoints: 2000, perkValueOpen: 15 })
  })
})

describe("perk periods", () => {
  it("uses calendar periods when undated", () => {
    expect(perkPeriod(perk(), TODAY)).toEqual({ start: "2026-12-01", dueBy: "2026-12-31" })
    expect(perkPeriod(perk({ resets: "Semiannual" }), TODAY)).toEqual({ start: "2026-07-01", dueBy: "2026-12-31" })
  })

  it("rolls a dated perk forward by whole periods", () => {
    expect(perkPeriod(perk({ resets: "Annual", dueBy: "2025-03-31" }), TODAY)).toEqual({ start: "2026-04-01", dueBy: "2027-03-31" })
    expect(perkPeriod(perk({ resets: "Once", dueBy: "2026-01-01" }), TODAY)).toEqual({ start: null, dueBy: "2026-01-01" })
  })

  it("counts a use only inside the current period", () => {
    expect(perkUsed(perk({ usedOn: "2026-12-05" }), TODAY)).toBe(true)
    expect(perkUsed(perk({ usedOn: "2026-11-30" }), TODAY)).toBe(false)
    expect(perkUsed(perk({ resets: "Once", usedOn: "2025-01-01" }), TODAY)).toBe(true)
  })
})

describe("attention", () => {
  it("lists late credits, due perks, expiring points, and stale checks, soonest first", () => {
    const rows = rewardsAttention(
      [program({ expires: addDays(TODAY, 20) }), program({ id: "p2", name: "Store", checkedOn: "2026-10-01", balance: 0 })],
      [credit({ postBy: "2026-12-01" }), credit({ id: "c2", postBy: "2026-12-30" }), credit({ id: "c3", earnedOn: "2026-10-01" })],
      [perk({ resets: "Annual", dueBy: addDays(TODAY, 5) }), perk({ id: "k2", resets: "Once", dueBy: addDays(TODAY, 90) })],
      TODAY,
    )
    expect(rows.map((r) => `${r.kind}:${r.itemId}`)).toEqual([
      "check-balance:p2",
      "credit-late:c3",
      "credit-late:c1",
      "perk-due:k1",
      "points-expire:p1",
    ])
    expect(rows[2].line).toContain("2,000")
  })

  it("is quiet when everything is done", () => {
    expect(rewardsAttention([program()], [credit({ posted: true })], [perk({ usedOn: TODAY })], TODAY)).toEqual([])
  })
})

describe("statement paste", () => {
  const programs = [program(), program({ id: "p2", name: "Grand Hotels Rewards", member: "GH 778899", unit: "points" })]
  const credits = [credit({ reference: "EX1234" }), credit({ id: "c2", program: "Grand Hotels Rewards", reference: "STAY-77" })]

  it("finds the program by name and reads the balance", () => {
    const r = readStatement("Sky Miles account\nAvailable balance: 48,250 miles\nTrip EX1234 posted 3,100", programs, credits)
    expect(r).toEqual({ programId: "p1", balance: 48250, expires: null, postedCreditIds: ["c1"] })
  })

  it("finds the program by member number and reads an expiry date", () => {
    const r = readStatement("Member GH778899\n23,000 points available\nPoints expire on Mar 4, 2027", programs, credits)
    expect(r.programId).toBe("p2")
    expect(r.balance).toBe(23000)
    expect(r.expires).toBe("2027-03-04")
    expect(r.postedCreditIds).toEqual([])
  })

  it("uses the chosen program when the text names none", () => {
    const r = readStatement("Your balance is 900", programs, credits, "p2")
    expect(r.programId).toBe("p2")
    expect(r.balance).toBe(900)
  })
})

describe("template", () => {
  it("builds three lists, a desk, and secret program rows", () => {
    const built = buildModuleTemplate("rewards", Date.UTC(2026, 11, 13, 12))
    expect(built.lists.map((l) => l.name)).toEqual(["Rewards Programs", "Rewards Credits", "Rewards Perks"])
    const desk = built.module.views?.[0]
    expect(desk?.kind).toBe("rewards")
    expect(desk?.config.categoryId).toBe(built.lists[0].id)
    expect(desk?.config.creditsCategoryId).toBe(built.lists[1].id)
    expect(desk?.config.perksCategoryId).toBe(built.lists[2].id)
    const programRows = built.seedTasks.filter((t) => t.lists?.includes(built.lists[0].id))
    expect(programRows.length).toBeGreaterThan(0)
    expect(programRows.every((t) => t.secret === true)).toBe(true)
    expect(built.seedTasks.some((t) => JSON.stringify(t.attributes).toLowerCase().includes("password\":"))).toBe(false)
  })
})

describe("transferCheck", () => {
  const card = program({ name: "Card points", kind: "Credit card", balance: 80000, cpp: 1 })

  it("calls an award good when it beats the card's cents per point", () => {
    const r = transferCheck({ from: card, awardPoints: 60000, cashPrice: 1400, taxes: 80 })!
    expect(r.sourcePoints).toBe(60000)
    expect(r.cents).toBe(2.2)
    expect(r.verdict).toBe("good")
    expect(r.lines.at(-1)).toMatch(/cannot be undone/)
  })

  it("a bonus cuts the points moved, in whole blocks", () => {
    const r = transferCheck({ from: card, awardPoints: 60000, cashPrice: 1400, taxes: 80, bonusPct: 30 })!
    expect(r.sourcePoints).toBe(47000)
    expect(r.bonusSaves).toBe(13000)
    expect(r.lines[1]).toMatch(/30% bonus saves 13,000/)
  })

  it("is fair near the baseline and poor below it", () => {
    expect(transferCheck({ from: card, awardPoints: 20000, cashPrice: 230 })!.verdict).toBe("fair")
    expect(transferCheck({ from: card, awardPoints: 30000, cashPrice: 200 })!.verdict).toBe("poor")
  })

  it("is short when the balance cannot cover it", () => {
    const r = transferCheck({ from: card, awardPoints: 90000, cashPrice: 4000 })!
    expect(r.verdict).toBe("short")
  })

  it("uses one cent when the source has no cents per point, and needs a price", () => {
    const bare = program({ cpp: null, balance: null })
    expect(transferCheck({ from: bare, awardPoints: 10000, cashPrice: 120 })!.baseline).toBe(1)
    expect(transferCheck({ from: bare, awardPoints: 0, cashPrice: 120 })).toBeNull()
  })
})
