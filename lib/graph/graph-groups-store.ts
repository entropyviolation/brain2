/**
 * lib/graph/graph-groups-store.ts — The color groups BIM GRAPH and the Atlas
 * share (`brain2-graph-groups`, per device). One list, so a group made on one
 * graph colors the other. Logic in `lib/graph/color-groups.ts`.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { clampInk, GROUP_INK_COUNT, GROUP_MAX, type ColorGroup } from "@/lib/graph/color-groups"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"

interface GraphGroupsState {
  groups: ColorGroup[]
  add: () => void
  setQuery: (index: number, query: string) => void
  nextInk: (index: number) => void
  remove: (index: number) => void
}

export const useGraphGroupsStore = create<GraphGroupsState>()(
  persist(
    (set, get) => ({
      groups: [],
      add: () => {
        const groups = get().groups
        if (groups.length >= GROUP_MAX) return
        set({ groups: [...groups, { query: "", ink: groups.length % GROUP_INK_COUNT }] })
      },
      setQuery: (index, query) => set({ groups: get().groups.map((g, i) => (i === index ? { ...g, query } : g)) }),
      nextInk: (index) => set({ groups: get().groups.map((g, i) => (i === index ? { ...g, ink: clampInk(g.ink + 1) } : g)) }),
      remove: (index) => set({ groups: get().groups.filter((_, i) => i !== index) }),
    }),
    { name: persistKey("graph-groups"), version: 1, storage: createCogsJSONStorage() },
  ),
)
