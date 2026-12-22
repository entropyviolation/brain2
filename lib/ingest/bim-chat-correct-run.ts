/**
 * lib/ingest/bim-chat-correct-run.ts — The `correct` lane: a line that fixes BIM's last turn
 *
 * Split out of `bim-chat.ts` on 2026-12-03. Reading the fix is `bim-correct.ts`; this runs it (undo, move, refile)
 * and keeps the last turn (`noteTurn`, in `mem.last`). "That was a question" sends the line again through `resend`.
 */
import { peekUndoLabel, peekUndoSeq, undoLastAction } from "@/lib/action-history"
import { recordRouteVerdict } from "@/lib/bim-flow/route-verdicts"
import { CORRECT_TTL_MS, parseCorrection, whenLabel, type Correction } from "./bim-correct"
import { undoLastCue } from "./bim-keep"
import { undoLastCommand } from "@/lib/commands-bimby/run"
import { undoLastMoney } from "@/lib/finance-bimby/apply"
import { openMoneyQuestion, tryMoney } from "@/lib/finance-bimby/run"
import { undoLastFood } from "@/lib/food-bimby/apply"
import { useIngestStore } from "./ingest-store"
import { isUndoCommand, isWriteKind } from "./phone-undo"
import { BIM_CHAT_ID, BIM_CHAT_SOURCE, type BimLine, type SendOpts, bimReplyText, executorSend, lineId } from "./bim-chat-line"
import { type LastTurn, mem } from "./bim-chat-memory"
import { inArea } from "./bim-line-facts"
import { retryItemMiss } from "@/lib/item-show-bimby/run"
import { noteItem } from "@/lib/item-show-bimby/attrs"

export const correctLine = (text: string, extra: Partial<BimLine> = {}): BimLine => ({ id: lineId(), at: new Date().toISOString(), who: "bim", text, status: "ok", route: "CORRECT · code", ...extra })
export const tookAs = (turn: LastTurn) => (turn.route?.split(" · ")[0] ?? "ladder").toLowerCase()

/** Undo the last write through the executor's own `undo`. False when something else changed since, so nothing was undone. */
export async function undoLast(now: Date): Promise<boolean> {
  const result = await executorSend("undo", now)
  return /^Undid\b/.test(bimReplyText(result))
}

export const CANT_UNDO = "I could not undo it: something else changed after that line, so I left everything as it is."

/**
 * The `correct` lane (`bim-correct.ts`): the line fixes BIM's last turn. Runs first, in code, and only when there
 * is a fresh last turn and nothing else is open. Null means the line is not a correction.
 */
