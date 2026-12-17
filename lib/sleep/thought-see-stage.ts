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
import { bimThoughtLines } from "@/lib/thought-see/lines"
import { seeThoughts } from "@/lib/thought-see/run"
import { browserVecCache, loadThoughtMeta, saveThoughtMeta } from "@/lib/thought-see/store"
import type { ThoughtCluster } from "@/lib/thought-see/types"
import type { StageContext, StageOutcome } from "./types"

/** A failed or empty proposal keeps the name the last night already had. */
function keepNames(clusters: ThoughtCluster[], prior: readonly ThoughtCluster[]): ThoughtCluster[] {
  const had = new Map(prior.flatMap((c) => (c.proposed ? [[c.key, c.proposed] as const] : [])))
  return clusters.map((c) => (c.proposed || !had.has(c.key) ? c : { ...c, proposed: had.get(c.key) }))
}

export async function thoughtSeeStage({ night }: StageContext): Promise<StageOutcome> {
  const lines = bimThoughtLines(allBimLines(), night)
  const meta = await loadThoughtMeta()
  const ask = ollamaCall(RESIDENT_MODEL, AbortSignal.timeout(45_000), { background: true })
  const seen = await seeThoughts({
    night,
    lines,
    embedder: ollamaEmbedder(),
    cache: browserVecCache(),
    priorTags: meta.tags,
    names: nameProposer(ask),
    tags: tagProposer(ask),
  })
  const snapshot = { ...seen.snapshot, clusters: keepNames(seen.snapshot.clusters, meta.snapshot?.clusters ?? []) }
  await saveThoughtMeta({ snapshot, tags: seen.tags, labels: meta.labels ?? {}, renames: meta.renames })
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
      skippedWhy: snap.skipped ?? "No lines in the last 90 days.",
    }
  }
  return { jobs: ["thought vectors", "thought clusters"], rowsRead: lines.length, modelCalls: snap.modelCalls, counts }
}
