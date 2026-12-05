/**
 * lib/phone-feed/store.mjs — What BIM wants on the phone's lock screen, kept on the Mac
 *
 * One small file, `data/private/phone-feed.json` (gitignored). The hub writes a notice when BIM or a BIMBY
 * speaks first: a due Reminder, the Coach BIMBY's brief, or any `POST /api/phone-feed`. The iPhone app polls
 * `GET /api/phone-feed?after=<id>` from native code (`ios/App/App/NotifyPlugin.swift`) and shows each new
 * notice as an iOS notification, with the app open or closed.
 *
 * - Ids count up. The last 200 notices are kept.
 * - A notice with a `key` already kept is not written twice (a reminder occurrence is one key).
 * - A poll with no `after` gets no backlog, only `last`: a phone that just paired is not flooded.
 * - An `after` past `last` (the file was reset) gets nothing and the new `last`, so the phone catches up.
 *
 * Node only. Served by `/api/phone-feed` in `scripts/persist-api.mjs`.
 */
import fs from "node:fs"
import path from "node:path"

export const PHONE_FEED_KEEP = 200
export const PHONE_FEED_KINDS = ["bim", "reminder", "coach"]
const TITLE_MAX = 120
const BODY_MAX = 1000

export function phoneFeedFile(root) {
  return process.env.BRAIN2_PHONE_FEED_FILE || path.join(root, "data", "private", "phone-feed.json")
}

/** @returns {{ last: number, notices: Array<{ id: number, key: string, kind: string, title: string, body: string, at: string }> }} */
export function readFeed(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"))
    const notices = Array.isArray(raw?.notices) ? raw.notices.filter((n) => n && Number.isInteger(n.id)) : []
    const last = Number.isInteger(raw?.last) ? raw.last : notices.reduce((m, n) => Math.max(m, n.id), 0)
    return { last, notices }
  } catch {
    return { last: 0, notices: [] }
  }
}

function writeFeed(file, feed) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(feed))
  fs.renameSync(tmp, file)
}

function clip(text, max) {
  const s = String(text ?? "").replace(/\s+\n/g, "\n").trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

/**
 * Add one notice. Returns it, or null when the shape is wrong or its key is already kept.
 * @param {string} file
 * @param {{ title?: unknown, body?: unknown, kind?: unknown, key?: unknown }} input
 * @param {Date} [now]
 */
export function pushNotice(file, input, now = new Date()) {
  const body = clip(input?.body, BODY_MAX)
  const title = clip(input?.title, TITLE_MAX) || "BIM"
  if (!body) return null
  const kind = PHONE_FEED_KINDS.includes(input?.kind) ? input.kind : "bim"
  const feed = readFeed(file)
  const id = feed.last + 1
  const key = typeof input?.key === "string" && input.key.trim() ? input.key.trim().slice(0, 200) : `${kind}-${id}`
  if (feed.notices.some((n) => n.key === key)) return null
  const notice = { id, key, kind, title, body, at: now.toISOString() }
  writeFeed(file, { last: id, notices: [...feed.notices, notice].slice(-PHONE_FEED_KEEP) })
  return notice
}

/** What a poll gets: notices after `after`, oldest first, and the newest id. */
export function readSince(file, after) {
  const feed = readFeed(file)
  if (!Number.isInteger(after) || after < 0 || after >= feed.last) return { last: feed.last, notices: [] }
  return { last: feed.last, notices: feed.notices.filter((n) => n.id > after) }
}

/** The notification id a reminder occurrence uses, on the phone's own schedule and in this feed alike. */
export function reminderNoticeKey(reminderId, occurrenceKey) {
  return `rem-${reminderId}-${occurrenceKey}`
}
