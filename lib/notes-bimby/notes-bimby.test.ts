import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useTaskStore } from "@/lib/task-store"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import { coverage, isQuestion, looksLikePaste, readNotesAsk, strongMatch, titleOf } from "./read"
import { KEPT_ATTR, keptNotes, notCovered, NOTES_FOLDER, resetNotesForTests } from "./run"

/** The paste that asked for this BIMBY (2026-12-04): a question and an answer copied from another chat. */
const OLLAMA = `how can i make the ollama server run on my macbook 24/7 even when it is shut
The catch is that a closed lid makes a MacBook sleep, and that stops Ollama. \`caffeinate\` and the Energy settings only stop idle sleep, not lid-close sleep. You have two ways around it.
Option A: clamshell mode (Apple's supported way)
Keep the Mac on its charger with an external display, keyboard and mouse connected. Then a closed lid doesn't sleep it. This only helps if the Mac sits at a desk with a monitor.
Option B: turn off sleep entirely (works with nothing connected)

\`\`\`
sudo pmset -a disablesleep 1
\`\`\`

This setting isn't in Apple's documentation, but it works on Apple Silicon. The Mac stays awake with the lid shut, and Wi-Fi and Ollama keep running. To undo it:

\`\`\`
sudo pmset -a disablesleep 0
\`\`\`

If you'd rather use an app than terminal commands, Amphetamine (free, Mac App Store) has a closed-lid mode that does the same thing.
Make Ollama start by itself and stay reachable

1. Run it as a service so it restarts after a crash or reboot:

\`\`\`
brew services start ollama
\`\`\`

2. Let your phone and the hub reach it. By default Ollama only answers on \`127.0.0.1\`.

\`\`\`
launchctl setenv OLLAMA_HOST 0.0.0.0
\`\`\`

Things to watch

* Heat. With the lid closed, the keyboard deck traps heat, and running a model is heavy work. Prop it up or stand it on its edge, keep the vents clear.
* Battery. Keep it on the charger. In System Settings → Battery, turn on Optimized Charging so the battery doesn't sit at 100% around the clock.
* Long term: this holds up as a stopgap. Your saved plan is a Mac mini home server, and that's the right machine for 24/7 use.`

const now = new Date("2026-12-04T15:00:00")
const later = (min: number) => new Date(now.getTime() + min * 60_000)

function item(id: string, description: string, extra: Partial<Task> = {}): Task {
  return { id, description, stage: "list", createdAt: new Date("2026-11-01"), completed: false, lists: [], links: [], tags: [], ...extra } as Task
}

