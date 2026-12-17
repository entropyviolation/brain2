/**
 * Always-on Telegram + persist hub. Answers grocery reads while the laptop is
 * closed, as long as *this* process stays up (NAS, VPS, or a Mac that never sleeps).
 *
 *   npm run phone:hub
 *
 * Token: gitignored `.env.local` / BRAIN2_TELEGRAM_BOT_TOKEN
 * Poll is the default. Webhook: BRAIN2_TELEGRAM_WEBHOOK=https://host/telegram/webhook
 * Port (persist + webhook): BRAIN2_PHONE_HUB_PORT=8787
 * Capture box (Oracle VM keeps sealed texts, this drains them): BRAIN2_CAPTURE_BOX_URL + BRAIN2_CAPTURE_TOKEN
 * Drain extras: BRAIN2_DRAIN_STALE_MINUTES (default 30; older texts get a "(from 3h ago)" reply line),
 *   BRAIN2_DRAIN_HEALTHCHECK_URL (pinged <= 1/min after a good fetch, `/fail` on fetch or decrypt errors)
 * Vault API token (set on any public host): BRAIN2_PHONE_HUB_TOKEN
 * Scan door (bearer required even when the vault routes are open): POST /api/scan
 * Tag list for the phone reader: GET /api/nfc/tags (same bearer)
 * BIM chats from the iPhone app: GET/POST /api/bim-chats (same file as the window server)
 * iPhone location, once the app has saved the relay: POST /api/location-upload
 *   (sealed). The hub drains data/location-inbox.jsonl into Location rows.
 *   A two-day gap in Location and Health, while the Mac is still filing, notifies.
 *
 * Desktop Electron yields when data/phone-hub-status.json is fresh so Telegram
 * is not consumed twice. Push the vault from Settings → Sync vault.
 *
 * See docs/MESSAGE_INGEST.md.
 */
import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync, existsSync, watch, mkdirSync, statSync } from "node:fs"
import { createServer, type IncomingMessage as HttpRequest, type ServerResponse } from "node:http"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { dumpLocalStorage, fillLocalStorage, installPhoneHubGlobals } from "./phone-hub-polyfill.mjs"
import { handlePersistApi, mergeSharedPersistItems, readSharedPersist } from "./persist-api.mjs"
import { handleBimChatsApi } from "./bim-chats-api.mjs"
import { currentUser, hubServesRequest, runAsUser } from "./user-scope.mjs"
import { deviceOwnerId, sessionAccount } from "./accounts.mjs"
import { open as openSealed } from "./sealed-box.mjs"
import { hydrateTelegramUpdate } from "./telegram-file.mjs"
import { flushScheduledPersist } from "../lib/persist-storage"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { tokensEqual, hubRequestAuthorized, isGatedHubPath, scanDoorAuthorized } from "../lib/ingest/hub-auth"
import { createChatQueue } from "../lib/ingest/chat-queue"
import { advanceConfirmedOffset } from "../lib/ingest/confirm-updates"
import { createDeferredAlbum } from "../lib/ingest/deferred-album"
import { compareSentOrder } from "../lib/ingest/message-time"
import { createDrainHeartbeat } from "../lib/ingest/drain-heartbeat"
import { drainStaleMinutes, prefixStaleReply, staleReplyNote } from "../lib/ingest/drain-stale"
import {
  allowedUpdatesParam,
  callbackQueryToIncoming,
  commandMenuRegistration,
} from "../lib/ingest/telegram-ui.mjs"
import type { IngestTransport } from "../lib/ingest/deliver-reply"
import type { IncomingTelegramPayload } from "../lib/ingest/telegram-bridge"
import { brain2Env, brain2EnvLine } from "../lib/brain2-env.mjs"
import { stripSecretSpans } from "../lib/secrets"

type ExecutorModule = typeof import("../lib/ingest/executor")
type HydratedStore = {
  persist?: {
    hasHydrated?: () => boolean
    onFinishHydration: (fn: () => void) => unknown
    rehydrate?: () => Promise<void> | void
  }
}
type TelegramUpdate = { update_id?: number; callback_query?: { id?: string } }
type PollRow = { update: TelegramUpdate; payload: IncomingTelegramPayload | null; failed: boolean }

