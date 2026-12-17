/**
 * lib/record-summary/pack.ts — Everything Brain2 holds on one record, packed for a summary (pure)
 *
 * The record's own fields, its notes, the graph around it, other records that name it, and chat lines
 * that name it. The model distills `dossier`. `fallback` is the same pack said in a few sentences when
 * no model runs. Secret spans are cut. Other secret records are not read.
 */

import { itemBody, itemTitle } from "@/lib/item-utils"
import type { AboutInput } from "@/lib/memory-graph/about"
import { isCommonTitle, kindOfItem, namedIn } from "@/lib/memory-graph/build"
import { vaultGraph } from "@/lib/memory-graph/vault"
import { isSecret, stripSecretsDeep, withoutSecrets } from "@/lib/secrets"
import type { ItemRecord } from "@/lib/types"

export interface PackedRecord {
  title: string
  /** What the model reads. Capped. */
  dossier: string
  /** A few sentences from the same pack, for when no model answers. */
  fallback: string
}

const CAP = 7500
const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}
const clean = (s: string) => stripSecretsDeep(s).replace(/\s+/g, " ").trim()
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs.slice(0, -1).join(", ")}, and ${xs[xs.length - 1]}`)

function wordHas(text: string, needle: string): boolean {
  const n = needle.trim()
  if (n.length < 3) return false
  const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, "iu").test(text)
}

function attrLine(key: string, value: unknown): string | null {
  if (value == null || value === "") return null
  if (typeof value === "string") return `${key}: ${clip(value, 400)}`
  if (typeof value === "number" || typeof value === "boolean") return `${key}: ${String(value)}`
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value.length ? `${key}: ${value.join(", ")}` : null
  return null
}

function ownLines(item: ItemRecord, lists: AboutInput["lists"]): string[] {
  const out: string[] = []
  const p = item.personProfile
  if (item.stage) out.push(`stage: ${item.stage}`)
  if (item.status) out.push(`status: ${item.status}`)
  if (item.completed) out.push("done")
  if (p?.fullName && p.fullName.trim() && p.fullName.trim() !== itemTitle(item)) out.push(`full name: ${p.fullName.trim()}`)
  if (p?.nicknames?.length) out.push(`nicknames: ${p.nicknames.join(", ")}`)
  if (p?.relation) out.push(`relation: ${p.relation}`)
  if (p?.dateMet) out.push(`met ${p.dateMetEstimated ? "about " : ""}${p.dateMet}`)
  if (p?.address?.text) out.push(`lives: ${p.address.text}`)
  if (p?.phones?.length) out.push(`phones: ${p.phones.join(", ")}`)
  if (p?.emails?.length) out.push(`emails: ${p.emails.join(", ")}`)
  if (p?.instagram) out.push(`instagram: ${p.instagram}`)
  const listNames = (item.lists ?? []).map((id) => lists?.find((l) => l.id === id)?.name).filter((n): n is string => !!n)
  if (listNames.length) out.push(`on lists: ${listNames.join(", ")}`)
  if (item.why) out.push(`why: ${clip(item.why, 400)}`)
  if (item.deadline) out.push(`due: ${item.deadline}`)
  return out.map(clean).filter(Boolean)
}

function noteLines(item: ItemRecord): string[] {
  const out: string[] = []
  const standing = item.attributes?.notes
  if (typeof standing === "string") for (const row of standing.split("\n")) if (row.trim()) out.push(clean(row))
  if (item.notes?.trim()) out.push(clean(item.notes))
  const body = itemBody(item)
  if (body) out.push(clean(body))
  for (const n of [...(item.noteLog ?? [])].slice(-12).reverse()) if (n.text?.trim()) out.push(clean(`${n.date}${n.time ? ` ${n.time}` : ""}: ${n.text}`))
  for (const i of [...(item.personProfile?.interactions ?? [])].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8)) {
    if (i.text?.trim() || i.saw) out.push(clean(`${i.saw ? "saw " : ""}${i.date}: ${i.text ?? ""}`))
  }
  for (const w of item.personProfile?.intentions ?? []) if (!w.done && w.text?.trim()) out.push(clean(`wants (${w.date}): ${w.text}`))
  for (const [key, value] of Object.entries(item.attributes ?? {})) {
    if (key === "notes" || key === "address") continue
    const line = attrLine(key, value)
    if (line) out.push(clean(line))
  }
  const seen = new Set<string>()
  return out.filter((l) => l.length > 1 && !seen.has(l) && seen.add(l))
}

function elsewhere(item: ItemRecord, items: readonly ItemRecord[], needles: string[]): string[] {
  if (isCommonTitle(itemTitle(item).toLowerCase(), items)) return []
  const out: string[] = []
  for (const other of withoutSecrets(items)) {
    if (other.id === item.id || other.type === "moda" || other.type === "sensor" || isSecret(other)) continue
    const blob = [itemTitle(other), itemBody(other), other.notes ?? "", ...(other.noteLog ?? []).slice(-4).map((n) => n.text)].filter(Boolean).join("\n")
    if (!needles.some((n) => wordHas(blob, n))) continue
    out.push(clean(`${itemTitle(other) || "Untitled"} (${other.type || "item"}): ${clip(blob, 280)}`))
    if (out.length >= 16) break
  }
  return out.filter(Boolean)
}

/** The pack for one record. */
export function packRecord(input: AboutInput): PackedRecord {
  const { item } = input
  const title = itemTitle(item) || "Untitled"
  const kind = kindOfItem(item, input.items)
  const own = ownLines(item, input.lists)
  const notes = noteLines(item)
  const g = vaultGraph({
    centerId: item.id,
    items: input.items,
    lists: input.lists,
    defs: input.defs,
    rules: input.rules,
    lines: input.lines,
    now: input.now,
  })
  const near = new Set(g.edges.filter((e) => e.a === item.id || e.b === item.id).flatMap((e) => [e.a, e.b]))
  const label = (id: string) => g.edges.find((e) => (e.a === item.id && e.b === id) || (e.b === item.id && e.a === id))?.label
  const claims = g.nodes.filter((n) => n.kind === "claim" && near.has(n.id)).slice(0, 6).map((c) => clean(c.facts[0] ?? c.label))
  const links = g.nodes
    .filter((n) => n.id !== item.id && n.kind !== "claim" && n.kind !== "proposal" && near.has(n.id))
    .slice(0, 16)
    .map((n) => clean(`${n.label}${label(n.id) ? ` (${label(n.id)})` : ""}`))
  const needles = [title, item.personProfile?.fullName ?? "", ...(item.personProfile?.nicknames ?? [])].map((n) => n.trim()).filter((n) => n.length >= 3)
  const mentions = elsewhere(item, input.items, needles)
  const index = needles.map((name) => ({ name: name.toLowerCase(), id: item.id }))
  const chat = (input.lines ?? [])
    .filter((l) => l.who === "you" && !/^(?:please\s+)?(?:summari[sz]e|sum up|tell me everything|what do (?:you|we) know)\b/i.test(l.text.trim()) && namedIn(l.text, index, 1).length)
    .slice(-8)
    .map((l) => clean(clip(l.text, 200)))

  const sections = [
    `RECORD: ${title}`,
    `KIND: ${kind}`,
    own.length ? `ON THE RECORD:\n${own.map((l) => `- ${l}`).join("\n")}` : "",
    notes.length ? `NOTES AND THINGS SAID ABOUT IT:\n${notes.map((l) => `- ${l}`).join("\n")}` : "",
    claims.length ? `BELIEFS:\n${claims.map((l) => `- ${l}`).join("\n")}` : "",
    links.length ? `LINKED:\n${links.map((l) => `- ${l}`).join("\n")}` : "",
    mentions.length ? `OTHER RECORDS THAT NAME IT:\n${mentions.map((l) => `- ${l}`).join("\n")}` : "",
    chat.length ? `CHAT LINES THAT NAME IT:\n${chat.map((l) => `- ${l}`).join("\n")}` : "",
  ].filter(Boolean)
  let dossier = sections.join("\n\n")
  if (dossier.length > CAP) dossier = `${dossier.slice(0, CAP - 1)}…`

  const relation = item.personProfile?.relation
  const lives = item.personProfile?.address?.text
  let head = title
  if (relation) head += ` is your ${relation}`
  else if (kind === "person") head += " is a person"
  else if (kind !== "item") head += ` is a ${kind}`
  if (lives) head += `${head === title ? " is" : ","} in ${lives}`
  head += "."
  const said = notes.slice(0, 3).map((n) => (/[.!?]$/.test(n) ? n : `${n}.`))
  const tied = links.length ? `Tied to ${and(links.slice(0, 5).map((l) => l.replace(/\s+\([^)]*\)$/, "")))}.` : ""
  const thin = !notes.length && !links.length && !claims.length ? "Nothing else is recorded on it yet." : ""
  const fallback = [head, ...said, tied, thin].filter(Boolean).join(" ")

  return { title, dossier, fallback }
}
