/**
 * lib/verdict-replay/transcript.ts — Read a BIM chat transcript into messages (pure)
 *
 * Two shapes are read:
 * - the text export (`data/bim-log-export/*-bim-chat-transcript.txt`): `=== <chat title> <ISO>` opens a chat, then
 *   `MM-DDTHH:MM YOU: …` or `MM-DDTHH:MM bim[kind]: …` / `bim{status}: …`, one message per line, `⏎` for a newline.
 *   The year comes from the chat's header; a header with no time (`=== OPEN`) takes `fallbackYear`.
 * - the JSONL export (`bim-chat.jsonl`, the `bimchat-transcript` store): `{ ts, role, text, kind?, status? }`.
 *
 * Times are UTC minutes in the text export. Within a chat the file order is kept, not the clock order: a reply is
 * stamped when it finished, so it can carry a later minute than the next line.
 */

export interface ChatMsg {
  /** The chat it was said in (the text export's title; `chat` for the JSONL export). */
  chat: string
  /** Order in the file. */
  i: number
  /** Epoch ms. */
  at: number
  role: "you" | "bim"
  text: string
  /** `bim[kind]`: the reply's kind (`event-log`, `tell`, `mood` …). */
  kind?: string
  /** `bim{status}`: `error`, `needs_clarify` … */
  status?: string
  /** On a BIM reply from the synced chats: the person's thumb (`lib/bim-feedback.ts`). */
  mark?: "up" | "down"
  /** On a BIM reply from the synced chats: the person's feedback comments, oldest first. */
  comments?: string[]
  /** From the synced chats: the line's own id. */
  id?: string
  /** On a BIM reply from the synced chats: the id of the person's line it answers. A slow reply can land after later lines. */
  replyTo?: string
}

const HEAD = /^===\s+(.*?)\s*(\d{4}-\d{2}-\d{2}T[\d:.]+Z)?\s*$/
const LINE = /^(\d{2})-(\d{2})T(\d{2}):(\d{2})\s+(YOU|bim)(?:\[([^\]]*)\])?(?:\{([^}]*)\})?:\s?(.*)$/

export function parseTranscriptText(text: string, opts: { fallbackYear?: number } = {}): ChatMsg[] {
  const out: ChatMsg[] = []
  let chat = "chat"
  let year = opts.fallbackYear ?? new Date().getUTCFullYear()
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "")
    const h = line.startsWith("===") ? HEAD.exec(line) : null
    if (h) {
      chat = (h[1] || "chat").trim() || "chat"
      year = h[2] ? Number(h[2].slice(0, 4)) : (opts.fallbackYear ?? year)
      continue
    }
    const m = LINE.exec(line)
    if (!m) continue
    const [, mo, d, hh, mm, who, kind, status, body] = m
    out.push({
      chat,
      i: out.length,
      at: Date.UTC(year, Number(mo) - 1, Number(d), Number(hh), Number(mm)),
      role: who === "YOU" ? "you" : "bim",
      text: body!.replace(/ ⏎ /g, "\n").replace(/⏎/g, "\n").trim(),
      ...(kind ? { kind } : {}),
      ...(status ? { status } : {}),
    })
  }
  return out
}

/** A line of the hub's synced chats (`<userDataDir>/private/bim-chats.json`, `lib/bim-chat-sync/`), cut to what is read. */
interface SyncedLine {
  at?: string
  who?: string
  text?: string
  kind?: string
  status?: string
  id?: string
  replyTo?: string
  feedback?: { mark?: string; comments?: { text?: string }[] }
}

/**
 * The hub's synced chats: every chat from the Mac and the iPhone, kept since 2026-12-02. One `ChatMsg` per line, each
 * chat in time order under its title (and id, so two chats with one title stay apart). A `waiting` slot is dropped.
 */
