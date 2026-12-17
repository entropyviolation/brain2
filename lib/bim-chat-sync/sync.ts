/**
 * lib/bim-chat-sync/sync.ts — BIM chats shared by the Mac app and the iPhone app, nothing lost.
 *
 * The hub (`scripts/bim-chats-api.mjs`) keeps every chat and line. Each device keeps its own copy in
 * `useBimChatStore` (capped: 400 lines a chat, 200 chats) and talks to the hub:
 *
 * - **Watch.** Every change to the chat store is read here. A new or changed line (not `waiting`) is marked
 *   dirty with a `rev`; a changed name gets new stamps (`store.ts`). A line the store has no `rev` for has never
 *   reached the hub. A line dropped by a cap before the hub answered is kept whole in `orphans`.
 * - **Push.** Debounced, after any of those. Sends dirty and unsent lines, names, archive stamps, and tombstones.
 *   A deleted chat's copy rides with its tombstone (`gone.kept`); the hub files it and does not send it back.
 *   Only the hub's `ok` clears them, and the line in the store then gets the hub's `rev`. Offline: kept, retried with backoff.
 * - **Pull.** On open, on app focus, every 20 s while BIM is open (`useBimChatSync`). Asks for what changed
 *   since the last pull and merges it in: union of lines by id, ordered by time; a `waiting` line and a line
 *   changed here and not yet sent stay as they are. The open chat and a running turn are not interrupted: a
 *   reply finds its slot by id wherever lines were added around it.
 *
 * Merge rules are shared with the hub: `merge.mjs`.
 *
 * **A downloaded desktop build** (`app://local`) has no `/api` of its own. It pushes to the hub it signed in to
 * (`defaultHubUrl`). When that hub does not answer (a friend's Mac off the owner's tailnet, the hub asleep), the
 * same parts go to the relay instead, sealed in main with the session inside (`desktopRelay`,
 * `electron/relay-upload.js`); the relay's `ok` clears them like the hub's. The hub Mac merges them later with
 * the same `mergePush` (`relay-drain.mjs`). The relay is one-way: pulls still need the hub.
 */
import { useEffect } from "react"
import { create } from "zustand"
import { CONVO_CAP, TRANSCRIPT_CAP, convoLastAt, useBimChatStore, type BimConvo, type BimLine, type ConvoMeta } from "@/lib/ingest/bim-chat"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { lineKey, metaNewer, sortLines } from "./merge.mjs"
import { useBimChatSyncStore, type ChatOrigin, type ChatStamp } from "./store"

type ChatState = ReturnType<typeof useBimChatStore.getState>
type SyncState = ReturnType<typeof useBimChatSyncStore.getState>

export type HubConvo = ConvoMeta & { id: string; startedAt: string; namedAt?: number; metaAt?: number; origin?: ChatOrigin; archived?: boolean; archivedAt?: number; full?: boolean; lines: BimLine[] }
export type HubPull = { ok?: boolean; seq: number; convos: HubConvo[]; gone: { convos: string[]; lines: Record<string, string[]> } }
type PushConvo = Partial<ConvoMeta> & { id: string; origin?: ChatOrigin; startedAt?: string; namedAt?: number; metaAt?: number; archived?: boolean; archivedAt?: number; lines: BimLine[] }

export const PULL_EVERY_MS = 20_000
const PUSH_AFTER_MS = 1_200
/** Lines per POST, so a first push of a long history goes up in parts. */
const PUSH_BATCH = 1_500
/** Lines per relay upload: the relay takes 512 KB a body. A part still too big is halved. */
const RELAY_BATCH = 200

/** How far sync got, for the chats list. Not kept. */
export const useBimSyncStatus = create<{ state: "idle" | "ok" | "offline"; lastOkAt: number; error: string }>()(() => ({ state: "idle", lastOkAt: 0, error: "" }))

export const thisDevice = (): ChatOrigin => (isPhoneWebStorage() ? "iphone" : "mac")

