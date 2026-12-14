/**
 * lib/operation-setup/operation-setup.test.ts — Hear through card, with the model off
 *
 * A gift dump, a release dump, a status paragraph that only updates Brief,
 * clarify stopping at three, and retune add / rename / off. The lane proposes
 * a card and writes on "yes set it up" as one undo.
 */

import { beforeEach, describe, expect, it } from "vitest"
import { undoLastAction } from "@/lib/action-history"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { itemTitle } from "@/lib/item-utils"
import { workspacePanels } from "@/lib/operation-extra-panels"
import { readOperationBrief } from "@/lib/operation-types"
import { resetOpsForTests } from "@/lib/ops-bimby/run"
import { loadExperiences } from "@/lib/skills/experience"
import { useTaskStore } from "@/lib/task-store"
import { resetAllStores } from "@/tests/test-utils"
import { clarifyQuestions } from "./clarify"
import { compose, instrumentsOf } from "./compose"
import { hear } from "./hear"
import { recordSetupCorrection, recordSetupDismiss, SETUP_AGENT_ID } from "./lesson"
import { pickPack } from "./pack"
import { planSetup, readSetupLine } from "./plan"
import { parseRetune } from "./retune"
import { applyOperationSetup, resetOperationSetupForTests } from "./run"

const GIFT =
  "Flesh out an operation for gifts for Ada Lovelace. Waiting on her sizes. Buy the coat from Goodwill or Amazon by March 3. To do: wrap the book."
const ALBUM =
  "Flesh out a release for the Ada Lovelace album. Demos are audio files. Songs then mix then master. Deadline June 1. Waiting on the mix."
const STATUS = "Current status is still planning the visit and the dates are not set."
const MERCH = "Flesh out a merch operation. People are involved and we may buy things."

const now = new Date(2026, 11, 13, 15, 0)

function memory(): Storage {
  const kept = new Map<string, string>()
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: (key) => void kept.delete(key), clear: () => kept.clear(), key: () => null, length: 0 } as Storage
}

beforeEach(() => {
  resetAllStores()
  resetOpsForTests()
  resetOperationSetupForTests()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  useTaskStore.setState({ tasks: [] })
})

describe("hear and pack", () => {
  it("reads a gift dump and names the gift pack", () => {
    const heard = hear(GIFT)
    expect(heard.people).toContain("Ada Lovelace")
    expect(heard.vendors).toEqual(expect.arrayContaining(["Goodwill", "Amazon"]))
    expect(heard.dates.some((date) => /march 3/i.test(date))).toBe(true)
    expect(heard.waiting.join(" ")).toMatch(/sizes/i)
    expect(heard.todos).toEqual(["Wrap the book"])
    expect(pickPack(GIFT)).toEqual({ kind: "pack", pack: "gift" })
  })

  it("reads a release dump as the release pack", () => {
    const heard = hear(ALBUM)
    expect(heard.fileKind).toBe("audio")
    expect(heard.dates.some((date) => /june 1/i.test(date))).toBe(true)
    expect(heard.waiting.join(" ")).toMatch(/mix/i)
    expect(pickPack(ALBUM)).toEqual({ kind: "pack", pack: "release" })
  })

  it("asks when two packs fit, and invents no third name", () => {
    const picked = pickPack("A gift run that is also a trip, with packing and presents for Ada Lovelace.")
    expect(picked.kind).toBe("ask")
    if (picked.kind !== "ask") return
    expect(picked.packs).toEqual(["gift", "trip"])
    expect(picked.choices.map((choice) => choice.text)).toEqual(["gift", "trip"])
  })

  it("leaves a create the ops lane already owns", () => {
    expect(readSetupLine('create a project under studio work called "Lighthouse Film"')).toBeNull()
    expect(planSetup("make a new operation named Ferry Map")).toBeNull()
    expect(planSetup("goal: write it then film it")).toBeNull()
  })
})

