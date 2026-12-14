/**
 * lib/phone-sync/place-tell-run.ts — "Marie's house is …": keep a person's place and answer the question that waited
 *
 * Part of lane `place-visit`. When BIM could not place a person's house ("I don't know where Marie's house is
 * yet …"), the next line that gives an address is read here (`readPlaceTell`), and so is a plain "Ada's place is
 * 12 Elm St" said any time. Then:
 *
 * 1. The person is found in People I Know, or made there (one undo step) when they are new.
 * 2. Everything said goes on that person's Graph card: the address as a Location linked `lives-in`, and a
 *    bracketed "(Marie is Irene's mom)" as a relation. Nothing else is written until you accept the card (law 6
 *    of `docs/BRAIN_MODEL_PLAN.md`), and accepting keeps it for every later question.
 * 3. The question that waited is answered now from the address just told, so you do not have to ask again.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { itemTitle } from "@/lib/item-utils"
import { LOCATION_ATTR, LOCATION_TYPE_ID } from "@/lib/location-types"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { Task } from "@/lib/types"
import { findOrMakePerson } from "@/lib/graph-bimby/apply"
import { personNames, proposeAbout } from "@/lib/graph-bimby/run"
import { answerPlaceVisit, clearPlaceWait, placeWaiting, setPlacePeople } from "./place-ask"
import { capitalizeOwners, personByName, readPersonPlace, readPlaceTell, type PersonPlace, type PlacePerson } from "./person-place"

const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) ? n : undefined
}

/** Every person with the address on their page, and the coordinates of the Location they live in when it has them. */
export function livePlacePeople(): PlacePerson[] {
  const { tasks, lists } = useTaskStore.getState()
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return personNames(tasks, lists).map((p) => {
    const item = byId.get(p.id)
    const home = (item?.links ?? []).map((l) => (l.relation === "lives-in" ? byId.get(l.targetId) : undefined)).find((t): t is Task => !!t && t.type === LOCATION_TYPE_ID)
    const address = item?.personProfile?.address?.text?.trim() || String(home?.attributes?.[LOCATION_ATTR.address] ?? "").trim() || undefined
    const lat = num(home?.attributes?.[LOCATION_ATTR.latitude])
    const lng = num(home?.attributes?.[LOCATION_ATTR.longitude])
    return { id: p.id, title: p.title, names: p.names, ...(address ? { address } : {}), ...(lat != null && lng != null ? { lat, lng } : {}) }
  })
}

/** BIM's own ask in the last line ("I don't know where Marie's house is yet"), when memory was lost to a reload. */
export function waitingFromLine(lastBim: string | undefined): PersonPlace | null {
  const m = /^I don't know where (.+?) is yet\b/.exec(lastBim ?? "") ?? /^No stop in your location history is near (.+?)\. Looked up\b/.exec(lastBim ?? "")
  return m ? readPersonPlace(m[1]!) : null
}

const sameWho = (a: string, b: string) => a.trim().toLowerCase().split(/\s+/)[0] === b.trim().toLowerCase().split(/\s+/)[0]

export interface PlaceTellReply {
  text: string
  route: string
  reportId?: string
  undoLabel?: string
}

/** The lane step. Null leaves the line for the next lane. */
export async function tryPlaceTell(text: string, now: Date, opts: { llm: boolean; lastBim?: string }): Promise<PlaceTellReply | null> {
  const wait = placeWaiting(now)
  const waiting: PersonPlace | null = wait ?? waitingFromLine(opts.lastBim)
  const tell = readPlaceTell(text, waiting)
  if (!tell) return null
  const who = capitalizeOwners(tell.who, [tell.who])
  setPlacePeople(livePlacePeople)
  const known = personByName(tell.who, livePlacePeople())
  let item = known ? (useTaskStore.getState().tasks.find((t) => t.id === known.id) ?? null) : null
  let undoLabel: string | undefined
  if (!item) {
    undoLabel = `BIM: add ${who} to People I Know`
    item = runAsAction(undoLabel, () => findOrMakePerson(who).person)
  }
  const name = itemTitle(item) || who
  const body = [`${name}'s ${tell.what} is ${tell.address}.`, ...tell.more].join(" ")
  const card = await proposeAbout(item, body, now, { llm: opts.llm })

  const lines: string[] = []
  const question = wait?.question ?? null
  if (waiting && sameWho(waiting.who, tell.who)) {
    const tt = useTimeTrackingStore.getState()
    const pens = tt.scopes.find((s) => s.id === "location")?.pens ?? []
    // The waiting question, or the same question asked again in its plain form.
    const asked = question ?? `when did I last go to ${tell.who}'s ${tell.what}?`
    const answer = await answerPlaceVisit(asked, tt.entries, pens, now, { address: tell.address })
    if (answer) lines.push(answer)
  }
  clearPlaceWait()
  lines.push(`${known ? "" : `Added ${name} to People I Know. `}${card.text.replace(/^Read what you told me about [^.]+\. /, `For ${name}'s page: `)}`)
  return { text: lines.join("\n\n"), route: `LOCATION · told place · ${card.by}`, reportId: card.reportId, ...(undoLabel ? { undoLabel } : {}) }
}
