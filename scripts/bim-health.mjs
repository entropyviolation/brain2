#!/usr/bin/env node
/**
 * scripts/bim-health.mjs — `npm run bim:health`: every user's BIM turns that went wrong, and their app errors.
 *
 *   npm run bim:health                   a summary per user, then the 15 newest flagged turns each
 *   npm run bim:health -- --user 3       one user, every flagged turn
 *   npm run bim:health -- --reason undone   one reason (see REASONS in lib/bim-health/flags.mjs)
 *   npm run bim:health -- --json         the flagged turns as JSON lines, for a script or an agent
 *
 * Reads, never writes: `data/private/bim-chats.json` (the device owner) and `data/users/<id>/private/bim-chats.json`,
 * plus each `private/app-health.jsonl` (`scripts/app-health-api.mjs`). Also the whole side BIMBY chats
 * (`item-expert-threads.json`, `bimby-side-threads.json`), tagged with `bimby`. A flag on a turn is a hint.
 * The loop improves that BIMBY, not a BIM chat lane. Prints private lines to this terminal only.
 * The same view in a browser is the admin dashboard's Health page.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { flagTurns, healthSummary } from "../lib/bim-health/flags.mjs"
import { SIDE_BIMBIES, sideChatsBundle, wholeChats } from "../lib/bim-health/side-threads.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DATA = path.join(ROOT, "data")
const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? "" : args[i + 1] || ""
}
const only = opt("--user")
const reason = opt("--reason")
const json = args.includes("--json")

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return fallback
  }
}
const accounts = readJson(path.join(DATA, "accounts.json"), { accounts: [], deviceOwnerId: "1" })
const ownerId = accounts.deviceOwnerId || "1"
const nameOf = (id) => accounts.accounts?.find((a) => String(a.id) === id)?.username || `user ${id}`
const people = [{ id: ownerId, dir: DATA }]
try {
  for (const id of fs.readdirSync(path.join(DATA, "users"))) if (/^[a-z0-9-]{1,32}$/.test(id)) people.push({ id, dir: path.join(DATA, "users", id) })
} catch {
  /* no other users */
}

const cut = (s, n) => String(s ?? "").replace(/\s+/g, " ").slice(0, n)
for (const p of people.filter((p) => !only || p.id === only)) {
  const hub = readJson(path.join(p.dir, "private", "bim-chats.json"), { convos: {} })
  const flagged = flagTurns(hub).filter((f) => !reason || f.reasons.includes(reason))
  const side = wholeChats(
    sideChatsBundle({
      itemExpert: readJson(path.join(p.dir, "private", "item-expert-threads.json"), null),
      side: readJson(path.join(p.dir, "private", "bimby-side-threads.json"), null),
    }),
    reason,
  )
  if (json) {
    for (const f of flagged) process.stdout.write(`${JSON.stringify({ user: p.id, ...f })}\n`)
    for (const f of side) process.stdout.write(`${JSON.stringify({ user: p.id, bimby: f.bimby, subject: f.subject, ...f })}\n`)
    continue
  }
  const sum = healthSummary(hub)
  let errors = 0
  try {
    for (const line of fs.readFileSync(path.join(p.dir, "private", "app-health.jsonl"), "utf8").split("\n")) {
      if (line.includes('"t":"error"')) errors += JSON.parse(line).count || 1
    }
  } catch {
    /* none reported */
  }
  const reasons = Object.entries(sum.byReason).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", ")
  console.log(`\n== ${nameOf(p.id)} (user ${p.id}) · ${sum.turns} turns · ${sum.flagged} flagged · ${sum.personSignals} told us · ${errors} app errors · last ${sum.lastAt || "never"}`)
  if (reasons) console.log(`   ${reasons}`)
  if (side.length) {
    const by = new Map()
    for (const f of side) by.set(f.bimby, (by.get(f.bimby) ?? 0) + 1)
    console.log(`   side BIMBYs (whole chats): ${[...by].map(([b, n]) => `${SIDE_BIMBIES[b]?.title ?? b} ${n}`).join(", ")}`)
  }
  for (const f of flagged.slice(0, only ? flagged.length : 15)) {
    console.log(`\n   [${f.reasons.join(", ")}] ${f.at.slice(0, 16)} · ${cut(f.title, 40)}`)
    console.log(`   YOU  ${cut(f.text, 200)}`)
    console.log(`   BIM  ${cut(f.reply || "(no reply)", 200)}${f.route ? `  ⟨${cut(f.route, 80)}⟩` : ""}`)
    if (f.nextText) console.log(`   NEXT ${cut(f.nextText, 160)}`)
  }
  let lastChat = ""
  for (const f of side) {
    const key = `${f.bimby}|${f.subject}`
    if (key !== lastChat) {
      lastChat = key
      console.log(`\n   ${SIDE_BIMBIES[f.bimby]?.title ?? f.bimby} · ${cut(f.subject, 60)}`)
    }
    const mark = f.reasons?.length ? `[${f.reasons.join(", ")}] ` : ""
    console.log(`   ${mark}${f.at.slice(0, 16)} YOU  ${cut(f.text, 160)}`)
    console.log(`   ${" ".repeat(mark.length)}BIMBY  ${cut(f.reply || "(no reply)", 160)}`)
  }
}
