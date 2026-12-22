import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore, sendToBim } from "@/lib/ingest/bim-chat"
import { forgetBetweenTurns } from "@/lib/ingest/bim-chat-memory"
import { bestCommands, matchCommands, mergeCommands, SEED_COMMANDS } from "./commands.mjs"
import { cleanPaste, looksLikeShell, ownThingOf, readAddHow, readCommandAsk } from "./read"
import { resetCommandsForTests, tryCommands, undoLastCommand } from "./run"
import { knownCommands, useCommandsStore } from "./store"

const now = new Date("2026-11-21T02:27:00")
const best = (q: string) => bestCommands(SEED_COMMANDS, q).map((c) => c.id)

describe("matchCommands", () => {
  it("finds the shipped programs by the words people use", () => {
    expect(best("what is the command to launch the llm server or whatever?")).toEqual(["ollama"])
    expect(best("brain2 mobile reboot")).toEqual(["brain2-ios"])
    expect(best("what's the command to run ios app for brain2 in ios simulator?")).toEqual(["brain2-ios-sim"])
    expect(best("how do i start playlistlab")).toEqual(["playlistlab"])
    expect(best("baby animal game")).toEqual(["baby-animal-game"])
    expect(best("restart the hub")).toEqual(["phone-hub"])
  })
  it("lists a tie instead of guessing, and finds nothing for unrelated words", () => {
    expect(best("how do i run brain2").length).toBeGreaterThan(1)
    expect(matchCommands(SEED_COMMANDS, "what time does the store open")).toEqual([])
  })
  it("lets a saved row replace or hide a shipped one", () => {
    const merged = mergeCommands(SEED_COMMANDS, [{ id: "ollama", name: "Ollama", command: "ollama serve" }, { id: "playlistlab", name: "x", command: "", gone: true }])
    expect(merged.find((c) => c.id === "ollama")?.command).toBe("ollama serve")
    expect(merged.some((c) => c.id === "playlistlab")).toBe(false)
  })
})

describe("readCommandAsk", () => {
  it("reads a save with and without the command in it", () => {
    expect(readCommandAsk("remember this command which is to autodownload a folder of mp3s")).toEqual({ kind: "save", name: "autodownload a folder of mp3s" })
    expect(readCommandAsk("remember this command for playlistlab: cd ~/spotifydownloader && npm start")).toEqual({ kind: "save", name: "playlistlab", command: "cd ~/spotifydownloader && npm start" })
    expect(readCommandAsk("save command to tail the hub log\n$ tail -f ~/brain2/data/hub.log")).toEqual({ kind: "save", name: "tail the hub log", command: "tail -f ~/brain2/data/hub.log" })
    expect(readCommandAsk("the command to start the hub is npm run phone:hub")).toEqual({ kind: "save", name: "start the hub", command: "npm run phone:hub" })
    expect(readCommandAsk("remember this command: brew services restart ollama")).toEqual({ kind: "save-unnamed", command: "brew services restart ollama" })
  })
  it("reads recall, list and forget, and leaves other lines", () => {
    expect(readCommandAsk("what's the command for playlistlab?")?.kind).toBe("recall")
    expect(readCommandAsk("list my commands")).toEqual({ kind: "list" })
    expect(readCommandAsk("forget the command for playlistlab")).toEqual({ kind: "forget", words: "playlistlab" })
    expect(readCommandAsk("played guitar today")).toBeNull()
    // The run word must be in the question: "start painting" in the telling does not make "what else?" a recall.
    expect(readCommandAsk("Couldn't stop working on merch, so I haven't started painting yet. Still need to change and start painting. What else was I gonna do?")).toBeNull()
    expect(readCommandAsk("ok merch is done. how do i start the merch menu?")?.kind).toBe("recall")
    // A long dictated plan that ends in a question and says "open" is not a command question.
    expect(readCommandAsk(`Ada Lovelace just left to record with the band. ${"I want to open the app and start the work on the cds tonight. ".repeat(5)}what are my other habits?`)).toBeNull()
    expect(readCommandAsk("remember that the gate code is 4412")).toBeNull()
  })
  it("knows a shell line and cleans a paste", () => {
    expect(looksLikeShell("spotdl https://x --output ~/Music")).toBe(true)
    expect(looksLikeShell("BRAIN2_IOS_TEAM_ID=1 npm run ios:reinstall")).toBe(true)
    expect(looksLikeShell("what time is it?")).toBe(false)
    expect(cleanPaste("```bash\n$ cd ~/x\n$ npm start\n```")).toBe("cd ~/x\nnpm start")
  })
  it("leaves a clock question for chat, not a command recall", () => {
    expect(readCommandAsk("what time does the raw open?")).toBeNull()
    expect(readCommandAsk("when does the store close?")).toBeNull()
  })
  it("leaves open as a describing word, and questions about your own day", () => {
    expect(readCommandAsk("what's still open on my list?")).toBeNull()
    expect(readCommandAsk("which loops are open?")).toBeNull()
    expect(readCommandAsk("is the cafe open late?")).toBeNull()
    expect(readCommandAsk("what open questions do I have?")).toBeNull()
    expect(readCommandAsk("what did I start today?")).toBeNull()
    expect(readCommandAsk("how did my morning go, did I open anything?")).toBeNull()
    expect(readCommandAsk("what did I do yesterday?")).toBeNull()
    expect(readCommandAsk("how do I open the hub?")?.kind).toBe("recall")
    expect(readCommandAsk("how do i start the merch menu?")?.kind).toBe("recall")
  })
})

