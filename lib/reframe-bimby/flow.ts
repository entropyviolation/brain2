/**
 * lib/reframe-bimby/flow.ts — The Reframe BIMBY's three questions (Designing Your Life, ch. 1 and 4)
 *
 * A stuck thought becomes a better question. Three asks, one at a time:
 * 1. the real goal behind it,
 * 2. design (you can act) or gravity (a circumstance you accept and steer around),
 * 3. design: two other routes to the same goal; gravity: the part you can still change.
 *
 * Pure. Code only, no model: the person's own words are the answer. "skip"
 * moves on; "cancel" ends and keeps nothing. The store is `store.ts`, the
 * chat door `run.ts`.
 */

export type ReframeKind = "design" | "gravity"
export type ReframeStep = "goal" | "kind" | "routes" | "more" | "change" | "done"

export interface Reframe {
  id: string
  /** ISO time it started. */
  at: string
  /** ISO time of the last answer. */
  updatedAt: string
  problem: string
  goal?: string
  kind?: ReframeKind
  routes: string[]
  /** Gravity: the part that can still change. */
  change?: string
  step: ReframeStep
  /** The task it was about, when it came from the Night rite's Anchor key. */
  taskId?: string
  source: "chat" | "ritual"
}

export interface Choice {
  label: string
  text: string
}

export interface ReframeTurn {
  reframe: Reframe | null
  reply: string
  choices: Choice[]
}

const SKIP = /^(skip|idk|i don'?t know|not sure|pass)\.?$/i
const CANCEL = /^(cancel|stop|never ?mind|nvm|quit)\.?$/i

export const isSkip = (text: string): boolean => SKIP.test(text.trim())
export const isCancel = (text: string): boolean => CANCEL.test(text.trim())

const SKIP_CANCEL: Choice[] = [
  { label: "Skip", text: "skip" },
  { label: "Cancel", text: "cancel" },
]

export const KIND_CHOICES: Choice[] = [
  { label: "Design: I can act on it", text: "design" },
  { label: "Gravity: I can't change it", text: "gravity" },
  { label: "Cancel", text: "cancel" },
]

/** "reframe: get the perfect garage" · "reframe get the …" · "help me reframe …" → the problem. */
export function readReframeStart(text: string): string | null {
  const m = /^(?:help\s+me\s+)?reframe\b\s*[:：\-]?\s*([\s\S]+)$/i.exec(text.trim())
  const problem = m?.[1]?.trim().replace(/[.?!]+$/, "")
  return problem ? problem : null
}

/** "reframes" / "my reframes" / "list reframes" → the list. */
export function asksForReframes(text: string): boolean {
  return /^(?:(?:my|list|show(?:\s+me)?)\s+)?reframes\??$/i.test(text.trim())
}

export function readKind(text: string): ReframeKind | null {
  const t = text.trim().toLowerCase()
  if (/^(design|d|actionable|i can|i can act|can)\b/.test(t)) return "design"
  if (/^(gravity|g|i can'?t|can'?t|cannot|circumstance)\b/.test(t)) return "gravity"
  return null
}

/** Routes from one answer: one per line, or split on ";", " or ", numbered items. */
export function readRoutes(text: string): string[] {
  const parts = text
    .split(/\n|;|\s+or\s+|(?:^|\s)\d+[.)]\s+/i)
    .map((s) => s.replace(/^[-*•]\s*/, "").trim().replace(/[.,]+$/, ""))
    .filter((s) => s.length > 1)
  return [...new Set(parts)]
}

export function startReframe(
  problem: string,
  id: string,
  now: Date,
  extra: Partial<Pick<Reframe, "taskId" | "source">> = {},
): ReframeTurn {
  const at = now.toISOString()
  const reframe: Reframe = { id, at, updatedAt: at, problem, routes: [], step: "goal", source: extra.source ?? "chat", ...(extra.taskId ? { taskId: extra.taskId } : {}) }
  return {
    reframe,
    reply: `Reframe: “${problem}”.\nWhat is the real goal behind it? What would having it give you?`,
    choices: SKIP_CANCEL,
  }
}