export async function tryCorrect(
  text: string,
  now: Date,
  opts: SendOpts,
  resend: (text: string, now: Date, opts: SendOpts) => Promise<BimLine>,
): Promise<BimLine | null> {
  const turn = mem.last
  if (!turn || now.getTime() - turn.sentAt.getTime() > CORRECT_TTL_MS || now.getTime() < turn.sentAt.getTime()) return null
  if (mem.ask || mem.tell || mem.fact || openMoneyQuestion() || useIngestStore.getState().getPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID)) return null
  // A lookup that just missed ("I don't have an operation called …"): "*seaglass merch" or "I meant …" is that
  // lookup again with the new name, not a line to file (2026-12-09).
  const again = retryItemMiss(text, turn.route)
  if (again) {
    if (again.openItemId) noteItem(again.openItemId)
    // Missed again: the next fix is a fix to this one.
    mem.last = /miss/.test(again.route) ? { said: text, sentAt: now, at: now, route: again.route } : null
    return correctLine(again.text, {
      route: again.route,
      kind: "tell",
      ...(again.show ? { listShow: again.show } : {}),
      ...(again.openItemId ? { openItemId: again.openItemId } : {}),
      ...(again.go?.length ? { go: again.go } : {}),
    })
  }
  const fix: Correction | null = parseCorrection(text, turn.at)
  if (!fix) return null
  // A money write or a cue is not an executor line, so it is taken back by the lane that made it.
  if (/^MONEY · (?:spend|earning|debt|settle|perk|verdict|receipt)/.test(turn.route ?? "")) {
    if (fix.kind === "undo") {
      mem.last = null
      return correctLine(undoLastMoney(now) ?? "There is nothing recent of the Financial BIMBY's to undo.")
    }
    if (fix.kind === "when" && /^MONEY · (?:spend|earning)/.test(turn.route ?? "")) {
      if (fix.at.getTime() > now.getTime()) return correctLine(`${whenLabel(fix.at)} has not happened yet, so I left it where it is.`)
      if (!undoLastMoney(now)) return correctLine(CANT_UNDO, { status: "error" })
      const again = await tryMoney(turn.said, fix.at, { call: null })
      mem.last = { ...turn, sentAt: now, at: fix.at }
      return correctLine(`Moved to ${whenLabel(fix.at)}.\n${again?.text ?? ""}`)
    }
    if (fix.kind !== "leave") return null
  }
  if (/^FOOD · logged/.test(turn.route ?? "") && fix.kind === "undo") {
    mem.last = null
    return correctLine(undoLastFood(now) ?? "There is nothing recent of the Food BIMBY's to undo.")
  }
  if (/^FOOD · logged/.test(turn.route ?? "") && fix.kind === "when") {
    return correctLine("Each food entry kept the day it was eaten. To move one, open it in Tracking → Food, or say “undo that” and tell me again with the day.")
  }
  if (/^KEEP · cue/.test(turn.route ?? "") && fix.kind === "undo") {
    mem.last = null
    return correctLine(undoLastCue(now) ?? "There is no recent reminder to undo.")
  }
  // A command saved or forgotten just now: "undo" takes that back, not an older executor write. On 2026-12-19
  // "undo" after saving "google it" as a command undid an Inbox filing instead.
  if (/^COMMANDS · (?:saved|updated|forgot)/.test(turn.route ?? "") && fix.kind === "undo") {
    mem.last = null
    return correctLine(undoLastCommand(now) ?? "There is nothing recent of the Commands BIMBY's to undo.")
  }
  const did = turn.filed ? `I filed "${turn.said}"${turn.filedAs ? ` (${turn.filedAs})` : ""}.` : `I did not file "${turn.said}".`

  switch (fix.kind) {
    case "leave":
      mem.last = null
      return correctLine("Okay, left as it is.")
    case "unsure": {
      const other = turn.filed ? { label: "it was a question", text: "that was a question" } : { label: "just log it", text: "just log it" }
      const choices = [...(turn.filed ? [{ label: "undo it", text: "undo that" }] : []), other, { label: "leave it", text: "leave it" }]
      return correctLine(`${did} What should change? You can also say when it was ("no, yesterday at 3pm").`, { status: "needs_clarify", choices })
    }
    case "undo": {
      // A lane's own write (an operation, a list add) is not an executor line: take back that exact undo step, and
      // only while nothing has been done after it.
      if (!turn.filed && turn.undoable) {
        const top = turn.undoable
        if (peekUndoSeq() !== top.seq || peekUndoLabel() !== top.label) return correctLine(CANT_UNDO, { status: "error" })
        if (!undoLastAction()) return correctLine(CANT_UNDO, { status: "error" })
        mem.last = null
        return correctLine(`Undone: ${top.label}.`)
      }
      // A bare "undo" with nothing of this turn's to take back stays the executor's command (the last named write).
      if (!turn.filed && isUndoCommand(text)) return null
      if (!turn.filed) return correctLine(`${did} There is nothing to undo.`)
      if (!(await undoLast(now))) return correctLine(CANT_UNDO, { status: "error" })
      mem.last = null
      return correctLine(`Undone. "${turn.said}" is no longer filed.`)
    }
    case "when": {
      if (!turn.filed) return correctLine(`${did} There is nothing to move.`)
      if (fix.at.getTime() > now.getTime()) return correctLine(`${whenLabel(fix.at)} has not happened yet, so I left it where it is.`)
      if (!(await undoLast(now))) return correctLine(CANT_UNDO, { status: "error" })
      // The same executor line, sent as if at the corrected time, so every verb moves the way it files.
      const result = await executorSend(turn.filed, fix.at)
      if (result.status !== "ok") {
        mem.last = null
        return correctLine(`I undid it but could not file it again at ${whenLabel(fix.at)}: ${bimReplyText(result)}`, { status: "error" })
      }
      mem.last = { ...turn, sentAt: now, at: fix.at }
      return correctLine(`Moved to ${whenLabel(fix.at)}.\n${bimReplyText(result)}`, { kind: result.kind })
    }
    case "is-log": {
      if (turn.filed) return correctLine(`${did} It is already filed.`)
      const result = await executorSend(`log: ${turn.said}`, turn.at)
      recordRouteVerdict({ text: turn.said, was: tookAs(turn), shouldBe: "log", at: now.toISOString() })
      mem.last = result.status === "ok" ? { ...turn, sentAt: now, filed: `log: ${turn.said}`, filedAs: result.kind } : null
      return correctLine(`Filed it, and I will take those words as a log line from now on.\n${bimReplyText(result)}`, { status: result.status, kind: result.kind })
    }
    case "is-ask": {
      if (!turn.filed) return correctLine(`${did} Ask it again and I will answer.`)
      if (!(await undoLast(now))) return correctLine(CANT_UNDO, { status: "error" })
      recordRouteVerdict({ text: turn.said, was: tookAs(turn), shouldBe: "ask", at: now.toISOString() })
      mem.last = null
      const answer = await resend(/\?\s*$/.test(turn.said) ? turn.said : `${turn.said}?`, now, opts)
      return { ...answer, text: `Undone, and I will take those words as a question from now on.\n\n${answer.text}` }
    }
  }
}

