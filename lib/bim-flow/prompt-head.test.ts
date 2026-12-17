/**
 * lib/bim-flow/prompt-head.test.ts — The shared prompt head, and the resident when the 4B is missing
 *
 * C1 of `docs/AGENT_COST_PLAN.md`. No network.
 */
import { afterEach, describe, expect, it } from "vitest"
import { crewFor, PROSE_MODEL, RESIDENT_MODEL } from "./crew"
import { PROMPT_HEAD, promptHeadOn, splitPrompt } from "./prompt-head"

describe("splitPrompt", () => {
  const prev = process.env.BRAIN2_PROMPT_HEAD
  afterEach(() => {
    if (prev === undefined) delete process.env.BRAIN2_PROMPT_HEAD
    else process.env.BRAIN2_PROMPT_HEAD = prev
  })

  it("is off by default, and on only when the flag is 1", () => {
    delete process.env.BRAIN2_PROMPT_HEAD
    expect(promptHeadOn()).toBe(false)
    expect(splitPrompt("Lane keep.").system).toBe("Lane keep.")
    process.env.BRAIN2_PROMPT_HEAD = "1"
    expect(promptHeadOn()).toBe(true)
  })

  it("gives two lanes the same head and keeps each suffix", () => {
    const keep = splitPrompt("File a keep card.", true)
    const money = splitPrompt("Read a money line.", true)
    expect(keep.head).toBe(PROMPT_HEAD)
    expect(money.head).toBe(keep.head)
    expect(keep.suffix).toBe("File a keep card.")
    expect(money.suffix).toBe("Read a money line.")
    expect(keep.system.startsWith(PROMPT_HEAD)).toBe(true)
    expect(keep.system).not.toBe(money.system)
    expect(splitPrompt(keep.system, true).system).toBe(keep.system)
  })
})

describe("the resident, when it is not installed", () => {
  it("names the resident on a route ladder when it is installed", () => {
    expect(crewFor([RESIDENT_MODEL, PROSE_MODEL])?.route).toEqual([RESIDENT_MODEL])
    expect(crewFor([RESIDENT_MODEL, PROSE_MODEL])?.main).toBe(RESIDENT_MODEL)
  })

  it("falls through to the one installed model when the resident is missing", () => {
    const crew = crewFor([PROSE_MODEL])
    expect(crew?.main).toBe(PROSE_MODEL)
    expect(crew?.route).toEqual([PROSE_MODEL])
    expect(crew?.gate).toEqual([PROSE_MODEL])
  })
})
