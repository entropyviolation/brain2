/**
 * lib/ingest/parse-message.ts — Verb + payload parser for phone ingest
 *
 * Longest alias wins. Prefix-less text parses as `capture` with payload === raw,
 * except a multi-line list dump (`Name:` then items), which is bulk add. The
 * executor sends that verb-less capture to the Tracking log (`log:`) unless it
 * names a list path or a capture flag; bare `inbox` / `open inbox` open Inbox; `inbox:` captures.
 * A header that merely
 * starts with a verb (`Grocery list:`) stays a list name. `get:` (colon
 * required) is the needed-list form of that dump pattern. `now` rolls
 * `before 9/12:` onto the next matching day. Telegram slash commands
 * (`/start`, `/help`, `/stop`, `/info`) are recognized.
 * Colon headers matched before the alias loop include `log:` / `log` (colon optional), `log categories`,
 * `tp:` / `thought process:` / `log: tp:` (colon required on the thought verb),
 * `gt:` / `good time:` (Good Time Journal, colon required),
 * `intake food:`, `intake:`, `switch:` (colon immediately after switch),
 * `st:` / `switch task:`, `so:` / `switch objective:` / `switch goal:`,
 * `cycle:`, `nfc:` (colon required), and `/now` / `/quicklists`.
 * Bare `now` / `status` / `where` are a status readout. `now` with a payload is Now capture.
 * `text` / `sent` / `call` / `called` / `did` / `add` / `got` / `bought` need a colon
 * (a real open grocery line can still check off `got` / `bought` without one).
 * Bare words are not stolen.
 */
import { looksLikeListDump, parseDueBeforeHeader } from "./parse-bulk"
import { parsePathHeader } from "@/lib/smart-parse"
import type { IntakeClass } from "@/lib/time-entries"
import type { IngestIntent, IngestIntentKind } from "./types"
import { asksAboutSelf, stripStrayTail } from "./question-shape"

interface VerbSpec {
  kind: IngestIntentKind
  aliases: string[]
}

const VERBS: VerbSpec[] = [
  { kind: "help", aliases: ["/help", "help", "commands", "?help"] },
  { kind: "info", aliases: ["/info", "instructions", "manual", "cmds", "info"] },
  { kind: "pair", aliases: ["/start", "pair"] },
  { kind: "bulk", aliases: ["bulk add", "bulkadd", "bulk"] },
  { kind: "habit", aliases: ["habit", "did"] },
  { kind: "location", aliases: ["location", "here", "loc", "at"] },
  { kind: "track", aliases: ["tracking", "track", "doing"] },
  { kind: "iphone-screen", aliases: ["phone-screen", "screentime", "screen", "iphone", "ios"] },
  { kind: "iphone-call", aliases: ["phone-call", "called", "call"] },
  { kind: "iphone-text", aliases: ["imessage", "sms", "sent", "text"] },
  { kind: "mood", aliases: ["feeling", "mood", "feel", "state"] },
  { kind: "sleep", aliases: ["slept", "sleep"] },
  { kind: "start", aliases: ["start"] },
  { kind: "stop", aliases: ["/stop", "stop"] },
  { kind: "stopped-activity", aliases: ["stopped"] },
  { kind: "currently", aliases: ["currently", "current"] },
  { kind: "switched-to", aliases: ["switched to", "switch to", "switched"] },
  { kind: "read", aliases: ["peek", "dump", "show", "read"] },
  { kind: "lists", aliases: ["list of lists", "list lists", "lists", "ls"] },
  { kind: "folders", aliases: ["list of folders", "list folders", "folders", "dirs"] },
  { kind: "inbox", aliases: ["dump inbox", "show inbox", "read inbox", "open inbox", "inbox"] },
  { kind: "search", aliases: ["search", "find", "?"] },
  { kind: "today", aliases: ["today", "tdy"] },
  { kind: "habits", aliases: ["habit board", "habits"] },
  { kind: "status", aliases: ["working now", "where", "status", "now"] },
  { kind: "ops", aliases: ["operations", "ops"] },
  { kind: "count", aliases: ["counts", "count"] },
  { kind: "tags", aliases: ["tags"] },
  { kind: "plan-now", aliases: ["plan for now", "plan for rn", "plan now", "plan rn"] },
  { kind: "read-plans", aliases: ["read plans for today", "read plans today", "read plans"] },
  { kind: "read-plan", aliases: ["read plan for today", "read plan today", "latest plan"] },
  { kind: "read-todo-today", aliases: ["read to do today", "read todo today", "read todays list"] },
  { kind: "todo-today", aliases: ["to do today", "todo today", "do today", "tdt"] },
  { kind: "do", aliases: ["next action", "do"] },
  { kind: "morning", aliases: ["good morning", "goodmorning", "gm"] },
  { kind: "night", aliases: ["good night", "goodnight", "gn", "night"] },
  { kind: "reviews", aliases: ["reviews", "rituals"] },
  { kind: "review", aliases: ["review", "ritual"] },
  { kind: "cancel", aliases: ["nevermind", "never mind", "cancel", "quit"] },
  { kind: "gps", aliases: ["gps-log", "geo", "gps"] },
  { kind: "plan", aliases: ["calendar", "agenda"] },
  { kind: "ping", aliases: ["ping", "pong"] },
  { kind: "grocery", aliases: ["groceries", "grocery", "groc", "shop", "shopping", "store"] },
  { kind: "needed", aliases: ["needed"] },
  { kind: "bought", aliases: ["check off", "checkoff", "checkout", "bought", "got", "x"] },
  { kind: "note", aliases: ["day note", "daynote", "dnote", "memo", "note", "jot", "n"] },
  { kind: "iphone-notes", aliases: ["iphone-notes", "iphone notes", "phone notes", "inotes"] },
  { kind: "pin", aliases: ["snapshot", "live", "pin"] },
  { kind: "receipt", aliases: ["receipt", "reciept", "slip"] },
  { kind: "journal", aliases: ["notebook", "journal", "pages", "scan"] },
  { kind: "pdf", aliases: ["pdf"] },
  { kind: "inventory", aliases: ["inventory", "pantry", "inv"] },
  { kind: "capture", aliases: ["quick add", "quickadd", "capture", "idea", "add", "qa"] },
]

