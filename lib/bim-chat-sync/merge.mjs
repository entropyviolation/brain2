/**
 * lib/bim-chat-sync/merge.mjs — How BIM chats from the Mac and the iPhone become one set.
 *
 * Plain JS so the hub (`scripts/bim-chats-api.mjs`) and the app (`sync.ts`) run the same rules.
 *
 * - Chats are joined by chat id, lines by line id inside their chat. Nothing is dropped by a cap.
 * - A line's copy with the higher `rev` wins (a reply that replaced its waiting slot, a Make secret rewrite).
 *   A line still `waiting` is never taken: it stays on its own device until its reply is in.
 * - A chat's name: the copy with the later `namedAt` wins (when you last renamed or cleared it), then the later
 *   `metaAt` (when the Title BIMBY last named it). So a BIMBY name never beats a name you gave later.
 * - Tombstones: a deleted chat id, or a cleared line id, never comes back from the other device.
 *   The deleted chat is moved to `kept` (plus any copy sent with the tombstone) and is never pulled.
 * - Lines go in time order; a reply stays right after the line it answers (`sortLines`).
 * - Every change is stamped with the hub's `seq`, so a device asks only for what changed since its last pull.
 *
 * Hub file shape (`<userDataDir>/private/bim-chats.json`):
 *   { version: 1, seq, convos: { [id]: HubConvo }, kept: { [id]: HubConvo & { keptAt } },
 *     gone: { convos: { [id]: seq }, lines: { [chatId]: { [lineId]: seq } } } }
 * HubConvo: { id, startedAt, title, titleBy?, titledAt?, namedAt, metaAt, origin?, seq, lines: { [lineId]: line & { seq } } }
 */

export const ORIGINS = ["mac", "iphone"]
const ID_RE = /^[\w.:-]{1,120}$/
const TITLE_BY = new Set(["ai", "line", "you"])

/** @returns {{ version: number, seq: number, convos: Record<string, any>, kept: Record<string, any>, gone: { convos: Record<string, number>, lines: Record<string, Record<string, number>> } }} */
export const emptyHub = () => ({ version: 1, seq: 0, convos: {}, kept: {}, gone: { convos: {}, lines: {} } })

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v)
const validId = (id) => typeof id === "string" && ID_RE.test(id)
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
export const validOrigin = (v) => (ORIGINS.includes(v) ? v : undefined)

/** A hub file read from disk, made safe to merge into. */
export function normalizeHub(raw) {
  const hub = emptyHub()
  if (!isObj(raw)) return hub
  hub.seq = num(raw.seq)
  if (isObj(raw.convos)) for (const [id, c] of Object.entries(raw.convos)) if (validId(id) && isObj(c)) hub.convos[id] = { ...c, id, lines: isObj(c.lines) ? c.lines : {} }
  if (isObj(raw.gone?.convos)) hub.gone.convos = { ...raw.gone.convos }
  if (isObj(raw.gone?.lines)) for (const [cid, ids] of Object.entries(raw.gone.lines)) if (isObj(ids)) hub.gone.lines[cid] = { ...ids }
  if (isObj(raw.kept)) for (const [id, c] of Object.entries(raw.kept)) if (validId(id) && isObj(c)) hub.kept[id] = { ...c, id, lines: isObj(c.lines) ? c.lines : {} }
  return hub
}

/** A line fit to keep: an id, a time, a side, text. A waiting slot is not. */
export function cleanLine(l) {
  if (!isObj(l) || !validId(l.id) || typeof l.at !== "string" || (l.who !== "you" && l.who !== "bim") || typeof l.text !== "string") return null
  if (l.waiting) return null
  const { seq: _seq, waiting: _w, ...rest } = l
  return rest
}

/** The meta a pushed chat carries, or null when it carries none. */
function cleanMeta(c) {
  if (typeof c.title !== "string") return null
  return {
    title: c.title,
    ...(TITLE_BY.has(c.titleBy) ? { titleBy: c.titleBy } : {}),
    ...(typeof c.titledAt === "number" ? { titledAt: c.titledAt } : {}),
    namedAt: num(c.namedAt),
    metaAt: num(c.metaAt),
  }
}

/** True when meta `a` is newer than meta `b`: your last rename or clear first, then the BIMBY's last name. */
export function metaNewer(a, b) {
  const an = num(a?.namedAt)
  const bn = num(b?.namedAt)
  if (an !== bn) return an > bn
  return num(a?.metaAt) > num(b?.metaAt)
}