describe("Commands BIMBY in chat", () => {
  beforeEach(() => {
    resetAllStores()
    resetCommandsForTests()
    useCommandsStore.setState({ saved: [] })
    useBimChatStore.setState({ lines: [], busy: false })
    forgetBetweenTurns()
  })

  it("asks for the paste, keeps it word for word, and says it back", () => {
    expect(tryCommands("remember this command which is to autodownload a folder of mp3s", now)?.route).toBe("COMMANDS · waiting · code")
    const saved = tryCommands('spotdl "https://open.spotify.com/playlist/abc" --output ~/Music/{title}', now)
    expect(saved?.route).toBe("COMMANDS · saved · code")
    expect(useCommandsStore.getState().saved[0]).toMatchObject({ id: "autodownload-folder-mp3s", command: 'spotdl "https://open.spotify.com/playlist/abc" --output ~/Music/{title}' })
    expect(tryCommands("what's the command to autodownload mp3s?", now)?.text).toContain('spotdl "https://open.spotify.com/playlist/abc"')
  })

  it("names an unnamed command from the next line, and cancel drops a wait", () => {
    tryCommands("remember this command: brew services restart ollama", now)
    expect(tryCommands("restart ollama quickly", now)?.route).toBe("COMMANDS · saved · code")
    tryCommands("remember this command to back up the vault", now)
    expect(tryCommands("cancel", now)?.text).toBe("Okay, nothing saved.")
    expect(useCommandsStore.getState().saved).toHaveLength(1)
  })

  it("lets a new question through while waiting for a paste", () => {
    tryCommands("remember this command to back up the vault", now)
    expect(tryCommands("what did marilyn last say to me?", now)).toBeNull()
  })

  it("lets a sentence through while waiting for a paste, and still keeps a short command of your own", () => {
    tryCommands("remember this command to back up the vault", now)
    expect(tryCommands("list everyone I know", now)).toBeNull()
    expect(tryCommands("cd3d", now)?.route).toBeUndefined()
    tryCommands("remember this command to view the art in 3d", now)
    expect(tryCommands("cd3d", now)?.route).toBe("COMMANDS · saved · code")
    tryCommands("remember this command to run the sorter", now)
    expect(tryCommands("cd photo-sorter chmod +x run.sh ./run.sh", now)?.route).toBe("COMMANDS · saved · code")
  })

  it("lets an instruction to BIM through while waiting for a paste, instead of saving it as the command", () => {
    tryCommands("remember this command to back up the vault", now)
    expect(tryCommands("google it", now)).toBeNull()
    expect(useCommandsStore.getState().saved).toHaveLength(0)
  })

  it("undoes the last save and the last forget", () => {
    tryCommands("remember this command to back up the vault", now)
    tryCommands("cd ~/vault && tar czf backup.tgz .", now)
    expect(knownCommands().some((c) => c.id === "back-up-vault")).toBe(true)
    expect(undoLastCommand(now)).toBe("Undone: Back up the vault.")
    expect(knownCommands().some((c) => c.id === "back-up-vault")).toBe(false)

    tryCommands("forget the command for playlistlab", now)
    expect(knownCommands().some((c) => c.id === "playlistlab")).toBe(false)
    expect(undoLastCommand(now)).toBe("Undone: PlaylistLab.")
    expect(knownCommands().some((c) => c.id === "playlistlab")).toBe(true)
  })

  it("takes back the command just saved when you say undo, LLM off", async () => {
    await sendToBim("remember this command to back up the vault", now, { llm: false })
    await sendToBim("cd ~/vault && tar czf backup.tgz .", now, { llm: false })
    expect(knownCommands().some((c) => c.id === "back-up-vault")).toBe(true)
    const undone = await sendToBim("undo", now, { llm: false })
    expect(undone.route).toBe("CORRECT · code")
    expect(undone.text).toBe("Undone: Back up the vault.")
    expect(knownCommands().some((c) => c.id === "back-up-vault")).toBe(false)
  })

  it("forgets one, shipped or saved", () => {
    tryCommands("forget the command for playlistlab", now)
    expect(knownCommands().some((c) => c.id === "playlistlab")).toBe(false)
  })

  it("is the lane that answers in BIM chat, LLM off", async () => {
    const line = await sendToBim("what is the command to launch the llm server or whatever?", now)
    expect(line.route).toBe("COMMANDS · recall · code")
    expect(line.text).toContain("brew services restart ollama")
  })

  it("says the Simulator command, not the iPhone reinstall, when the line names the simulator", async () => {
    const line = await sendToBim("what's the command to run ios app for brain2 in ios simulator?", now)
    expect(line.route).toBe("COMMANDS · recall · code")
    expect(line.text).toContain("npm run mobile:ios")
    expect(line.text).not.toContain("ios:reinstall")
  })
})