const ALIAS_INDEX: { alias: string; kind: IngestIntentKind }[] = VERBS.flatMap((v) =>
  v.aliases.map((alias) => ({ alias: alias.toLowerCase(), kind: v.kind })),
).sort((a, b) => b.alias.length - a.alias.length)

export function parseMessage(raw: string, now = new Date()): IngestIntent {
  const text = String(raw ?? "").replace(/^\uFEFF/, "").trim()
  if (!text) return { kind: "unknown", payload: "", raw: "" }

  const matched = matchVerb(text, now)
  if (matched) return matched

  if (looksLikeListDump(text, now)) return { kind: "bulk", payload: text, raw: text }

  return { kind: "capture", payload: text, raw: text }
}

const QUESTION_LEAD = /^(what|whats|when|where|who|why|how|did|do|does|is|are|was|were|can|could|should|have|has|am)\b/i

/**
 * One short line that opens with a question word and ends in `?` (a stray key after the `?` is forgiven), or a
 * question about you with no `?` ("what does my sleep say"). The ladder will not file it as a log line: it is
 * asking BIM something, not telling it.
 */
export function looksLikeQuestion(text: string): boolean {
  const t = stripStrayTail(text)
  if (t.length > 140 || t.includes("\n")) return false
  return (t.endsWith("?") && QUESTION_LEAD.test(t)) || asksAboutSelf(t)
}

/** True only when the first line actually used a known verb (not prefix-less capture). */
export function looksLikeVerb(text: string, now = new Date()): boolean {
  return matchVerb(text, now) != null
}

