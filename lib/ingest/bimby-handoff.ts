/**
 * lib/ingest/bimby-handoff.ts — "send this to tracking bimby: …", "tell habits bimby i did …" in BIM chat
 *
 * A line that names a BIMBY is handed to that BIMBY's own chat store, word for word, as if it had been
 * typed there. BIM chat does not read it, route it, or file it. The BIMBY runs its usual flow (the
 * Tracking BIMBY proposes blocks that wait for Add; the Habits BIMBY proposes cells that wait for Accept).
 * A line that names no BIMBY but reads as a daily-habit log is handed to the Habits BIMBY too (`tryHabitAuto`),
 * and so is a line that says to update the daily habit, with only the deed that names the habit (`habitUpdateDeed`),
 * and so is "delete all … habits" with the yes or no that answers its "are you sure?" (`tryHabitPurge`).
 * The words start after a colon or dash. With "bimby" or "helper" said, no colon is needed:
 * "tell habits bimby i did skincare, stretched". To add a BIMBY, add a row to `TARGETS`.
 */
import { buildContext } from "@/lib/habit-helper/accept"
import { habitUpdateDeed, readHabitLog } from "@/lib/habit-helper/auto"
import { isPurgeNo, isPurgeYes, readPurge } from "@/lib/habit-helper/purge"
import { livePurge } from "@/lib/habit-helper/run"
import { openAsks, openProposals, useHabitsBimby } from "@/lib/habit-helper/store"
import { useTrackingHelper } from "@/lib/tracking-helper/store"
import { useFinanceBimby } from "@/lib/finance-bimby/store"
import { trySocial } from "@/lib/social-bimby/run"
import { useListsBimbyWindow } from "@/lib/lists-helper/window"
import { looksLikeBookImport } from "@/lib/lists-helper/books"

export type Handoff = { target: string; payload: string }

type Target = {
  id: string
  label: string
  /** Names the person may say, lowercase, without "bimby" or "helper". */
  names: string[]
  /** Runs the payload in that BIMBY's chat and returns what it answered with. `habitLineId` is the Habits BIMBY line BIM chat draws as a card; `reportId` is a plan the Report card draws. */
  run: (payload: string, opts: { llm: boolean }) => Promise<{ text: string; habitLineId?: string; reportId?: string; model?: string }>
}

const TARGETS: Target[] = [
  {
    id: "tracking",
    label: "Tracking BIMBY",
    names: ["tracking", "track", "time tracking", "timeblock", "time block"],
    run: async (payload, { llm }) => {
      const store = useTrackingHelper
      if (store.getState().busy) return { text: "The Tracking BIMBY is still working on something. Send it again in a moment." }
      const before = store.getState().lines.length
      await store.getState().send(payload, { fromBim: true, llm })
      const reply = store.getState().lines.slice(before).reverse().find((l) => l.who === "helper")
      const open = reply?.blocks?.length ?? 0
      const tail = open ? " It waits for your Add; the Inbox shows a notice you can click." : ""
      return { text: `${reply?.text ?? "No answer came back."}${tail}` }
    },
  },
  {
    id: "habits",
    label: "Habits BIMBY",
    names: ["habits", "habit", "daily habits", "daily habit"],
    run: async (payload, { llm }) => {
      const store = useHabitsBimby
      if (store.getState().busy) return { text: "The Habits BIMBY is still working on something. Send it again in a moment." }
      const before = store.getState().lines.length
      await store.getState().send(payload, { fromBim: true, llm })
      const reply = store.getState().lines.slice(before).reverse().find((l) => l.who === "bimby")
      if (!reply) return { text: "No answer came back." }
      // The rows are drawn under BIM's reply as the BIMBY's own table (`components/Bim/habit-card.tsx`), so they are not repeated as text.
      const waits = openProposals(reply).length || openAsks(reply).length
      const tail = waits ? "\nNothing is saved until you Accept, here or in the Habits chat." : ""
      return { text: reply.text + tail, ...(reply.model ? { model: reply.model } : {}), ...(waits ? { habitLineId: reply.id } : {}) }
    },
  },
  {
    id: "social",
    label: "Social BIMBY",
    names: ["social", "friends", "friend", "people", "friendship"],
    run: async (payload) => {
      const plan = await trySocial(payload, new Date(), { forced: true })
      return plan ? { text: plan.text, reportId: plan.reportId } : { text: "The Social BIMBY found no person to file this under. Name them, e.g. “new friend Ada (@handle) …”." }
    },
  },
  {
    id: "finance",
    label: "Financial BIMBY",
    names: ["financial", "finance", "finances", "money", "budget", "spending"],
    run: async (payload) => {
      const store = useFinanceBimby
      if (store.getState().busy) return { text: "The Financial BIMBY is still working on something. Send it again in a moment." }
      const before = store.getState().lines.length
      await store.getState().send(payload)
      const reply = store.getState().lines.slice(before).reverse().find((l) => l.who === "bimby")
      return { text: reply?.text ?? "No answer came back." }
    },
  },
  {
    id: "lists",
    label: "Lists BIMBY",
    names: ["lists"],
    // A handed-in line gets a chat of its own, so it never lands in the middle of a list's chat. It runs there at
    // once and waits on the dock; the plan it makes is approved in that chat, never from BIM.
    run: async (payload) => {
      useListsBimbyWindow.getState().pass(payload, "BIM chat")
      return { text: "It is in a new Lists BIMBY chat on the dock at the bottom. Open it to see the plan; nothing changes until you approve it there." }
    },
  },
]

