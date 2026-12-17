/**
 * lib/bim-health/flags.mjs — Which BIM chat turns went wrong, for any user (pure)
 *
 * Reads one user's synced chats (`<userDataDir>/private/bim-chats.json`, the shape `lib/bim-chat-sync/merge.mjs`
 * keeps) and returns the turns that need a look. A turn is one line the person sent and the BIM lines that answer
 * it (`replyTo`), or, for a reply that names no line, the BIM lines after it up to their next line. Plain JS so the hub, the private admin dashboard and vitest share one reader.
 *
 * A turn is flagged for what BIM did (`error`, `no-model`, `dont-know`, `clarify`, `no-reply`, `fell-to-log`,
 * `slow`) or for what the person did next (`undone`, `corrected`, `resent`). The second kind is the strongest
 * signal: the person told us it was wrong. Used by the admin dashboard's Health page and by `npm run bim:health`,
 * and by `npm run bim:new-lines`, which puts flagged lines first in the queue to label.
 * Side BIMBY chats use the same reasons in `side-threads.mjs`, and their misses stay with that BIMBY.
 */

/** Why a turn was flagged. Order is the order the Health page shows them in. */
export const REASONS = {
  error: "BIM answered with an error (a failed turn, a timeout, a turn lost when BIM closed)",
  "no-model": "No model was reachable, so BIM could not answer",
  "no-reply": "BIM never answered the line",
  undone: "The person undid what BIM did",
  corrected: "The person's next line said BIM got it wrong",
  resent: "The person sent the same line again soon after",
  "fell-to-log": "A correction or unclear line ended as a plain Text log",
  "dont-know": "BIM said it does not know",
  clarify: "BIM asked for a clearer line",
  slow: "A stage took longer than the slow limit",
}

/** Reasons the person gave by what they did next. */
export const PERSON_SIGNALS = ["undone", "corrected", "resent"]