type Hub = { base: string; headers: Record<string, string> } | null
type PushPart = { convos: PushConvo[]; gone: SyncState["gone"] }
type RelayAnswer = { ok: boolean; off?: boolean; tooBig?: boolean; error?: string }
/** Seal one push part and drop it at the relay. */
type RelaySend = (part: PushPart) => Promise<RelayAnswer>
type Deps = { fetch: typeof fetch; hub: () => Promise<Hub>; relay: () => Promise<RelaySend | null>; device: () => ChatOrigin; now: () => number }

/** A downloaded desktop build: the page is `app://local`, so `/api` lives only on the hub it signed in to. */
const isAppShell = () => typeof window !== "undefined" && window.location?.protocol === "app:"


const defaultDeps: Deps = {
  fetch: (...a) => fetch(...a),
  // The Mac: this origin. The iPhone app: the Mac that last answered; none yet = offline.
  hub: async () => {
    if (!isPhoneWebStorage()) {
      if (!isAppShell()) return { base: "", headers: {} }
      // The boot script adds the session header to calls to the signed-in hub (`lib/user-scope.ts`).
      const url = (await import("@/lib/auth")).defaultHubUrl().replace(/\/+$/, "")
      return url ? { base: url, headers: {} } : null
    }
    const route = await import("@/lib/phone-window").then((m) => m.phoneHubRoute())
    return route.url ? { base: route.url.replace(/\/+$/, ""), headers: route.headers } : null
  },
  // Only a downloaded build that carries a relay, signed in. The session rides inside the seal: the hub Mac
  // files the lines under that account and refuses them without one.
  relay: async () => {
    if (!isAppShell()) return null
    const bridge = (await import("@/lib/desktop-release")).desktopRelay()
    if (!bridge || !(await bridge.ready())) return null
    const session = (await import("@/lib/auth")).readSession()
    if (!session) return null
    return (part) => bridge.upload("bim-chats", { v: 1, session, device: deps.device(), push: part })
  },
  device: thisDevice,
  now: () => Date.now(),
}
let deps: Deps = defaultDeps
/** Tests swap the network, the device and the clock. `null` puts the app's back. */
export function setBimChatSyncDeps(next: Partial<Deps> | null): void {
  deps = next ? { ...defaultDeps, ...next } : defaultDeps
}

// ---------------------------------------------------------------------------------------------------------------
// Reading the chat store

/** Every chat on this device, the open one first. */
export function chatsOf(s: Pick<ChatState, "lines" | "openId" | "openStartedAt" | "openMeta" | "past">): BimConvo[] {
  return [{ ...s.openMeta, id: s.openId, startedAt: s.openStartedAt || s.lines[0]?.at || "", lines: s.lines }, ...s.past]
}

const metaHash = (c: ConvoMeta & { startedAt: string; archived?: boolean }) => JSON.stringify([c.title, c.titleBy ?? "", c.titledAt ?? "", c.startedAt, c.archived ? 1 : 0])
const stampMeta = (c: ConvoMeta & { startedAt: string; archived?: boolean }) => ({ title: c.title, ...(c.titleBy ? { titleBy: c.titleBy } : {}), ...(c.titledAt != null ? { titledAt: c.titledAt } : {}), startedAt: c.startedAt, ...(c.archived ? { archived: true as const } : {}), hash: metaHash(c) })

/** Line objects already accounted for: from the hub, acked, or there when sync started. A new object is a change. */
let seen = new WeakSet<BimLine>()
const markSeen = (lines: BimLine[]) => lines.forEach((l) => seen.add(l))

