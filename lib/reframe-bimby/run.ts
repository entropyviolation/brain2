/**
 * lib/reframe-bimby/run.ts — The Reframe BIMBY in BIM chat
 *
 * `reframe: <stuck thing>` starts the three questions. While a chat reframe is
 * open (`OPEN_MS`), the next plain line is its answer; a line that starts
 * with one of BIM's own verbs (`log:`, `to do today:`) goes on as usual, so a
 * tapped route still files. `reframes` lists the last ten.
 */
import { answerReframe, asksForReframes, readReframeStart, startReframe, summarizeReframe, type Choice } from "./flow"
import { openChatReframe, useReframeStore } from "./store"

export interface ReframeReply {
  text: string
  route: string
  choices: Choice[]
}

function newId(now: Date): string {
  return `rf-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** `isVerb`: the line starts with one of BIM's commands, which an open reframe must not swallow. */
export function tryReframe(text: string, now: Date, isVerb: (text: string) => boolean = () => false): ReframeReply | null {
  const store = useReframeStore.getState()
  if (asksForReframes(text)) {
    const last = store.reframes.filter((r) => r.step === "done").slice(-10).reverse()
    return {
      text: last.length ? last.map((r) => `• ${summarizeReframe(r)}`).join("\n") : "No reframes kept yet. Try: reframe: <what you are stuck on>",
      route: "REFRAME · list · code",
      choices: [],
    }
  }
  const problem = readReframeStart(text)
  if (problem) {
    const turn = startReframe(problem, newId(now), now)
    store.save(turn.reframe!)
    return { text: turn.reply, route: "REFRAME · goal · code", choices: turn.choices }
  }
  const open = openChatReframe(store.reframes, now)
  if (!open || isVerb(text)) return null
  const turn = answerReframe(open, text, now)
  if (turn.reframe) store.save(turn.reframe)
  else store.remove(open.id)
  return { text: turn.reply, route: `REFRAME · ${turn.reframe?.step ?? "cancel"} · code`, choices: turn.choices }
}
