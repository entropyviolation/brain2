/**
 * lib/operation-setup/retune.ts — Add, rename, or turn off a panel
 *
 * "add a demos panel that takes audio", "rename deadlines to Ship dates",
 * "turn off phases". An instrument outside the closed set is a question.
 */

import { operationInstrumentId, type OperationInstrumentId, type OperationPanelSpec } from "@/lib/operation-panel-spec"
import type { FileKind } from "./types"
import { specOrAsk, unknownInstrumentQuestion } from "./compose"

export type Retune =
  | { kind: "add"; spec: OperationPanelSpec }
  | { kind: "rename"; from: string; to: string }
  | { kind: "off"; title: string }
  | { kind: "ask"; ask: string; choices: { label: string; text: string }[] }

const TAKES: Record<string, FileKind> = {
  audio: "audio",
  image: "image",
  images: "image",
  photo: "image",
  photos: "image",
  pdf: "pdf",
  pdfs: "pdf",
  file: "file",
  files: "file",
}

function cap(s: string): string {
  const t = s.trim().replace(/\s+/g, " ")
  if (!t) return t
  return t[0]!.toUpperCase() + t.slice(1)
}

const NAMED: Record<string, { instrument: string; title: string; binding?: OperationPanelSpec["binding"] }> = {
  brief: { instrument: "brief", title: "Brief" },
  home: { instrument: "brief", title: "Brief" },
  demos: { instrument: "library", title: "Demos", binding: { fileKind: "audio" } },
  library: { instrument: "library", title: "Library" },
  board: { instrument: "board", title: "Board" },
  songs: { instrument: "board", title: "Songs" },
  people: { instrument: "people", title: "People" },
  shop: { instrument: "shop", title: "Shop" },
  waiting: { instrument: "waiting", title: "Waiting" },
  deadlines: { instrument: "deadlines", title: "Deadlines" },
  days: { instrument: "days", title: "Days" },
  places: { instrument: "places", title: "Places" },
  prose: { instrument: "prose", title: "Prose" },
  plan: { instrument: "prose", title: "Plan" },
  log: { instrument: "clock", title: "Log" },
  docs: { instrument: "docs", title: "Docs" },
  chat: { instrument: "chat", title: "BIMBY" },
  bimby: { instrument: "chat", title: "BIMBY" },
  queue: { instrument: "queue", title: "Queue" },
  phases: { instrument: "bound-list", title: "Phases", binding: { grouping: "phases" } },
  "to do": { instrument: "bound-list", title: "To do", binding: { grouping: "tasks" } },
}

function addPanel(name: string, takes?: string): Retune {
  const title = cap(name)
  const key = name.trim().toLowerCase()
  const kind = takes ? TAKES[takes.trim().toLowerCase()] : undefined
  if (kind) {
    const built = specOrAsk("library", title, { fileKind: kind })
    return "spec" in built ? { kind: "add", spec: built.spec } : { kind: "ask", ...built }
  }
  const known = NAMED[key]
  if (known) {
    const built = specOrAsk(known.instrument, known.title, known.binding ?? {})
    return "spec" in built ? { kind: "add", spec: built.spec } : { kind: "ask", ...built }
  }
  if (operationInstrumentId(key)) {
    const built = specOrAsk(key, title)
    return "spec" in built ? { kind: "add", spec: built.spec } : { kind: "ask", ...built }
  }
  const ask = unknownInstrumentQuestion(title)
  return { kind: "ask", ...ask }
}

/** Instrument for a panel title the person said, when it is one of the closed set. */
export function retuneInstrument(title: string): OperationInstrumentId | null {
  const key = title.trim().toLowerCase()
  if (key === "phases" || key === "to do") return "bound-list"
  if (key === "log") return "clock"
  if (key === "home" || key === "brief") return "brief"
  if (key === "plan") return "prose"
  return operationInstrumentId(key)
}

/** A target that names another kind of thing ("the owned button", "the done column") is not a panel. */
const NOT_PANEL = /\b(?:button|list|column|field|attribute|habit|item|items|tag|type|view|bar|card|reminder)s?\s*$/i

/** A retune, or null when the line is not one. */
export function parseRetune(text: string): Retune | null {
  const line = text.trim()
  if (/\b(?:conversation|chat|convo|thread)\b/i.test(line)) return null
  const add = /\badd\s+(?:a|an)\s+(.+?)\s+panel\b(?:\s+that\s+takes\s+([a-z]+))?/i.exec(line)
  if (add) return addPanel(add[1]!, add[2])
  const rename = /\brename\s+(?:the\s+)?([a-z][\w\s]{1,40}?)(?:\s+panel)?(?:\s+to\s+(.+?))?\s*[.!]?\s*$/i.exec(line)
  if (rename && !NOT_PANEL.test(rename[1]!)) {
    const from = cap(rename[1]!)
    const to = rename[2] ? cap(rename[2]) : ""
    if (!to) return { kind: "ask", ask: `Rename ${from} to what?`, choices: [] }
    return { kind: "rename", from, to }
  }
  const off = /\b(?:turn\s+off|disable|hide|switch\s+off)\s+(?:the\s+)?([a-z][\w\s]{1,40}?)(?:\s+panel)?\s*[.!]?\s*$/i.exec(line)
  if (off && !NOT_PANEL.test(off[1]!)) return { kind: "off", title: cap(off[1]!) }
  return null
}
