/**
 * lib/lists-helper/list-setup.ts — `list-setup`: change a list's own settings and its items' values in one plan (pure)
 *
 * One call holds several small ops (`ListSetupOp`): the list's description, name, item label, a new attribute
 * column (a toggle, a selection, text, a number), a default for new items, a value given to items already on the
 * list, "checking an item sets this attribute" (a list rule on completion), and a Default-view button that hides
 * items holding a value. Nothing is removed: attributes and rules only grow, options only grow, and the plan names
 * what it replaces. `apply.ts` writes `Plan.listEdit.after` (only the keys named) and the item values through one
 * `commitMany`; undo puts every key and value back. Attribute names are resolved here, so an op can use a column
 * an earlier op in the same call made.
 */

import { sanitizeListDefaultView } from "@/lib/default-view-prefs"
import { viewFeatureId, viewFeaturesOf, withViewFeature } from "@/lib/list-view-features/catalog"
import { rowMatchesHide } from "@/lib/list-view-features/hide-toggle"
import type { AttributeDefinition, AttributeValue, ItemTypeRule, List, ListViewFeature, Task } from "@/lib/types"
import { membersOf } from "./membership"
import { titleOf } from "./resolve"
import type { ItemChange, Plan, ToolCall, ToolResult, World } from "./types"
import { listAttributeDefs, resolveAttribute } from "./view-feature"

/** The only list fields a `list-setup` may change. */
export const SETUP_LIST_KEYS = ["name", "description", "itemLabel", "scheduleable", "sentThisWeek", "itemAttributes", "defaultAttributeValues", "rules", "defaultView"] as const

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
const slug = (s: string) => norm(s).replace(/ /g, "-").slice(0, 40) || "attr"
const empty = (v: unknown) => v == null || v === "" || (Array.isArray(v) && v.length === 0)

type Setup = Extract<ToolCall, { tool: "list-setup" }>

/** A typed value from words, or why it does not fit. A selection value must be one of its options (case aside). */
function coerce(def: AttributeDefinition, raw: string): { ok: true; value: AttributeValue } | { ok: false; why: string } {
  const v = raw.trim()
  switch (def.type) {
    case "selection": {
      const opt = (def.options ?? []).find((o) => norm(o) === norm(v))
      if (opt) return { ok: true, value: opt }
      return { ok: false, why: `"${v}" is not one of the options of ${def.name}: ${(def.options ?? []).join(", ") || "none yet"}.` }
    }
    case "boolean":
      if (/^(yes|y|true|on|1|checked|done)$/i.test(v)) return { ok: true, value: true }
      if (/^(no|n|false|off|0|unchecked)$/i.test(v)) return { ok: true, value: false }
      return { ok: false, why: `"${v}" is not yes or no for ${def.name}.` }
    case "number": {
      const n = Number(v.replace(/,/g, ""))
      return Number.isFinite(n) && v !== "" ? { ok: true, value: n } : { ok: false, why: `"${v}" is not a number for ${def.name}.` }
    }
    case "string":
    case "datetime":
      return { ok: true, value: v }
    default:
      return { ok: false, why: `${def.name} holds ${def.type} values, which I do not fill by words.` }
  }
}

const show = (v: AttributeValue | undefined) => (v === true ? "yes" : v === false ? "no" : String(v ?? ""))