/** The writes this chat's executor applied after `newestBefore`, newest first. The ingest log is newest first: everything ahead of that event is new. */
export function writesSince(newestBefore: string | undefined) {
  const events = useIngestStore.getState().events
  const cut = newestBefore ? events.findIndex((e) => e.id === newestBefore) : -1
  return (cut < 0 ? (newestBefore ? [] : events) : events.slice(0, cut)).filter((e) => e.chatId === BIM_CHAT_ID && e.status === "applied" && isWriteKind(e.kind))
}

/**
 * The reply for a turn cut at its time limit. A turn that wrote before it ran out says what it saved, oldest first, with
 * no "try again": sending it again would file it twice. On 2026-12-05 a long work update filed 7 rows, then sat
 * behind slow writes and a model call, and the reply said only "No answer after 180s".
 */
export function cutReplyText(newestBefore: string | undefined, limitS: number): { text: string; saved: boolean } {
  const wrote = writesSince(newestBefore).reverse()
  if (!wrote.length) return { text: `No answer after ${limitS}s, so I moved on to your next line.`, saved: false }
  const rows = wrote.slice(0, 8).map((e) => `• ${e.summary || e.raw}`.slice(0, 160))
  const more = wrote.length > rows.length ? [`• and ${wrote.length - rows.length} more`] : []
  return {
    text: [`That took over ${limitS}s, so I stopped and moved on. Saved before I stopped:`, ...rows, ...more, "Anything else in the line was not filed. Look before you send it again."].join("\n"),
    saved: true,
  }
}

/** The top of the undo stack before a turn runs, so `noteTurn` can tell whether the turn pushed a step of its own. */
export const undoTop = (): number | undefined => peekUndoSeq()

/**
 * Remember this turn for the `correct` lane: the executor line it filed is the newest applied event the send added.
 * `undoBefore` is `undoTop()` from before the turn: a lane write that is not an executor line is kept as `undoable`.
 */
export function noteTurn(asked: string, now: Date, line: BimLine, newestBefore: string | undefined, undoBefore?: number): void {
  // A question BIM asked back ("log it" / "never mind") can still be fixed with "that wasn't a question".
  const askedBack = line.status === "needs_clarify" && /^LADDER · question\b|no model reachable/.test(line.route ?? "")
  if (line.status === "error" || (line.status === "needs_clarify" && !askedBack) || line.reportId || line.wireId || line.dayId || line.habitLineId || inArea(line, "DAY")) {
    mem.last = null
    return
  }
  const wrote = writesSince(newestBefore)[0]
  const seq = peekUndoSeq()
  const label = peekUndoLabel()
  const undoable = !wrote && seq !== undefined && seq !== undoBefore && label ? { label, seq } : null
  mem.last = {
    said: asked,
    sentAt: now,
    at: now,
    ...(line.route ? { route: line.route } : {}),
    ...(askedBack ? { askedBack } : {}),
    ...(wrote ? { filed: wrote.raw, filedAs: wrote.kind } : {}),
    ...(undoable ? { undoable } : {}),
  }
}