const routeChoices = (r: Reframe): Choice[] =>
  r.routes.slice(0, 3).map((route) => ({ label: `To do today: ${route}`, text: `to do today: ${route}` }))

function finish(r: Reframe): ReframeTurn {
  const done: Reframe = { ...r, step: "done" }
  const goal = r.goal ?? r.problem
  if (r.kind === "gravity") {
    const lines = [`Kept. “${r.problem}” is gravity: accepted, not a problem to solve.`]
    if (r.change) lines.push(`What you can still move toward “${goal}”: ${r.change}.`)
    return {
      reframe: done,
      reply: lines.join("\n"),
      choices: r.change ? [{ label: `To do today: ${r.change}`, text: `to do today: ${r.change}` }] : [],
    }
  }
  const lines = [r.goal && r.goal !== r.problem ? `Reframed. Not “${r.problem}”, but “${r.goal}”.` : `Kept: “${r.problem}”.`]
  if (r.routes.length) {
    lines.push(`Other routes there:\n${r.routes.map((x, i) => `${i + 1}. ${x}`).join("\n")}`)
    lines.push("Try one small first: a prototype that answers one question.")
  }
  return { reframe: done, reply: lines.join("\n"), choices: routeChoices(r) }
}

/** One answer to the open reframe. Cancel returns `reframe: null` (keep nothing). */
export function answerReframe(r: Reframe, text: string, now: Date): ReframeTurn {
  const said = text.trim()
  const updatedAt = now.toISOString()
  if (isCancel(said)) return { reframe: null, reply: "Cancelled. Nothing kept.", choices: [] }
  const skip = isSkip(said)
  switch (r.step) {
    case "goal": {
      const next: Reframe = { ...r, updatedAt, step: "kind", ...(skip ? {} : { goal: said }) }
      return {
        reframe: next,
        reply: `Can you change this, or is it a circumstance you can't change?\nDesign means you can act. Gravity means you accept it and aim around it.`,
        choices: KIND_CHOICES,
      }
    }
    case "kind": {
      const kind = skip ? "design" : readKind(said)
      if (!kind) return { reframe: r, reply: "Design (you can act) or gravity (you can't change it)?", choices: KIND_CHOICES }
      const next: Reframe = { ...r, updatedAt, kind }
      const goal = r.goal ?? r.problem
      if (kind === "gravity") {
        return {
          reframe: { ...next, step: "change" },
          reply: `Then it is not a problem to solve. Which part can you still change, toward “${goal}”?`,
          choices: SKIP_CANCEL,
        }
      }
      return {
        reframe: { ...next, step: "routes" },
        reply: `Name two other ways to get “${goal}”. Silly ones count. One per line, or split them with “or”.`,
        choices: SKIP_CANCEL,
      }
    }
    case "routes":
    case "more": {
      const routes = skip ? r.routes : [...new Set([...r.routes, ...readRoutes(said)])]
      const next: Reframe = { ...r, updatedAt, routes }
      // Ask once for a second route; never twice.
      if (!skip && r.step === "routes" && routes.length === 1) {
        return { reframe: { ...next, step: "more" }, reply: "One more? Even a silly one.", choices: SKIP_CANCEL }
      }
      return finish(next)
    }
    case "change":
      return finish({ ...r, updatedAt, ...(skip ? {} : { change: said }) })
    case "done":
      return finish(r)
  }
}

/** One line for the Night row and `reframes`: goal, kind, routes or change. */
export function summarizeReframe(r: Reframe): string {
  const goal = r.goal && r.goal !== r.problem ? `goal: ${r.goal}` : null
  const kind = r.kind ?? null
  const tail = r.kind === "gravity" ? (r.change ? `can change: ${r.change}` : null) : r.routes.length ? `routes: ${r.routes.join("; ")}` : null
  return [`Reframe: ${r.problem}`, goal, kind, tail].filter(Boolean).join(" · ")
}
