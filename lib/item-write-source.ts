/**
 * lib/item-write-source.ts — Who wrote an item line
 *
 * One attribution object on every new History row (`lib/item-activity.ts`).
 * `surface` is a registry id. `client` is the shell, when there is one.
 * `name` is a list, rule, workflow, or agent name copied at write time.
 *
 * `addTask` / `updateTask` resolve it: an explicit argument, else the top
 * `withItemWriteSource` frame, else `{ surface: "unknown" }`. A missing
 * client is filled from this shell. Node (the phone hub) leaves client off.
 * Client labels: `electron`, `iOS`, `web`. The stored token for iOS is `ios`.
 *
 * Graph integrity G1 (`docs/GRAPH_INTEGRITY_PLAN.md`): every attribution also says
 * `actor` (person or machine) and, for a machine, a `runId`. Both fill in by
 * themselves: a machine surface or a BIMBY name makes it a machine write, and the
 * outermost machine frame mints one run id that nested frames and explicit
 * attributions inside it share. `from` is the signal, line or claim ids the write
 * stands on; the ledger keeps it as the row's `derivedFrom`.
 */

export type ItemWriteClient = "electron" | "ios" | "web"

export interface ItemWriteAttribution {
  /** Door or process. Core ids are registered below; a later agent may register another. */
  surface: string
  /** Shell. Omitted on the Node hub, and when the caller leaves it off in Node. */
  client?: ItemWriteClient
  /** List, rule, workflow, or agent name. Not a message body, prompt, or note. */
  name?: string
  /** Who decided the write. Filled from the surface and name when left off. */
  actor?: ItemWriteActor
  /** One id per machine run, so a whole run can be found, judged, and undone. Minted when left off. */
  runId?: string
  /** Signal, line, or claim ids the write stands on. Stored as the ledger row's `derivedFrom`. */
  from?: readonly string[]
}

/** `person`: a hand edit, or code the person set up (a rule, a workflow). `machine`: a model or a BIMBY chose it. */
export type ItemWriteActor = "person" | "machine"

/** Printed after the word "source". `ios` prints as `iOS`. */
export const ITEM_WRITE_CLIENT_LABEL: Record<ItemWriteClient, string> = {
  electron: "electron",
  ios: "iOS",
  web: "web",
}

const CORE_SURFACES: Record<string, string> = {
  "quick-add": "quick add",
  "bulk-add": "bulk add",
  "item-detail": "item detail",
  list: "list",
  bim: "BIM",
  "llm-suggestion": "LLM suggestion",
  rule: "rule",
  module: "module",
  workflow: "workflow",
  "membership-rule": "membership rule",
  "list-link": "list link",
  agent: "agent",
  import: "import",
  "working-on-now": "working on now",
  unknown: "unknown",
  notes: "notes",
  reminder: "reminder",
  "schedule-rollover": "schedule rollover",
  "log-item-detail": "log item detail",
  "header-tracking": "header tracking",
  // G1c (2026-12-16): screens that wrote with no source before.
  scheduler: "scheduler",
  completion: "completion",
  inbox: "inbox",
  sheet: "sheet",
  tracking: "tracking",
  focus: "focus",
  operations: "operations",
  review: "review",
  docs: "docs",
  habits: "habits",
  plan: "plan",
  "to-do": "to do",
  goals: "goals",
  analytics: "analytics",
  "graph-inbox": "graph inbox",
}

const surfaceLabels = new Map<string, string>(Object.entries(CORE_SURFACES))

/** Doors where a model or a BIMBY picks what is written. Rules and workflows are the person's own setup. */
const machineSurfaces = new Set<string>(["bim", "llm-suggestion", "agent", "item-expert"])

/** A later agent registers its own door. An unregistered id still stores and prints as itself. */
export function registerItemWriteSurface(entry: { id: string; label: string; machine?: boolean }): void {
  const id = entry.id.trim()
  const label = entry.label.trim()
  if (!id || !label) return
  surfaceLabels.set(id, label)
  if (entry.machine) machineSurfaces.add(id)
}

/** The stated actor, else machine for a machine surface or a BIMBY name, else person. */
export function itemWriteActor(attribution: Pick<ItemWriteAttribution, "surface" | "name" | "actor">): ItemWriteActor {
  if (attribution.actor) return attribution.actor
  if (machineSurfaces.has(attribution.surface)) return "machine"
  return /\bBIMB(Y|IES)\b/i.test(attribution.name ?? "") ? "machine" : "person"
}