describe("the card", () => {
  it("composes a gift run with gifts, a shop, a to-do, and waiting", () => {
    const plan = planSetup(GIFT)
    expect(plan?.kind).toBe("card")
    if (plan?.kind !== "card") return
    const people = plan.card.after.specs.find((spec) => spec.instrument === "people")
    expect(people?.binding.gifts).toBe(true)
    expect(plan.card.after.specs.some((spec) => spec.instrument === "shop")).toBe(true)
    expect(plan.card.after.specs.some((spec) => spec.instrument === "deadlines")).toBe(true)
    expect(plan.card.after.todos).toEqual(["Wrap the book"])
    expect(plan.card.after.waiting.join(" ")).toMatch(/sizes/i)
    expect(plan.card.after.vendors).toEqual(expect.arrayContaining(["Goodwill", "Amazon"]))
    expect(plan.text.toLowerCase()).toContain("nothing is saved")
    expect(plan.text).toContain("Before:")
    expect(plan.text).toContain("After:")
  })

  it("composes a release with demos for audio and phases from then", () => {
    const plan = planSetup(ALBUM)
    expect(plan?.kind).toBe("card")
    if (plan?.kind !== "card") return
    const library = plan.card.after.specs.find((spec) => spec.instrument === "library")
    expect(library).toMatchObject({ title: "Demos", binding: { fileKind: "audio" } })
    expect(plan.card.after.specs.some((spec) => spec.instrument === "board")).toBe(true)
    expect(plan.card.after.phases).toEqual(expect.arrayContaining(["Songs", "Mix", "Master"]))
    expect(plan.card.name).toMatch(/Ada Lovelace album/i)
  })

  it("updates only the brief from a status paragraph", () => {
    const plan = planSetup(STATUS)
    expect(plan?.kind).toBe("card")
    if (plan?.kind !== "card") return
    expect(plan.card.after.specs.map((spec) => spec.instrument)).toEqual(["brief"])
    expect(plan.card.after.phases).toEqual([])
    expect(plan.card.after.todos).toEqual([])
    expect(plan.card.after.waiting).toEqual([])
    expect(plan.card.after.status.toLowerCase()).toContain("still planning")
  })
})

describe("clarify", () => {
  it("stops at three questions and skips one the dump already answered", () => {
    const heard = hear(MERCH)
    const specs = compose("merch", heard)
    const asked = clarifyQuestions(MERCH, heard, "merch", instrumentsOf(specs))
    expect(asked.questions.map((question) => question.id)).toEqual(["files", "gifts", "stages"])
    expect(asked.stopped).toBe(true)
    const album = hear(ALBUM)
    const release = clarifyQuestions(ALBUM, album, "release", instrumentsOf(compose("release", album)))
    expect(release.questions.map((question) => question.id)).not.toContain("files")
    expect(release.questions).toEqual([])
  })
})

describe("retune", () => {
  it("adds a demos panel, renames deadlines, and turns phases off", () => {
    expect(parseRetune("add a demos panel that takes audio")).toEqual({
      kind: "add",
      spec: { instrument: "library", title: "Demos", binding: { fileKind: "audio" } },
    })
    expect(parseRetune("rename deadlines to Ship dates")).toEqual({ kind: "rename", from: "Deadlines", to: "Ship dates" })
    expect(parseRetune("turn off phases")).toEqual({ kind: "off", title: "Phases" })
  })

  it("leaves a rename or hide of a button, a list or a column to the lanes after it", () => {
    expect(parseRetune("rename the owned button to Got it")).toBeNull()
    expect(parseRetune("hide the done column")).toBeNull()
    expect(parseRetune("turn off the christmas list")).toBeNull()
  })

  it("asks when the instrument is not one it can draw", () => {
    const asked = parseRetune("add a hologram panel")
    expect(asked?.kind).toBe("ask")
    if (asked?.kind !== "ask") return
    expect(asked.ask.toLowerCase()).toContain("hologram")
    expect(asked.choices.map((choice) => choice.text)).toContain("library")
    expect(asked.choices.map((choice) => choice.text)).not.toContain("hologram")
  })

  it("describes add, rename, and off as a before → after card", () => {
    for (const line of ["add a demos panel that takes audio", "rename deadlines to Ship dates", "turn off phases"]) {
      const plan = planSetup(line)
      expect(plan?.kind, line).toBe("card")
      if (plan?.kind !== "card") continue
      expect(plan.text).toContain("Before:")
      expect(plan.text).toContain("After:")
      expect(plan.text.toLowerCase()).toContain("nothing is saved")
    }
  })
})

