/**
 * lib/lists-helper/probes.test.ts — The Lists BIMBY probe set (soft parse plan S0)
 *
 * Several wordings per Lists tool, famous names only. Each probe says which tool a person meant. The parser
 * may miss one (`none`, `error`, a question): that is a miss, counted, not a failure. It may never pick a
 * different tool: that is a wrong write, and the test fails. The hit floor only rises: when the parser reads
 * more probes, raise `HIT_FLOOR` to the new count. Plan: `docs/BIMBY_SOFT_PARSE_PLAN.md` S0.
 */

import { describe, expect, it } from "vitest"
import { parseIntent, type Intent } from "./parse"
import { probeWorld as world } from "./probe-world"
import type { ToolCall } from "./types"

type ToolName = ToolCall["tool"]

/** A wording and the tool the person meant. `listId` is the list the chat is working in. */
interface Probe {
  line: string
  tool: ToolName
  listId?: string
}

export const PROBES: Probe[] = [
  // find-items
  { line: "find books by Jane Austen", tool: "find-items" },
  { line: "show me every book on Books", tool: "find-items" },
  { line: "which books have no author", tool: "find-items" },
  { line: "how many items are on Groceries", tool: "find-items" },
  { line: "list the movies on Film Night", tool: "find-items" },
  // find-duplicates
  { line: "find duplicate items", tool: "find-duplicates" },
  { line: "find duplicates in Books", tool: "find-duplicates" },
  { line: "any doubles on this list?", tool: "find-duplicates", listId: "books" },
  { line: "help me find and merge duplicate items", tool: "find-duplicates" },
  { line: "are there repeated books", tool: "find-duplicates" },
  // add-items
  { line: "add Middlemarch to Books", tool: "add-items" },
  { line: "add eggs, butter, flour to Groceries", tool: "add-items" },
  { line: "add Nosferatu", tool: "add-items", listId: "films" },
  { line: "add Persuasion to the list Books", tool: "add-items" },
  { line: "put a new pen on the Wishlist", tool: "add-items" },
  { line: "add Walden by Henry David Thoreau to Books", tool: "add-items" },
  // merge-lists
  { line: "merge Groceries and Wishlist", tool: "merge-lists" },
  { line: "combine the lists Groceries and Wishlist into one", tool: "merge-lists" },
  { line: "merge lists Books and Film Night", tool: "merge-lists" },
  { line: "merge the Groceries and Wishlist lists into one list", tool: "merge-lists" },
  { line: "fold Wishlist into Groceries", tool: "merge-lists" },
  { line: "join Wishlist with Groceries", tool: "merge-lists" },
  // lookup-id
  { line: "what is the id of Books", tool: "lookup-id" },
  { line: "id for the list Groceries", tool: "lookup-id" },
  { line: "what's the id of the item Dune", tool: "lookup-id" },
  { line: "give me the item type id for book", tool: "lookup-id" },
  { line: "list id of Film Night", tool: "lookup-id" },
  // list-setup
  { line: "add a binary attribute called Obtained", tool: "list-setup", listId: "groceries" },
  { line: "add a number attribute called Pages", tool: "list-setup", listId: "books" },
  { line: "add a date field called Watched", tool: "list-setup", listId: "films" },
  { line: "add the checkbox column", tool: "list-setup", listId: "wish" },
  { line: "give this list a text attribute named Shelf", tool: "list-setup", listId: "books" },
  // lasts
  { line: "how long does a bottle of shampoo usually last me?", tool: "lasts" },
  { line: "how long does milk last", tool: "lasts" },
  { line: "how long do my razor blades last", tool: "lasts" },
  { line: "how fast do I go through coffee", tool: "lasts" },
  { line: "when will the toothpaste run out", tool: "lasts" },
  // retype-items
  { line: "make every item on Wishlist a gift", tool: "retype-items" },
  { line: "change the type of all items in Groceries to product", tool: "retype-items" },
  { line: "set the item type of this list to recipe", tool: "retype-items", listId: "groceries" },
  { line: "turn every item on Wishlist into a new type called Wish", tool: "retype-items" },
  { line: "retype the Film Night items as movie", tool: "retype-items" },
  // shopping-list
  { line: "make a shopping list from Groceries", tool: "shopping-list" },
  { line: "what do I need to buy", tool: "shopping-list" },
  { line: "build a shopping list", tool: "shopping-list" },
  { line: "shopping list for this week", tool: "shopping-list" },
  { line: "turn Groceries into a shopping list", tool: "shopping-list" },
]

type Outcome = "hit" | "miss" | "wrong"

function outcome(intent: Intent, want: ToolName): { outcome: Outcome; got: string } {
  if (intent.kind !== "tool") return { outcome: "miss", got: intent.kind }
  const got = intent.call.tool
  return { outcome: got === want ? "hit" : "wrong", got }
}

/**
 * Probes read right today. Raise this when the parser reads more; never lower it. A drop means a change made
 * the parser read fewer of these wordings.
 */
const HIT_FLOOR = 18

/**
 * Probes that today read as another tool. Each is a known wrong write the soft parse plan must remove; the
 * test fails on any wrong write not listed here, and on any listed one that has since been fixed (so the list
 * only shrinks).
 */
const KNOWN_WRONG: string[] = [
  "combine the lists Groceries and Wishlist into one → shopping-list (meant merge-lists)",
  "what's the id of the item Dune → find-items (meant lookup-id)",
  "make every item on Wishlist a gift → shopping-list (meant retype-items)",
]

describe("Lists BIMBY probe set", () => {
  const rows = PROBES.map((p) => ({ ...p, ...outcome(parseIntent(world, p.line, { listId: p.listId, now: new Date(2026, 10, 2, 12) }), p.tool) }))

  it("has five or more wordings for each probed tool", () => {
    const by = new Map<string, number>()
    for (const p of PROBES) by.set(p.tool, (by.get(p.tool) ?? 0) + 1)
    for (const [, n] of by) expect(n).toBeGreaterThanOrEqual(5)
  })

  it("never reads a probe as a different tool, except the known ones", () => {
    const wrong = rows.filter((r) => r.outcome === "wrong").map((r) => `${r.line} → ${r.got} (meant ${r.tool})`)
    expect(wrong).toEqual(KNOWN_WRONG)
  })

  it("reads at least the hit floor", () => {
    const hits = rows.filter((r) => r.outcome === "hit").length
    if (process.env.PROBE_REPORT) {
      for (const r of rows) console.log(`${r.outcome.padEnd(5)} ${r.tool.padEnd(16)} ${r.got.padEnd(16)} ${r.line}`)
      console.log(`hits ${hits} / ${rows.length}`)
    }
    expect(hits).toBeGreaterThanOrEqual(HIT_FLOOR)
  })
})
