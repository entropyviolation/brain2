import { describe, it, expect, beforeEach } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { ingestIncoming, ingestIncomingAsync } from "./executor"
import { useIngestStore } from "./ingest-store"
import { useTaskStore } from "@/lib/task-store"
import { NOTE_TYPE_ID } from "@/lib/note-types"
import { MEDIA_QUESTION } from "./apply-media"
import type { IncomingMessage } from "./types"

const NOW = new Date(2026, 8, 21, 17, 42, 0)

function sim(text: string, extra?: Partial<IncomingMessage>): IncomingMessage {
  return {
    source: { channel: "simulate", chatId: "sim" },
    text,
    receivedAt: NOW.toISOString(),
    ...extra,
  }
}

describe("media ingest", () => {
  beforeEach(() => {
    resetAllStores()
    useIngestStore.setState({
      enabled: true,
      allowGroups: false,
      pairing: null,
      allowedChats: [],
      pendingByChat: {},
      events: [],
      lastPollAt: null,
      lastPollError: null,
      lastPollSource: null,
      shortcuts: {},
      phoneHubUrl: "",
      livePins: {},
    })
  })

  it("checks off grocery from a receipt and bumps pantry", () => {
    ingestIncoming(sim("groc milk"), NOW)
    ingestIncoming(sim("groc bread"), NOW)
    const result = ingestIncoming(
      sim("receipt:\nMILK 2% GAL          4.99\nBREAD                3.00\nTOTAL 7.99"),
      NOW,
    )
    expect(result.status).toBe("ok")
    if (result.status === "ok") {
      expect(result.kind).toBe("receipt")
      expect(result.reply).toMatch(/Got/i)
    }
    const milk = useTaskStore.getState().tasks.find((t) => t.description === "milk")
    const bread = useTaskStore.getState().tasks.find((t) => t.description === "bread")
    expect(milk?.completed).toBe(true)
    expect(bread?.completed).toBe(true)
    const pantry = useTaskStore.getState().tasks.filter((t) => t.tags?.includes("inventory"))
    expect(pantry.length).toBeGreaterThan(0)
  })

  it("asks when a receipt line is new, then inv parks it in pantry", () => {
    ingestIncoming(sim("groc milk"), NOW)
    const first = ingestIncoming(sim("receipt:\nKALE ORGANIC          2.49\nTOTAL 2.49"), NOW)
    expect(first.status).toBe("needs_clarify")
    const answer = ingestIncoming(sim("inv"), NOW)
    expect(answer.status).toBe("ok")
    const kale = useTaskStore.getState().tasks.find((t) => /kale/i.test(t.description))
    expect(kale).toBeTruthy()
    const inv = useTaskStore.getState().lists.find((list) => list.id === kale?.lists?.[0])
    expect(inv?.name).toMatch(/inventory/i)
  })

  it("parks journal text as a Docs note", () => {
    const result = ingestIncoming(sim("journal: morning pages\nwalked to the lake"), NOW)
    expect(result.status).toBe("ok")
    if (result.status === "ok") expect(result.reply).toMatch(/Docs:/)
    const doc = useTaskStore.getState().tasks.find((t) => t.type === NOTE_TYPE_ID)
    expect(doc?.description).toMatch(/morning pages/i)
    expect(doc?.attributes?.docsFolder).toBe("From phone")
  })

  it("OCRs a photo via ocrText without calling Tesseract", async () => {
    ingestIncoming(sim("groc oats"), NOW)
    const result = await ingestIncomingAsync(
      sim("receipt", {
        attachments: [{ kind: "photo", mime: "image/jpeg", name: "receipt.jpg", dataUrl: "" }],
        ocrText: "OATS               3.49\nTOTAL 3.49",
      }),
      NOW,
    )
    expect(result.status).toBe("ok")
    expect(useTaskStore.getState().tasks.find((t) => t.description === "oats")?.completed).toBe(true)
  })

  it("files a photo with no caption under its filename, and later texts stay texts", async () => {
    const filed = await ingestIncomingAsync(
      sim("", {
        attachments: [{ kind: "photo", mime: "image/jpeg", name: "shore.jpg", dataUrl: "idb:hold_test" }],
        ocrText: "a page of handwriting",
      }),
      NOW,
    )
    expect(filed.status).toBe("ok")
    expect(filed.reply ?? "").not.toContain(MEDIA_QUESTION)
    const task = useTaskStore.getState().tasks.find((t) => t.resources?.some((r) => r.name === "shore.jpg"))
    expect(task?.description).toMatch(/shore/i)
    expect(useIngestStore.getState().getPending("simulate", "sim")).toBeUndefined()

    const loc = await ingestIncomingAsync(sim("gps: Park\n37.80,-122.50", { locationUpdate: true }), NOW)
    expect(loc.reply ?? "").not.toContain(MEDIA_QUESTION)
    const note = await ingestIncomingAsync(sim("picked up the mail"), NOW)
    expect(note.status).toBe("ok")
    expect(useIngestStore.getState().getPending("simulate", "sim")).toBeUndefined()
  })

  it("names the file after the words sent with it", async () => {
    const filed = await ingestIncomingAsync(
      sim("periods of history europe", {
        attachments: [{ kind: "photo", mime: "image/jpeg", name: "IMG_4521.jpg", dataUrl: "idb:hold_eu" }],
        ocrText: "not a receipt",
      }),
      NOW,
    )
    expect(filed.status).toBe("ok")
    const task = useTaskStore.getState().tasks.find((t) => /periods of history europe/i.test(t.description ?? ""))
    expect(task?.resources?.[0]?.name).toBe("periods of history europe.jpg")
    expect(useIngestStore.getState().getPending("simulate", "sim")).toBeUndefined()
  })

  it("dumps and bumps inventory with inv", () => {
    const added = ingestIncoming(sim("inv oats"), NOW)
    expect(added.status).toBe("ok")
    const dump = ingestIncoming(sim("inv"), NOW)
    expect(dump.status).toBe("ok")
    if (dump.status === "ok") expect(dump.reply).toMatch(/oats/i)
  })
  it("files a waiting photo under its caption when the next line is about something else", async () => {
    useIngestStore.getState().setPending("simulate", "sim", {
      kind: "media",
      query: "periods of history europe",
      candidates: [],
      createdAt: NOW.toISOString(),
      mediaHold: { attachmentIds: ["idb:hold_eu"], sentAt: NOW.toISOString(), caption: "periods of history europe" },
    })
    const note = await ingestIncomingAsync(sim("picked up the mail"), NOW)
    expect(note.status).toBe("ok")
    expect(note.reply ?? "").toMatch(/mail/i)
    const task = useTaskStore.getState().tasks.find((t) => /periods of history europe/i.test(t.description ?? ""))
    expect(task?.resources?.[0]?.name).toBe("periods of history europe.jpg")
    expect(useIngestStore.getState().getPending("simulate", "sim")).toBeUndefined()
  })

  it("files a photo that was already waiting when the answer names Inbox", async () => {
    useIngestStore.getState().setPending("simulate", "sim", {
      kind: "media",
      query: "",
      candidates: [],
      createdAt: NOW.toISOString(),
      mediaHold: { attachmentIds: ["idb:hold_inbox"], sentAt: NOW.toISOString(), caption: "" },
    })
    const filed = await ingestIncomingAsync(sim("inbox: album cover inspo"), NOW)
    expect(filed.status).toBe("ok")
    const task = useTaskStore.getState().tasks.find((t) => t.description === "album cover inspo")
    expect(task?.resources?.[0]?.name).toBe("album cover inspo.jpg")
    expect(useIngestStore.getState().getPending("simulate", "sim")).toBeUndefined()
  })
})