describe("apply", () => {
  it("writes a gift run as one undo, and not before the card is accepted", () => {
    const plan = planSetup(GIFT)
    expect(plan?.kind).toBe("card")
    if (plan?.kind !== "card") return
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    const done = applyOperationSetup(plan.card, now)
    expect(done.ok).toBe(true)
    const op = useTaskStore.getState().tasks.find((task) => task.type === "operation")
    expect(op && itemTitle(op)).toMatch(/Ada Lovelace/i)
    expect(op && readOperationBrief(op).toLowerCase()).toContain("ada lovelace")
    expect(op && workspacePanels(op)).toEqual(expect.arrayContaining(["people", "shop", "deadlines"]))
    expect(useTaskStore.getState().tasks.some((task) => itemTitle(task) === "Wrap the book")).toBe(true)
    expect(undoLastAction()).toBe(true)
    expect(useTaskStore.getState().tasks.some((task) => task.type === "operation")).toBe(false)
    expect(useTaskStore.getState().tasks.some((task) => itemTitle(task) === "Wrap the book")).toBe(false)
  })
})

describe("the lane", () => {
  it("proposes the gift card, writes on yes set it up, and undo takes it back", async () => {
    const proposed = await sendToBim(GIFT, now, { llm: false })
    expect(proposed.route).toContain("OPS-SETUP")
    expect(proposed.text.toLowerCase()).toContain("nothing is saved")
    expect(proposed.reportId).toBeTruthy()
    expect(useTaskStore.getState().tasks.some((task) => task.type === "operation")).toBe(false)
    const accepted = await sendToBim("yes set it up", new Date(now.getTime() + 60_000), { llm: false })
    expect(accepted.text.toLowerCase()).toContain("set up")
    expect(useTaskStore.getState().tasks.some((task) => task.type === "operation" && /ada lovelace/i.test(itemTitle(task)))).toBe(true)
    const undone = await sendToBim("undo", new Date(now.getTime() + 120_000), { llm: false })
    expect(undone.text.toLowerCase()).toMatch(/undid|undo/)
    expect(useTaskStore.getState().tasks.some((task) => task.type === "operation")).toBe(false)
  })

  it("dismisses without writing, and a correction is an experience", async () => {
    await sendToBim(GIFT, now, { llm: false })
    const dismissed = await sendToBim("dismiss", new Date(now.getTime() + 60_000), { llm: false })
    expect(dismissed.text.toLowerCase()).toContain("nothing was written")
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    const store = memory()
    const before = useTaskStore.getState().tasks.length
    const dismissedExp = recordSetupDismiss(GIFT, "Gifts for Ada Lovelace", store)
    const corrected = recordSetupCorrection(GIFT, "Gifts for Ada Lovelace", "notes, not files", store)
    expect(dismissedExp.agentId).toBe(SETUP_AGENT_ID)
    expect(dismissedExp.outcome).toBe("failure")
    expect(corrected.outcome).toBe("failure")
    expect(corrected.should).toBe("notes, not files")
    expect(loadExperiences(SETUP_AGENT_ID, store)).toHaveLength(2)
    expect(useTaskStore.getState().tasks).toHaveLength(before)
  })
})
