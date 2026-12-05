/**
 * lib/ingest/short-reply.ts — "why", "wait", "nothing", "pull it up": a word or two said back to BIM
 *
 * These answer BIM's last turn. Each was logged as a Tracking line, or sent up the model ladder to come back as
 * "Logged: why" (2026-12-04 review). Now a closed set of them gets a short reply in code: never filed, never a
 * model. A word that is a real log line ("coffee", "shower", "hungry") is not in the set and goes on. Pure.
 */

export interface ShortReply {
  text: string
  /** Which kind of short line it was, for the route chip. */
  kind: "why" | "wait" | "drop" | "ack" | "open" | "what" | "thanks"
}

const SETS: [ShortReply["kind"], RegExp][] = [
  ["why", /^(why|why\s+tho|why though|how come|but why|why not)$/],
  ["wait", /^(wait|wait what|hold on|hang on|one sec|sec|hm+|hmm+|huh|uh+|um+)$/],
  ["drop", /^(nothing|never ?mind|nvm|ignore (that|it|this)|forget it|scratch that|nah)$/],
  ["ack", /^(ok|okay|k|kk|cool|nice|sure|yes|yeah|yep|yup|no|nope|lol|lmao|haha+|ah|oh|ohh+|got it|i see|right|true|fair)$/],
  ["open", /^(pull it up|pull that up|open it|open that|show it|show that|show me)$/],
  ["what", /^(what|wut|wat|\?+|what\?+)$/],
  ["thanks", /^(thanks|thank you|thx|ty|tysm)$/],
]

/** The kind of short line `text` is, or null when it is anything else. Case, end marks and "bim" are ignored. */
export function shortLineKind(text: string): ShortReply["kind"] | null {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[\s,]+bim$/, "")
    .replace(/[.!~…]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
  if (!t || t.split(" ").length > 3) return null
  for (const [kind, re] of SETS) if (re.test(t)) return kind
  return null
}

const quote = (s: string) => {
  const one = s.replace(/\s+/g, " ").trim()
  return one.length > 60 ? `${one.slice(0, 57)}…` : one
}

/** BIM's answer to a short line, given its own last reply. Null when the line is not short. */
export function shortReply(text: string, lastBim?: string): ShortReply | null {
  const kind = shortLineKind(text)
  if (!kind) return null
  const last = lastBim?.trim()
  switch (kind) {
    case "why":
      return {
        kind,
        text: last
          ? `About my last reply (“${quote(last)}”): tap Trace under it to see how I decided, or ask it whole (“why did you log that?”). Nothing filed.`
          : "Why what? Ask it whole and I'll answer. Nothing filed.",
      }
    case "wait":
      return { kind, text: "Waiting. Nothing filed." }
    case "drop":
      return { kind, text: "OK. Nothing filed." }
    case "open":
      return { kind, text: "Nothing to pull up yet: I haven't named an item or list here. Say its name (“pull up Brain2”, “show my grocery list”)." }
    case "what":
      return { kind, text: last ? `My last reply was: “${quote(last)}”. Say what you want to know about it. Nothing filed.` : "Say it whole and I'll answer. Nothing filed." }
    case "thanks":
      return { kind, text: "Any time." }
    default:
      return { kind, text: "OK. Nothing filed." }
  }
}
