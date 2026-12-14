/**
 * lib/operation-setup/types.ts — Packs and the words a dump already answered
 *
 * Pack ids are the closed list the lane may name. `gift` is the pack; the
 * New operation dialog stores it as the preset `gift-run`. No other names.
 */

export const PACK_IDS = ["gift", "bureaucracy", "release", "software", "trip", "merch", "paid", "rooms", "blank"] as const

export type PackId = (typeof PACK_IDS)[number]

/** Preset id in `OPERATION_PRESETS`. Only gift differs from the pack id. */
export const PACK_PRESET: Record<PackId, string> = {
  gift: "gift-run",
  bureaucracy: "bureaucracy",
  release: "release",
  software: "software",
  trip: "trip",
  merch: "merch",
  paid: "paid",
  rooms: "rooms",
  blank: "blank",
}

export const PACK_LABEL: Record<PackId, string> = {
  gift: "Gift run",
  bureaucracy: "Bureaucracy",
  release: "Release",
  software: "Software",
  trip: "Trip",
  merch: "Merch",
  paid: "Paid",
  rooms: "Rooms",
  blank: "Blank",
}

export type StageOrder = "ordered" | "any" | "none"
export type FileKind = "audio" | "image" | "pdf" | "file"

/** What the dump already said, so a later question is not asked again. */
export interface Heard {
  people: string[]
  /** The word "people", even with no name. */
  peopleMentioned: boolean
  vendors: string[]
  dates: string[]
  waiting: string[]
  todos: string[]
  gifts: boolean
  files: boolean
  notes: boolean
  fileKind: FileKind | null
  stages: StageOrder | null
  /** Travel is real (a trip overlay on a bureaucracy pack). */
  travel: boolean
}

export interface SetupAnswers {
  files?: "files" | "notes"
  gifts?: "gifts" | "plain"
  stages?: StageOrder
  vendors?: "one" | "several"
}

export interface SetupChoice {
  label: string
  text: string
}

export function isPackId(value: string): value is PackId {
  return (PACK_IDS as readonly string[]).includes(value.trim().toLowerCase())
}

export function packIdOf(value: string): PackId | null {
  const key = value.trim().toLowerCase()
  if (isPackId(key)) return key
  const label = (Object.entries(PACK_LABEL) as [PackId, string][]).find(([, name]) => name.toLowerCase() === key)
  return label?.[0] ?? null
}
