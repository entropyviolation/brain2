/**
 * lib/bim-chat-test/types.ts — The shapes the BIM chat test page reads and writes
 *
 * A pair is one line you sent and the BIM lines that answered it then (`pairs.mjs`). A rerun is the same line sent
 * again through today's BIM chat in a sealed copy of the vault (`rerun-worker.live.test.ts`). An optimal note is what
 * BIM should have done, in your words, for later fixes. Nothing here is ever written to the vault.
 */

import type { BimFeedback } from "@/lib/bim-feedback"

export type TestReply = {
  id: string
  at: string
  text: string
  route?: string
  status?: string
  kind?: string
  evidence?: string[]
  general?: boolean
  readAs?: string
  traceId?: string
  /** The card the reply drew ("report card", "list card: Groceries"); only its name was kept. */
  cardKind?: string
  /** Your thumbs and comments on this reply in BIM chat (`lib/bim-feedback.ts`). */
  feedback?: BimFeedback
}

export type TestPair = {
  id: string
  at: string
  text: string
  chatId: string
  chatTitle: string
  /**
   * `hub` a chat on the hub, `deleted` a chat you deleted (the hub keeps a copy), `export` the older export,
   * `typed` a line you typed on the test page (it has no reply then; only reruns).
   */
  source: "hub" | "deleted" | "export" | "typed"
  device?: string
  aboutCard?: string
  /** The BIM line before this one in its chat, passed to a rerun as `lastBim`. */
  lastBim?: string
  replies: TestReply[]
}

/**
 * The BIM build a rerun ran on. `code` hashes every code file under `lib/` (tests left out), so the same code is the
 * same build, committed or not. `commit` is HEAD when it ran.
 */
export type TestBuild = { id: string; code: string; commit?: string }

/** One step of a rerun's Trace, cut down for the page. */
export type TestStep = {
  /** The Trace event's id, and the event it ran inside; the Thought sheet nests by them. */
  id?: string
  parent?: string
  actor: string
  kind: string
  status: string
  /** Milliseconds from the turn's start. Old reruns kept only `ms`. */
  t0?: number
  t1?: number
  ms: number
  depth: number
  note?: string
  model?: string
  data?: string
}

export type TestRerun = {
  id: string
  /** When the rerun ran. */
  at: string
  llm: boolean
  /** The turn's clock: the time the line was first sent, so "yesterday" means the same day. */
  now: string
  ms: number
  /** The BIM build that answered. Reruns from before builds were kept have none. */
  build?: TestBuild
  reply?: TestReply & {
    choices?: string[]
    /** What it would have written to the vault (the sandbox threw it away). */
    writes?: string[]
    /** More replies the same turn put under this one (Fan-out parts). */
    more?: string[]
    /** The card the reply draws (report, day plan, list…), as JSON text. */
    card?: { kind: string; data: string }
  }
  steps?: TestStep[]
  calls?: number
  error?: string
}

export type TestNote = { optimal: string; at: string }

export type TestPayload = {
  ok: boolean
  pairs: TestPair[]
  reruns: Record<string, TestRerun[]>
  notes: Record<string, TestNote>
  /** Your labels per line ("simple", "food", "tracking"), to filter, select and export by. */
  tags: Record<string, string[]>
  /**
   * Lines deleted from this page (they stay in your chats; the page just stops showing them). Typed lines are
   * removed for good and never listed here.
   */
  hidden: string[]
  worker: { state: "off" | "starting" | "ready" | "error"; error?: string; vaultAt?: string; build?: TestBuild }
  /** The BIM build on disk now: a rerun made now runs on it. */
  build?: TestBuild
}