const names = TARGETS.flatMap((t) => t.names).sort((a, b) => b.length - a.length).map((n) => n.replace(/\s+/g, "\\s+"))
const SUFFIX = "(?:bimby|bimbies|helper|bot|chat|agent)"
const NAME = `(${names.join("|")})(?:\\s+${SUFFIX})*`
/** The name with "bimby" or "helper" said: sure enough to need no colon. */
const NAME_SAID = `(${names.join("|")})\\s+(?:bimby|bimbies|helper)(?:\\s+${SUFFIX})*`
const SEND = "(?:(?:please|pls|can\\s+you|could\\s+you|i\\s+want\\s+you\\s+to)\\s+)*(?:send|route|forward|pass|hand|give|relay|tell|ask|say)(?:\\s+(?:this|that|it|the\\s+following|these\\s+words))?(?:\\s+(?:over|off|along))?\\s+(?:(?:to|over\\s+to)\\s+)?(?:the\\s+|my\\s+)?"
const SENDING = new RegExp(`^\\s*${SEND}${NAME}\\s*[:\\-–—]\\s*([\\s\\S]+)$`, "i")
const DIRECT = new RegExp(`^\\s*(?:to|for)\\s+(?:the\\s+|my\\s+)?${NAME}\\s*:\\s*([\\s\\S]+)$`, "i")
const NAMED = new RegExp(`^\\s*(?:the\\s+|my\\s+)?${NAME_SAID}\\s*:\\s*([\\s\\S]+)$`, "i")
/** "tell habits bimby (that) i did skincare": no colon, so "bimby" or "helper" must be said. */
const BARE = new RegExp(`^\\s*${SEND}${NAME_SAID}[,\\s]+(?:that\\s+)?([\\s\\S]+)$`, "i")

function targetOf(name: string): Target | undefined {
  const key = name.toLowerCase().replace(/\s+/g, " ")
  return TARGETS.find((t) => t.names.includes(key))
}

/** The BIMBY and the exact words to hand it, or null when the line is not a handoff. */
export function parseHandoff(text: string): Handoff | null {
  // "add any new things and their details from the following text into my list: …" is the Lists BIMBY's job, said or not.
  if (looksLikeBookImport(text)) return { target: "lists", payload: text.trim() }
  for (const re of [SENDING, DIRECT, NAMED, BARE]) {
    const m = re.exec(text)
    if (m && targetOf(m[1]!)) return { target: targetOf(m[1]!)!.id, payload: m[2]!.trim() }
  }
  return null
}

const INFO_A = /^\s*(?:the\s+|my\s+)?(.+?)\s+(?:bimby|helper)\s+info(?:rmation)?\s*[?!.]*\s*$/i
const INFO_B = /^\s*(?:info(?:rmation)?\s+(?:on|about|for)|about|tell\s+me\s+about|what\s+(?:is|does))\s+(?:the\s+|my\s+)?(.+?)\s+(?:bimby|helper)\s*[?!.]*\s*$/i

