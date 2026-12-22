/**
 * lib/lists-helper/taught.ts — Wordings the person accepted from a soft parse (this device only)
 *
 * When a card that began "I read this as …" is approved, its line and form are kept. The same words again are read
 * from here with no model, like `taughtRoute` in `lib/bim-flow/route-verdicts.ts`. The form holds words, not ids, so
 * every name is resolved afresh. A taught reading that is cancelled is forgotten. Until the label store exists
 * (`docs/LEARN_AND_PRUNE_PLAN.md` L4), this is it. Reads and writes never throw.
 */

import type { FilledForm } from "./form-call"
import { TOOL_FORMS } from "./tool-forms"
import type { ToolName } from "./types"

export const TAUGHT_KEY = "listshelper-taught"
const CAP = 200

export interface Taught {
  line: string
  tool: ToolName
  form: FilledForm
  at: string
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[?.!\s]+$/, "").replace(/\s+/g, " ")

export function loadTaught(): Taught[] {
  try {
    const rows = JSON.parse(localStorage.getItem(TAUGHT_KEY) ?? "[]") as Taught[]
    return Array.isArray(rows) ? rows.filter((r) => r && typeof r.line === "string" && r.tool in TOOL_FORMS && !!r.form) : []
  } catch {
    return []
  }
}

const save = (rows: Taught[]) => {
  try {
    localStorage.setItem(TAUGHT_KEY, JSON.stringify(rows.slice(0, CAP)))
  } catch {}
}

export function teach(line: string, tool: ToolName, form: FilledForm, at = new Date()): void {
  save([{ line, tool, form, at: at.toISOString() }, ...loadTaught().filter((r) => norm(r.line) !== norm(line))])
}

export function unteach(line: string): void {
  save(loadTaught().filter((r) => norm(r.line) !== norm(line)))
}

export function taughtForm(line: string, rows = loadTaught()): Taught | null {
  const key = norm(line)
  return key ? rows.find((r) => norm(r.line) === key) ?? null : null
}