/** The device's chat store changed: mark new lines dirty, stamp name changes, keep dropped unsent lines. */
function watch(next: ChatState, prev: ChatState): void {
  const sync = useBimChatSyncStore.getState()
  const now = deps.now()
  let dirty: SyncState["dirty"] | null = null
  let orphans: SyncState["orphans"] | null = null
  let chats: SyncState["chats"] | null = null
  const before = new Map(chatsOf(prev).map((c) => [c.id, c]))
  const keepDropped = (cid: string, was: BimLine[], now: BimLine[]) => {
    const still = new Set(now.map((l) => l.id))
    const cleared = new Set(useBimChatSyncStore.getState().gone.lines[cid] ?? [])
    for (const l of was) {
      if (l.waiting || still.has(l.id) || cleared.has(l.id)) continue
      if (l.rev && !(dirty ?? sync.dirty)[l.id]) continue
      ;(orphans ??= { ...sync.orphans })[l.id] = { convoId: cid, line: l }
    }
  }
  for (const c of chatsOf(next)) {
    const p = before.get(c.id)
    before.delete(c.id)
    if (!p || p.lines !== c.lines) {
      for (const l of c.lines) {
        if (seen.has(l)) continue
        seen.add(l)
        if (!l.waiting) (dirty ??= { ...sync.dirty })[l.id] = now
      }
      if (p) keepDropped(c.id, p.lines, c.lines)
    }
    const st = (chats ?? sync.chats)[c.id]
    const hash = metaHash(c)
    if (st?.hash === hash) continue
    // A fresh empty chat is not anyone's yet.
    if (!st && !c.lines.length) continue
    // Your rename, a blank rename, or a clear: the name is yours as of now. The BIMBY's names keep your last time.
    const yours = !!st && (c.titleBy === "you" || !c.titleBy)
    const archivedChanged = !!st?.archived !== !!c.archived
    const stamp: ChatStamp = { ...st, origin: st?.origin ?? deps.device(), namedAt: yours ? now : (st?.namedAt ?? 0), metaAt: now, ...stampMeta(c), dirty: true, ...(archivedChanged ? { archivedAt: now } : {}) }
    if (!c.titleBy) delete stamp.titleBy
    if (!c.archived) delete stamp.archived
    ;(chats ??= { ...sync.chats })[c.id] = stamp
  }
  // A chat no longer on this device (its cap, or a delete): an unsent line in it is kept.
  const goneChats = new Set(sync.gone.convos)
  for (const [cid, p] of before) if (!goneChats.has(cid)) keepDropped(cid, p.lines, [])
  if (dirty || orphans || chats) useBimChatSyncStore.setState({ ...(dirty ? { dirty } : {}), ...(orphans ? { orphans } : {}), ...(chats ? { chats } : {}) })
}

// ---------------------------------------------------------------------------------------------------------------
// Push

/** What this device owes the hub right now. */
export function pendingPush(s: ChatState = useBimChatStore.getState(), sync: SyncState = useBimChatSyncStore.getState()): { convos: PushConvo[]; gone: SyncState["gone"]; lines: number } {
  const out = new Map<string, PushConvo>()
  const device = deps.device()
  const convo = (id: string): PushConvo => {
    let c = out.get(id)
    if (!c) {
      const st = sync.chats[id]
      c = { id, lines: [], ...(st ? { origin: st.origin ?? device, startedAt: st.startedAt } : {}) }
      if (st?.dirty) Object.assign(c, { title: st.title, ...(st.titleBy ? { titleBy: st.titleBy } : {}), ...(st.titledAt != null ? { titledAt: st.titledAt } : {}), namedAt: st.namedAt, metaAt: st.metaAt, ...(st.archivedAt ? { archived: !!st.archived, archivedAt: st.archivedAt } : {}) })
      out.set(id, c)
    }
    return c
  }
  let lines = 0
  const sent = new Set<string>()
  for (const c of chatsOf(s)) {
    for (const l of c.lines) {
      if (l.waiting) continue
      const rev = sync.dirty[l.id] ?? (l.rev ? 0 : Date.parse(l.at) || 1)
      if (!rev) continue
      convo(c.id).lines.push({ ...l, rev, from: l.from ?? device })
      sent.add(l.id)
      lines++
    }
  }
  for (const [id, o] of Object.entries(sync.orphans)) {
    if (sent.has(id)) continue
    convo(o.convoId).lines.push({ ...o.line, rev: sync.dirty[id] ?? o.line.rev ?? (Date.parse(o.line.at) || 1), from: o.line.from ?? device })
    lines++
  }
  for (const [id, st] of Object.entries(sync.chats)) if (st.dirty) convo(id)
  return { convos: [...out.values()], gone: { convos: sync.gone.convos, lines: sync.gone.lines, kept: sync.gone.kept ?? [] }, lines }
}