installPhoneHubGlobals()

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const STATUS_FILE = join(ROOT, "data", "phone-hub-status.json")
const OFFSET_FILE = join(ROOT, "data", "telegram-offset.json")
const PHONE_SYNC_MS = Math.max(15, Number(brain2Env("PHONE_SYNC_SECONDS")) || 60) * 1000
/** Let gitignored .env.local / .env supply any BRAIN2_* or COGS_* setting the shell did not. */
function loadEnvFiles() {
  for (const name of [".env.local", ".env"]) {
    const file = join(ROOT, name)
    if (!existsSync(file)) continue
    try {
      for (const row of readFileSync(file, "utf8").split(/\r?\n/)) {
        const m = /^\s*((?:BRAIN2|COGS)_[A-Z0-9_]+)\s*=\s*(.*)$/.exec(row)
        if (!m || process.env[m[1]!] !== undefined) continue
        const value = m[2]!.trim().replace(/^["']|["']$/g, "")
        if (value) process.env[m[1]!] = value
      }
    } catch {
      /* ignore */
    }
  }
}
loadEnvFiles()

const PORT = Number(brain2Env("PHONE_HUB_PORT") || 8787)
const WEBHOOK = String(brain2Env("TELEGRAM_WEBHOOK") || "").trim()
/** Bearer token for the vault API. Empty = open (localhost only!). */
const HUB_TOKEN = String(brain2Env("PHONE_HUB_TOKEN") || "").trim()
/** Capture-box mode: pull sealed updates from the Oracle VM instead of polling Telegram. */
const CAPTURE_URL = String(brain2Env("CAPTURE_BOX_URL") || "").trim().replace(/\/+$/, "")
const CAPTURE_TOKEN = String(brain2Env("CAPTURE_TOKEN") || "").trim()
const CAPTURE_KEY_FILE =
  String(brain2Env("CAPTURE_PRIVATE_KEY_FILE") || "").trim() || join(homedir(), ".brain2", "capture-private.key")
const CAPTURE_STATE_FILE = join(ROOT, "data", "capture-drain.json")
const DRAIN_STALE_MINUTES = drainStaleMinutes(brain2Env("DRAIN_STALE_MINUTES"))
const DRAIN_HEALTHCHECK_URL = String(brain2Env("DRAIN_HEALTHCHECK_URL") || "").trim()
const WEBHOOK_SECRET = String(brain2Env("TELEGRAM_WEBHOOK_SECRET") || "").trim()

function tokenFromEnvFiles() {
  const fromEnv = String(brain2Env("TELEGRAM_BOT_TOKEN") || "").trim()
  if (fromEnv) return fromEnv
  for (const name of [".env.local", ".env"]) {
    const file = join(ROOT, name)
    if (!existsSync(file)) continue
    try {
      const value = brain2EnvLine(readFileSync(file, "utf8"), "TELEGRAM_BOT_TOKEN")
      if (value) return value
    } catch {
      /* ignore */
    }
  }
  return ""
}

const TOKEN = tokenFromEnvFiles()
if (!TOKEN) {
  console.error("[phone-hub] Set BRAIN2_TELEGRAM_BOT_TOKEN or gitignored .env.local")
  process.exit(1)
}

let offset = 0
try {
  offset = Number(JSON.parse(readFileSync(OFFSET_FILE, "utf8")).offset) || 0
} catch {
  offset = 0
}

let ingestIncomingAsync: ExecutorModule["ingestIncomingAsync"]
let dropLocationDuringRitual: ExecutorModule["dropLocationDuringRitual"] | undefined
let deliverIngestReply: typeof import("../lib/ingest/deliver-reply")["deliverIngestReply"]
let incomingFromTelegram: typeof import("../lib/ingest/telegram-bridge")["incomingFromTelegram"]
let telegramFollowUp: typeof import("../lib/ingest/telegram-llm")["telegramFollowUp"] | undefined
/** The Coach BIMBY on Telegram: reminders, memory of you and coaching, read before the executor (`lib/coach-bimby/apply.ts`). */
let telegramCoachFirst: typeof import("../lib/coach-bimby/apply")["telegramCoachFirst"] | undefined
/** BIM chat's LLM lanes on Telegram (`lib/ingest/telegram-llm.ts`). On unless `PHONE_HUB_LLM=0`. */
const HUB_LLM = process.env.PHONE_HUB_LLM !== "0"
/** BIM's last message per chat, so a reply to "Do you know?" is read against it. */
const lastBimByChat = new Map<string, string>()
let stores: HydratedStore[] = []
let trackingKey = ""
let trackingEntries: () => { scopeId?: string; date?: string }[] = () => []
let flushing = false
let ignoreWatch = false
let lastPersistMtime = 0

function persistFileMtime() {
  try {
    return statSync(join(ROOT, "data", "shared-persist.json")).mtimeMs
  } catch {
    return 0
  }
}

function writeStatus(extra: Record<string, unknown> = {}) {
  mkdirSync(join(ROOT, "data"), { recursive: true })
  const payload = {
    ok: true,
    polling: true,
    hub: true,
    mode: CAPTURE_URL ? "capture-box" : WEBHOOK ? "webhook" : "poll",
    pid: process.pid,
    port: PORT,
    at: new Date().toISOString(),
    ...extra,
  }
  writeFileSync(STATUS_FILE, JSON.stringify(payload), "utf8")
}

async function telegramApi(method: string, params?: Record<string, unknown>) {
  const url = new URL(`https://api.telegram.org/bot${TOKEN}/${method}`)
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) continue
      url.searchParams.set(k, String(v))
    }
  }
  const res = await fetch(url)
  const data = await res.json()
  if (!data || data.ok !== true) {
    const desc = data && data.description ? data.description : `HTTP ${res.status}`
    throw new Error(desc)
  }
  return data.result
}

async function waitHydrated(store: HydratedStore) {
  const persist = store?.persist
  if (!persist?.hasHydrated) return
  if (persist.hasHydrated()) return
  await new Promise((resolve) => persist.onFinishHydration(() => resolve(undefined)))
}

async function loadStores() {
  fillLocalStorage(readSharedPersist().items)
  const task = await import("../lib/task-store")
  const ingest = await import("../lib/ingest/ingest-store")
  const habits = await import("../lib/habits-store")
  const tracking = await import("../lib/time-tracking-store")
  const sleep = await import("../lib/sleep-store")
  const events = await import("../lib/event-store")
  const work = await import("../lib/work-session-store")
  const penNow = await import("../lib/pen-color-session-store")
  const periodSummaries = await import("../lib/period-summary-store")
  const goals = await import("../lib/goals-store")
  const coachMe = await import("../lib/coach-bimby/me-store")
  const exec = await import("../lib/ingest/executor")
  const deliver = await import("../lib/ingest/deliver-reply")
  const bridge = await import("../lib/ingest/telegram-bridge")
  stores = [
    task.useTaskStore,
    ingest.useIngestStore,
    habits.useHabitsStore,
    tracking.useTimeTrackingStore,
    sleep.useSleepStore,
    events.useEventStore,
    work.useWorkSessionStore,
    penNow.usePenColorSessionStore,
    // Songs filed on a week or month from Telegram ("favorite of the week").
    periodSummaries.usePeriodSummaryStore,
    // The Coach BIMBY reads your goals and what BIM knows about you; the brief texts from here.
    goals.useGoalsStore,
    coachMe.useMeStore,
  ]
  await Promise.all(stores.map(waitHydrated))
  trackingKey = tracking.useTimeTrackingStore.persist.getOptions().name ?? ""
  trackingEntries = () => tracking.useTimeTrackingStore.getState().entries
  ingestIncomingAsync = exec.ingestIncomingAsync
  if (HUB_LLM) telegramFollowUp = (await import("../lib/ingest/telegram-llm")).telegramFollowUp
  telegramCoachFirst = (await import("../lib/coach-bimby/apply")).telegramCoachFirst
  dropLocationDuringRitual = exec.dropLocationDuringRitual
  deliverIngestReply = deliver.deliverIngestReply
  incomingFromTelegram = bridge.incomingFromTelegram
}