const NO_MODEL = /can['’]t reach the (local )?models?|no model is reachable|model (is )?not reachable/i
const DONT_KNOW = /^\s*I don['’]t know\b/i
const UNDO_REPLY = /^\s*(Undone|Undid)\b/i
const CORRECTION = /^\s*(no+\b|nope\b|wrong\b|not (that|what|right)\b|that['’]?s (not|wrong)\b|that is (not|wrong)\b|i meant\b|i said\b|actually\b|undo\b)/i
const SECONDS = /(\d+(?:\.\d+)?)s\b/g
const RESEND_MS = 10 * 60 * 1000
const NO_REPLY_GRACE_MS = 5 * 60 * 1000
/** Lines sent this close together are one burst; BIM may answer the burst once. */
const BURST_MS = 60 * 1000

const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim()
const atMs = (l) => Date.parse(String(l?.at ?? "")) || 0
const routeHead = (route) => String(route ?? "").split("·")[0].trim().toUpperCase()

/** Longest stage time a route chip names, in ms ("ASK · q2.5 14b · 20.3s" → 20300). */
export function routeMs(route) {
  let max = 0
  for (const m of String(route ?? "").matchAll(SECONDS)) max = Math.max(max, Number(m[1]) * 1000)
  return max
}

/** Every turn of every chat, oldest first. BIM lines before the person's first line (a welcome) are not a turn. */
export function turnsOf(hub) {
  const out = []
  for (const convo of Object.values(hub?.convos ?? {})) {
    if (!convo || typeof convo !== "object") continue
    const lines = Object.values(convo.lines ?? {})
      .filter((l) => l && typeof l.text === "string" && !l.waiting && l.status !== "waiting")
      .sort((a, b) => atMs(a) - atMs(b))
    // A reply joins the line it names (`replyTo`): a slow turn's reply can land after lines sent later.
    // A reply that names none (a check-in, an old line) joins the line before it.
    /** @type {Map<string, { replies: any[] }>} */
    const byId = new Map()
    /** @type {{ chatId: string, title: string, origin: string, you: any, replies: any[] } | null} */
    let turn = null
    for (const line of lines) {
      if (line.who === "you") {
        turn = { chatId: String(convo.id ?? ""), title: String(convo.title || "Chat"), origin: String(convo.origin || ""), you: line, replies: [] }
        byId.set(String(line.id ?? ""), turn)
        out.push(turn)
      } else {
        const owner = (line.replyTo && byId.get(String(line.replyTo))) || turn
        if (owner) owner.replies.push(line)
      }
    }
  }
  return out.sort((a, b) => atMs(a.you) - atMs(b.you))
}

/**
 * The turns that need a look, newest first.
 * `now` decides when a line with no reply counts as unanswered. `slowMs` is the slow limit (default 20 s).
 */
export function flagTurns(hub, { now = Date.now(), slowMs = 20000 } = {}) {
  const turns = turnsOf(hub)
  const byChat = new Map()
  for (const t of turns) {
    if (!byChat.has(t.chatId)) byChat.set(t.chatId, [])
    byChat.get(t.chatId).push(t)
  }
  const flagged = []
  for (const list of byChat.values()) {
    for (let i = 0; i < list.length; i++) {
      const t = list[i]
      const next = list[i + 1]
      const reasons = new Set()
      const replyText = t.replies.map((r) => r.text).join("\n")
      const route = t.replies.map((r) => r.route).filter(Boolean).join(" | ")
      for (const r of t.replies) {
        if (r.status === "error") reasons.add("error")
        if (r.status === "needs_clarify") reasons.add("clarify")
        if (NO_MODEL.test(r.text)) reasons.add("no-model")
        if (DONT_KNOW.test(r.text)) reasons.add("dont-know")
        // Typed facts first (`lib/ingest/bim-line-facts.ts`, lines since 2026-12-09); older lines only have the label.
        const head = r.facts?.area || routeHead(r.route)
        if ((head.startsWith("CORRECT") || head.startsWith("UNCLEAR")) && /^\s*Logged:/i.test(r.text)) reasons.add("fell-to-log")
        if ((r.facts?.slowestMs ?? routeMs(r.route)) > slowMs) reasons.add("slow")
      }
      if (!t.replies.length && (next ? atMs(next.you) - atMs(t.you) > BURST_MS : now - atMs(t.you) > NO_REPLY_GRACE_MS)) reasons.add("no-reply")
      if (next) {
        if (next.replies.some((r) => UNDO_REPLY.test(r.text))) reasons.add("undone")
        else if (CORRECTION.test(next.you.text)) reasons.add("corrected")
        if (norm(next.you.text) === norm(t.you.text) && atMs(next.you) - atMs(t.you) <= RESEND_MS) reasons.add("resent")
      }
      if (!reasons.size) continue
      flagged.push({
        chatId: t.chatId,
        title: t.title,
        origin: t.origin,
        lineId: String(t.you.id ?? ""),
        at: String(t.you.at ?? ""),
        text: t.you.text,
        reply: replyText.length > 600 ? `${replyText.slice(0, 600)}…` : replyText,
        route,
        reasons: Object.keys(REASONS).filter((k) => reasons.has(k)),
        ...(next ? { nextText: next.you.text.slice(0, 300) } : {}),
      })
    }
  }
  return flagged.sort((a, b) => b.at.localeCompare(a.at))
}

/** Counts for one user: turns, flagged turns, per reason, and when they last spoke to BIM. */
export function healthSummary(hub, opts = {}) {
  const turns = turnsOf(hub)
  const flagged = flagTurns(hub, opts)
  const byReason = {}
  for (const f of flagged) for (const r of f.reasons) byReason[r] = (byReason[r] ?? 0) + 1
  const lastAt = turns.length ? String(turns[turns.length - 1].you.at ?? "") : ""
  return {
    chats: Object.keys(hub?.convos ?? {}).length,
    turns: turns.length,
    flagged: flagged.length,
    personSignals: flagged.filter((f) => f.reasons.some((r) => PERSON_SIGNALS.includes(r))).length,
    byReason,
    lastAt,
  }
}