/** Split a push so no POST carries more than `PUSH_BATCH` lines. Tombstones go with the first. */
function batches(p: ReturnType<typeof pendingPush>, limit = PUSH_BATCH): PushPart[] {
  const out: { convos: PushConvo[]; gone: SyncState["gone"] }[] = []
  let cur: PushConvo[] = []
  let n = 0
  const flush = () => {
    out.push({ convos: cur, gone: out.length ? { convos: [], lines: {}, kept: [] } : p.gone })
    cur = []
    n = 0
  }
  for (const c of p.convos) {
    for (let i = 0; i === 0 || i < c.lines.length; i += limit) {
      const part = { ...c, lines: c.lines.slice(i, i + limit) }
      if (n && n + part.lines.length > limit) flush()
      cur.push(part)
      n += part.lines.length
    }
  }
  if (cur.length || !out.length) flush()
  return out
}

/** The hub took these: clear them from the outbox and give the store's lines their `rev`. */
function acked(sent: PushPart): void {
  const sync = useBimChatSyncStore.getState()
  const revs = new Map<string, BimLine>()
  for (const c of sent.convos) for (const l of c.lines) revs.set(l.id, l)
  const dirty = Object.fromEntries(Object.entries(sync.dirty).filter(([id, r]) => revs.get(id)?.rev !== r))
  const orphans = Object.fromEntries(Object.entries(sync.orphans).filter(([id]) => !revs.has(id)))
  const chats = { ...sync.chats }
  for (const c of sent.convos) {
    const st = chats[c.id]
    if (st?.dirty && c.title != null && st.namedAt === c.namedAt && st.metaAt === c.metaAt) chats[c.id] = { ...st, dirty: false }
  }
  const goneConvos = new Set(sent.gone.convos)
  const lines = Object.fromEntries(
    Object.entries(sync.gone.lines)
      .map(([cid, ids]) => [cid, ids.filter((id) => !(sent.gone.lines[cid] ?? []).includes(id))] as const)
      .filter(([, ids]) => ids.length),
  )
  const kept = (sync.gone.kept ?? []).filter((c) => !goneConvos.has(c.id))
  useBimChatSyncStore.setState({ dirty, orphans, chats, gone: { convos: sync.gone.convos.filter((id) => !goneConvos.has(id)), lines, kept } })
  // The store's copy now matches the hub's: it carries the `rev` (unless it changed again meanwhile).
  const stamp = (ls: BimLine[]) => {
    let hit = false
    const next = ls.map((l) => {
      const up = revs.get(l.id)
      if (!up || l.waiting || l.rev === up.rev || lineKey(l) !== lineKey(up)) return l
      hit = true
      const done = { ...l, rev: up.rev, from: up.from }
      seen.add(done)
      return done
    })
    return hit ? next : ls
  }
  useBimChatStore.setState((s) => {
    const lines2 = stamp(s.lines)
    const past = s.past.map((c) => {
      const ls = stamp(c.lines)
      return ls === c.lines ? c : { ...c, lines: ls }
    })
    return { ...(lines2 !== s.lines ? { lines: lines2 } : {}), ...(past.some((c, i) => c !== s.past[i]) ? { past } : {}) }
  })
}

let pushing: Promise<boolean> | null = null
let pushTimer: ReturnType<typeof setTimeout> | null = null
let backoff = 0

function hasPending(sync: SyncState = useBimChatSyncStore.getState()): boolean {
  if (Object.keys(sync.dirty).length || Object.keys(sync.orphans).length || sync.gone.convos.length || Object.keys(sync.gone.lines).length) return true
  if (Object.values(sync.chats).some((c) => c.dirty)) return true
  return chatsOf(useBimChatStore.getState()).some((c) => c.lines.some((l) => !l.waiting && !l.rev))
}