async function rehydrateFromDisk() {
  fillLocalStorage(readSharedPersist().items)
  await Promise.all(
    stores.map(async (store) => {
      try {
        await store.persist?.rehydrate?.()
      } catch {
        /* seed store */
      }
    }),
  )
}

/** Push the hub's localStorage to the vault. `onlyKeys` limits it to those keys. */
function flushVault(onlyKeys?: string[]) {
  if (flushing) return
  flushing = true
  ignoreWatch = true
  try {
    flushScheduledPersist()
    const items = dumpLocalStorage() as Record<string, string>
    const picked = onlyKeys ? Object.fromEntries(onlyKeys.filter((k) => k in items).map((k) => [k, items[k]])) : items
    // The vault files a `cogs-*` twin under its `brain2-*` name, and a row in the later write wins. The hub's
    // `cogs-*` copy is the one it loaded, so pushing it after `brain2-*` put back every row the hub had just
    // changed (2026-12-14: phone calls marked linked to Activity reverted each minute). Push `brain2-*` only.
    const pushed = Object.fromEntries(
      Object.entries(picked).filter(([k]) => !(k.startsWith("cogs-") && `brain2-${k.slice(5)}` in picked)),
    )
    const result = mergeSharedPersistItems(pushed, "phone-hub") as { skipped?: number }
    // A refused key means the vault kept its own copy and this flush changed nothing there.
    if (result?.skipped) console.warn(`[phone-hub] vault kept its copy of ${result.skipped} of ${Object.keys(pushed).length} key(s) on flush`)
  } finally {
    flushing = false
    setTimeout(() => {
      ignoreWatch = false
    }, 250)
  }
}

// Telegram sits outside the passphrase gate, so no `\secret` span is ever sent there (`docs/SECRETS.md`).
const transport: IngestTransport = {
  async send(chatId, text, markup) {
    const result = await telegramApi("sendMessage", {
      chat_id: chatId,
      text: stripSecretSpans(text) || "…",
      reply_markup: markup ? JSON.stringify(markup) : undefined,
    })
    return { messageId: result && result.message_id }
  },
  async pin(chatId, messageId, previousId) {
    if (previousId && previousId !== messageId) {
      try {
        await telegramApi("unpinChatMessage", { chat_id: chatId, message_id: previousId })
      } catch {
        /* already unpinned */
      }
    }
    await telegramApi("pinChatMessage", {
      chat_id: chatId,
      message_id: messageId,
      disable_notification: true,
    })
  },
  async edit(chatId, messageId, text, markup) {
    await telegramApi("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: stripSecretSpans(text) || "…",
      reply_markup: JSON.stringify(markup || { inline_keyboard: [] }),
    })
  },
}

/** Drained texts only: the first chunk of a late reply says how old the question was. */
function lateTransport(note: string): IngestTransport {
  let noted = false
  return {
    ...transport,
    async send(chatId, text, markup) {
      const body = noted ? text : prefixStaleReply(text, note)
      noted = true
      return transport.send(chatId, body, markup)
    },
    async edit(chatId, messageId, text, markup) {
      const body = noted ? text : prefixStaleReply(text, note)
      noted = true
      return transport.edit!(chatId, messageId, body, markup)
    },
  }
}

async function handlePayload(payload: IncomingTelegramPayload, rehydrate = false, drained = false) {
  // Rehydrate once per poll batch, not before every text. A per-message
  // reload was reading the vault from before this turn's persist flush and
  // dropping the open ritual, so the next line looked like a new command.
  if (rehydrate) await rehydrateFromDisk()
  if (
    dropLocationDuringRitual?.({
      channel: "telegram",
      chatId: String(payload.chatId),
      text: payload.text,
      locationUpdate: Boolean(payload.locationUpdate),
    })
  ) {
    return
  }
  const incoming = incomingFromTelegram(payload)
  // The Coach BIMBY first: "remind me at 5pm to …", "my goals are …", "what should I do now?". Not while the executor
  // holds a ritual or clarify question for this chat (that line is its answer), and never for a photo.
  if (telegramCoachFirst && payload.text && !payload.attachments?.length) {
    const held = (await import("../lib/ingest/ingest-store")).useIngestStore.getState().getPending("telegram", String(payload.chatId))
    if (!held) {
      const said = await telegramCoachFirst(payload.text, new Date(incoming.receivedAt ?? Date.now()), await coachModel()).catch(() => null)
      if (said) {
        await transport.send(String(payload.chatId), said)
        lastBimByChat.set(String(payload.chatId), said)
        flushVault()
        return
      }
    }
  }
  const result = await ingestIncomingAsync(incoming)
  const note = drained ? staleReplyNote(payload.receivedAt, Date.now(), DRAIN_STALE_MINUTES) : ""
  // The executor's reply goes out at once; a model never holds it.
  await deliverIngestReply(payload.chatId, result, note ? lateTransport(note) : transport)
  flushVault()
  // Then BIM chat's LLM lanes, for a line the executor could only log or turned away as a question: the answer or
  // reply comes as a second message. Inside the chat's queue, so the next line waits for it and order holds.
  const chatKey = String(payload.chatId)
  if ("reply" in result && result.reply) lastBimByChat.set(chatKey, result.reply)
  if (telegramFollowUp && payload.text && !payload.attachments?.length) {
    const more = await telegramFollowUp(payload.text, new Date(incoming.receivedAt ?? Date.now()), incoming.source, result, { llm: true, lastBim: lastBimByChat.get(chatKey) })
    if (more) {
      await transport.send(chatKey, more)
      lastBimByChat.set(chatKey, more)
    }
  }
}