/** The BIMBY a line asks about ("tracking bimby info", "info on the lists bimby"), or null. Names come from the Blueprints. */
export async function parseInfoAsk(text: string): Promise<string | null> {
  const m = INFO_A.exec(text) ?? INFO_B.exec(text)
  if (!m) return null
  const want = m[1]!.toLowerCase().replace(/\s+/g, " ").trim()
  const { listBlueprints } = await import("@/lib/agents/registry")
  const { infoText } = await import("@/lib/agents/info")
  const { agentLabHref } = await import("@/components/Lab/Agents/agent-href")
  const stem = (n: string) => n.toLowerCase().replace(/\s*bimby$/, "")
  const hit =
    listBlueprints().find((b) => stem(b.name) === want) ??
    listBlueprints().find((b) => stem(b.name).replace(/s$/, "") === want.replace(/s$/, "")) ??
    (targetOf(want) ? listBlueprints().find((b) => b.id === ({ tracking: "tracking-helper", habits: "habit-helper", social: "social-bimby", finance: "finance-bimby", lists: "lists-helper" } as Record<string, string>)[targetOf(want)!.id]) : undefined)
  return hit ? infoText(hit, { href: agentLabHref(hit) ?? undefined }) : null
}

/** Hands the payload to its BIMBY. Returns BIM's reply text, or null when the line is not a handoff. */
export async function tryHandoff(text: string, opts: { llm?: boolean } = {}): Promise<{ text: string; route: string; habitLineId?: string; reportId?: string } | null> {
  const info = await parseInfoAsk(text)
  if (info) return { text: info, route: "INFO · BIMBY" }
  const hand = parseHandoff(text)
  if (!hand || !hand.payload) return null
  const target = TARGETS.find((t) => t.id === hand.target)!
  const answer = await target.run(hand.payload, { llm: opts.llm !== false })
  return { text: `Sent to the ${target.label}, as written.\n\n${answer.text}`, route: `HANDOFF · ${target.label}`, ...(answer.habitLineId ? { habitLineId: answer.habitLineId } : {}), ...(answer.reportId ? { reportId: answer.reportId } : {}) }
}

/**
 * A plain line that reads as a daily-habit log ("did skincare, stretched, drank water") goes to the Habits
 * BIMBY without being told to. The test is code (`lib/habit-helper/auto.ts`). `verb` is true when the line
 * starts with one of BIM's commands: only `did …` with two or more habits is taken then, so `did skincare`
 * and every other command stay with the executor. A busy BIMBY takes nothing; the line is filed as before.
 */
export async function tryHabitAuto(text: string, now: Date, verb = false, opts: { llm?: boolean } = {}): Promise<{ text: string; route: string; habitLineId?: string } | null> {
  if (verb && !/^\s*did\b/i.test(text)) return null
  if (useHabitsBimby.getState().busy) return null
  const ctx = buildContext(now)
  // "(update daily habit)": the deed only, so an earlier count in the same sentence is not the amount.
  const deed = habitUpdateDeed(text, ctx.habits, now)
  const read = deed ? null : readHabitLog(text, ctx, { multiOnly: verb })
  if (!deed && !read) return null
  const target = TARGETS.find((t) => t.id === "habits")!
  const payload = deed ?? text
  const answer = await target.run(payload, { llm: opts.llm !== false })
  const by = answer.model ?? "code"
  return {
    text: deed
      ? `You asked to update the daily habit, so I sent “${payload}” to the ${target.label}.\n\n${answer.text}`
      : `That reads as daily habits, so I sent it to the ${target.label}, as written.\n\n${answer.text}`,
    route: deed ? `HANDOFF · ${target.label} · update · ${by}` : `HANDOFF · ${target.label} · auto`,
    ...(answer.habitLineId ? { habitLineId: answer.habitLineId } : {}),
  }
}

/**
 * "Delete all existing habits", "delete all built-in habits", "delete all habits I have never completed" go to the
 * Habits BIMBY, which asks "are you sure?" (`lib/habit-helper/purge.ts`). While that question, asked from BIM chat,
 * is open, a plain yes or no goes back to it too. Code only, so it works with LLM off. Said with "tell habits
 * bimby …", the `handoff` lane takes it first and the BIMBY does the same.
 */
export async function tryHabitPurge(text: string, now: Date): Promise<{ text: string; route: string } | null> {
  const s = useHabitsBimby.getState()
  const open = livePurge(s.pendingPurge, now)
  const reply = !!open?.fromBim && (isPurgeYes(text) || isPurgeNo(text))
  if (!reply && !readPurge(text)) return null
  if (s.busy) return { text: "The Habits BIMBY is still working on something. Send it again in a moment. Nothing was deleted.", route: "HANDOFF · Habits BIMBY · purge" }
  const target = TARGETS.find((t) => t.id === "habits")!
  const answer = await target.run(text, { llm: false })
  return {
    text: reply ? answer.text : `Deleting habits is the Habits BIMBY's job, so I sent it there, as written.\n\n${answer.text}`,
    route: `HANDOFF · ${target.label} · purge`,
  }
}