describe("a command BIM does not know (2026-11-29: the stem sampler line was logged)", () => {
  beforeEach(() => {
    resetAllStores()
    resetCommandsForTests()
    useBimChatStore.setState({ lines: [], busy: false })
    forgetBetweenTurns()
  })

  it("names your program and leaves a general terminal question", () => {
    expect(ownThingOf("what is the cmd for running stem sampler")).toBe("run stem sampler")
    expect(ownThingOf("whats the command to start the backup?")).toBe("start the backup")
    expect(ownThingOf("how do I launch stem sampler again?")).toBe("launch stem sampler")
    expect(ownThingOf("what's the command to unzip a file?")).toBeNull()
  })

  it("says it does not know, asks, keeps the paste, and answers next time, LLM off", async () => {
    const asked = await sendToBim("what is the cmd for running stem sampler", new Date(), { llm: false })
    expect(asked.route).toBe("COMMANDS · ask back · code")
    expect(asked.text).toMatch(/^I don't know the command to run stem sampler yet/)
    const saved = await sendToBim("cd ~/StemSampler && npm run dev", new Date(), { llm: false })
    expect(saved.text).toMatch(/^Saved: Run stem sampler\./)
    const again = await sendToBim("how do I run stem sampler?", new Date(), { llm: false })
    expect(again.route).toBe("COMMANDS · recall · code")
    expect(again.text).toContain("cd ~/StemSampler && npm run dev")
  })

  it("\"I don't know\" or cancel keeps nothing; a general question is not asked back", () => {
    const now = new Date()
    expect(tryCommands("what's the command to start the backup", now)?.route).toBe("COMMANDS · ask back · code")
    expect(tryCommands("idk", now)?.text).toBe("Okay, nothing saved.")
    expect(knownCommands().some((c) => /backup/i.test(c.name))).toBe(false)
    expect(tryCommands("what's the command to unzip a file?", now)).toBeNull()
  })
})

describe("add into here how to run X and also Y (2026-12-05 loop)", () => {
  it("reads every thing to run, and drops a bracket aside that never closes", () => {
    expect(readAddHow("add into here how to run screenshot reel and also cd3d (cd3d is stumping me rn because i need it for viewing changes (got it")).toEqual({ names: ["run screenshot reel", "run cd3d"] })
    expect(readAddHow("put in here how to launch the merch server")).toEqual({ names: ["launch merch server"] })
    expect(readAddHow("add this to the grocery list")).toBeNull()
  })
  it("asks for each command in turn and keeps both", () => {
    const now = new Date(2026, 11, 5, 11, 23)
    expect(tryCommands("add into here how to run screenshot reel and also cd3d", now)?.text).toMatch(/Run screenshot reel[\s\S]*Then Run cd3d/i)
    const first = tryCommands("npm run screenshot:reel", now)
    expect(first?.text).toMatch(/Next: Run cd3d/i)
    tryCommands("npm run cd3d", now)
    expect(tryCommands("what's the command to run cd3d?", now)?.text).toContain("npm run cd3d")
  })
})