describe("reading a line", () => {
  it("knows the pasted page, with or without quotes, and leaves your own long lines", () => {
    expect(looksLikePaste(OLLAMA)).toBe(true)
    expect(readNotesAsk(`"${OLLAMA}"`)).toMatchObject({ kind: "keep", said: false })
    const dump = "I need to clean the kitchen today and I want to call my mom.\nI also need to buy eggs and I should go to the gym.\nThen I'll work on brain2 for a while, I think I'll fix the iOS app.\n- eggs\n- milk\nI'm tired but I want to get it all done before Carl gets home tonight, so I'll start now."
    expect(looksLikePaste(dump)).toBe(false)
    expect(looksLikePaste("Ingredients\n- 2 eggs\n- flour\n- milk\nSteps\n1. Mix you will need a bowl and your whisk for this part of the recipe and you should go slow\n2. Bake it in your oven, you can check it after twenty minutes or so")).toBe(false)
  })

  it("reads remember-this leads, a wait, an attach and a list", () => {
    expect(readNotesAsk(`remember this for brain2:\n${OLLAMA}`)).toMatchObject({ kind: "keep", said: true, target: "brain2" })
    expect(readNotesAsk(`save this for later\n${OLLAMA}`)).toMatchObject({ kind: "keep", said: true })
    expect(readNotesAsk("remember this")).toEqual({ kind: "wait" })
    expect(readNotesAsk("save this for later")).toEqual({ kind: "wait" })
    // "info" is BIM's own help command, and "fyi" alone says nothing to keep.
    expect(readNotesAsk("info")).toBeNull()
    expect(readNotesAsk("fyi")).toBeNull()
    expect(readNotesAsk("remember this: my gate code is 4412")).toBeNull()
    expect(readNotesAsk("attach that to Brain2")).toEqual({ kind: "attach", target: "Brain2" })
    expect(readNotesAsk("put this on the Ollama item")).toEqual({ kind: "attach", target: "Ollama" })
    expect(readNotesAsk("attach the ollama note to brain2")).toEqual({ kind: "attach", target: "brain2", source: "ollama" })
    expect(readNotesAsk("add this to to do today list")).toBeNull()
    expect(readNotesAsk("what notes have I kept?")).toEqual({ kind: "list" })
  })

  it("titles the note by the question it answers", () => {
    expect(titleOf(OLLAMA)).toBe("How can I make the ollama server run on my macbook 24/7 even when it is shut?")
  })

  it("matches the question asked later in other words", () => {
    const note = { title: titleOf(OLLAMA), text: OLLAMA }
    const q = "what were the options for keeping my mac always on?"
    expect(isQuestion(q)).toBe(true)
    expect(strongMatch(q, coverage(q, note))).toBe(true)
    for (const other of ["what time do I shower on average?", "what are my options for dinner tonight?", "how much sodium have I had this week?", "what all needs to be done for brain2"]) {
      expect(strongMatch(other, coverage(other, note)), other).toBe(false)
    }
  })

  it("reads a subject-less \"did take …\" as a told thing, and a helper verb with a subject as a question", () => {
    expect(isQuestion("did take my meds at 2")).toBe(false)
    expect(isQuestion("Did take a vitamin but I think it's only now kicking in")).toBe(false)
    expect(isQuestion("did I save the ollama note?")).toBe(true)
    expect(isQuestion("did I save the ollama note")).toBe(true)
    expect(isQuestion("is the server still on")).toBe(true)
    expect(isQuestion("did finish?")).toBe(true)
  })

  it("does not answer from a note that does not cover the line", () => {
    expect(notCovered({ text: "The paragraphs do not mention vitamins.", cites: ["P1"] })).toBe(true)
    expect(notCovered({ text: "Use launchd to keep it up.", cites: [] })).toBe(true)
    expect(notCovered({ text: "Use launchd to keep it up.", cites: ["P2"] })).toBe(false)
  })
})