let runSeq = 0

/** A fresh run id: time, a counter, and a short random tail. */
export function newItemWriteRunId(now = Date.now()): string {
  runSeq = (runSeq + 1) % 1296
  return `run-${now.toString(36)}-${runSeq.toString(36).padStart(2, "0")}${Math.random().toString(36).slice(2, 6)}`
}

/** Fills actor and run id. A nested frame of the same writer, or an explicit write inside a frame, shares its run. */
function stamp(attribution: ItemWriteAttribution, parent: ItemWriteAttribution | undefined): ItemWriteAttribution {
  if (attribution.surface === "unknown") return attribution
  const actor = itemWriteActor(attribution)
  const from = attribution.from?.length ? attribution.from : parent?.from
  let runId = attribution.runId?.trim() || undefined
  if (!runId && parent?.runId && (actor === parent.actor || actor === "person")) runId = parent.runId
  if (!runId && actor === "machine") runId = newItemWriteRunId()
  // A nameless frame inside a named one of the same door keeps the name: the executor's bare `bim` frame inside a
  // BIM chat lane still says which lane wrote.
  const name = attribution.name ?? (parent?.surface === attribution.surface ? parent.name : undefined)
  return {
    ...attribution,
    ...(name ? { name } : {}),
    actor,
    ...(runId ? { runId } : {}),
    ...(from?.length ? { from: [...from] } : {}),
  }
}

export function itemWriteSurfaceLabel(id: string): string {
  return surfaceLabels.get(id) ?? id
}

let clientReader: () => ItemWriteClient | undefined = detectItemWriteClient

/**
 * Electron when the user agent says Electron. iOS when Capacitor's platform
 * is `ios` or the origin is `capacitor:`. Otherwise `web` in a browser.
 * Nothing in Node (no `window`), so a hub write is not called electron.
 */
export function currentItemWriteClient(): ItemWriteClient | undefined {
  return clientReader()
}

/** Tests pin the shell so a jsdom user agent cannot decide the clause. Pass null to restore detection. */
export function setItemWriteClientForTests(reader: (() => ItemWriteClient | undefined) | null): void {
  clientReader = reader ?? detectItemWriteClient
}

