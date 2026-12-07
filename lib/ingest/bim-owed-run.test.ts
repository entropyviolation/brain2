/**
 * lib/ingest/bim-owed-run.test.ts — the Text-back BIMBY's door: the owed list and "already texted X"
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const ls = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => ls.get(k) ?? null,
  setItem: (k: string, v: string) => void ls.set(k, String(v)),
  removeItem: (k: string) => void ls.delete(k),
  clear: () => ls.clear(),
  key: (i: number) => [...ls.keys()][i] ?? null,
  get length() {
    return ls.size
  },
})

// The hub's texts are network I/O.
const hub = vi.hoisted(() => ({ rows: null as unknown[] | null, fail: false }))
vi.mock("@/lib/bim-flow/texts-client", () => ({
  loadTexts: async () => {
    if (hub.fail) throw new Error("hub down")
    return hub.rows
  },
}))
vi.mock("@/lib/phone-device", async (orig) => ({ ...(await orig<object>()), isPhoneWebStorage: () => false }))

import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { OWED_LIST_KEY, tryOwed } from "./bim-owed-run"

const NOW = new Date(2026, 9, 14, 16, 0, 0)
const ANSWERED_KEY = "bimchat-texted-back"

function todo(id: string, title: string, over: Partial<Task> = {}): Task {
  return { id, title, description: title, type: "task", stage: "clarified", createdAt: new Date(2026, 9, 1), completed: false, lists: [], ...over } as Task
}
const byId = (id: string) => useTaskStore.getState().tasks.find((t) => t.id === id)!
const row = (over: Record<string, unknown>) => ({
  thread: "t1",
  who: "Carl Jung",
  handle: "+15555550100",
  dir: "in",
  at: new Date(2026, 9, 14, 12, 0).toISOString(),
  text: "are we still on for friday?",
  ...over,
})

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
  hub.rows = null
  hub.fail = false
})

describe("tryOwed: the ask", () => {
  it("an unrelated line is null", async () => {
    expect(await tryOwed("what is for dinner", NOW)).toBeNull()
  })

  it("nobody waiting, texts reached", async () => {
    hub.rows = []
    const r = (await tryOwed("who do I need to text back?", NOW))!
    expect(r.text).toBe("Nobody is waiting on a text from you in the last 14 days, and no to-do says to text someone back.")
    expect(r.route).toMatch(/^TEXT-BACK · code · \d+\.\ds$/)
    expect(r.evidence).toBeUndefined()
    expect(JSON.parse(localStorage.getItem(OWED_LIST_KEY)!)).toEqual({ at: NOW.getTime(), who: [] })
  })

  it("the hub failing reads to-dos only", async () => {
    hub.fail = true
    useTaskStore.setState({ tasks: [todo("t1", "text Marilyn back")] })
    const r = (await tryOwed("who do I need to text back?", NOW))!
    expect(r.text).toContain("1. Marilyn · to-do: text Marilyn back")
    expect(r.text).toContain("(Texts not reachable: this is from your to-dos only.)")
  })

  it("lists a waiting thread with evidence and remembers the list", async () => {
    hub.rows = [row({ dir: "out", at: new Date(2026, 9, 14, 11).toISOString(), text: "hi" }), row({})]
    useTaskStore.setState({ tasks: [todo("t1", "text Carl back"), todo("p", "Carl", { type: "person" as never })] })
    const r = (await tryOwed("who do I need to text back?", NOW))!
    expect(r.text.split("\n")[0]).toBe("You seem to need to text back Carl.")
    expect(r.text).toContain("1. Carl Jung")
    expect(r.text).toContain("waiting 4 hours")
    expect(r.text).toContain("to-do: text Carl back")
    expect(r.evidence).toHaveLength(1)
    expect(r.evidence![0]).toContain("Carl Jung")
    expect(r.evidence![0]).toContain("are we still on for friday?")
    expect(JSON.parse(localStorage.getItem(OWED_LIST_KEY)!).who).toEqual(["Carl Jung"])
  })
})

describe("tryOwed: already texted", () => {
  it("a texted line with no list and no to-do is left to the other lanes", async () => {
    expect(await tryOwed("I texted Ada Lovelace", NOW)).toBeNull()
  })

  it("checks off the matching to-do with the said time and remembers the answer", async () => {
    useTaskStore.setState({ tasks: [todo("t1", "text Carl back"), todo("t2", "text Marilyn back")] })
    const r = (await tryOwed("oh I already texted carl at 3pm", NOW))!
    expect(r.text).toBe(
      "Checked off “text Carl back”, done at 3:00 pm. Carl is off the text-back list until they text again.",
    )
    expect(byId("t1").completed).toBe(true)
    expect(byId("t2").completed).toBe(false)
    const answered = JSON.parse(localStorage.getItem(ANSWERED_KEY)!)
    expect(answered.carl).toBe(new Date(2026, 9, 14, 15, 0).toISOString())
  })

  it("a person on the last list with no to-do says nothing to check off", async () => {
    localStorage.setItem(OWED_LIST_KEY, JSON.stringify({ at: NOW.getTime() - 60_000, who: ["Carl Jung"] }))
    const r = (await tryOwed("replied to carl", NOW))!
    expect(r.text).toBe(
      "No to-do for Carl Jung, so nothing to check off. Carl Jung is off the text-back list until they text again.",
    )
    const answered = JSON.parse(localStorage.getItem(ANSWERED_KEY)!)
    expect(answered["carl jung"]).toBe(NOW.toISOString())
    expect(answered.carl).toBe(NOW.toISOString())
  })

  it("a list older than a day is not read", async () => {
    localStorage.setItem(OWED_LIST_KEY, JSON.stringify({ at: NOW.getTime() - 25 * 3_600_000, who: ["Carl Jung"] }))
    expect(await tryOwed("replied to carl", NOW)).toBeNull()
  })

  it("a malformed list or answered store reads as empty", async () => {
    localStorage.setItem(OWED_LIST_KEY, "{broken")
    localStorage.setItem(ANSWERED_KEY, "{broken")
    useTaskStore.setState({ tasks: [todo("t1", "text Carl back")] })
    const r = await tryOwed("texted carl", NOW)
    expect(r?.text).toContain("Checked off")
    expect(JSON.parse(localStorage.getItem(ANSWERED_KEY)!).carl).toBe(NOW.toISOString())
  })

  it("names one it had nothing for", async () => {
    useTaskStore.setState({ tasks: [todo("t1", "text Carl back")] })
    const r = (await tryOwed("texted carl and ada", NOW))!
    expect(r.text).toContain("Checked off “text Carl back”.")
    expect(r.text).toContain("Carl, Ada are off the text-back list")
    expect(r.text.endsWith("I had nothing for ada.")).toBe(true)
  })

  it("done and person rows are not to-dos", async () => {
    useTaskStore.setState({
      tasks: [todo("t1", "text Carl back", { completed: true }), todo("p", "text Carl back", { type: "person" as never })],
    })
    expect(await tryOwed("texted carl", NOW)).toBeNull()
  })
})