const enqueueChat = createChatQueue()
const album = createDeferredAlbum((payload: IncomingTelegramPayload) => handlePayload(payload, Boolean(payload.rehydrateHub)))

/**
 * Vault writes for one poll batch. Text stays in send order. Album parts share
 * one write. Confirmation follows update id order so a failed write leaves a hole.
 */
async function applyHydrated(rows: PollRow[], drained = false) {
  const orderedIds = rows.map((row) => Number(row.update && row.update.update_id) || 0)
  const doneById = new Map<number, Promise<boolean>>()
  let textChain: Promise<void> = Promise.resolve()
  const writes = rows
    .filter((row): row is PollRow & { payload: IncomingTelegramPayload } => row.payload != null)
    .sort((a, b) => compareSentOrder(a.payload, b.payload))
  for (const row of writes) {
    const id = Number(row.update && row.update.update_id) || 0
    if (row.payload.mediaGroupId) {
      doneById.set(id, album.push(row.payload).then(() => true, () => false))
      continue
    }
    const run = textChain.then(() => handlePayload(row.payload, Boolean(row.payload.rehydrateHub), drained))
    textChain = run.then(
      () => undefined,
      () => undefined,
    )
    doneById.set(id, run.then(() => true, () => false))
  }
  const confirmed = new Set<number>()
  for (let i = 0; i < rows.length; i++) {
    const id = orderedIds[i]!
    if (rows[i]!.failed) continue
    if (!rows[i]!.payload) {
      confirmed.add(id)
      continue
    }
    if (await doneById.get(id)) confirmed.add(id)
  }
  return { orderedIds, confirmed }
}

async function registerCommandMenu() {
  for (const call of commandMenuRegistration()) {
    await telegramApi(call.method, call.params)
  }
}

/** Typed messages stay on hydrate. A question-button tap becomes that same text. */
async function payloadFromUpdate(update: TelegramUpdate): Promise<IncomingTelegramPayload | null> {
  const payload = await hydrateTelegramUpdate(update, TOKEN, telegramApi)
  if (payload) return payload as IncomingTelegramPayload
  const query = update && update.callback_query
  if (!query || !query.id) return null
  try {
    await telegramApi("answerCallbackQuery", { callback_query_id: query.id })
  } catch {
    /* a drained tap can be too old to answer; still apply it */
  }
  const tapped = callbackQueryToIncoming(update)
  if (!tapped) return null
  if (tapped.clearMarkup && tapped.clearMarkup.messageId != null) {
    try {
      await telegramApi("editMessageReplyMarkup", {
        chat_id: tapped.clearMarkup.chatId,
        message_id: tapped.clearMarkup.messageId,
        reply_markup: JSON.stringify({ inline_keyboard: [] }),
      })
    } catch {
      /* the question markup is already gone */
    }
  }
  return tapped.payload
}

