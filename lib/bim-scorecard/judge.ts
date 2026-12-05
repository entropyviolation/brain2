/**
 * lib/bim-scorecard/judge.ts — The judge: a model grades what BIM did against the written expectation
 *
 * Most labelled lines carry `expectedAction` in words ("five items, the double-click one after settings"), and a
 * conversation turn can carry `expect.judge`. Code checks can't read those, so long dumps and reasoning-heavy lines
 * sat at "review" until a person read them. The judge reads the line, the turns before it, the expectation, and what
 * BIM did (its reply, its card's proposed changes, its writes and the store change), and returns pass, partial or
 * fail with what was missing and what was wrong.
 *
 * It runs on this Mac's Ollama only (`ollamaCall`), so real lines never leave the machine (`docs/BIM_CHAT_USAGE.md`;
 * real chat is private). The verdict is a model's, so its area is report-only on the floors (`areas.ts`
 * `MODEL_AREAS`). `judgeRequest` and `readVerdict` are pure; `judgeRow` calls the model.
 */

import type { ModelCall } from "@/lib/bim-flow/ollama"
import type { PlannedEffect } from "./score"

export type Verdict = "pass" | "partial" | "fail"

export interface JudgeVerdict {
  verdict: Verdict
  /** What the expectation asked for that BIM did not do. */
  missing: string[]
  /** What BIM did that the expectation rules out, or invented. */
  wrong: string[]
  why: string
  model: string
  ms: number
}

export interface JudgeInput {
  /** What the person said this turn. */
  said: string
  /** The turns before it, oldest first: what the person and BIM said. */
  before?: { who: "you" | "bim"; text: string }[]
  /** What a good handling does, in words. */
  expectation: string
  reply: string
  route?: string
  plan?: PlannedEffect[]
  writes?: { kind: string; summary?: string }[]
  /** The store change, one line per store (`summarizeDiff`). */
  diff?: string[]
}

const SYSTEM = `You grade one turn of BIM, a personal assistant that files what a person says into their notes, lists, tracking and to-dos, and answers questions.
You get what the person said, the conversation before it, what a good handling does (the expectation), and what BIM actually did.
Grade only against the expectation. A card of proposed changes counts as doing the thing; nothing is written until the person accepts.
Return JSON: verdict "pass" (every point of the expectation is met), "partial" (some are met), or "fail" (the main point is missed or BIM did something the expectation rules out); missing: the points not met, short; wrong: things BIM did that are wrong or invented, short; why: one sentence.`

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

/** The model request for one turn. Pure. */
export function judgeRequest(x: JudgeInput): { system: string; user: string; schema: Record<string, unknown>; maxTokens: number } {
  const before = x.before?.length ? `Before (oldest first):\n${x.before.slice(-8).map((t) => `${t.who === "you" ? "PERSON" : "BIM"}: ${cut(t.text, 400)}`).join("\n")}\n\n` : ""
  const plan = x.plan?.length ? `\nBIM's card proposes:\n${x.plan.map((e) => `- ${e.kind}: ${e.title}${Object.keys(e.fields).length ? ` (${Object.entries(e.fields).map(([k, v]) => `${k}=${cut(v, 60)}`).join(", ")})` : ""}`).join("\n")}` : ""
  const writes = x.writes?.length ? `\nBIM wrote: ${x.writes.map((w) => `${w.kind}${w.summary ? ` "${cut(w.summary, 80)}"` : ""}`).join("; ")}` : ""
  const diff = x.diff?.length ? `\nStore change: ${x.diff.join("; ")}` : "\nStore change: nothing"
  const user = `${before}PERSON SAID:\n${cut(x.said, 3000)}\n\nEXPECTATION:\n${cut(x.expectation, 1500)}\n\nBIM DID:\nReply${x.route ? ` (${x.route})` : ""}: ${cut(x.reply, 1500)}${plan}${writes}${diff}`
  return {
    system: SYSTEM,
    user,
    maxTokens: 300,
    schema: {
      type: "object",
      properties: {
        verdict: { type: "string", enum: ["pass", "partial", "fail"] },
        missing: { type: "array", items: { type: "string" } },
        wrong: { type: "array", items: { type: "string" } },
        why: { type: "string" },
      },
      required: ["verdict", "missing", "wrong", "why"],
    },
  }
}

/** The model's answer as a verdict; anything unreadable is `null`. Pure. */
export function readVerdict(raw: unknown, model: string, ms: number): JudgeVerdict | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (r.verdict !== "pass" && r.verdict !== "partial" && r.verdict !== "fail") return null
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && !!s.trim()).map((s) => cut(s.trim(), 160)) : [])
  return { verdict: r.verdict, missing: list(r.missing), wrong: list(r.wrong), why: typeof r.why === "string" ? cut(r.why, 300) : "", model, ms }
}

/** Whether a row is worth the judge: it has a written expectation with something to grade. Pure. */
export const wantsJudge = (expectation: string | undefined, said: string) => !!expectation && expectation.trim().length >= 25 && (said.length >= 120 || expectation.length >= 40)

/** Ask the model. `null` when it is down or answers nonsense; the row then stays ungraded, never failed. */
export async function judgeRow(call: ModelCall, model: string, x: JudgeInput): Promise<JudgeVerdict | null> {
  const t0 = Date.now()
  try {
    const raw = await call({ ...judgeRequest(x), model })
    return readVerdict(raw, model, Date.now() - t0)
  } catch {
    return null
  }
}

/** Counts over the graded rows, for the card. Pure. */
export function judgedTotals(verdicts: readonly (JudgeVerdict | undefined)[], model: string) {
  const v = verdicts.filter((x): x is JudgeVerdict => !!x)
  return { pass: v.filter((x) => x.verdict === "pass").length, partial: v.filter((x) => x.verdict === "partial").length, fail: v.filter((x) => x.verdict === "fail").length, model }
}
