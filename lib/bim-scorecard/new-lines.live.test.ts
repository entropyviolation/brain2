/**
 * Opt-in: pull the person's BIM chat lines that no line set holds yet into a draft file to label.
 * Run it with `npm run bim:new-lines` (`scripts/bim-new-lines.mjs`), or by hand:
 *
 *   BIM_NEW_LINES=1 BIM_NEW_LINES_SINCE=2026-11-21 npx vitest run lib/bim-scorecard/new-lines.live.test.ts
 *
 * Reads, never writes: the hub's synced chats (`data/private/bim-chats.json`, Mac and iPhone), then the older
 * exports in `data/bim-log-export/` (the text transcripts and `bim-chat.jsonl`), the first source winning a line
 * two of them hold. Then every other user's synced chats (`data/users/<id>/private/bim-chats.json`), each draft
 * tagged with `user`. Each draft whose turn `lib/bim-health/flags.mjs` flags carries `flags`. The file stays in chat order, so one chat is read whole. A flag is a hint, not a filter. Known lines: `real-lines.labelled.jsonl` and every `data/bim-test-sets/*.jsonl`.
 * Out: `data/bim-test-sets/drafts/<date>-new-lines.jsonl` (gitignored). A draft has BIM's reply and blank
 * `expectedLane` / `expectedAction`; once they are filled, move the rows into a set to run them.
 */

import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { fromChatRows, fromSyncedChats, mergeSources, parseTranscriptText } from "@/lib/verdict-replay/transcript"
import { flagTurns } from "@/lib/bim-health/flags.mjs"
import { chatOrder } from "./loop"
import { chatsTouched, convoDrafts, newLines, type ConvoDraft, type DraftLine } from "./new-lines"

const live = process.env.BIM_NEW_LINES === "1"
const SINCE = process.env.BIM_NEW_LINES_SINCE ?? "2026-11-21"
const SYNCED = "data/private/bim-chats.json"
const EXPORT = "data/bim-log-export"
const SETS = "data/bim-test-sets"

const jsonl = (file: string) =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter((l) => l.trim())
        .flatMap((l) => {
          try {
            return [JSON.parse(l) as Record<string, unknown>]
          } catch {
            return []
          }
        })
    : []

describe.skipIf(!live)("BIM new lines (live, opt-in)", () => {
  it("writes the lines no set holds yet to a draft file", () => {
    const synced = fs.existsSync(SYNCED) ? fromSyncedChats(JSON.parse(fs.readFileSync(SYNCED, "utf8"))) : []
    const texts = fs
      .readdirSync(EXPORT)
      .filter((f) => /transcript.*\.txt$/.test(f))
      .sort()
      .flatMap((f) => parseTranscriptText(fs.readFileSync(path.join(EXPORT, f), "utf8"), { fallbackYear: Number(/(\d{4})-/.exec(f)?.[1]) || undefined }))
    const rows = fromChatRows(jsonl(path.join(EXPORT, "bim-chat.jsonl")))
    const msgs = mergeSources(synced, texts, rows)
    const setFiles = fs.existsSync(SETS) ? fs.readdirSync(SETS).filter((f) => f.endsWith(".jsonl")).map((f) => path.join(SETS, f)) : []
    const known = [path.join(EXPORT, "real-lines.labelled.jsonl"), ...setFiles].flatMap((f) => jsonl(f).map((r) => String(r.text ?? "")))
    const since = Date.parse(SINCE)
    const flagsOf = (hub: unknown) => {
      const map = new Map<string, string[]>()
      for (const f of flagTurns(hub)) map.set(`${Date.parse(f.at)}|${f.text}`, f.reasons)
      return map
    }
    const tag = (list: DraftLine[], flags: Map<string, string[]>, user: string) =>
      list.map((d) => {
        const reasons = flags.get(`${Date.parse(d.ts)}|${d.text}`)
        return { ...d, user, ...(reasons?.length ? { flags: reasons } : {}) }
      })
    const ownerHub = fs.existsSync(SYNCED) ? JSON.parse(fs.readFileSync(SYNCED, "utf8")) : null
    let drafts: DraftLine[] = tag(newLines(chatsTouched(msgs, since), { since: 0, known, source: "bim-chat-synced" }), flagsOf(ownerHub), "1")
    const usersDir = "data/users"
    for (const id of fs.existsSync(usersDir) ? fs.readdirSync(usersDir).filter((n) => /^[a-z0-9-]{1,32}$/.test(n)) : []) {
      const file = path.join(usersDir, id, "private", "bim-chats.json")
      if (!fs.existsSync(file)) continue
      const hub = JSON.parse(fs.readFileSync(file, "utf8"))
      const mine = newLines(chatsTouched(fromSyncedChats(hub), since), { since: 0, known: [...known, ...drafts.map((d) => d.text)], source: `bim-chat-user-${id}` })
      drafts = drafts.concat(tag(mine, flagsOf(hub), id))
    }
    drafts = chatOrder(drafts)
    // Conversations: a line that leans on the one before, with the turns before it (`convoDrafts`).
    const flagIn = (flags: Map<string, string[]>) => (m: { at: number; text: string }) => flags.get(`${m.at}|${m.text}`)
    let convos: ConvoDraft[] = convoDrafts(msgs, { since, source: "bim-chat-synced", user: "1", flagsOf: flagIn(flagsOf(ownerHub)) })
    for (const id of fs.existsSync(usersDir) ? fs.readdirSync(usersDir).filter((n) => /^[a-z0-9-]{1,32}$/.test(n)) : []) {
      const file = path.join(usersDir, id, "private", "bim-chats.json")
      if (!fs.existsSync(file)) continue
      const hub = JSON.parse(fs.readFileSync(file, "utf8"))
      convos = convos.concat(convoDrafts(fromSyncedChats(hub), { since, source: `bim-chat-user-${id}`, user: id, flagsOf: flagIn(flagsOf(hub)) }))
    }
    const convoOut = path.join(SETS, "drafts", `${new Date().toISOString().slice(0, 10)}-convos.jsonl`)
    fs.mkdirSync(path.dirname(convoOut), { recursive: true })
    fs.writeFileSync(convoOut, convos.map((d) => JSON.stringify(d)).join("\n") + (convos.length ? "\n" : ""))
    process.stdout.write(`${convos.length} conversations drafted → ${convoOut}\n`)
    const out = path.join(SETS, "drafts", `${new Date().toISOString().slice(0, 10)}-new-lines.jsonl`)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, drafts.map((d) => JSON.stringify(d)).join("\n") + (drafts.length ? "\n" : ""))
    process.stdout.write(`\n${drafts.length} new lines (${drafts.filter((d) => d.flags).length} flagged) since ${SINCE} (synced ${synced.length}, text ${texts.length}, jsonl ${rows.length} messages; ${known.length} known) → ${out}\n`)
    expect(drafts.length).toBeGreaterThanOrEqual(0)
  })
})
