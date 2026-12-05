/**
 * lib/bim-chat-test/types.ts — The shapes the BIM chat test page reads and writes
 *
 * A pair is one line you sent and the BIM lines that answered it then (`pairs.mjs`). A rerun is the same line sent
 * again through today's BIM chat in a sealed copy of the vault (`rerun-worker.live.test.ts`). An optimal note is what
 * BIM should have done, in your words, for later fixes. Nothing here is ever written to the vault.
 */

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
}

export type TestPair = {
  id: string
  at: string
  text: string
  chatId: string
  chatTitle: string
  /** `hub` a chat on the hub, `deleted` a chat you deleted (the hub keeps a copy), `export` the older export. */
  source: "hub" | "deleted" | "export"
  device?: string
  aboutCard?: string
  /** The BIM line before this one in its chat, passed to a rerun as `lastBim`. */
  lastBim?: string
  replies: TestReply[]
}

/** One step of a rerun's Trace, cut down for the page. */
export type TestStep = {
  actor: string
  kind: string
  status: string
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
  reply?: TestReply & { choices?: string[]; writes?: string[] }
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
  worker: { state: "off" | "starting" | "ready" | "error"; error?: string; vaultAt?: string }
}