async function pollLoop() {
  while (true) {
    try {
      const updates = await telegramApi("getUpdates", {
        timeout: 25,
        offset,
        allowed_updates: allowedUpdatesParam(),
      })
      const rows: PollRow[] = []
      for (const update of (updates || []) as TelegramUpdate[]) {
        try {
          const payload = await payloadFromUpdate(update)
          rows.push({ update, payload, failed: false })
        } catch {
          rows.push({ update, payload: null, failed: true })
        }
      }
      if (rows.some((row) => row.payload)) await rehydrateFromDisk()
      const startOffset = offset
      const { orderedIds, confirmed } = await applyHydrated(rows)
      offset = advanceConfirmedOffset(startOffset, orderedIds, confirmed)
      if (offset !== startOffset) {
        mkdirSync(join(ROOT, "data"), { recursive: true })
        writeFileSync(OFFSET_FILE, JSON.stringify({ offset }), "utf8")
      } else if (orderedIds.length > 0 && confirmed.size < orderedIds.length) {
        await new Promise((r) => setTimeout(r, 1000))
      }
      writeStatus()
    } catch (err) {
      console.error("[phone-hub] poll", err instanceof Error ? err.message : err)
      writeStatus({ error: err instanceof Error ? err.message : "poll failed" })
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}

/**
 * Capture-box drain. The VM stores sealed updates; this device opens them with
 * the private key and applies them through the same path as a live poll. The
 * box is told to forget a text only after its vault write finished.
 */
async function drainLoop() {
  let privateKey = ""
  try {
    privateKey = readFileSync(CAPTURE_KEY_FILE, "utf8").trim()
  } catch {
    console.error(`[phone-hub] capture box: no private key at ${CAPTURE_KEY_FILE} (node scripts/capture-keygen.mjs)`)
    process.exit(1)
  }
  let seq = 0
  try {
    seq = Number(JSON.parse(readFileSync(CAPTURE_STATE_FILE, "utf8")).seq) || 0
  } catch {
    seq = 0
  }
  const headers = { Authorization: `Bearer ${CAPTURE_TOKEN}` }
  const heartbeat = createDrainHeartbeat(DRAIN_HEALTHCHECK_URL)
  let queued = 0
  let lastError = ""
  while (true) {
    let idle = true
    try {
      const res = await fetch(`${CAPTURE_URL}/queue?after=${seq}&limit=100`, { headers, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`capture box HTTP ${res.status}`)
      const items = ((await res.json()).items || []) as { seq: number; sealed: string }[]
      queued = items.length
      void heartbeat.ok()
      if (items.length) {
        idle = false
        const rows: PollRow[] = []
        const seqByUpdate = new Map<number, number>()
        for (const item of items) {
          const update = JSON.parse(openSealed(privateKey, item.sealed).toString("utf8")) as TelegramUpdate
          // Undecryptable data throws above: stop and keep it queued rather than drop it.
          seqByUpdate.set(Number(update.update_id) || 0, item.seq)
          try {
            rows.push({ update, payload: await payloadFromUpdate(update), failed: false })
          } catch {
            rows.push({ update, payload: null, failed: true })
          }
        }
        if (rows.some((row) => row.payload)) await rehydrateFromDisk()
        const { orderedIds, confirmed } = await applyHydrated(rows, true)
        let upto = seq
        for (let i = 0; i < items.length; i++) {
          const id = orderedIds[i]!
          if (!confirmed.has(id)) break
          upto = Math.max(upto, seqByUpdate.get(id) ?? items[i]!.seq)
        }
        if (upto > seq) {
          seq = upto
          writeFileSync(CAPTURE_STATE_FILE, JSON.stringify({ seq }), "utf8")
          await fetch(`${CAPTURE_URL}/ack`, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({ upto }),
            signal: AbortSignal.timeout(20000),
          })
        } else {
          idle = true
        }
      }
      lastError = ""
      writeStatus({ mode: "capture-box", captureSeq: seq, queued, lastError: null })
    } catch (err) {
      console.error("[phone-hub] capture drain", err instanceof Error ? err.message : err)
      lastError = err instanceof Error ? err.message : "drain failed"
      void heartbeat.fail()
      writeStatus({ mode: "capture-box", captureSeq: seq, queued, error: lastError, lastError })
    }
    await new Promise((r) => setTimeout(r, idle ? 5000 : 200))
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Brain2-User, X-Brain2-Session, X-Telegram-Bot-Api-Secret-Token",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  })
  res.end(json)
}

function readBody(req: HttpRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (c: Buffer) => chunks.push(c))
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

function authorizationHeader(req: HttpRequest): string | undefined {
  const header = req.headers.authorization
  return Array.isArray(header) ? header[0] : header
}

async function onRequest(req: HttpRequest, res: ServerResponse) {
  const owner = deviceOwnerId()
  if (currentUser() !== owner) return runAsUser(owner, () => onRequest(req, res))
  if (!guardBrowserOrigin(req, res)) return
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`)
  const pathname = url.pathname
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {})
    return
  }
  // This process holds the device owner's vault (Telegram, scan door, persist).
  // That is user 1, or the first account that kept this computer's existing
  // data. Anyone else is refused, so they cannot read that vault.
  if (!hubServesRequest(req, owner, sessionAccount)) {
    sendJson(res, 403, { ok: false, error: "This hub serves the account that owns this computer. Use the main Brain2 hub." })
    return
  }
  if (pathname === "/health" && req.method === "GET") {
    sendJson(res, 200, { ok: true, hub: true, mode: CAPTURE_URL ? "capture-box" : WEBHOOK ? "webhook" : "poll" })
    return
  }
  if (pathname === "/api/ingest/status" && req.method === "GET") {
    sendJson(res, 200, { ok: true, polling: true, hub: true, remindersByHub: brain2Env("HUB_REMINDERS") !== "0", pending: 0, mode: CAPTURE_URL ? "capture-box" : WEBHOOK ? "webhook" : "poll" })
    return
  }
  if ((pathname === "/api/scan" && req.method === "POST") || (pathname === "/api/nfc/tags" && req.method === "GET")) {
    if (!scanDoorAuthorized(HUB_TOKEN, authorizationHeader(req))) {
      sendJson(res, 401, { ok: false, error: "hub token required" })
      return
    }
    if (pathname === "/api/nfc/tags") {
      const { useIngestStore } = await import("../lib/ingest/ingest-store")
      const { nfcTagCatalog } = await import("../lib/ingest/nfc-tag")
      sendJson(res, 200, { ok: true, tags: nfcTagCatalog(useIngestStore.getState().nfcTags) })
      return
    }
    const raw = await readBody(req)
    if (raw.length > 4000) {
      sendJson(res, 400, { ok: false, error: "body too large" })
      return
    }
    let body: unknown
    try {
      body = JSON.parse(raw || "{}")
    } catch {
      sendJson(res, 400, { ok: false, error: "JSON body required" })
      return
    }
    const { parseScanDoorRequest, applyScanDoor, scanDoorResponse } = await import("../lib/ingest/scan-door")
    const parsed = parseScanDoorRequest(body)
    if (!parsed.ok) {
      sendJson(res, 400, { ok: false, error: parsed.error })
      return
    }
    const result = await applyScanDoor(body)
    flushVault()
    sendJson(res, 200, scanDoorResponse(result))
    return
  }
  if (pathname === "/telegram/webhook" && req.method === "POST") {
    if (WEBHOOK_SECRET) {
      const header = req.headers["x-telegram-bot-api-secret-token"]
      const given = Array.isArray(header) ? header[0] : header
      if (!tokensEqual(WEBHOOK_SECRET, typeof given === "string" ? given : undefined)) {
        sendJson(res, 403, { ok: false })
        return
      }
    }
    let update: TelegramUpdate
    try {
      update = JSON.parse((await readBody(req)) || "{}")
    } catch {
      sendJson(res, 400, { ok: false, error: "bad update" })
      return
    }
    try {
      const payload = await payloadFromUpdate(update)
      if (payload) {
        const chatId = String(payload.chatId)
        await enqueueChat(chatId, () => album.push({ ...payload, rehydrateHub: true }))
      }
      sendJson(res, 200, { ok: true })
    } catch (err) {
      console.error("[phone-hub] webhook", err instanceof Error ? err.message : err)
      sendJson(res, 500, { ok: false, error: "write failed" })
    }
    return
  }
  if (isGatedHubPath(pathname) && !hubRequestAuthorized(HUB_TOKEN, req.headers.authorization)) {
    sendJson(res, 401, { ok: false, error: "hub token required" })
    return
  }
  // The iPhone posts chats to whichever Mac last answered the vault. That is often this
  // process, not the window server. Same handler and the same per-user file.
  if (pathname === "/api/bim-chats" || pathname === "/api/bim-chats/") {
    if (await handleBimChatsApi(req, res, pathname)) return
  }
  const handled = await handlePersistApi(req, res, pathname)
  if (handled) return
  sendJson(res, 404, { ok: false, error: "not found" })
}

function watchPersist() {
  mkdirSync(join(ROOT, "data"), { recursive: true })
  lastPersistMtime = persistFileMtime()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    watch(join(ROOT, "data"), (_event, name) => {
      if (name !== "shared-persist.json") return
      if (ignoreWatch) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        const mtime = persistFileMtime()
        if (mtime === lastPersistMtime) return
        lastPersistMtime = mtime
        void rehydrateFromDisk().catch((err) => {
          console.error("[phone-hub] rehydrate", err instanceof Error ? err.message : err)
        })
      }, 400)
    })
  } catch {
    /* data dir may appear later */
  }
}

/** The coach's model on the hub: the chat crew's main model, or none (code writes the coach's words). */
async function coachModel() {
  if (!HUB_LLM) return null
  try {
    const { chatCrew } = await import("../lib/bim-flow/chat-models")
    const { ollamaCall } = await import("../lib/bim-flow/ollama")
    const crew = await chatCrew()
    return crew ? { call: ollamaCall(crew.main, AbortSignal.timeout(60_000)), model: crew.main } : null
  } catch {
    return null
  }
}

/**
 * Once a minute: due Reminders (Inbox + a Telegram text) and the Coach BIMBY's morning brief and evening check-in,
 * so they arrive with the app closed. Each also goes on the phone feed (`lib/phone-feed/store.mjs`), which the
 * iPhone app shows as a notification; the coach no longer needs a paired Telegram chat for that. The app's own reminder tick stands down while this hub answers
 * (`hooks/use-reminder-tick.ts`, `remindersByHub` in the status), so nothing is texted twice.
 * `BRAIN2_HUB_REMINDERS=0` turns it off.
 */
async function startReminderTick() {
  if (brain2Env("HUB_REMINDERS") === "0") return
  const reminders = await import("../lib/reminders")
  const { coachTick } = await import("../lib/coach-bimby/tick")
  const { useIngestStore } = await import("../lib/ingest/ingest-store")
  const { useTaskStore } = await import("../lib/task-store")
  const { itemTitle } = await import("../lib/item-utils")
  const { phoneFeedFile, pushNotice, reminderNoticeKey } = await import("../lib/phone-feed/store.mjs")
  const feedFile = phoneFeedFile(ROOT)
  const latestChat = () => [...useIngestStore.getState().allowedChats].sort((a, b) => (a.pairedAt < b.pairedAt ? 1 : -1))[0]?.chatId
  /** The phone's lock screen (`lib/phone-feed/store.mjs`). A failed write never stops a Telegram text. */
  const toPhone = (notice: { title: string; body: string; kind: "reminder" | "coach"; key?: string }) => {
    try {
      pushNotice(feedFile, notice)
    } catch (err) {
      console.error(`[phone-hub] phone feed: ${err instanceof Error ? err.message : err}`)
    }
  }
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      const now = new Date()
      reminders.ensureMoonNightReminders(now)
      const delivered = await reminders.deliverDueReminders(now, {
        send: async (chatId, text) => {
          try {
            await transport.send(chatId, text)
            return { ok: true }
          } catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : "Telegram send failed" }
          }
        },
      })
      for (const d of delivered) {
        const task = useTaskStore.getState().tasks.find((row) => row.id === d.reminderId)
        const body = (task ? itemTitle(task).trim() : "") || "Reminder"
        // Same id the phone scheduled itself, so a reminder it already rang is not shown twice.
        toPhone({ title: "Reminder", body, kind: "reminder", key: reminderNoticeKey(d.reminderId, d.occurrenceKey) })
      }
      const chatId = latestChat()
      const coached = await coachTick(now, async (text) => {
        toPhone({ title: "BIM", body: text, kind: "coach" })
        if (chatId) {
          await transport.send(chatId, text)
          lastBimByChat.set(chatId, text)
        }
        return true
      })
      if (delivered.length || coached.length) {
        console.log(`[phone-hub] reminders: ${delivered.length} delivered${coached.length ? `, coach: ${coached.join(", ")}` : ""}`)
        flushVault()
      }
    } catch (err) {
      console.error(`[phone-hub] reminder tick: ${err instanceof Error ? err.message : err}`)
    } finally {
      running = false
    }
  }
  console.log("[phone-hub] reminders + coach texts: every minute")
  void tick()
  setInterval(() => void tick(), 60_000)
}

// One async entry, not top-level await: jiti loads this file as CommonJS.
async function main() {
  await loadStores()
  writeStatus()
  setInterval(() => writeStatus(), 10000)

  const server = createServer((req, res) => {
    void onRequest(req, res).catch((err) => {
      console.error("[phone-hub] http", err instanceof Error ? err.message : err)
      if (!res.headersSent) sendJson(res, 500, { ok: false })
    })
  })
  await new Promise<void>((resolve) => server.listen(PORT, "0.0.0.0", resolve))
  console.log(`[phone-hub] persist + scan on http://127.0.0.1:${PORT}`)
  if (!HUB_TOKEN) {
    console.warn("[phone-hub] BRAIN2_PHONE_HUB_TOKEN is unset: the vault API is open to anyone who can reach this port. Set it on any public host.")
  }

  try {
    await registerCommandMenu()
  } catch (err) {
    console.error("[phone-hub] commands", err instanceof Error ? err.message : err)
  }

  try {
    const { openPhoneArchive } = await import("../lib/phone-sync/archive")
    const { setIosLocationShareUnavailable } = await import("../lib/phone-sync/location-share-order")
    const locationShareArchive = openPhoneArchive(join(ROOT, "data"))
    // iOS app shares location first. Location off in Settings means that share is unavailable.
    setIosLocationShareUnavailable(() => !locationShareArchive.getEnabled("location"))
  } catch (err) {
    console.error(`[phone-hub] location share order: ${err instanceof Error ? err.message : err}`)
  }

  if (CAPTURE_URL) {
    if (!CAPTURE_TOKEN) {
      console.error("[phone-hub] BRAIN2_CAPTURE_BOX_URL needs BRAIN2_CAPTURE_TOKEN")
      process.exit(1)
    }
    console.log(`[phone-hub] capture-box drain from ${CAPTURE_URL} — the VM polls Telegram; do not also poll here or run Electron ingest`)
    void drainLoop()
    // iPhone location batches (POST /upload on the box), sealed by the app.
    try {
      const { startLocationDrain } = await import("../lib/phone-sync/location-drain")
      const { openPhoneArchive } = await import("../lib/phone-sync/archive")
      const locationArchive = openPhoneArchive(join(ROOT, "data"))
      startLocationDrain({
        boxUrl: CAPTURE_URL,
        token: CAPTURE_TOKEN,
        privateKey: readFileSync(CAPTURE_KEY_FILE, "utf8").trim(),
        open: openSealed,
        archive: locationArchive,
        beforeApply: rehydrateFromDisk,
        onWrote: flushTracking,
        paused: () => !locationArchive.getEnabled("location"),
      })
    } catch (err) {
      console.error(`[phone-hub] location drain off: ${err instanceof Error ? err.message : err}`)
    }
  } else if (WEBHOOK) {
    await telegramApi("setWebhook", {
      url: WEBHOOK,
      secret_token: WEBHOOK_SECRET || undefined,
      allowed_updates: allowedUpdatesParam(),
    })
    console.log(`[phone-hub] webhook ${WEBHOOK}`)
  } else {
    try {
      await telegramApi("deleteWebhook", { drop_pending_updates: false })
    } catch {
      /* already polling */
    }
    console.log("[phone-hub] polling getUpdates — do not also run Electron ingest or npm run ingest")
    void pollLoop()
  }

  watchPersist()
  void startPhoneSync().catch((err) => {
    console.error("[phone-hub] phone sync", err instanceof Error ? err.message : err)
  })
  startLocationInbox()
  startPhoneQuiet()
  void startReminderTick().catch((err) => {
    console.error("[phone-hub] reminder tick", err instanceof Error ? err.message : err)
  })
  void startBrowserSync().catch((err) => {
    console.error("[phone-hub] browser sync", err instanceof Error ? err.message : err)
  })
}

/**
 * Browser sync: read every Chrome profile's History file on a timer and merge
 * new visits into data/chrome-history-inbox/, which the open app files
 * (lib/chrome-history-reader.ts). `BRAIN2_BROWSER_SYNC_MINUTES=0` turns it off.
 */
async function startBrowserSync() {
  const raw = brain2Env("BROWSER_SYNC_MINUTES")
  const minutes = raw === undefined || raw === "" ? 15 : Number(raw)
  if (!(minutes > 0)) return
  const { syncChromeHistory } = await import("../lib/chrome-history-reader")
  const opts = { inboxDir: join(ROOT, "data", "chrome-history-inbox"), stateDir: join(ROOT, "data", "browser-sync") }
  const tick = () => {
    try {
      // First run catches up on the ~90 days Chrome keeps, a page at a time.
      for (let pass = 0; pass < 200; pass++) {
        const results = syncChromeHistory(opts)
        for (const r of results) {
          if (r.error) console.error(`[phone-hub] browser sync ${r.profile}: ${r.error}`)
          else if (r.read) console.log(`[phone-hub] browser sync ${r.profile}: +${r.read} (${r.days[0]}…${r.days[r.days.length - 1]})`)
        }
        if (!results.some((r) => r.more)) break
      }
    } catch (err) {
      console.error(`[phone-hub] browser sync tick: ${err instanceof Error ? err.message : err}`)
    }
  }
  console.log(`[phone-hub] browser sync: Chrome every ${minutes}m`)
  tick()
  setInterval(tick, Math.max(1, minutes) * 60_000)
}

/**
 * Phone sync (docs/PHONE_SYNC_PLAN.md): run every registered reader on a timer,
 * archive message bodies under data/phone-sync/, and flush the vault after a
 * run that wrote rows. No readers registered means nothing runs.
 */
async function startPhoneSync() {
  const { loadPhoneReaders } = await import("../lib/phone-sync/readers")
  const readers = await loadPhoneReaders()
  if (readers.length === 0) return
  const { openPhoneArchive } = await import("../lib/phone-sync/archive")
  const { runPhoneSync } = await import("../lib/phone-sync/runner")
  const { applyPhoneRecords, textDaysFromEnv } = await import("../lib/phone-sync/write")
  const textDays = textDaysFromEnv(brain2Env("PHONE_SYNC_TEXT_DAYS"))
  const archive = openPhoneArchive(join(ROOT, "data"))
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      const apply = (records: Parameters<typeof applyPhoneRecords>[0]) => applyPhoneRecords(records, undefined, { textDays })
      // Catch up in one go: keep reading while a source still hands back rows (first run reads years of texts).
      for (let pass = 0; pass < 1000; pass++) {
        // Pick up edits the app made since the last read. A stale copy that lacks
        // a newer Tracking block is refused whole by the vault guard, phone rows too.
        await rehydrateFromDisk()
        const runs = await runPhoneSync(
          { archive, apply, onWrote: flushTracking, enabled: (source) => archive.getEnabled(source) },
          readers,
        )
        for (const run of runs) {
          if (run.error) console.error(`[phone-hub] phone sync ${run.source}: ${run.error}`)
          else if (run.written) console.log(`[phone-hub] phone sync ${run.source}: +${run.written}`)
        }
        if (!runs.some((run) => !run.error && run.read > 0)) break
      }
    } finally {
      running = false
    }
  }
  console.log(`[phone-hub] phone sync: ${readers.map((r) => r.source).join(", ")} every ${PHONE_SYNC_MS / 1000}s`)
  // A disk error in one tick is logged; the next interval tries again.
  const runTick = () =>
    tick().catch((err) => console.error(`[phone-hub] phone sync tick: ${err instanceof Error ? err.message : err}`))
  void runTick()
  setInterval(() => void runTick(), PHONE_SYNC_MS)
}

/**
 * Phone sync and location only change Tracking. Pushing every key would send
 * the hub's copy of stores the app changed since the last read, and the vault
 * guard refuses those as stale.
 */
/**
 * Land sealed location batches the phone posted (`scripts/location-inbox.mjs`).
 * Ids are stable, so a crash that re-reads writes nothing new.
 */
function startLocationInbox() {
  const file = join(ROOT, "data", "location-inbox.jsonl")
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      const { claimInbox, finishInbox } = await import("./location-inbox.mjs")
      const waiting = claimInbox(file)
      if (waiting.length === 0) return
      const { applyLocationBatch, parseLocationBatch } = await import("../lib/phone-sync/location")
      await rehydrateFromDisk()
      let wrote = 0
      for (const raw of waiting) {
        const batch = parseLocationBatch(raw)
        if (!batch) continue
        wrote += applyLocationBatch(batch).written
      }
      if (wrote) {
        flushTracking()
        console.log(`[phone-hub] location inbox: +${wrote}`)
      }
      finishInbox(file)
    } catch (err) {
      console.error(`[phone-hub] location inbox: ${err instanceof Error ? err.message : err}`)
    } finally {
      running = false
    }
  }
  console.log("[phone-hub] location inbox: every 15s")
  void tick()
  setInterval(() => void tick(), 15_000)
}

