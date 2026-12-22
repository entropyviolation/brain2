/**
 * lib/lists-helper/soft-parse.ts — When code misses a line, a small local model fills in a tool's form (S3, S4)
 *
 * Runs only after `parseIntent` said `none`. In order: the same words read and accepted before (`taught.ts`, no
 * model), else call 1 picks a tool from a closed list and call 2 fills that tool's form (once more, without that tool,
 * when the check drops it). `form-call.ts` checks
 * every word in code. The result goes to `step` as a `SoftRead`: a plan card with "I read this as", an answer, or a
 * question. Nothing here writes. With no model, or no fit, `closestTools` ranks tools for "Did you mean …?".
 * Only a model on this person's own machines is asked, never a cloud rung. Plan: `docs/BIMBY_SOFT_PARSE_PLAN.md`.
 */

import { escalate, type Hop } from "@/lib/bim-flow/crew"
import { embedPrefix, EMBED_MODEL, type ModelCall } from "@/lib/bim-flow/ollama"
import { cleanForm, formToIntent, lineFits, type FilledForm } from "./form-call"
import type { Context, Intent } from "./parse"
import { formSchema, pickSchema, TOOL_FORMS, toolForm } from "./tool-forms"
import { TOOLS, toolSpec } from "./tools"
import type { ToolName, World } from "./types"

/** The tools a typed line alone can reach. The rest need a card, a paste or a set-up list first. */
export const SOFT_TOOLS: ToolName[] = TOOLS.map((t) => t.name).filter((n) => !TOOL_FORMS[n].needs && n !== "paste-items")

/** Longer than this is a paste, not a request. The code parser owns those. */
const MAX_LINE = 400
/** Both calls together. A warm resident needs about 2 s; a cold load can take 25 s, and then the guess answers. */
export const SOFT_TIMEOUT_MS = 20_000

export interface SoftRead {
  /** Set when a tool was picked and its form read. `intent` is a call, or the question the check left. */
  read?: { tool: ToolName; form: FilledForm; intent: Intent; via: "model" | "taught" }
  /** Tools for "Did you mean …?", best first. */
  guesses: ToolName[]
  /** What happened, for the Trace: the model hops, the raw form, the check. */
  trace: string[]
}

export interface SoftDeps {
  /** The local model and its ladder. Null: LLM off, so only the taught list and the guess answer. */
  model: { call: ModelCall; ladder: string[] } | null
  /** Cosine scores of texts against a query, or null (`embedScores`). */
  embed?: (query: string, texts: string[]) => Promise<number[] | null>
  /** This line's accepted reading from before (`taughtForm`). */
  taught?: { tool: ToolName; form: FilledForm } | null
}

const pickSystem = (tools: ToolName[]) => [
  "You route one line typed to a list helper. Pick the one tool that does the job the line asks for.",
  'Pick "none" when the line is not a request about lists or items: a feeling, a plan, a diary note, small talk, a question about something else.',
  "sure is false when two tools fit equally well.",
  "Putting one or more named things on a list, in any words, is add-items. list-link and collect-items are for items that are already on another list.",
  "To see, count or check which items there are is find-items. lookup-id is only for a line that asks for an id. view-feature only adds or removes a button or a search bar.",
  "How fast or how often something is used up, or when it will run out, is lasts. Two lists becoming one is merge-lists; list-link copies items and keeps both lists.",
  "No tool deletes items.",
  "Tools:",
  ...tools.map((n) => `- ${n}: ${toolSpec(n).does} Such as: ${toolForm(n).examples.slice(0, 2).map((e) => `"${e}"`).join(" or ")}.`),
].join("\n")

function fillSystem(tool: ToolName): string {
  return [
    `You fill in the form for one tool: ${toolSpec(tool).does}`,
    "Copy each value from the line exactly as typed, only the name itself, without words like list, items or type around it.",
    "Leave a field empty when the line does not say it. Never add a value of your own.",
    "Pairs are written as name: value, joined by semicolons.",
    "Fields:",
    ...toolForm(tool).fields.map((f) => `- ${f.name}: ${f.says}${f.required ? " Required." : ""}`),
  ].join("\n")
}

/** Every array and string capped: a small model under a grammar otherwise repeats until its tokens run out. */
function cappedSchema(tool: ToolName): Record<string, unknown> {
  const s = formSchema(tool)
  return { ...s, properties: Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, (v as { type?: string }).type === "array" ? { ...v, maxItems: 20 } : v])) }
}

const hopLine = (what: string, hops: Hop[]) => `${what}: ${hops.map((h) => `${h.model} ${h.ms} ms${h.why ? ` (${h.why})` : ""}`).join(", ")}`