export function listSetup(w: World, c: Setup): ToolResult {
  const list = w.lists.find((l) => l.id === c.listId)
  if (!list) return { kind: "error", text: "That list is gone." }
  if (!c.ops.length) return { kind: "error", text: "Nothing to set up. Say what to change: its description, a new attribute, or a value for its items." }

  let after: List = { ...list }
  const keys = new Set<string>()
  let own: AttributeDefinition[] = [...(list.itemAttributes ?? [])]
  const defs = listAttributeDefs(w, list)
  const made = new Set<string>()
  let last: AttributeDefinition | undefined
  const summary: string[] = []
  const warnings: string[] = []
  const trace: string[] = []
  const items = membersOf(w, list.id).filter((t) => !t.stepOf)
  const touched = new Map<string, { task: Task; patch: Record<string, AttributeValue>; before: Record<string, unknown>; notes: string[] }>()
  const attrIds = new Set<string>()
  let standing = false

  const find = (words: string): { ok: true; def: AttributeDefinition } | { ok: false; text: string } => {
    if (!words.trim() || /^(?:it|this|that|the toggle|toggle|the checkbox|checkbox|the primary toggle|primary toggle)$/i.test(words.trim())) {
      if (last) return { ok: true, def: last }
      const sel = defs.filter((d) => d.type === "selection" || d.type === "boolean")
      if (sel.length === 1) return { ok: true, def: sel[0]! }
    }
    const r = resolveAttribute(defs, words)
    if (r.ok) return r
    return { ok: false, text: `"${list.name}" has no attribute called "${words}".${r.options.length ? ` Did you mean ${r.options.join(", ")}?` : ` Its attributes: ${defs.slice(0, 12).map((d) => d.name).join(", ") || "none"}.`}` }
  }
  const touch = (t: Task) => {
    let row = touched.get(t.id)
    if (!row) touched.set(t.id, (row = { task: t, patch: {}, before: {}, notes: [] }))
    return row
  }
  const setValue = (def: AttributeDefinition, value: AttributeValue, onlyEmpty: boolean, only?: (t: Task) => boolean): number => {
    let n = 0
    for (const t of items) {
      if (only && !only(t)) continue
      const row = touched.get(t.id)
      const has = row && def.id in row.patch ? row.patch[def.id] : t.attributes?.[def.id]
      if (onlyEmpty ? !empty(has) : JSON.stringify(has) === JSON.stringify(value)) continue
      const r = touch(t)
      if (!(def.id in r.before)) r.before[def.id] = t.attributes?.[def.id] ?? null
      r.patch[def.id] = value
      r.notes.push(`${def.name} → ${show(value)}`)
      n++
    }
    attrIds.add(def.id)
    return n
  }

  for (const op of c.ops) {
    switch (op.op) {
      case "describe": {
        const text = op.text.trim()
        if (!text) return { kind: "error", text: "The description is empty." }
        if ((list.description ?? "").trim() === text) { trace.push("Description is already that."); break }
        after = { ...after, description: text }
        keys.add("description")
        summary.push(`Description of "${list.name}" becomes: ${text}`)
        if ((list.description ?? "").trim()) warnings.push(`Replaces the old description: ${list.description!.trim().slice(0, 140)}`)
        break
      }
      case "rename": {
        const name = op.name.trim()
        if (!name) return { kind: "error", text: "The new name is empty." }
        if (name === list.name) break
        after = { ...after, name }
        keys.add("name")
        summary.push(`The list is renamed "${list.name}" → "${name}".`)
        break
      }
      case "item-label": {
        const label = op.label.trim()
        if (!label || label === list.itemLabel) break
        after = { ...after, itemLabel: label }
        keys.add("itemLabel")
        summary.push(`Items on this list are called "${label}".`)
        break
      }
      case "flag": {
        if (Boolean(after[op.key]) === op.on) break
        after = { ...after, [op.key]: op.on }
        keys.add(op.key)
        summary.push(op.key === "scheduleable" ? (op.on ? "Items go to the Scheduler." : "Items stay out of the Scheduler.") : `Sent this week is ${op.on ? "on" : "off"}.`)
        break
      }
      case "attribute": {
        const name = op.name.trim()
        if (!name) return { kind: "error", text: "The attribute needs a name." }
        let def = defs.find((d) => norm(d.name ?? "") === norm(name))
        if (def) {
          trace.push(`"${list.name}" already has "${def.name}"; reusing it.`)
          const wanted = (op.options ?? []).filter((o) => !(def!.options ?? []).some((x) => norm(x) === norm(o)))
          if (def.type === "selection" && wanted.length) {
            const grown: AttributeDefinition = { ...def, options: [...(def.options ?? []), ...wanted] }
            const at = own.findIndex((d) => d.id === def!.id)
            if (at < 0) return { kind: "error", text: `"${def.name}" belongs to an item type, so I will not add options to it from here.` }
            own = own.map((d, i) => (i === at ? grown : d))
            defs[defs.findIndex((d) => d.id === def!.id)] = grown
            def = grown
            keys.add("itemAttributes")
            summary.push(`${def.name} gains the options ${wanted.join(", ")}.`)
          }
        } else {
          let id = `lh-${slug(name)}`
          while (defs.some((d) => d.id === id)) id += "-2"
          def = {
            id,
            name,
            type: op.type,
            ...(op.type === "selection" ? { options: [...new Set((op.options ?? []).map((o) => o.trim()).filter(Boolean))] } : {}),
            ...(op.type === "boolean" ? { booleanDisplay: op.display ?? "switch" } : {}),
          }
          if (def.type === "selection" && (def.options?.length ?? 0) < 2) return { kind: "error", text: `A selection needs at least two options for "${name}". Say them like: looking for / found.` }
          own = [...own, def]
          defs.push(def)
          made.add(def.id)
          keys.add("itemAttributes")
          summary.push(`A new ${op.type === "boolean" ? (op.display === "checkbox" ? "checkbox" : "toggle") : op.type} attribute "${name}"${def.options?.length ? ` with ${def.options.join(" / ")}` : ""}, shown as a column in Spreadsheet and Details.`)
        }
        last = def
        if (op.defaultValue != null && op.defaultValue !== "") {
          const v = coerce(def, op.defaultValue)
          if (!v.ok) return { kind: "error", text: v.why }
          after = { ...after, defaultAttributeValues: { ...(after.defaultAttributeValues ?? {}), [def.id]: v.value } }
          keys.add("defaultAttributeValues")
          standing = true
          summary.push(`New items start with ${def.name} = ${show(v.value)}.`)
          if (op.backfill !== false) {
            const n = setValue(def, v.value, true)
            summary.push(`${n} existing ${n === 1 ? "item" : "items"} without ${def.name} take ${show(v.value)}.`)
          }
        }
        break
      }
      case "default": {
        const f = find(op.attribute)
        if (!f.ok) return { kind: "error", text: f.text }
        const v = coerce(f.def, op.value)
        if (!v.ok) return { kind: "error", text: v.why }
        last = f.def
        after = { ...after, defaultAttributeValues: { ...(after.defaultAttributeValues ?? {}), [f.def.id]: v.value } }
        keys.add("defaultAttributeValues")
        standing = true
        summary.push(`New items start with ${f.def.name} = ${show(v.value)}.`)
        break
      }
      case "fill": {
        const f = find(op.attribute)
        if (!f.ok) return { kind: "error", text: f.text }
        const v = coerce(f.def, op.value)
        if (!v.ok) return { kind: "error", text: v.why }
        last = f.def
        const n = setValue(f.def, v.value, Boolean(op.onlyEmpty))
        summary.push(`${op.onlyEmpty ? `${n} item${n === 1 ? "" : "s"} without` : `${n} item${n === 1 ? "" : "s"} get`} ${f.def.name}${op.onlyEmpty ? " take" : " ="} ${show(v.value)}.`)
        break
      }
      case "check-sets": {
        const f = find(op.attribute)
        if (!f.ok) return { kind: "error", text: f.text }
        const v = coerce(f.def, op.value)
        if (!v.ok) return { kind: "error", text: v.why }
        last = f.def
        const rule: ItemTypeRule = { id: `lh-check-${f.def.id}`, name: `Checking sets ${f.def.name} to ${show(v.value)}`, trigger: "complete", action: { kind: "setAttribute", field: f.def.id, value: v.value } }
        const had = after.rules ?? []
        const same = had.find((r) => r.id === rule.id)
        if (same && JSON.stringify(same) === JSON.stringify(rule)) { trace.push("That check rule is already on the list."); break }
        after = { ...after, rules: [...had.filter((r) => r.id !== rule.id), rule] }
        keys.add("rules")
        standing = true
        summary.push(`Checking an item off sets ${f.def.name} to ${show(v.value)}. Unchecking does not change it.`)
        const done = items.filter((t) => t.completed)
        if (done.length) {
          const n = setValue(f.def, v.value, false, (t) => t.completed)
          summary.push(`${done.length} item${done.length === 1 ? " is" : "s are"} already checked; ${n} of them take ${show(v.value)} now.`)
        }
        break
      }
      case "hide-button": {
        const f = find(op.attribute)
        if (!f.ok) return { kind: "error", text: f.text }
        const v = coerce(f.def, op.value)
        if (!v.ok) return { kind: "error", text: v.why }
        last = f.def
        const val = show(v.value)
        const label = (op.label ?? `Hide ${val.toLowerCase()}`).trim()
        const showLabel = (op.showLabel ?? `Show ${val.toLowerCase()}`).trim()
        const prefs = sanitizeListDefaultView(after.defaultView)
        const had = viewFeaturesOf(prefs)
        const feature: ListViewFeature = { id: viewFeatureId(label), kind: "hide-toggle", label, showLabel, attributeId: f.def.id, matches: [{ attributeId: f.def.id, value: String(v.value === true ? "yes" : v.value === false ? "no" : v.value) }] }
        const next = withViewFeature(had, feature)
        if (next.length > 8) return { kind: "error", text: `"${list.name}" already has 8 view features. Remove one first.` }
        after = { ...after, defaultView: sanitizeListDefaultView({ ...prefs, features: next }) }
        keys.add("defaultView")
        const hid = items.filter((t) => rowMatchesHide(t.attributes as Record<string, unknown> | undefined, feature.matches ?? [])).length
        summary.push(`A button on Default view reads "${label}"; pressed it reads "${showLabel}" and hides items whose ${f.def.name} is ${val}. Nothing is deleted.`)
        if (!made.has(f.def.id) && hid) warnings.push(`${hid} item${hid === 1 ? "" : "s"} would be hidden right now.`)
        break
      }
    }
  }

  const changes: ItemChange[] = [...touched.values()].map((r) => ({
    id: r.task.id,
    title: titleOf(r.task),
    patch: { attributes: r.patch },
    before: { attributes: r.before },
    note: r.notes.join(", "),
  }))
  if (own.length !== (list.itemAttributes ?? []).length || own.some((d, i) => d !== (list.itemAttributes ?? [])[i])) after = { ...after, itemAttributes: own }
  if (!keys.size && !changes.length) return { kind: "answer", text: `"${list.name}" is already set up that way. Nothing to change.`, trace }

  const orderedKeys = SETUP_LIST_KEYS.filter((k) => keys.has(k))
  const plan: Plan = {
    tool: "list-setup",
    title: `Set up "${after.name}"`,
    summary,
    impacts: [
      ...(orderedKeys.length ? [{ count: orderedKeys.length, label: `list ${orderedKeys.length === 1 ? "setting" : "settings"} (${orderedKeys.join(", ")})` }] : []),
      ...(made.size ? [{ count: made.size, label: `new ${made.size === 1 ? "attribute" : "attributes"}` }] : []),
      ...(changes.length ? [{ count: changes.length, label: `${changes.length === 1 ? "item gets" : "items get"} a value` }] : []),
    ],
    samples: changes.slice(0, 8).map((x) => `${x.title} · ${x.note}`),
    warnings,
    working: changes.length > 25 ? `Setting up ${after.name}` : undefined,
    trace: [`"${list.name}": ${items.length} items; ${c.ops.length} op(s): ${c.ops.map((o) => o.op).join(", ")}.`, ...trace],
    oneTime: !standing,
    changes,
    listEdit: { before: list, after, keys: orderedKeys },
    setupAttrIds: [...attrIds],
    total: Math.max(1, changes.length),
    signature: JSON.stringify({ l: list.id, k: orderedKeys.map((k) => [k, (after as unknown as Record<string, unknown>)[k]]), c: changes.map((x) => [x.id, x.patch]) }),
  }
  return { kind: "plan", plan }
}