describe("Notes BIMBY in chat", () => {
  beforeEach(() => {
    resetAllStores()
    resetNotesForTests()
    useBimChatStore.setState({ lines: [], busy: false })
    useTaskStore.setState({ tasks: [item("brain2", "Brain2", { type: "computer-project" }), item("ada", "Ada Lovelace")] })
  })

  it("keeps the paste as a doc, logs nothing, and offers Brain2", async () => {
    const before = useTaskStore.getState().tasks.length
    const kept = await sendToBim(OLLAMA, now, { llm: false })
    expect(kept.route).toBe("NOTES · kept · code")
    expect(kept.text).toMatch(/^Kept “How can I make the ollama server run/)
    expect(kept.text).toContain("Nothing was logged.")
    expect(kept.choices?.map((c) => c.text)).toEqual(["attach that to Brain2"])
    const notes = keptNotes()
    expect(notes).toHaveLength(1)
    expect(notes[0]!.attributes?.docsFolder).toBe(NOTES_FOLDER)
    expect(notes[0]!.attributes?.[KEPT_ATTR]).toBe("bim-chat")
    // Only the doc was added: no To Dos, intakes or plans from its lines.
    expect(useTaskStore.getState().tasks.length).toBe(before + 1)
  })

  it("answers a later question from it, in code with LLM off", async () => {
    await sendToBim(OLLAMA, now, { llm: false })
    resetNotesForTests() // a new session: nothing "just said"
    const a = await sendToBim("what were the options for keeping my mac always on?", later(120), { llm: false })
    expect(a.route).toBe("NOTES · answer · code")
    expect(a.text).toMatch(/Option A|clamshell/i)
    expect(a.text).toMatch(/From your note “How can I make the ollama server run .*”, kept Dec 4\./)
    expect(a.evidence?.[0]).toMatch(/^Note: How can I make/)
  })

  it("takes a follow-up that leans on the note just used", async () => {
    await sendToBim(OLLAMA, now, { llm: false })
    await sendToBim("what were the options for keeping my mac always on?", later(1), { llm: false })
    const b = await sendToBim("how do I undo option b?", later(2), { llm: false })
    expect(b.route).toBe("NOTES · answer · code")
    expect(b.text).toContain("disablesleep")
  })

  it("attaches the note to Brain2: on its Notes, and the doc links to it", async () => {
    await sendToBim(OLLAMA, now, { llm: false })
    const a = await sendToBim("attach that to Brain2", later(1), { llm: false })
    expect(a.route).toBe("NOTES · attached · code")
    const brain2 = useTaskStore.getState().tasks.find((t) => t.id === "brain2")!
    expect(brain2.noteLog?.at(-1)?.text).toMatch(/^How can I make the ollama server run[\s\S]*sudo pmset -a disablesleep 1/)
    const doc = keptNotes()[0]!
    expect(doc.links?.some((l) => l.targetId === "brain2" && l.relation === "about")).toBe(true)
  })

  it("keeps and attaches at once when the lead names the item", async () => {
    const a = await sendToBim(`remember this for brain2:\n${OLLAMA}`, now, { llm: false })
    expect(a.route).toBe("NOTES · kept + attached · code")
    expect(useTaskStore.getState().tasks.find((t) => t.id === "brain2")!.noteLog).toHaveLength(1)
  })

  it("waits for the paste after a bare remember this", async () => {
    const w = await sendToBim("remember this", now, { llm: false })
    expect(w.route).toBe("NOTES · waiting · code")
    const k = await sendToBim(OLLAMA, later(1), { llm: false })
    expect(k.route).toMatch(/^NOTES · kept/)
  })

  it("leaves unrelated questions and lines to their lanes", async () => {
    await sendToBim(OLLAMA, now, { llm: false })
    resetNotesForTests()
    const q = await sendToBim("who is ada lovelace?", later(60), { llm: false })
    expect(q.route ?? "").not.toMatch(/^NOTES/)
    const add = await sendToBim("add eggs to the grocery list", later(61), { llm: false })
    expect(add.route ?? "").not.toMatch(/^NOTES/)
  })

  it("lists and forgets kept notes, and the doc stays", async () => {
    await sendToBim(OLLAMA, now, { llm: false })
    const list = await sendToBim("what notes have I kept?", later(1), { llm: false })
    expect(list.text).toContain("Kept notes (1)")
    const f = await sendToBim("forget the note about ollama", later(2), { llm: false })
    expect(f.route).toBe("NOTES · forgot · code")
    expect(keptNotes()).toHaveLength(0)
    expect(useTaskStore.getState().tasks.some((t) => itemTitle(t).startsWith("How can I make the ollama"))).toBe(true)
  })
})

/** Opt-in, against the local model: `NOTES_LIVE=1 npx vitest run lib/notes-bimby`. Prints the answer and its time. */
describe.skipIf(process.env.NOTES_LIVE !== "1")("live: the main chat model answers from the kept note", () => {
  it("says the options in its own words", async () => {
    resetAllStores()
    resetNotesForTests()
    useTaskStore.setState({ tasks: [] })
    await sendToBim(OLLAMA, now, { llm: false })
    resetNotesForTests()
    const t0 = Date.now()
    const a = await sendToBim("what were the options for keeping my mac always on?", later(120), { llm: true })
    console.log(`${a.route} · ${Date.now() - t0} ms\n${a.text}\n${(a.evidence ?? []).join("\n")}`)
    expect(a.route).toMatch(/^NOTES · answer · /)
    expect(a.text).toMatch(/clamshell/i)
  }, 180_000)
})

describe("readNotAbout", () => {
  it("reads what a note is not about, and what it is about", async () => {
    const { readNotAbout } = await import("./read")
    expect(readNotAbout("that's not even brain2 that's a different operation/project, the tide clock app which is a totally separate thing")).toEqual({ notAbout: "brain2", about: "tide clock app" })
    expect(readNotAbout("no, that's not the lighthouse film, it's about tide clock")).toEqual({ notAbout: "lighthouse film", about: "tide clock" })
    expect(readNotAbout("that's not right?")).toBeNull()
  })
})
