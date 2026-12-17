#!/usr/bin/env node
/**
 * scripts/bim-review.mjs — `npm run bim:review`: the periodic Claude review of every BIM and BIMBY message.
 *
 *   npm run bim:review                      write a digest of every turn since the last finished review
 *   npm run bim:review -- --since 2026-12-01   … since that day instead
 *   npm run bim:review -- --add <file.json>  merge review suggestions (an array, see below) into suggestions.json
 *   npm run bim:review -- --done             move the cursor to the newest turn the digest held
 *
 * The digest is `data/bim-review/<day>/digest.md`: per user, per chat, each line the person said and every reply
 * BIM or a BIMBY gave (the route chip names which), with the turn's status and any flags from `bim-health`, plus
 * the item expert threads and the other side BIMBY threads (operation, doc, topic). A scheduled Claude Code task (`brain2-bim-review`) reads it and the code, and writes
 * suggestions of kind `review`: a rewrite of a prompt, a lane, a BIMBY's reply, a router rule. The person queues
 * the ones to make on the admin dashboard's Suggestions page; `brain2-bim-fixes` makes each on its own branch.
 *
 * A review suggestion (for --add): `{ slug, title, detail, area?, users?, lines?: [{ user, ts, text, reply }] }`.
 * `slug` is kebab-case and stable: the same idea found again updates its suggestion instead of adding one.
 *
 * Everything it writes is under gitignored `data/`. See `lib/bim-scorecard/README.md` § The review loop.
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
process.chdir(ROOT)
const DATA = "data"
const DIR = path.join(DATA, "bim-review")
const STATE = path.join(DIR, "state.json")
const SUGGESTIONS = path.join(DATA, "bim-loop", "suggestions.json")

const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? "" : args[i + 1] || ""
}
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return fallback
  }
}
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 1))
  fs.renameSync(`${file}.tmp`, file)
}
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const state = readJson(STATE, {})
const day = localDay()

if (args.includes("--done")) {
  if (!state.pendingUntil) {
    console.error("[bim-review] no digest waiting; run npm run bim:review first")
    process.exit(1)
  }
  writeJson(STATE, { lastReviewedAt: state.pendingUntil, lastReviewDay: day, reviews: (state.reviews ?? 0) + 1 })
  console.log(`[bim-review] cursor → ${state.pendingUntil}`)
  process.exit(0)
}

if (args.includes("--add")) {
  const file = opt("--add")
  const fresh = readJson(file, null)
  if (!Array.isArray(fresh)) {
    console.error(`[bim-review] ${file} must hold a JSON array of suggestions`)
    process.exit(2)
  }
  const list = readJson(SUGGESTIONS, [])
  const now = new Date().toISOString()
  let added = 0
  let updated = 0
  for (const r of fresh) {
    const slug = String(r.slug || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)
    if (!slug || !r.title || !r.detail) {
      console.error(`[bim-review] skipped a suggestion without slug, title or detail: ${JSON.stringify(r).slice(0, 120)}`)
      continue
    }
    const lines = (Array.isArray(r.lines) ? r.lines : []).slice(0, 20).map((l) => ({ user: l.user, ts: l.ts, text: String(l.text ?? ""), ...(l.reply ? { reply: String(l.reply) } : {}) }))
    const users = [...new Set([...(r.users ?? []), ...lines.map((l) => l.user)].filter(Boolean).map(String))]
    const id = `review|${slug}`
    const had = list.find((s) => s.id === id)
    if (had) {
      // Found again: fresh words and lines, the person's status kept (a dismissed idea stays dismissed).
      Object.assign(had, { title: r.title, detail: r.detail, ...(r.area ? { lane: r.area } : {}), users, lines: [...lines, ...(had.lines ?? [])].slice(0, 20), count: (had.count ?? 0) + lines.length, lastSeen: day })
      updated++
    } else {
      list.push({ id, kind: "review", users, ...(r.area ? { lane: r.area } : {}), title: r.title, detail: r.detail, count: lines.length, lines, firstSeen: day, lastSeen: day, status: "open", updatedAt: now })
      added++
    }
  }
  writeJson(SUGGESTIONS, list)
  console.log(`[bim-review] ${added} new, ${updated} updated → ${SUGGESTIONS}`)
  process.exit(0)
}

// The digest.
const since = opt("--since") ? new Date(`${opt("--since")}T00:00:00`).toISOString() : state.lastReviewedAt || new Date(Date.now() - 3 * 86400000).toISOString()
const accounts = readJson(path.join(DATA, "accounts.json"), { accounts: [], deviceOwnerId: "1" })
const ownerId = String(accounts.deviceOwnerId || "1")
const people = [{ id: ownerId, dir: DATA }]
try {
  for (const id of fs.readdirSync(path.join(DATA, "users"))) if (/^[a-z0-9-]{1,32}$/.test(id)) people.push({ id, dir: path.join(DATA, "users", id) })
} catch {
  /* no other users */
}