function detectItemWriteClient(): ItemWriteClient | undefined {
  if (typeof window === "undefined") return undefined
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : ""
  if (/Electron/i.test(ua)) return "electron"
  const protocol = window.location?.protocol ?? ""
  if (protocol === "capacitor:" || protocol === "ionic:") return "ios"
  const cap = (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor
  if (typeof cap?.getPlatform === "function" && cap.getPlatform() === "ios") return "ios"
  return "web"
}

const frames: ItemWriteAttribution[] = []

function peekFrame(): ItemWriteAttribution | undefined {
  return frames[frames.length - 1]
}

/**
 * Runs `fn` under an attribution frame. Nested frames override, so a rule
 * write inside a user edit is the rule. An async `fn` keeps the frame until
 * the promise settles, so a write after `await` still sees it.
 */
export function withItemWriteSource<T>(attribution: ItemWriteAttribution, fn: () => T): T {
  frames.push(stamp(attribution, peekFrame()))
  let settled = false
  const pop = () => {
    if (settled) return
    settled = true
    frames.pop()
  }
  try {
    const result = fn()
    if (isPromise(result)) {
      return Promise.resolve(result).then(
        (value) => {
          pop()
          return value
        },
        (err: unknown) => {
          pop()
          throw err
        },
      ) as T
    }
    pop()
    return result
  } catch (err) {
    pop()
    throw err
  }
}

/**
 * Like `withItemWriteSource`, but only when no frame is open. A shared service (completion, scheduling) names a
 * fallback this way, and the screen that called it keeps its own name.
 */
export function withDefaultItemWriteSource<T>(attribution: ItemWriteAttribution, fn: () => T): T {
  return peekFrame() ? fn() : withItemWriteSource(attribution, fn)
}

function isPromise(value: unknown): value is Promise<unknown> {
  return !!value && typeof (value as { then?: unknown }).then === "function"
}

/** The current frame with the shell filled in, or nothing when no frame is open. Never warns. */
export function peekItemWriteAttribution(): ItemWriteAttribution | undefined {
  const frame = peekFrame()
  if (!frame) return undefined
  const client = frame.client ?? currentItemWriteClient()
  return { ...frame, ...(client ? { client } : {}) }
}

const unknownWarned = new Set<string>()

/**
 * Under Vitest a write with no named source throws when app code made it, so a test finds the door that forgot its
 * name (G1, G1c). A fixture written straight from a test file still only warns.
 */
const strictUnknown = () => typeof process !== "undefined" && !!process.env.VITEST && process.env.ITEM_WRITE_UNKNOWN_OK !== "1"

/** Tests that assert the once-only warning start from an empty set. */
export function resetItemWriteUnknownWarnings(): void {
  unknownWarned.clear()
}

function warnUnknown(): void {
  const stack = new Error().stack ?? ""
  const caller = strictUnknown() ? appCodeCaller(stack) : null
  if (caller) {
    throw new Error(`[item-write-source] source unknown: wrap the write in withItemWriteSource or pass an attribution (${caller})`)
  }
  if (typeof process !== "undefined" && process.env.NODE_ENV === "production") return
  const sig =
    stack
      .split("\n")
      .slice(2, 8)
      .map((line) => line.trim())
      .join(" > ") || "unknown"
  if (unknownWarned.has(sig)) return
  unknownWarned.add(sig)
  console.error(`[item-write-source] source unknown\n${sig}`)
}

const WRITE_PLUMBING = /item-write-source|task-store|task-repository|commit-item-edit|item-activity|local-data-source|action-history|node_modules|node:/

/** The first frame past the write plumbing, when it is app code and not a test file or test setup. */
export function appCodeCaller(stack: string): string | null {
  const isTest = (line: string) => /\.test\.[jt]sx?|vitest\.setup|[\\/]tests[\\/]/.test(line)
  const caller = stack
    .split("\n")
    .slice(1)
    .map((line) => line.trim())
    .find((line) => line.startsWith("at ") && (isTest(line) || !WRITE_PLUMBING.test(line)))
  return caller && !isTest(caller) ? caller.replace(/^at /, "") : null
}

/** Explicit argument, else the current frame, else unknown. Stamps the shell when client was left off. */
export function resolveItemWriteAttribution(explicit?: ItemWriteAttribution | null): ItemWriteAttribution {
  const frame = peekFrame()
  const raw = explicit ?? frame ?? { surface: "unknown" }
  const surface = raw.surface?.trim() || "unknown"
  const name = raw.name?.trim() || undefined
  let client = raw.client
  if (!client) {
    const shell = currentItemWriteClient()
    if (shell) client = shell
  }
  if (surface === "unknown") warnUnknown()
  const stamped = raw === frame ? raw : stamp({ ...raw, surface, ...(name ? { name } : {}) }, frame)
  return {
    surface,
    ...(client ? { client } : {}),
    ...(name ? { name } : {}),
    ...(stamped.actor ? { actor: stamped.actor } : {}),
    ...(stamped.runId ? { runId: stamped.runId } : {}),
    ...(stamped.from?.length ? { from: [...stamped.from] } : {}),
  }
}

const AUTO_RULE_SURFACES = new Set(["rule", "membership-rule"])
const CREATE_FROM_SURFACES = new Set(["quick-add", "bulk-add"])

/**
 * The source clause, without the leading " — ".
 * Create + list: `source from {name}, {client}`.
 * Create + quick/bulk add that also names a list: `source quick add, from {name}, {client}`.
 * Rule and membership rule: `source autoapplied rule {name}`.
 * A shell appends `, electron` / `, iOS` / `, web` except on `unknown`, which stays `source unknown`.
 */
export function formatItemWriteClause(
  entry: { attribution?: ItemWriteAttribution; source?: string },
  opts?: { create?: boolean },
): string {
  const attr = entry.attribution
  if (!attr) {
    if (entry.source) return `source ${entry.source}`
    return "source recorded before sources"
  }
  if (attr.surface === "unknown") return "source unknown"

  const client = attr.client ? ITEM_WRITE_CLIENT_LABEL[attr.client] ?? attr.client : ""
  const name = attr.name?.trim() ?? ""
  const create = opts?.create === true

  if (AUTO_RULE_SURFACES.has(attr.surface)) {
    const rule = name ? `autoapplied rule ${name}` : "autoapplied rule"
    return joinClause([rule, client])
  }

  const label = itemWriteSurfaceLabel(attr.surface)
  if (create && attr.surface === "list" && name) return joinClause([`from ${name}`, client])
  if (create && CREATE_FROM_SURFACES.has(attr.surface) && name) return joinClause([label, `from ${name}`, client])
  return joinClause([label, name, client])
}

function joinClause(parts: string[]): string {
  return `source ${parts.filter(Boolean).join(", ")}`
}