/** True when line copy `a` should replace `b`. Equal revs: the incoming copy wins only if it differs. */
export function lineWins(a, b) {
  if (!b) return true
  if (b.waiting) return true
  return num(a.rev) > num(b.rev) || (num(a.rev) === num(b.rev) && lineKey(a) !== lineKey(b))
}

/** A line's content, for "did it change". `seq` and `rev` are bookkeeping, not content. */
export function lineKey(l) {
  const { seq: _s, rev: _r, from: _f, ...rest } = l
  return JSON.stringify(rest, Object.keys(rest).sort())
}

/** Older first; for one time, your line before BIM's reply. Stable otherwise. */
export function byAt(a, b) {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1
  if (a.who !== b.who) return a.who === "you" ? -1 : 1
  return 0
}

/**
 * A chat's lines in time order. A reply sorts with the line it answers (its `at` is when it finished, which can be
 * after lines sent while it ran), so a question and its answer stay together.
 */
export function sortLines(lines) {
  const atOf = new Map(lines.map((l) => [l.id, l.at]))
  const key = (l) => (l.replyTo && atOf.has(l.replyTo) ? atOf.get(l.replyTo) : l.at)
  return [...lines].sort((a, b) => {
    const ka = key(a)
    const kb = key(b)
    if (ka !== kb) return ka < kb ? -1 : 1
    const ra = a.replyTo && atOf.has(a.replyTo) ? 1 : 0
    const rb = b.replyTo && atOf.has(b.replyTo) ? 1 : 0
    return ra - rb || byAt(a, b)
  })
}

const earliest = (a, b) => (!a ? b || "" : !b ? a : a < b ? a : b)

const keptHasBody = (k) => !!k && (Object.keys(k.lines || {}).length > 0 || !!k.title)

/** The deleted chat as the hub keeps it: the copy it already had, plus the one sent with the tombstone. */
function keptFrom(id, prior, record, seq, device = "") {
  const lines = { ...(prior?.lines ?? {}) }
  for (const raw of Array.isArray(record?.lines) ? record.lines : []) {
    const l = cleanLine(raw)
    if (!l) continue
    const cur = lines[l.id]
    if (cur && !lineWins(l, cur)) continue
    const by = cur?.from || validOrigin(l.from)
    lines[l.id] = { ...l, ...(by ? { from: by } : {}), seq }
  }
  const title = typeof record?.title === "string" && record.title ? record.title : prior?.title || ""
  const titleBy = TITLE_BY.has(record?.titleBy) ? record.titleBy : prior?.titleBy
  return {
    id,
    startedAt: earliest(prior?.startedAt, typeof record?.startedAt === "string" ? record.startedAt : ""),
    title,
    ...(titleBy ? { titleBy } : {}),
    ...(prior?.origin ? { origin: prior.origin } : {}),
    ...(prior?.archived ? { archived: true } : {}),
    lines,
    keptAt: seq,
    // When and where it was deleted, for the admin dashboard's deleted chats. Never sent back to a device.
    deletedAt: new Date().toISOString(),
    ...(validOrigin(device) ? { deletedOn: validOrigin(device) } : {}),
    seq,
  }
}

/**
 * Merge one device's push into the hub, in place. Returns true when anything changed.
 * `push`: { device, convos: [{ id, origin?, startedAt?, title?, titleBy?, titledAt?, namedAt?, metaAt?, lines: [] }],
 *           gone: { convos: [id], lines: { [chatId]: [lineId] }, kept?: [{ id, title, lines }] } }
 * A convo may also carry `archived` and `archivedAt` (ms). The later `archivedAt` wins, apart from the name.
 */