// Flags from bim-health, keyed by the person's line id.
const flags = new Map()
const h = spawnSync(process.execPath, ["scripts/bim-health.mjs", "--json"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
for (const l of (h.stdout || "").split("\n")) {
  try {
    const t = JSON.parse(l)
    if (t.lineId) flags.set(`${t.user}|${t.lineId}`, t.reasons ?? [])
  } catch {
    /* not a turn */
  }
}

const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim()
const out = [`# BIM review digest · ${day}`, "", `Turns since ${since}. YOU is the person; BIM is the reply, with the route chip naming the lane or BIMBY that answered.`, ""]
let newest = since
let turns = 0
let replies = 0
const routes = new Map()
for (const p of people) {
  const hub = readJson(path.join(p.dir, "private", "bim-chats.json"), { convos: {} })
  const chats = Object.values(hub.convos ?? {})
    .map((c) => ({ c, lines: Object.values(c.lines ?? {}).filter((l) => l.at > since).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : (a.seq ?? 0) - (b.seq ?? 0))) }))
    .filter((x) => x.lines.length)
    .sort((a, b) => (a.lines[0].at < b.lines[0].at ? -1 : 1))
  const threads = Object.entries(readJson(path.join(p.dir, "private", "item-expert-threads.json"), { threads: {} }).threads ?? {})
    .map(([item, t]) => ({ item, lines: (t.lines ?? []).filter((l) => l.at > since) }))
    .filter((x) => x.lines.length)
  const sideFile = readJson(path.join(p.dir, "private", "bimby-side-threads.json"), { threads: {} }).threads ?? {}
  const sideThreads = []
  for (const [bimby, subjects] of Object.entries(sideFile)) {
    if (!subjects || typeof subjects !== "object") continue
    for (const [subject, t] of Object.entries(subjects)) {
      const lines = (t?.lines ?? []).filter((l) => l.at > since)
      if (lines.length) sideThreads.push({ bimby, subject, lines })
    }
  }
  if (!chats.length && !threads.length && !sideThreads.length) continue
  out.push(`## User ${p.id}`, "")
  for (const { c, lines } of chats) {
    out.push(`### ${one(c.title) || c.id} (${c.origin || "chat"})`, "")
    for (const l of lines) {
      if (l.at > newest) newest = l.at
      if (l.who === "you") {
        turns++
        const f = flags.get(`${p.id}|${l.id}`)
        out.push(`- ${l.at.slice(0, 16)} YOU  ${one(l.text)}${f?.length ? `   [flagged: ${f.join(", ")}]` : ""}`)
      } else {
        replies++
        const route = one(l.route)
        if (route) routes.set(route.split(" · ")[0], (routes.get(route.split(" · ")[0]) ?? 0) + 1)
        const meta = [route && `route ${route}`, l.kind && `kind ${l.kind}`, l.status && l.status !== "ok" && `status ${l.status}`].filter(Boolean).join(" · ")
        out.push(`  ${l.who === "bim" ? "BIM" : String(l.who).toUpperCase()}  ${one(l.text)}${meta ? `   (${meta})` : ""}`)
      }
    }
    out.push("")
  }
  for (const { item, lines } of threads) {
    out.push(`### Item expert BIMBY · ${item}`, "")
    for (const l of lines) {
      if (l.at > newest) newest = l.at
      if (l.who === "you") turns++
      else replies++
      out.push(`- ${l.at.slice(0, 16)} ${l.who === "you" ? "YOU" : "BIMBY"}  ${one(l.text)}`)
    }
    out.push("")
  }
  for (const { bimby, subject, lines } of sideThreads) {
    out.push(`### ${bimby} · ${subject}`, "")
    for (const l of lines) {
      if (l.at > newest) newest = l.at
      if (l.who === "you") turns++
      else replies++
      out.push(`- ${String(l.at).slice(0, 16)} ${l.who === "you" ? "YOU" : "BIMBY"}  ${one(l.text)}`)
    }
    out.push("")
  }
}
out.splice(3, 0, `${turns} lines from people, ${replies} replies. Replies by route: ${[...routes].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", ") || "none"}.`, "")

const file = path.join(DIR, day, "digest.md")
fs.mkdirSync(path.dirname(file), { recursive: true })
fs.writeFileSync(file, out.join("\n") + "\n")
writeJson(STATE, { ...state, pendingUntil: newest, pendingDigest: file })
console.log(`[bim-review] ${turns} lines, ${replies} replies since ${since} → ${file}`)
if (!turns && !replies) console.log("[bim-review] nothing new")