function matchVerb(text: string, now: Date): IngestIntent | null {
  const firstLineEnd = text.indexOf("\n")
  const firstLine = (firstLineEnd === -1 ? text : text.slice(0, firstLineEnd)).trim()
  const restLines = firstLineEnd === -1 ? "" : text.slice(firstLineEnd + 1)

  // Bot info: the views you can switch. Not a logged event. Before `log:`.
  if (/^log\s*[:：]?\s*categories\s*$/i.test(firstLine)) {
    return { kind: "log-categories", payload: "", raw: text }
  }

  // Thought process. Colon required on `tp` / `thought process`, so bare words stay capture.
  // `log: tp:` is the same verb. Checked before the general log header.
  const thought = thoughtProcessPayload(firstLine)
  if (thought != null) {
    const payload = [thought, restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "thought-process", payload, raw: text }
  }

  // Good Time Journal. Colon required, so a bare `gt` stays capture.
  const goodTime = /^(?:gt|good\s+time)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (goodTime) {
    const payload = [goodTime[1]!.trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "good-time", payload, raw: text }
  }

  // `log:` / `log-` / `log ` (colon optional) — tracking note, not a habit.
  // `log categories` already returned above. A bare keyword with no log prefix is not this.
  const logHeader = /^(log)(?:\s*[:\-]\s*|\s+)([\s\S]*)$/i.exec(firstLine)
  if (logHeader) {
    const nested = thoughtProcessPayload(logHeader[2].trim())
    if (nested != null) {
      const payload = [nested, restLines].filter((s) => s.length > 0).join("\n")
      return { kind: "thought-process", payload, raw: text }
    }
    const payload = [logHeader[2].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "event-log", payload, raw: text }
  }

  // `nfc:vitamin-d`. Colon required so a bare "nfc" note stays a log line.
  const nfcHeader = /^(nfc)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (nfcHeader) {
    const payload = [nfcHeader[2]!.trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "nfc", payload, raw: text }
  }

  // Colon required so a bare habit keyword is not logged by accident.
  const dhHeader = /^(dh)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (dhHeader) {
    const payload = [dhHeader[2].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "habit-trigger", payload, raw: text }
  }

  // `intake food:` / `intake drink:` / `intake drug:` — class sits before the colon.
  // Bare `intake food coffee` stays capture. Bare `intake:` is the header below.
  const intakeClassHeader = /^(intake)\s+(food|drink|drug)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (intakeClassHeader) {
    const payload = [intakeClassHeader[3].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "intake", payload, raw: text }
  }

  const intakeHeader = /^(intake)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (intakeHeader) {
    const payload = [intakeHeader[2].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "intake", payload, raw: text }
  }

  const switchTask = /^(?:switch\s+task|st)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (switchTask) {
    const payload = [switchTask[1].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "switch-task", payload, raw: text }
  }

  const switchObjective = /^(?:switch\s+objective|switch\s+goal|so)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (switchObjective) {
    const payload = [switchObjective[1].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "switch-objective", payload, raw: text }
  }

  // `switch:` — colon right after the verb. Scope is the next word in the payload.
  const switchHeader = /^switch\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (switchHeader) {
    const payload = [switchHeader[1].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "switch", payload, raw: text }
  }

  const transitHeader = /^(transit)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (transitHeader) {
    const payload = [transitHeader[2].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "transit", payload, raw: text }
  }

  // `cycle: bleeding` / `cycle: spotting off`. Colon required so bare "cycle" is not stolen.
  const cycleHeader = /^(cycle)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (cycleHeader) {
    const payload = [cycleHeader[2].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "cycle", payload, raw: text }
  }

  // `/now` with or without a payload. Bare `now` stays the status alias below.
  const slashNow = /^\/now(?:\s*[:：]\s*|\s+)?([\s\S]*)$/i.exec(firstLine)
  if (slashNow) {
    const payload = [slashNow[1]!.trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "now-capture", payload, raw: text }
  }

  // `/quicklists` or `quicklists`, optional slot number. Other trailing words are not this command.
  const quick = /^(?:\/quicklists|quicklists)(?:\s*[:：]\s*|\s+)(\d+)\s*$/i.exec(firstLine)
  if (quick) return { kind: "quicklists", payload: quick[1]!, raw: text }
  if (/^(?:\/quicklists|quicklists)\s*$/i.test(firstLine)) {
    return { kind: "quicklists", payload: "", raw: text }
  }

  // `get:` (colon required) — same writer as `needed:` (list "needed").
  // Bare `get` / `get milk` stay capture so normal notes are not stolen.
  const getHeader = /^(get)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (getHeader) {
    const payload = [getHeader[2].trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "needed", payload, raw: text }
  }

  // `inbox: …` captures; bare `inbox` / `open inbox` are the read verb below (no `inbox` on capture aliases).
  const inboxCapture = /^(inbox)\s*[:：]\s*([\s\S]*)$/i.exec(firstLine)
  if (inboxCapture) {
    const payload = [inboxCapture[2]!.trim(), restLines].filter((s) => s.length > 0).join("\n")
    return { kind: "capture", payload, raw: text }
  }

  for (const { alias, kind } of ALIAS_INDEX) {
    const hit = matchAlias(firstLine, alias)
    if (!hit) continue
    // `Grocery list:` starts with the grocery verb but is a list header.
    // A bare `grocery:` / `groc:` still means the verb. `iphone-notes 2/3:` is a
    // continuation, not a list named "iphone-notes 2/3".
    if (
      kind !== "iphone-notes" &&
      isListHeader(firstLine, now) &&
      !isBareAlias(firstLine, alias)
    ) {
      continue
    }
    const restOfFirst = hit.rest
    // "cancel all streaming subscriptions", "quit the gym": an errand, not the stop command. Only an empty
    // rest or a word that points at BIM's own work ("cancel that", "quit the walkthrough") stops. 2026-12-13.
    if (kind === "cancel" && (alias === "cancel" || alias === "quit") && !stopsBim(restOfFirst)) continue
    if (kind === "status" && alias === "now" && restOfFirst.length > 0) {
      const payload = [restOfFirst, restLines].filter((s) => s.length > 0).join("\n")
      return { kind: "now-capture", payload, raw: text }
    }
    const payload =
      kind === "bulk" ||
      kind === "grocery" ||
      kind === "needed" ||
      kind === "bought" ||
      kind === "iphone-notes" ||
      kind === "receipt" ||
      kind === "journal" ||
      kind === "inventory" ||
      kind === "plan-now" ||
      kind === "do" ||
      kind === "todo-today" ||
      kind === "gps" ||
      kind === "event-log" ||
      kind === "note" ||
      kind === "currently" ||
      kind === "stopped-activity" ||
      kind === "switched-to" ||
      kind === "now-capture" ||
      kind === "quicklists"
        ? [restOfFirst, restLines].filter((s) => s.length > 0).join("\n")
        : restOfFirst
    return { kind, payload, raw: text }
  }
  return null
}

