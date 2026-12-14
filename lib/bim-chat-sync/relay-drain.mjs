/**
 * lib/bim-chat-sync/relay-drain.mjs — Pull friends' sealed BIM chat lines off the relay, file each under its account
 *
 * Node only. A downloaded desktop build that cannot reach the hub drops its chat push at the relay
 * (`POST /upload`, kind `bim-chats`, `electron/relay-upload.js`). Each upload is sealed to this Mac's capture
 * key and holds `{ v: 1, session, device, push }`. This pulls `GET /uploads?kind=bim-chats`, opens each with
 * the private key, finds the account from the session (`sessionAccount`), merges the push into that account's
 * `bim-chats.json` with the hub's own `mergePush`, saves, acks, and only then moves the cursor. A crash
 * re-pulls; the merge is by line id and rev, so a re-pull changes nothing. An ack that fails leaves the
 * cursor where it was, so the same rows are tried again.
 *
 * An upload that will not open stops the drain and stays queued (same rule as the Telegram and location drains).
 * One that opens but has no live session, or is not a chat push, is skipped and counted, so it cannot block the
 * queue. A line never lands in an account the session does not belong to.
 */
import { mergePush } from "./merge.mjs"

const KIND = "bim-chats"
const PAGE = 50

/**
 * @typedef {{
 *   boxUrl: string,
 *   token: string,
 *   privateKey: string,
 *   open: (privateKey: string, sealed: string) => Uint8Array,
 *   accountOf: (session: string) => ({ id: string } | null),
 *   load: (userId: string) => any,
 *   save: (userId: string, hub: any) => void,
 *   getCursor: () => number,
 *   setCursor: (seq: number) => void,
 *   fetch?: typeof fetch,
 * }} RelayDrainDeps
 */

/** The push inside one opened upload, or null when it is not one. */
export function readRelayPush(text) {
  let body
  try {
    body = JSON.parse(text)
  } catch {
    return null
  }
  if (!body || body.v !== 1 || typeof body.session !== "string" || !body.push || typeof body.push !== "object") return null
  if (!Array.isArray(body.push.convos)) return null
  return { session: body.session, device: typeof body.device === "string" ? body.device : "mac", push: body.push }
}

/**
 * One pull. Returns `{ read, merged, skipped, users }`, or null when the relay had nothing.
 * Throws on a relay or key error; the cursor stays put.
 * @param {RelayDrainDeps} deps
 */
export async function drainRelayChatsOnce(deps) {
  const doFetch = deps.fetch ?? fetch
  const headers = { Authorization: `Bearer ${deps.token}` }
  const after = Number(deps.getCursor()) || 0
  const res = await doFetch(`${deps.boxUrl}/uploads?after=${after}&limit=${PAGE}&kind=${KIND}`, { headers, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`relay uploads HTTP ${res.status}`)
  const items = ((await res.json())?.items ?? []).filter((r) => r && r.kind === KIND)
  if (items.length === 0) return null

  /** Each account's file is read once and written once per pull. */
  const hubs = new Map()
  const changed = new Set()
  let skipped = 0
  let upto = after
  for (const item of items) {
    // Throws on a wrong key or tampered data: stop here, keep it queued.
    const text = new TextDecoder().decode(deps.open(deps.privateKey, item.sealed))
    upto = Math.max(upto, Number(item.seq) || 0)
    const body = readRelayPush(text)
    const account = body ? deps.accountOf(body.session) : null
    if (!body || !account?.id) {
      skipped++
      continue
    }
    if (!hubs.has(account.id)) hubs.set(account.id, deps.load(account.id))
    if (mergePush(hubs.get(account.id), body.push, body.device)) changed.add(account.id)
  }
  for (const id of changed) deps.save(id, hubs.get(id))
  const ack = await doFetch(`${deps.boxUrl}/uploads/ack`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ upto, kind: KIND }),
    signal: AbortSignal.timeout(20000),
  })
  if (!ack.ok) throw new Error(`relay ack HTTP ${ack.status}`)
  deps.setCursor(upto)
  return { read: items.length, merged: items.length - skipped, skipped, users: [...changed] }
}

/**
 * Pull on a timer until stopped. Pages back to back while the relay has more.
 * Errors are logged and retried on the next tick.
 * @param {RelayDrainDeps & { intervalMs?: number, log?: (line: string) => void }} deps
 */
export function startRelayChatsDrain(deps) {
  const intervalMs = Math.max(15000, deps.intervalMs ?? 60000)
  const log = deps.log ?? ((line) => console.log(line))
  let stopped = false
  let running = false
  let timer
  const tick = async () => {
    if (stopped || running) return
    running = true
    let more = false
    try {
      const run = await drainRelayChatsOnce(deps)
      if (run?.users.length) log(`[relay-chats] merged ${run.merged} upload(s) for user(s) ${run.users.join(", ")}`)
      if (run?.skipped) log(`[relay-chats] skipped ${run.skipped} upload(s) with no live session`)
      more = run !== null
    } catch (err) {
      log(`[relay-chats] drain: ${err instanceof Error ? err.message : err}`)
    } finally {
      running = false
    }
    if (!stopped) timer = setTimeout(() => void tick(), more ? 200 : intervalMs)
  }
  void tick()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
  }
}
