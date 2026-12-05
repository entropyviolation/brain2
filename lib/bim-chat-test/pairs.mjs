/**
 * lib/bim-chat-test/pairs.mjs — Every line you ever sent BIM chat, with the reply it got at the time
 *
 * Plain JS so the hub route (`scripts/bim-chat-test-api.mjs`) and the tests share it. Reads only.
 *
 * - The hub's chats (`<userDataDir>/private/bim-chats.json`): every chat from the Mac and the iPhone, deleted
 *   chats (`kept`) too, marked so.
 * - The older export (`data/bim-log-export/bim-chat.jsonl`, rows from before the hub kept chats). A row whose id
 *   the hub already has is not shown twice.
 *
 * A pair is one line of yours and the BIM lines that answered it: by `replyTo` first, else the BIM lines right
 * after it in the same chat until your next line. Pairs come out oldest first, all chats as one stream.
 */

const CUT = 20_000

const clip = (s) => (typeof s === "string" ? (s.length > CUT ? `${s.slice(0, CUT)}…` : s) : "")

/** The card a reply drew, by name. The hub keeps only the card's id, so the card itself is not shown. */
export function cardKindOf(l) {
  if (l.reportId) return "report card"
  if (l.wireId) return "wire card"
  if (l.dayId) return "day plan card"
  if (l.onboardId) return "setup card"
  if (l.habitLineId) return "habits card"
  if (l.listShow) return `list card: ${String(l.listShow.title ?? "").slice(0, 80)}`
  if (l.timerId) return "timer"
  return undefined
}

/** What a reply keeps: the words and the chips the chat draws under it. */
export function replyOf(l) {
  const cardKind = cardKindOf(l)
  return {
    id: l.id,
    at: l.at,
    text: clip(l.text),
    ...(l.route ? { route: l.route } : {}),
    ...(l.status ? { status: l.status } : {}),
    ...(l.kind ? { kind: l.kind } : {}),
    ...(Array.isArray(l.evidence) && l.evidence.length ? { evidence: l.evidence.slice(0, 40).map(String) } : {}),
    ...(l.general ? { general: true } : {}),
    ...(l.readAs ? { readAs: l.readAs } : {}),
    ...(l.traceId ? { traceId: l.traceId } : {}),
    ...(cardKind ? { cardKind } : {}),
    ...(l.feedback && (l.feedback.mark || l.feedback.comments?.length) ? { feedback: l.feedback } : {}),
  }
}

/** One chat's lines, in time order, as pairs. */
function pairsOfChat(lines, chat) {
  const sorted = [...lines].filter((l) => l && typeof l.text === "string" && (l.who === "you" || l.who === "bim")).sort((a, b) => String(a.at).localeCompare(String(b.at)))
  const byReplyTo = new Map()
  for (const l of sorted) if (l.who === "bim" && l.replyTo) byReplyTo.set(l.replyTo, [...(byReplyTo.get(l.replyTo) ?? []), l])
  const claimed = new Set([...byReplyTo.values()].flat().map((l) => l.id))
  const out = []
  let lastBim = ""
  let open = null
  for (const l of sorted) {
    if (l.who === "you") {
      const replies = byReplyTo.get(l.id) ?? []
      open = {
        id: l.id,
        at: l.at,
        text: clip(l.text),
        chatId: chat.id,
        chatTitle: chat.title || "Untitled chat",
        source: chat.source,
        ...(l.from || chat.origin ? { device: l.from || chat.origin } : {}),
        ...(l.aboutCard ? { aboutCard: l.aboutCard } : {}),
        ...(lastBim ? { lastBim: clip(lastBim).slice(0, 4000) } : {}),
        replies: replies.map(replyOf),
      }
      out.push(open)
      continue
    }
    lastBim = l.text
    // A BIM line no reply claims belongs to your line just before it (an older line had no `replyTo`).
    if (!claimed.has(l.id) && open && !open.replies.some((r) => r.id === l.id)) open.replies.push(replyOf(l))
  }
  return out
}

/**
 * @param {{ convos?: Record<string, any>, kept?: Record<string, any> } | null} hub the hub file, parsed
 * @param {{ ts: string, role: string, text: string, id?: string, status?: string, kind?: string }[]} exportRows
 */
export function chatPairs(hub, exportRows = []) {
  const pairs = []
  const seen = new Set()
  const chats = [
    ...Object.values(hub?.convos ?? {}).map((c) => ({ ...c, source: "hub" })),
    ...Object.values(hub?.kept ?? {}).map((c) => ({ ...c, source: "deleted" })),
  ]
  for (const c of chats) {
    const lines = Object.values(c.lines ?? {})
    for (const l of lines) seen.add(l.id)
    pairs.push(...pairsOfChat(lines, { id: c.id, title: c.title, origin: c.origin, source: c.source }))
  }
  const older = exportRows
    .filter((r) => r && typeof r.text === "string" && typeof r.ts === "string" && !(r.id && seen.has(r.id)))
    .map((r, i) => ({ id: r.id || `export-${i}`, at: r.ts, who: r.role === "you" ? "you" : "bim", text: r.text, status: r.status, kind: r.kind }))
  if (older.length) pairs.push(...pairsOfChat(older, { id: "older-export", title: "Older export", source: "export" }))
  return pairs.sort((a, b) => String(a.at).localeCompare(String(b.at)))
}
