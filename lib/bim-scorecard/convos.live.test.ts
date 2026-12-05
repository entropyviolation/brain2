/**
 * Opt-in: the conversation scorecard on the person's real conversations. Run it with
 * `npm run bim:scorecard -- --convos` (see `scripts/bim-scorecard.mjs`), or by hand:
 *
 *   BIM_CONVOS=1 npx vitest run lib/bim-scorecard/convos.live.test.ts
 *
 * - Conversations: every `*.jsonl` in `data/bim-test-sets/convos/` (gitignored), one `Conversation` per row, or
 *   `BIM_CONVOS_FILE`; the committed `fixture-convos.ts` when there are none.
 * - Vault: the hub copy, as for the line scorecard (`vault.ts`). `BIM_SCORECARD_VAULT=0` uses the empty test vault.
 * - `BIM_SCORECARD_LLM=1` adds the LLM-on run; `BIM_SCORECARD_JUDGE` grades turns with a written rubric.
 * - Out: `data/bim-scorecards/<date>-convo-<variant>.json`, shown on `/lab/bim-tests`, and the area floors.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import type { AreaLoss } from "./areas"
import { formatCard } from "./card"
import { replayConvos, summarizeConvos, turnMiss, type Conversation } from "./convo"
import { FIXTURE_CONVOS } from "./fixture-convos"
import { holdLiveFloors, judgeCard, judgeLine } from "./live-floors"
import { vaultReset } from "./vault"

const live = process.env.BIM_CONVOS === "1"
export const CONVOS_DIR = "data/bim-test-sets/convos"
const OUT = "data/bim-scorecards"

function readConvos(): { convos: Conversation[]; source: string; file: string } {
  const one = process.env.BIM_CONVOS_FILE
  const files = one ? [one] : fs.existsSync(CONVOS_DIR) ? fs.readdirSync(CONVOS_DIR).filter((f) => f.endsWith(".jsonl")).sort().map((f) => path.join(CONVOS_DIR, f)) : []
  const convos = files.flatMap((f) =>
    fs
      .readFileSync(f, "utf8")
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as Conversation),
  )
  if (convos.length) return { convos, source: one ? path.basename(one) : "convos", file: one ?? CONVOS_DIR }
  return { convos: FIXTURE_CONVOS, source: "fixture-convos", file: "lib/bim-scorecard/fixture-convos.ts" }
}

describe.skipIf(!live)("BIM conversation scorecard (live, opt-in)", () => {
  it("replays the conversations turn by turn, saves a card and holds the floors", async () => {
    const realFetch = globalThis.fetch
    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url)
      if (/^https?:\/\/(127\.0\.0\.1|localhost):11434\//.test(u)) return realFetch(url, init)
      return Promise.reject(new Error("no network in the scorecard"))
    })
    const { convos, source, file } = readConvos()
    const { reset, loaded } = await vaultReset(process.env.BIM_SCORECARD_VAULT !== "0")
    const src = `${source}${loaded ? " · vault" : " · test vault"}`
    const variants = [
      ...(process.env.BIM_SCORECARD_LLM !== "only" ? [{ id: "code", llm: false }] : []),
      ...(process.env.BIM_SCORECARD_LLM === "1" || process.env.BIM_SCORECARD_LLM === "only" ? [{ id: "llm", llm: true }] : []),
    ]
    const hard: AreaLoss[] = []
    for (const v of variants) {
      const t0 = Date.now()
      const rows = await replayConvos(convos, { llm: v.llm, reset, onConvo: (_r, n) => n % 50 === 0 && process.stdout.write(`  ${v.id}: ${n} turns · ${Math.round((Date.now() - t0) / 1000)}s\n`) })
      const card = summarizeConvos(rows, { variant: `convo-${v.id}`, source: src, llm: v.llm })
      await judgeCard(card)
      const floors = holdLiveFloors(card, src)
      hard.push(...floors.hard)
      fs.mkdirSync(OUT, { recursive: true })
      const out = path.join(OUT, `${card.at.slice(0, 19).replace(/[:T]/g, "-")}-${card.variant}.json`)
      fs.writeFileSync(out, JSON.stringify({ ...card, runMs: Date.now() - t0, file }, null, 1))
      const misses = rows.filter((r) => r.scored && !r.pass).map(turnMiss)
      process.stdout.write(
        `\n${formatCard(card)}\nconversations whole: ${card.convos?.right}/${card.convos?.of}${card.judged ? ` · ${judgeLine(card.judged)}` : ""}\n${misses.length ? `misses:\n${misses.map((m) => `  ${m}`).join("\n")}\n` : ""}\n${floors.text}\nsaved ${out}\n`,
      )
      expect(card.n).toBeGreaterThan(0)
    }
    vi.unstubAllGlobals()
    expect(hard.map((l) => `${l.area}: lost ${l.lost.length}`), "an area lost turns it had right; fix them, or rerun with --accept-loss").toEqual([])
  }, 6 * 60 * 60 * 1000)
})
