/**
 * lib/graph/question-plan.ts — The plan grammar for compiled questions (S5), re-exported by `pattern-questions.ts`
 *
 * The house questions in `pattern-questions.ts` read triples; a question about yourself reads claims, loops, the
 * Stream and Threads. Both are small grammars code runs with no model. Pure, no imports.
 */
// ── Question plans (S5, `docs/BRAIN_MODEL_PLAN.md` §13) ──────────────────
//
// A question about yourself compiles to a plan code can run. One plan is one line:
//
//   me=material,spiritual face=* kind=wants,likes threads=inventory,spend,loops:buy window=120d predictor=gift
//
//   me         Me roots (`material`, `social`, `spiritual`) or `social:<who>`; `*` is every Me.
//   face       faces (`told`, `shown`, `lived`, `unsaid`, `charged`, `whole`); `*` is every face.
//   kind       claim kinds (`wants`, `likes`, `values`, …); `*` is every kind, `none` reads no claims.
//   threads    what besides claims: `loops`, `loops:<close-by>` (`loops:buy`), `projects`, `people`,
//              `inventory`, `spend`, `blocks`; `none` for nothing.
//   window     days of Stream back from today, `120d`.
//   predictor  the code that ranks what was gathered: `gift`, `stale-threads`, `falling-contact`,
//              `lived-vs-told`, `list`.
//   about      optional words that narrow every read: `about=the merch`. Always last; may hold spaces.
//
// Parsing never throws: a bad token is a problem, and a plan with problems is not run (the model proposes, code
// places). `formatPlan(parsePlan(x).plan)` gives the same line back, so the answer can show it.

export const PLAN_ME_ROOTS = ["material", "social", "spiritual"] as const
export const PLAN_FACES = ["told", "shown", "lived", "unsaid", "charged", "whole"] as const
export const PLAN_KINDS = ["likes", "dislikes", "wants", "values", "intends", "pattern", "relation", "plan", "state", "project-status", "disposition"] as const
export const PLAN_THREADS = ["loops", "projects", "people", "inventory", "spend", "blocks"] as const
export const PLAN_LOOP_CLOSERS = ["contact", "buy", "make", "go", "do", "reply", "learn", "verdict"] as const
export const PLAN_PREDICTORS = ["gift", "stale-threads", "falling-contact", "lived-vs-told", "list"] as const
export const PLAN_WINDOW_MAX = 730

export type PlanThread = (typeof PLAN_THREADS)[number] | `loops:${(typeof PLAN_LOOP_CLOSERS)[number]}`
export type PlanPredictor = (typeof PLAN_PREDICTORS)[number]

export interface QuestionPlan {
  /** Me's to read: roots or `social:<who>`. Empty = every Me. */
  me: string[]
  /** Faces to read. Empty = every face. */
  face: string[]
  /** Claim kinds to read. Empty = every kind; `["none"]` reads no claims. */
  kind: string[]
  threads: PlanThread[]
  windowDays: number
  predictor: PlanPredictor
  about?: string
}

export type PlanProblem = { token: string; why: string }

const listOf = (v: string) => v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
const isIn = (list: readonly string[], v: string) => list.includes(v)

/** Read one plan line. Problems name the token and why; a plan with problems is not run. */
export function parsePlan(text: string): { plan: QuestionPlan | null; problems: PlanProblem[] } {
  const problems: PlanProblem[] = []
  const line = text.trim().replace(/^plan\s*(?:[a-z-]+\s*:)?\s*/i, "")
  const aboutAt = line.search(/(?:^|\s)about=/i)
  const head = aboutAt >= 0 ? line.slice(0, aboutAt) : line
  const about = aboutAt >= 0 ? line.slice(aboutAt).replace(/^\s*about=/i, "").trim() : ""
  const plan: QuestionPlan = { me: [], face: [], kind: [], threads: [], windowDays: 120, predictor: "list" }
  const seen = new Set<string>()
  for (const token of head.split(/\s+/).filter(Boolean)) {
    const eq = token.indexOf("=")
    if (eq <= 0) {
      problems.push({ token, why: "not key=value" })
      continue
    }
    const key = token.slice(0, eq).toLowerCase()
    const value = token.slice(eq + 1)
    seen.add(key)
    if (key === "me") {
      if (value === "*") continue
      for (const m of value.split(",").map((s) => s.trim()).filter(Boolean)) {
        const root = m.split(":")[0]!.toLowerCase()
        if (!isIn(PLAN_ME_ROOTS, root)) problems.push({ token: m, why: "unknown Me" })
        else plan.me.push(m.includes(":") ? `${root}:${m.slice(m.indexOf(":") + 1)}` : root)
      }
    } else if (key === "face") {
      if (value === "*") continue
      for (const f of listOf(value)) (isIn(PLAN_FACES, f) ? plan.face.push(f) : problems.push({ token: f, why: "unknown face" }))
    } else if (key === "kind") {
      if (value === "*") continue
      if (value.toLowerCase() === "none") plan.kind = ["none"]
      else for (const k of listOf(value)) (isIn(PLAN_KINDS, k) ? plan.kind.push(k) : problems.push({ token: k, why: "unknown claim kind" }))
    } else if (key === "threads") {
      if (value.toLowerCase() === "none") continue
      for (const t of listOf(value)) {
        const [base, close] = t.split(":")
        if (base === "loops" && close !== undefined) {
          if (isIn(PLAN_LOOP_CLOSERS, close)) plan.threads.push(t as PlanThread)
          else problems.push({ token: t, why: "unknown loop close-by" })
        } else if (isIn(PLAN_THREADS, t)) plan.threads.push(t as PlanThread)
        else problems.push({ token: t, why: "unknown thread" })
      }
    } else if (key === "window") {
      const m = /^(\d{1,4})d?$/i.exec(value)
      const n = m ? Number(m[1]) : NaN
      if (!(n >= 1 && n <= PLAN_WINDOW_MAX)) problems.push({ token, why: `window is 1 to ${PLAN_WINDOW_MAX} days` })
      else plan.windowDays = n
    } else if (key === "predictor") {
      const p = value.toLowerCase()
      if (isIn(PLAN_PREDICTORS, p)) plan.predictor = p as PlanPredictor
      else problems.push({ token: value, why: "unknown predictor" })
    } else problems.push({ token, why: `unknown key "${key}"` })
  }
  if (!seen.has("predictor")) problems.push({ token: "predictor", why: "a plan names its predictor" })
  if (about) plan.about = about
  return { plan: problems.length ? null : plan, problems }
}

/** The plan as one line, the same grammar `parsePlan` reads. */
export function formatPlan(plan: QuestionPlan): string {
  const or = (xs: readonly string[], none: string) => (xs.length ? xs.join(",") : none)
  const parts = [
    `me=${or(plan.me, "*")}`,
    `face=${or(plan.face, "*")}`,
    `kind=${or(plan.kind, "*")}`,
    `threads=${or(plan.threads, "none")}`,
    `window=${plan.windowDays}d`,
    `predictor=${plan.predictor}`,
  ]
  if (plan.about) parts.push(`about=${plan.about}`)
  return parts.join(" ")
}
