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
