# `lib/e2e/` — chains from a typed line to the last store

_Last mapped: 2026-12-01_

Lane tests stop at the first store. These tests type a line into BIM chat and follow the write through every
store and sync it reaches, as `docs/AGENT_LAB_TEST_PROPOSAL.md` §4 and §5.3 ask. Code only: no model, the real
Zustand stores, the real syncs started. Every hop checks store state, never reply text.

## Harness (`harness.ts`)

| Name | Does |
|------|------|
| `openChat({ lists, tasks?, title? })` | Resets every store (`resetAllStores`), empties the Kitchen, seeds Lists, opens a fresh BIM chat (named when `title` is given) |
| `say(text)` | Sends the line through `useBimChatStore.send`, then `settle()` |
| `settle()` | One macrotask, so every sync's microtask write (`later` in the sync modules) has landed |
| `lastLane()` | The lane on BIM's last reply, from its route ("KITCHEN · grocery · 1 item" → `KITCHEN`). Route, not reply text |
| `startFlow(id, input)` | One chain. `id` is stable so two runs line up |
| `hop(flow, kind, actor, note, step)` | Runs one hop. `step` acts and checks, and returns the rows that prove it (kept as the neuron's `data`). A throw is kept as a failed neuron and thrown again |
| `flowCase(flow, expected, tags)` | The chain as one `TestCase`: pass when every hop passed |
| `flowRun(set, title, cases)` | The cases as one `TestRun`, `source: "vitest"`, `origin: "vitest"` |

Hop kinds: `line` (typed), `lane` (which lane took it), `store` (a store holds the write), `sync` (a sync module
carried it to another store), `act` (what a person does in the app: a tick, a saved recipe). Actors read like
the proposal's write-verification neurons: `store · lists`, `store · kitchen`, `kitchen-sync · bought`.

The shapes `FlowNeuron`, `FlowCase` and `FlowRun` copy `TestNeuron`, `TestCase` and `TestRun` from
`lib/test-runs/types.ts` field for field. That file was not on this branch when the harness was written (it is
uncommitted in the main checkout). **Planned:** import those types once it lands, and write the run through
`lib/bim-flow/archive.ts` (kind `test-run`) so the Tests page shows it. Today the run is built and checked in
`afterAll`, not stored.

A hop that is broken today should stay in the chain as an expected failure (`it.fails`, with a note naming the
hop), not be fixed from here.

## Chains

| File | Chain |
|------|-------|
| `kitchen-loop.test.ts` | "add to grocery list: miso" → lane `KITCHEN` → open Miso on the grocery list → ticked (`completeTask`) → `kitchen-sync` puts one Miso lot away, noted as `kitchenLot` → a plate drawing one unit takes the lot to zero → `kitchen-sync` puts a new open Miso on the grocery list ("Ran out in the Kitchen"). Second: "cooking: brown butter scallops" → lane `KITCHEN` → idea on the cooking list → recipe saved → a plate of it → `kitchen-sync` ticks the idea (`madeOnPlate`) |

Both chains pass on 2026-12-01; no hop is an expected failure.

**Planned** chains from §4: habit by words, done closes the To Do, before → reminder, Day Log ↔ Tracking,
social trip line, Telegram door parity, undo completeness, lost turn.

## Limits

The plate is saved straight on the Kitchen store, not through a Food line in BIM chat: the hop under test is the
draw and the sync, not the Food lane. The ticked Miso stays ticked; the sync adds a new open item rather than
reopening it.

Test: `npx vitest run lib/e2e`