/** Send everything owed now. True when the hub took all of it. */
export function pushNow(): Promise<boolean> {
  // One at a time. A change made meanwhile has its own push scheduled.
  if (pushing) return pushing
  const job = (async () => {
    try {
      if (!hasPending()) return true
      const hub = await deps.hub()
      let why = "no Mac yet"
      if (hub) {
        try {
          let all = true
          for (const part of batches(pendingPush())) {
            const res = await deps.fetch(`${hub.base}/api/bim-chats`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Accept: "application/json", ...hub.headers },
              body: JSON.stringify({ device: deps.device(), ...part }),
            })
            const body = (await res.json().catch(() => null)) as { ok?: boolean } | null
            if (!res.ok || !body?.ok) {
              why = `hub answered ${res.status}`
              all = false
              break
            }
            acked(part)
          }
          if (all) {
            online()
            return true
          }
        } catch (e) {
          why = e instanceof Error ? e.message : String(e)
        }
      }
      // The hub did not take it all. A downloaded build with a relay drops the rest there.
      const relay = await deps.relay().catch(() => null)
      if (!relay) return offline(why)
      for (const part of batches(pendingPush(), RELAY_BATCH)) {
        const err = await sendViaRelay(relay, part)
        if (err) return offline(`${why}; relay: ${err}`)
      }
      online()
      return true
    } catch (e) {
      return offline(e instanceof Error ? e.message : String(e))
    }
  })()
  // Cleared after it is set: a job that ends before its first await must not leave the lock behind.
  pushing = job
  void job.finally(() => {
    if (pushing === job) pushing = null
  })
  return job
}

/** One part to the relay, halved while it is too big. "" when the relay took all of it, else why not. */
async function sendViaRelay(send: RelaySend, part: PushPart): Promise<string> {
  const r = await send(part)
  if (r.ok) {
    acked(part)
    return ""
  }
  if (!r.tooBig) return r.off ? "off in this build" : r.error || "no answer"
  const halves = halvePart(part)
  if (!halves) return "one line is too big for the relay"
  for (const h of halves) {
    const err = await sendViaRelay(send, h)
    if (err) return err
  }
  return ""
}

/** Two smaller parts, tombstones with the first; null when it cannot shrink (one chat, one line). */
export function halvePart(p: PushPart): [PushPart, PushPart] | null {
  const none: SyncState["gone"] = { convos: [], lines: {}, kept: [] }
  if (p.convos.length > 1) {
    const mid = Math.ceil(p.convos.length / 2)
    return [
      { convos: p.convos.slice(0, mid), gone: p.gone },
      { convos: p.convos.slice(mid), gone: none },
    ]
  }
  const c = p.convos[0]
  if (!c || c.lines.length < 2) return null
  const mid = Math.ceil(c.lines.length / 2)
  return [
    { convos: [{ ...c, lines: c.lines.slice(0, mid) }], gone: p.gone },
    { convos: [{ ...c, lines: c.lines.slice(mid) }], gone: none },
  ]
}

function offline(error: string): false {
  useBimSyncStatus.setState({ state: "offline", error })
  backoff = Math.min(60_000, backoff ? backoff * 2 : 5_000)
  schedulePush(backoff)
  return false
}

function online(): void {
  backoff = 0
  useBimSyncStatus.setState({ state: "ok", lastOkAt: deps.now(), error: "" })
}

function schedulePush(ms = PUSH_AFTER_MS): void {
  if (!started) return
  if (pushTimer) clearTimeout(pushTimer)
  pushTimer = setTimeout(() => {
    pushTimer = null
    void pushNow()
  }, ms)
}

// ---------------------------------------------------------------------------------------------------------------
// Pull