export function mergePush(hub, push, device) {
  const seq = hub.seq + 1
  hub.kept ??= {}
  const from = validOrigin(device)
  let changed = false
  const gone = isObj(push?.gone) ? push.gone : {}
  const records = Array.isArray(gone.kept) ? gone.kept : []
  for (const id of Array.isArray(gone.convos) ? gone.convos : []) {
    if (!validId(id)) continue
    const record = records.find((r) => isObj(r) && r.id === id)
    if (hub.gone.convos[id]) {
      // Already deleted. A copy that arrives later fills a hole, and does not bring the chat back.
      if (record && !keptHasBody(hub.kept[id])) {
        const body = keptFrom(id, null, record, seq, device)
        if (keptHasBody(body)) {
          hub.kept[id] = body
          changed = true
        }
      }
      continue
    }
    const body = keptFrom(id, hub.convos[id], record, seq, device)
    if (keptHasBody(body)) hub.kept[id] = body
    hub.gone.convos[id] = seq
    delete hub.convos[id]
    delete hub.gone.lines[id]
    changed = true
  }
  if (isObj(gone.lines)) {
    for (const [cid, ids] of Object.entries(gone.lines)) {
      if (!validId(cid) || hub.gone.convos[cid] || !Array.isArray(ids)) continue
      for (const id of ids) {
        if (!validId(id) || hub.gone.lines[cid]?.[id]) continue
        ;(hub.gone.lines[cid] ??= {})[id] = seq
        if (hub.convos[cid]?.lines[id]) {
          delete hub.convos[cid].lines[id]
          hub.convos[cid].seq = seq
        }
        changed = true
      }
    }
  }
  for (const pc of Array.isArray(push?.convos) ? push.convos : []) {
    if (!isObj(pc) || !validId(pc.id) || hub.gone.convos[pc.id]) continue
    const lines = (Array.isArray(pc.lines) ? pc.lines : []).map(cleanLine).filter(Boolean)
    const meta = cleanMeta(pc)
    let c = hub.convos[pc.id]
    if (!c) {
      // A chat is kept once it has a line or a name; an empty "New chat" is not.
      if (!lines.length && !meta?.titleBy) continue
      c = hub.convos[pc.id] = { id: pc.id, startedAt: "", title: "", namedAt: 0, metaAt: 0, lines: {}, seq }
      changed = true
    }
    if (!c.origin && (validOrigin(pc.origin) || from)) {
      c.origin = validOrigin(pc.origin) || from
      c.seq = seq
      changed = true
    }
    const started = earliest(c.startedAt, typeof pc.startedAt === "string" ? pc.startedAt : "")
    if (started !== c.startedAt) {
      c.startedAt = started
      c.seq = seq
      changed = true
    }
    if (meta && metaNewer(meta, c)) {
      delete c.titleBy
      delete c.titledAt
      Object.assign(c, meta)
      c.seq = seq
      changed = true
    }
    // Archive is its own stamp, so a rename on the other device does not unhide a chat.
    if (typeof pc.archived === "boolean" && num(pc.archivedAt) > num(c.archivedAt)) {
      if (pc.archived) c.archived = true
      else delete c.archived
      c.archivedAt = num(pc.archivedAt)
      c.seq = seq
      changed = true
    }
    const cleared = hub.gone.lines[pc.id] ?? {}
    for (const l of lines) {
      if (cleared[l.id]) continue
      const cur = c.lines[l.id]
      if (cur && !lineWins(l, cur)) continue
      // The device that first sent a line stays its `from`.
      const by = cur?.from || validOrigin(l.from) || from
      c.lines[l.id] = { ...l, ...(by ? { from: by } : {}), seq }
      c.seq = seq
      changed = true
    }
  }
  if (changed) hub.seq = seq
  return changed
}

/** A hub chat for a device: its lines as an array, oldest first, `seq` taken off. Only lines after `since`. */
export function convoOut(c, since = 0) {
  const lines = sortLines(
    Object.values(c.lines)
      .filter((l) => num(l.seq) > since)
      .map(({ seq: _s, ...l }) => l),
  )
  const { seq: _seq, lines: _lines, ...meta } = c
  return { ...meta, lines }
}

/**
 * What changed on the hub after `since`. `ids` asks for whole chats (a device that saw only a chat's new lines).
 * `full` says every line of each chat is here, so a device may add a chat it does not have.
 */
export function readSince(hub, since = 0, ids = []) {
  const want = new Set(ids)
  const convos = []
  for (const c of Object.values(hub.convos)) {
    if (want.has(c.id)) convos.push({ ...convoOut(c, 0), full: true })
    else if (num(c.seq) > since) convos.push({ ...convoOut(c, since), full: since === 0 })
  }
  const gone = { convos: [], lines: {} }
  for (const [id, s] of Object.entries(hub.gone.convos)) if (num(s) > since) gone.convos.push(id)
  for (const [cid, ids2] of Object.entries(hub.gone.lines)) {
    const fresh = Object.entries(ids2).filter(([, s]) => num(s) > since).map(([id]) => id)
    if (fresh.length) gone.lines[cid] = fresh
  }
  return { seq: hub.seq, convos, gone }
}