/** Class named by `intake food:` / `intake drink:` / `intake drug:`. Bare `intake:` is unset. */
export function intakeClassFromMessage(raw: string): IntakeClass | undefined {
  const text = String(raw ?? "").replace(/^\uFEFF/, "").trim()
  const firstLineEnd = text.indexOf("\n")
  const firstLine = (firstLineEnd === -1 ? text : text.slice(0, firstLineEnd)).trim()
  const match = /^intake\s+(food|drink|drug)\s*[:：]/i.exec(firstLine)
  if (!match) return undefined
  const word = match[1]!.toLowerCase()
  if (word === "food" || word === "drink" || word === "drug") return word
  return undefined
}

/**
 * `tp:` / `TP:` / `thought process:` and the same verb after `log:`.
 * Colon required. Returns the rest, which may be empty. Null when this is not that verb.
 */
function thoughtProcessPayload(line: string): string | null {
  const match = /^(?:log\s*[:：]\s*)?(?:thought\s+process|tp)\s*[:：]\s*([\s\S]*)$/i.exec(line.trim())
  if (!match) return null
  return match[1]!.trim()
}

function isListHeader(line: string, now: Date): boolean {
  return parseDueBeforeHeader(line, now) != null || parsePathHeader(line) != null
}

/** What may follow "cancel" / "quit" and still be the stop command: nothing, or BIM's own work. */
const BIM_OBJECT =
  /^(?:(?:that|it|this|all\s+(?:of\s+)?that|everything|the\s+(?:last\s+(?:one|thing)|timer|walkthrough|ritual|review|tour|question|card|paste|command))\b)?[\s.!,]*(?:please|pls|plz|thanks?)?[\s.!]*$/i

function stopsBim(rest: string): boolean {
  return BIM_OBJECT.test(rest.trim())
}

function isBareAlias(line: string, alias: string): boolean {
  const name = line.trim().toLowerCase().replace(/[:：]\s*$/, "").trim()
  return name === alias
}

/**
 * Colon only: the verb is not the command unless `:` follows.
 * Ordinary sentences that merely start with the word are not the verb.
 */
const COLON_ONLY = new Set([
  "text",
  "sent",
  "sms",
  "imessage",
  "call",
  "called",
  "phone-call",
  "did",
  "add",
  "got",
  "bought",
  "checkoff",
  "checkout",
])

/** Snapshot verbs: the whole first line must be the alias alone (`today`, not "Today I need…"). */
const BARE_ONLY = new Set(["today", "tdy"])

/**
 * Bare word dumps. A colon carries a payload. A following space is not the command,
 * so "grocery list" and "grocery store" stay prose.
 */
const BARE_OR_COLON = new Set(["grocery", "groceries", "shop", "shopping"])

/** Bare words that are also how a sentence starts; followed by an article they are prose. A colon is still the command. */
const PROSE_AFTER = new Set(["doing", "tracking"])

function matchAlias(line: string, alias: string): { rest: string } | null {
  const lower = line.toLowerCase()
  if (!lower.startsWith(alias)) return null
  const after = line.slice(alias.length)
  if (BARE_ONLY.has(alias) && after.length > 0) return null
  const colonOnly = COLON_ONLY.has(alias)
  const bareOrColon = BARE_OR_COLON.has(alias)
  if (after.length === 0) {
    if (colonOnly) return null
    return { rest: "" }
  }
  const ch = after[0]
  const colon = ch === ":" || ch === "："
  // "do i have a demo item …?" / "where is …?" asks BIM; it is not the `do` or `where` verb. A colon still is.
  if (!colon && QUESTION_LEAD.test(alias) && (looksLikeQuestion(line) || /^do\s+(?:i|you|u|we)\b/i.test(line))) return null
  if (colonOnly || bareOrColon) {
    if (!colon) return null
    return { rest: after.replace(/^[:：]\s*/, "").trim() }
  }
  // "doing a facemask rn…" is a sentence, not `doing <pen>`: an article after the bare word leaves it prose.
  if (!colon && PROSE_AFTER.has(alias) && /^\s+(?:a|an|the|my|some|this|that)\b/i.test(after)) return null
  if (colon || /\s/.test(ch!)) {
    return { rest: after.replace(/^[:：]\s*/, "").trim() }
  }
  // Telegram `/start123456` without a space still counts for pair.
  if (alias.startsWith("/") && /^\d/.test(after)) {
    return { rest: after.trim() }
  }
  return null
}