// ---------------------------------------------------------------- closest guess (S4)

const STOP = new Set("a an and are as at be by do for from give has have how i if in into is it its make many me my of on one or please set show that the their them they this to too what which with you your list lists item items".split(" "))
const bag = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((x) => x && !STOP.has(x)).map((x) => (x.length > 3 ? x.replace(/(?:ing|es|s)$/, "") : x)))

/** Tools ranked by the words they share with the line. The fallback when no embedding model answers. Pure. */
export function closestByWords(line: string, limit = 3): ToolName[] {
  const q = bag(line)
  const sets = SOFT_TOOLS.map((name) => ({ name, words: bag(`${toolSpec(name).label} ${toolSpec(name).does} ${toolForm(name).examples.join(" ")}`) }))
  // A word many tools use says little about which one is meant.
  const weight = (x: string) => 1 / (sets.filter((s) => s.words.has(x)).length || 1)
  return sets
    .map((s) => ({ name: s.name, score: [...q].filter((x) => s.words.has(x)).reduce((a, x) => a + weight(x), 0) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.name)
}

/** Tools ranked by meaning, else by shared words. `classification` on both sides measured best (plan, S2 and S7). */
export async function closestTools(line: string, embed?: SoftDeps["embed"], limit = 3): Promise<ToolName[]> {
  const p = embedPrefix(EMBED_MODEL, "classification")
  const scores = await embed?.(p + line, SOFT_TOOLS.map((n) => p + toolSpec(n).does)).catch(() => null)
  if (!scores?.length) return closestByWords(line, limit)
  return SOFT_TOOLS.map((name, i) => ({ name, score: scores[i] ?? 0 })).sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.name)
}

// ---------------------------------------------------------------- the two calls (S3)

/** Read a line code missed. Never throws: a model that is down or slow leaves the closest guess. */
export async function softParse(w: World, line: string, ctx: Context, deps: SoftDeps): Promise<SoftRead> {
  const trace: string[] = []
  const t = line.trim()
  if (deps.taught) {
    const { tool, form } = deps.taught
    trace.push(`You accepted these words before as ${tool}. No model asked.`)
    return { read: { tool, form, intent: formToIntent(w, tool, form, t, ctx), via: "taught" }, guesses: [], trace }
  }
  const guess = async (): Promise<SoftRead> => ({ guesses: await closestTools(t.slice(0, MAX_LINE), deps.embed), trace })
  if (t.length > MAX_LINE || t.split("\n").length > 3) {
    trace.push("Too long for a request in one line. No model asked.")
    return guess()
  }
  if (!deps.model) {
    trace.push("No local model answers, so I looked for the closest tool.")
    return guess()
  }
  const { call, ladder } = deps.model
  const user = `${ctx.listId ? "A list is open: \"this list\" and \"here\" mean it." : "No list is open."}\nLINE: ${t}`
  let tools = SOFT_TOOLS.filter((n) => lineFits(n, t))
  // Two tries at most: a pick the check drops is asked once more without that tool.
  for (let attempt = 0; attempt < 2; attempt++) {
    const picked = await escalate<{ tool?: string; sure?: boolean }>(call, ladder, { system: pickSystem(tools), user, schema: pickSchema(tools), maxTokens: 40 }, (o) => (o?.sure ? null : "unsure"))
    const tool = tools.find((n) => n === picked.out?.tool)
    const sure = !!picked.out?.sure
    trace.push(`${hopLine("Asked which tool", picked.hops)} → ${tool ?? "none"}${tool && !sure ? ", unsure" : ""}`)
    if (!tool) return guess()
    const filled = await escalate<Record<string, unknown>>(call, ladder, { system: fillSystem(tool), user, schema: cappedSchema(tool), maxTokens: 300 }, () => null)
    trace.push(`${hopLine("Asked for its form", filled.hops)} → ${JSON.stringify(filled.out)}`)
    if (!filled.out) return guess()
    const form = cleanForm(tool, filled.out)
    const intent = formToIntent(w, tool, form, t, ctx)
    // An unsure pick whose form also fails is a misread. Asking about its fields would puzzle the person.
    if (intent.kind === "none" || (!sure && intent.kind === "error" && !intent.suggest?.length)) {
      trace.push(`Check: your words don't fit ${tool}, so I dropped it.`)
      tools = tools.filter((n) => n !== tool)
      continue
    }
    trace.push(intent.kind === "tool" ? "Check: every value is in your words or your lists." : `Check left a question: ${intent.kind === "error" ? intent.text : intent.kind}`)
    return { read: { tool, form, intent, via: "model" }, guesses: [], trace }
  }
  return guess()
}
