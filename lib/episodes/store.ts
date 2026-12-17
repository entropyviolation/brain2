/**
 * lib/episodes/store.ts — The Episodes switch, the night's proposals, and your words
 *
 * Off by default (law 10). When on, a pass runs once per night after `NIGHT_HOUR` (`hooks/use-episodes-night.ts`)
 * over the last `EPISODE_LOOKBACK_DAYS` of the Stream, in code only: no model call at night. Each Episode without a
 * name of yours gets a code name proposal. Your words (Name, Merge, Nothing) are kept in order and replayed over
 * every night's proposals (`applyWords`), and they teach the threshold (`learnThreshold`) and the bridge
 * (`learnBridge`). A model name is asked only from the lab's Propose names key, and lands as a proposal.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { liveStreamRange } from "@/lib/stream/read"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import type { StreamRow } from "@/lib/stream/stream"
import { addDays, findEpisodes } from "./detect"
import { codeName, proposeEpisodeName } from "./name"
import { applyWords, learnBridge, learnThreshold } from "./word"
import { DEFAULT_BRIDGE, DEFAULT_THRESHOLD, type DayScore, type Episode, type EpisodeKind, type EpisodeWord } from "./types"

export const EPISODE_LOOKBACK_DAYS = 120
export const NIGHT_HOUR = 3
const WORD_CAP = 2000

interface EpisodesState {
  enabled: boolean
  /** The night's raw proposals and day scores, before your words. */
  proposals: Episode[]
  scores: DayScore[]
  /** Names proposed by code or a model, by Episode id. */
  proposedNames: Record<string, { name: string; by: "model" | "code" }>
  words: EpisodeWord[]
  lastRunDay: string | null
  setEnabled: (on: boolean) => void
}

export const useEpisodesStore = create<EpisodesState>()(
  persist(
    (set) => ({
      enabled: false,
      proposals: [],
      scores: [],
      proposedNames: {},
      words: [],
      lastRunDay: null,
      setEnabled: (on) => set({ enabled: on }),
    }),
    { name: persistKey("episodes"), storage: createCogsJSONStorage(), version: 1 },
  ),
)

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** Episodes as they stand: the night's proposals with your words applied, and proposed names where you gave none. */
export function currentEpisodes(state: Pick<EpisodesState, "proposals" | "scores" | "words" | "proposedNames"> = useEpisodesStore.getState()): Episode[] {
  return applyWords(state.proposals, state.words, state.scores).map((e) => {
    if (e.name) return e
    const p = state.proposedNames[e.id]
    return { ...e, proposedName: p?.name ?? codeName(e), proposedNameBy: p?.by ?? "code" }
  })
}

/** The threshold your words have taught. */
export function episodeThreshold(): number {
  return learnThreshold(useEpisodesStore.getState().words, DEFAULT_THRESHOLD)
}

/** The bridge your merges have taught. 1 until a short gap is joined. */
export function episodeBridge(): number {
  return learnBridge(useEpisodesStore.getState().words, DEFAULT_BRIDGE)
}

/** Run the pass over a range of the Stream (or the live one), whatever the hour. Code only. */
export function runEpisodesNow(now = new Date(), byDay?: ReadonlyMap<string, readonly StreamRow[]>): Episode[] {
  const to = dayKey(now)
  const range = byDay ?? liveStreamRange(addDays(to, -EPISODE_LOOKBACK_DAYS + 1), to)
  const { episodes, scores } = findEpisodes(range, { threshold: episodeThreshold(), bridge: episodeBridge() })
  useEpisodesStore.setState({ proposals: episodes, scores, lastRunDay: to })
  return currentEpisodes()
}

/** The nightly loop: once a day after `NIGHT_HOUR`, only while on. Never throws. */
export function runEpisodesIfDue(now = new Date()): boolean {
  const s = useEpisodesStore.getState()
  if (!s.enabled || now.getHours() < NIGHT_HOUR || s.lastRunDay === dayKey(now)) return false
  try {
    runEpisodesNow(now)
    return true
  } catch (e) {
    console.warn("[episodes] night pass", e)
    return false
  }
}

function addWord(word: EpisodeWord): void {
  useEpisodesStore.setState((s) => ({ words: [...s.words, word].slice(-WORD_CAP) }))
}

const find = (id: string) => currentEpisodes().find((e) => e.id === id)

/** Your name for an Episode, and its kind if you give one. Told. */
export function nameEpisode(id: string, name: string, kind?: EpisodeKind, now = new Date()): boolean {
  const e = find(id)
  const clean = name.replace(/\s+/g, " ").trim()
  if (!e || !clean) return false
  addWord({ at: now.toISOString(), word: "name", from: e.from, to: e.to, score: e.score, name: clean, ...(kind ? { kind } : {}) })
  return true
}

/** It was nothing: a tombstone, and the threshold rises above its score. */
export function nothingEpisode(id: string, now = new Date()): boolean {
  const e = find(id)
  if (!e) return false
  addWord({ at: now.toISOString(), word: "nothing", from: e.from, to: e.to, score: e.score })
  return true
}

/** Join two or more Episodes into one. */
export function mergeEpisodeIds(ids: readonly string[], now = new Date()): boolean {
  const parts = ids.map(find).filter((e): e is Episode => !!e)
  if (parts.length < 2) return false
  addWord({ at: now.toISOString(), word: "merge", spans: parts.map((e) => ({ from: e.from, to: e.to })), score: Math.min(...parts.map((e) => e.score)) })
  return true
}

/** Ask a model for names of Episodes you have not named. Proposals only. Returns how many it named. */
export async function proposeNamesWithModel(ask: ModelCall): Promise<number> {
  let n = 0
  for (const e of currentEpisodes()) {
    if (e.name || e.status === "nothing") continue
    const p = await proposeEpisodeName({ ...e, proposedName: undefined }, ask)
    if (p?.by === "model") {
      n++
      useEpisodesStore.setState((s) => ({ proposedNames: { ...s.proposedNames, [e.id]: p } }))
    }
  }
  return n
}
