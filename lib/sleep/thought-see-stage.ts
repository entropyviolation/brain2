/**
 * lib/sleep/thought-see-stage.ts — The night's thought-see pass, as a stage job
 *
 * Called from Replay in `stages.ts`, after the prediction score and the rung-2 fit.
 * `jobs` and `counts` fold into that report. A miss here does not skip the score.
 * See `lib/thought-see/README.md`.
 */
"use client"

import { RESIDENT_MODEL, ollamaCall } from "@/lib/bim-flow/ollama"
import { ollamaEmbedder } from "@/lib/idea-swarm/embed"
import { allBimLines } from "@/lib/ingest/bim-chat-convos"
import { nameProposer, tagProposer } from "@/lib/thought-see/ask"
import { bimThoughtLines, saneLookback } from "@/lib/thought-see/lines"
import { keepNames, seeThoughts } from "@/lib/thought-see/run"
import { browserVecCache, loadThoughtMeta, saveThoughtMeta } from "@/lib/thought-see/store"
import type { StageContext, StageOutcome } from "./types"

export async function thoughtSeeStage({ night }: StageContext): Promise<StageOutcome> {
  const meta = await loadThoughtMeta()
  const lookback = saneLookback(meta.lookback)
  const lines = bimThoughtLines(allBimLines(), night, lookback)
  const ask = ollamaCall(RESIDENT_MODEL, AbortSignal.timeout(45_000), { background: true })
  const seen = await seeThoughts({
    night,
    lines,
    embedder: ollamaEmbedder(),
    cache: browserVecCache(),
    priorTags: meta.tags,
    names: nameProposer(ask),
    tags: tagProposer(ask),
    lookback,
    ...(meta.chosenK ? { k: meta.chosenK } : {}),
  })
  const snapshot = { ...seen.snapshot, clusters: keepNames(seen.snapshot.clusters, meta.snapshot?.clusters ?? []) }
  await saveThoughtMeta({
    snapshot,
    tags: seen.tags,
    labels: meta.labels ?? {},
    renames: meta.renames,
    ...(meta.chosenK ? { chosenK: meta.chosenK } : {}),
    ...(meta.lookback != null ? { lookback } : {}),
  })
  const snap = snapshot
  const counts = {
    thoughtLines: lines.length,
    thoughtVectors: snap.points.length,
    thoughtClusters: snap.k,
    thoughtEmbedded: snap.embedded,
    ...(snap.skipped ? { embedSkipped: 1 } : {}),
  }
  if (!snap.points.length) {
    return {
      jobs: ["thought vectors"],
      rowsRead: lines.length,
      counts,
      skippedWhy: snap.skipped ?? (lookback === "all" ? "No lines yet." : `No lines in the last ${lookback} days.`),
    }
  }
  return { jobs: ["thought vectors", "thought clusters"], rowsRead: lines.length, modelCalls: snap.modelCalls, counts }
}