const newConvoId = () => `convo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

/** Hub lines into one chat's lines. Returns the same array when nothing changed. */
export function mergeLines(local: BimLine[], hub: BimLine[], dirty: Record<string, number>): BimLine[] {
  const byId = new Map(local.map((l) => [l.id, l]))
  let touched = false
  for (const h of hub) {
    const cur = byId.get(h.id)
    if (cur?.waiting) continue
    // Changed here and not sent yet: this device's copy goes up next; the hub's older one does not land.
    if (cur && (dirty[h.id] ?? 0) > (h.rev ?? 0)) continue
    if (cur && (cur.rev ?? 0) > (h.rev ?? 0)) continue
    if (cur && cur.rev === h.rev && cur.from === h.from && lineKey(cur) === lineKey(h)) continue
    seen.add(h)
    byId.set(h.id, h)
    touched = true
  }
  return touched ? sortLines([...byId.values()]) : local
}

const dropIds = (lines: BimLine[], ids: Set<string>) => (lines.some((l) => ids.has(l.id) && !l.waiting) ? lines.filter((l) => l.waiting || !ids.has(l.id)) : lines)

/** Merge a pull into the chat store. Chats this device has only part of are returned, to be fetched whole. */
export function applyPull(pull: HubPull): string[] {
  const s = useBimChatStore.getState()
  const sync = useBimChatSyncStore.getState()
  const chats = { ...sync.chats }
  const goneChats = new Set(pull.gone.convos)
  const needWhole: string[] = []
  let open = { id: s.openId, lines: s.lines, meta: s.openMeta, startedAt: s.openStartedAt }
  let past = [...s.past]
  const local = new Map(chatsOf(s).map((c) => [c.id, c]))

  const put = (c: BimConvo) => {
    past = past.filter((p) => p.id !== c.id)
    if (c.archived) {
      past.push(c)
      // Archived on the other device while it was open here: it leaves the screen, and a reply still finds it in past.
      if (c.id === open.id) open = { id: newConvoId(), lines: [], meta: { title: "" }, startedAt: "" }
      return
    }
    if (c.id === open.id) open = { id: c.id, lines: c.lines, meta: { title: c.title, ...(c.titleBy ? { titleBy: c.titleBy } : {}), ...(c.titledAt != null ? { titledAt: c.titledAt } : {}) }, startedAt: c.startedAt }
    else past.push(c)
  }

  for (const hc of pull.convos) {
    if (goneChats.has(hc.id) || sync.gone.convos.includes(hc.id)) continue
    const mine = local.get(hc.id)
    const st = chats[hc.id]
    if (!mine) {
      if (!hc.full) {
        needWhole.push(hc.id)
        continue
      }
      if (!hc.lines.length) continue
      markSeen(hc.lines)
      const c: BimConvo = { id: hc.id, startedAt: hc.startedAt || hc.lines[0]?.at || "", title: hc.title ?? "", ...(hc.titleBy ? { titleBy: hc.titleBy } : {}), ...(hc.titledAt != null ? { titledAt: hc.titledAt } : {}), ...(hc.archived ? { archived: true } : {}), lines: hc.lines.slice(-TRANSCRIPT_CAP) }
      past.push(c)
      chats[hc.id] = { origin: hc.origin, namedAt: hc.namedAt ?? 0, metaAt: hc.metaAt ?? 0, ...(hc.archivedAt ? { archivedAt: hc.archivedAt } : {}), ...stampMeta(c) }
      continue
    }
    const lines = mergeLines(mine.lines, hc.lines, sync.dirty)
    let meta: ConvoMeta = { title: mine.title, ...(mine.titleBy ? { titleBy: mine.titleBy } : {}), ...(mine.titledAt != null ? { titledAt: mine.titledAt } : {}) }
    let stamp: ChatStamp = st ?? { origin: hc.origin, namedAt: 0, metaAt: 0, ...stampMeta(mine) }
    if (hc.title != null && metaNewer(hc, stamp)) {
      meta = { title: hc.title, ...(hc.titleBy ? { titleBy: hc.titleBy } : {}), ...(hc.titledAt != null ? { titledAt: hc.titledAt } : {}) }
      stamp = { ...stamp, namedAt: hc.namedAt ?? 0, metaAt: hc.metaAt ?? 0, dirty: false }
    }
    const startedAt = [mine.startedAt, hc.startedAt].filter(Boolean).sort()[0] ?? ""
    const hubArchive = (hc.archivedAt ?? 0) > (stamp.archivedAt ?? 0)
    const archived = hubArchive ? !!hc.archived : !!mine.archived
    const c: BimConvo = { ...meta, id: hc.id, startedAt, ...(archived ? { archived: true } : {}), lines: lines.length > TRANSCRIPT_CAP ? lines.slice(-TRANSCRIPT_CAP) : lines }
    stamp = { ...stamp, origin: stamp.origin ?? hc.origin, ...(hubArchive && hc.archivedAt ? { archivedAt: hc.archivedAt } : {}), ...stampMeta(c) }
    if (!c.titleBy) delete stamp.titleBy
    if (!c.archived) delete stamp.archived
    chats[hc.id] = stamp
    if (c.lines !== mine.lines || metaHash(c) !== metaHash(mine)) put(c)
  }

  // Lines cleared on the other device.
  for (const [cid, ids] of Object.entries(pull.gone.lines)) {
    const drop = new Set(ids)
    if (cid === open.id) open = { ...open, lines: dropIds(open.lines, drop) }
    else past = past.map((c) => (c.id === cid ? { ...c, lines: dropIds(c.lines, drop) } : c))
  }
  // Chats deleted on the other device. An open one with a turn still running stays until it is done.
  for (const id of goneChats) {
    delete chats[id]
    if (id === open.id && !open.lines.some((l) => l.waiting)) open = { id: newConvoId(), lines: [], meta: { title: "" }, startedAt: "" }
    past = past.filter((c) => c.id !== id)
  }
  past = [...past.filter((c) => !c.archived && c.lines.length).sort((a, b) => (convoLastAt(b) > convoLastAt(a) ? 1 : convoLastAt(b) < convoLastAt(a) ? -1 : 0)).slice(0, CONVO_CAP), ...past.filter((c) => c.archived && c.lines.length)]

  // The sync store first, so the watcher reads these names and lines as the hub's, not as changes made here.
  const pruneDirty = Object.fromEntries(Object.entries(sync.dirty).filter(([id]) => !Object.values(pull.gone.lines).some((ids) => ids.includes(id))))
  const orphans = Object.fromEntries(Object.entries(sync.orphans).filter(([id, o]) => !goneChats.has(o.convoId) && !(pull.gone.lines[o.convoId] ?? []).includes(id)))
  useBimChatSyncStore.setState({ chats, dirty: pruneDirty, orphans })
  const pastChanged = past.length !== s.past.length || past.some((c, i) => c !== s.past[i])
  const openChanged = open.id !== s.openId || open.lines !== s.lines || open.meta !== s.openMeta
  if (pastChanged || openChanged) {
    useBimChatStore.setState({
      ...(pastChanged ? { past } : {}),
      ...(openChanged ? { openId: open.id, lines: open.lines, openMeta: open.meta, openStartedAt: open.lines.length ? open.startedAt || open.lines[0]?.at || "" : open.startedAt } : {}),
    })
  }
  return needWhole
}

let pulling: Promise<boolean> | null = null

/** Push what is owed, then fetch what changed and merge it in. True when the hub answered. */
export function pullNow(): Promise<boolean> {
  if (pulling) return pulling
  const job = (async () => {
    try {
      await pushNow()
      const hub = await deps.hub()
      if (!hub) return offline("no Mac yet")
      const sync = useBimChatSyncStore.getState()
      const hubKey = hub.base || "here"
      // Another hub, or a device that holds no chats: read everything.
      const since = sync.hub === hubKey && chatsOf(useBimChatStore.getState()).some((c) => c.lines.length) ? sync.cursor : 0
      const get = async (q: string): Promise<HubPull | null> => {
        const res = await deps.fetch(`${hub.base}/api/bim-chats?${q}`, { headers: { Accept: "application/json", ...hub.headers } })
        const body = (await res.json().catch(() => null)) as HubPull | null
        return res.ok && body?.ok ? body : null
      }
      const pull = await get(`since=${since}`)
      if (!pull) return offline("hub did not answer")
      const whole = applyPull(pull)
      if (whole.length) {
        const more = await get(`since=${pull.seq}&ids=${encodeURIComponent(whole.join(","))}`)
        // The cursor stays put: the next pull asks again for what this one could not finish.
        if (!more) return offline("hub did not answer")
        applyPull({ ...more, convos: more.convos.filter((c) => whole.includes(c.id) || c.full) })
      }
      useBimChatSyncStore.setState({ cursor: pull.seq, hub: hubKey })
      online()
      return true
    } catch (e) {
      return offline(e instanceof Error ? e.message : String(e))
    }
  })()
  pulling = job
  void job.finally(() => {
    if (pulling === job) pulling = null
  })
  return job
}

/** Every line of yours the hub still holds. The device chat is capped; the hub is not. Empty when the hub is quiet. */
export async function hubChatLines(): Promise<Pick<BimLine, "id" | "at" | "who" | "text">[]> {
  const hub = await deps.hub()
  if (!hub) return []
  const res = await deps.fetch(`${hub.base}/api/bim-chats?since=0`, { headers: { Accept: "application/json", ...hub.headers } })
  const body = (await res.json().catch(() => null)) as HubPull | null
  if (!res.ok || !body?.ok || !Array.isArray(body.convos)) return []
  const out: Pick<BimLine, "id" | "at" | "who" | "text">[] = []
  for (const convo of body.convos) {
    for (const line of convo.lines ?? []) {
      if (line?.who === "you" && line.id && line.text) out.push({ id: line.id, at: line.at ?? "", who: line.who, text: line.text })
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Start

let started = false
let stops: (() => void)[] = []

/** Start watching the chat store (once per page). Lines there now are the baseline; unsent ones still go up. */
export function startBimChatSync(): void {
  if (started) return
  // A dev hot reload runs this file again: the old copy's watcher stops first.
  const page = globalThis as { __brain2BimSyncStop?: () => void }
  page.__brain2BimSyncStop?.()
  page.__brain2BimSyncStop = stopBimChatSync
  started = true
  const s = useBimChatStore.getState()
  const sync = useBimChatSyncStore.getState()
  const chats = { ...sync.chats }
  let added = false
  for (const c of chatsOf(s)) {
    markSeen(c.lines)
    // Chats from before sync: this device's. They go up once with every line, under its name.
    if (!chats[c.id] && c.lines.length) {
      chats[c.id] = { origin: deps.device(), namedAt: 0, metaAt: 1, ...stampMeta(c), dirty: true }
      if (!c.titleBy) delete chats[c.id].titleBy
      added = true
    }
  }
  if (added) useBimChatSyncStore.setState({ chats })
  stops = [
    useBimChatStore.subscribe((next, prev) => watch(next, prev)),
    useBimChatSyncStore.subscribe((next, prev) => {
      if (next.dirty !== prev.dirty || next.orphans !== prev.orphans || next.gone !== prev.gone || next.chats !== prev.chats) if (hasPending(next)) schedulePush()
    }),
  ]
  if (hasPending()) schedulePush()
}

/** Tests: forget the watcher, timers and baseline. */
export function stopBimChatSync(): void {
  stops.forEach((f) => f())
  stops = []
  started = false
  seen = new WeakSet()
  if (pushTimer) clearTimeout(pushTimer)
  pushTimer = null
  backoff = 0
  pushing = null
  pulling = null
}

/** While BIM is open: start sync, pull now, on app focus, and every 20 s. */
export function useBimChatSync(): void {
  useEffect(() => {
    startBimChatSync()
    void pullNow()
    const pull = () => {
      if (document.visibilityState !== "hidden") void pullNow()
    }
    const every = setInterval(pull, PULL_EVERY_MS)
    window.addEventListener("focus", pull)
    window.addEventListener("online", pull)
    document.addEventListener("visibilitychange", pull)
    return () => {
      clearInterval(every)
      window.removeEventListener("focus", pull)
      window.removeEventListener("online", pull)
      document.removeEventListener("visibilitychange", pull)
    }
  }, [])
}