export function fromSyncedChats(store: unknown): ChatMsg[] {
  const convos = (store as { convos?: Record<string, { id?: string; title?: string; lines?: Record<string, SyncedLine> }> } | null)?.convos
  if (!convos || typeof convos !== "object") return []
  const out: ChatMsg[] = []
  const chats = Object.values(convos).sort((a, b) => firstAt(a.lines) - firstAt(b.lines))
  for (const c of chats) {
    const chat = `${c.title || "chat"} · ${c.id ?? ""}`.trim()
    const lines = Object.values(c.lines ?? {})
      .map((l) => ({ l, at: Date.parse(String(l.at ?? "")) }))
      .filter((x) => Number.isFinite(x.at) && typeof x.l.text === "string" && x.l.status !== "waiting")
      .sort((a, b) => a.at - b.at)
    for (const { l, at } of lines) {
      const role = l.who === "you" ? "you" : "bim"
      out.push({
        chat,
        i: out.length,
        at,
        role,
        text: l.text!,
        ...(role === "bim" && typeof l.kind === "string" ? { kind: l.kind } : {}),
        ...(role === "bim" && typeof l.status === "string" && l.status !== "ok" && l.status !== "done" ? { status: l.status } : {}),
        ...(role === "bim" ? feedbackOf(l) : {}),
        ...(typeof l.id === "string" && l.id ? { id: l.id } : {}),
        ...(role === "bim" && typeof l.replyTo === "string" && l.replyTo ? { replyTo: l.replyTo } : {}),
      })
    }
  }
  return out
}

/** A reply's thumb and comments, as plain fields. */
function feedbackOf(l: SyncedLine): Pick<ChatMsg, "mark" | "comments"> {
  const fb = l.feedback
  const mark = fb?.mark === "up" || fb?.mark === "down" ? fb.mark : undefined
  const comments = Array.isArray(fb?.comments) ? fb.comments.map((c) => String(c?.text ?? "").trim()).filter(Boolean) : []
  return { ...(mark ? { mark } : {}), ...(comments.length ? { comments } : {}) }
}

const firstAt = (lines?: Record<string, SyncedLine>) => Math.min(...Object.values(lines ?? {}).map((l) => Date.parse(String(l.at ?? "")) || Infinity))

/**
 * Many sources as one transcript. The first source wins: a message of a later source is dropped when the first
 * sources already hold the same speaker and words within 3 minutes (the text export keeps minutes only). Chats keep
 * their own order; `i` is renumbered so every source follows the one before.
 */
export function mergeSources(...sources: readonly (readonly ChatMsg[])[]): ChatMsg[] {
  const out: ChatMsg[] = []
  const seen = new Map<string, number[]>()
  const key = (m: ChatMsg) => `${m.role}|${m.text.toLowerCase().replace(/\s+/g, " ").trim()}`
  for (const src of sources) {
    const mine: ChatMsg[] = []
    for (const m of [...src].sort((a, b) => a.i - b.i)) {
      const k = key(m)
      if ((seen.get(k) ?? []).some((t) => Math.abs(t - m.at) <= 3 * 60_000)) continue
      mine.push(m)
    }
    for (const m of mine) {
      const k = key(m)
      seen.set(k, [...(seen.get(k) ?? []), m.at])
      out.push({ ...m, i: out.length })
    }
  }
  return out
}

/** Rows of the JSONL export. Rows that are not a chat message are dropped. */
export function fromChatRows(rows: readonly unknown[], chat = "chat"): ChatMsg[] {
  const out: ChatMsg[] = []
  for (const r of rows) {
    if (!r || typeof r !== "object") continue
    const o = r as Record<string, unknown>
    const at = Date.parse(String(o.ts ?? o.at ?? ""))
    if (!Number.isFinite(at) || typeof o.text !== "string") continue
    const role = o.role === "you" || o.role === "user" ? "you" : "bim"
    out.push({
      chat: typeof o.chat === "string" ? o.chat : chat,
      i: out.length,
      at,
      role,
      text: o.text,
      ...(role === "bim" && typeof o.kind === "string" ? { kind: o.kind } : {}),
      ...(role === "bim" && typeof o.status === "string" && o.status !== "ok" ? { status: o.status } : {}),
    })
  }
  return out
}