const PHONE_QUIET_FILE = join(homedir(), ".brain2", "phone-quiet.json")

/** Latest `date` on rows of one scope. */
function latestScopeDate(scopeId: string): string {
  let latest = ""
  for (const entry of trackingEntries()) {
    if (entry.scopeId === scopeId && entry.date && entry.date > latest) latest = entry.date
  }
  return latest
}

function latestHealthDate(): string {
  try {
    const raw = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage?.getItem("brain2-health-import")
    if (!raw) return ""
    const days = (JSON.parse(raw) as { state?: { days?: Record<string, unknown> } }).state?.days
    return days ? (Object.keys(days).sort().at(-1) ?? "") : ""
  } catch {
    return ""
  }
}

/**
 * Once an hour: Location and Health stopped, and the Mac is still filing.
 * At most one Mac notification every 12 hours (`lib/phone-sync/phone-quiet.ts`).
 */
function startPhoneQuiet() {
  const tick = async () => {
    try {
      const { localDateKey, phoneQuietLine, quietReminderDue } = await import("../lib/phone-sync/phone-quiet")
      let state: { lastRemindAt?: string } = {}
      try {
        state = JSON.parse(readFileSync(PHONE_QUIET_FILE, "utf8")) as { lastRemindAt?: string }
      } catch {
        state = {}
      }
      const now = Date.now()
      if (!quietReminderDue(state.lastRemindAt, now)) return
      const macDate = [latestScopeDate("iphone-texts"), latestScopeDate("screentime")].sort().at(-1) ?? ""
      const line = phoneQuietLine({
        locationDate: latestScopeDate("location"),
        healthDate: latestHealthDate(),
        macDate,
        today: localDateKey(now),
      })
      if (!line) return
      spawnSync("osascript", ["-e", `display notification ${JSON.stringify(line)} with title "Brain2"`], { stdio: "ignore" })
      mkdirSync(join(homedir(), ".brain2"), { recursive: true })
      writeFileSync(PHONE_QUIET_FILE, JSON.stringify({ lastRemindAt: new Date(now).toISOString() }, null, 2) + "\n")
      console.log(`[phone-hub] ${line}`)
    } catch (err) {
      console.error(`[phone-hub] phone quiet: ${err instanceof Error ? err.message : err}`)
    }
  }
  console.log("[phone-hub] phone quiet: hourly")
  setInterval(() => void tick(), 60 * 60 * 1000)
  setTimeout(() => void tick(), 20_000)
}

function flushTracking() {
  flushVault(trackingKey ? [trackingKey] : undefined)
}

function shutdown() {
  try {
    writeFileSync(
      STATUS_FILE,
      JSON.stringify({ ok: false, polling: false, hub: true, at: new Date().toISOString(), pid: process.pid }),
      "utf8",
    )
  } catch {
    /* ignore */
  }
  process.exit(0)
}
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)

void main().catch((err) => {
  console.error("[phone-hub] start", err instanceof Error ? err.message : err)
  process.exit(1)
})
