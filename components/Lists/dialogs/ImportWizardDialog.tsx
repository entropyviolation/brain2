"use client"

/**
 * components/Lists/dialogs/ImportWizardDialog.tsx — Import wizard
 *
 * One wizard for both doors. Toolbar **Import** makes a new list (Source,
 * Fields, Review). Inspector **Import items** fills the open list (Source,
 * Fields, Match, Review): each record merges into an existing item, becomes a
 * new item, or is skipped. Parsing, matching, and the write plan are pure in
 * `lib/list-import/`; this file only holds the choices.
 */
import { Fragment, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { NativeSelect } from "@/components/ui/native-select"
import { ItemPicker, type ItemChoice } from "@/components/Lists/item-picker"
import { importBaseName, type ImportSource } from "@/lib/list-import/parse"
import {
  buildImportPlan,
  guessNamePath,
  humanizePath,
  inferImportFields,
  matchRows,
  suggestTargets,
  type ExistingItem,
  type FieldTarget,
  type ImportPlan,
  type ImportRow,
  type MergePolicy,
  type RowAction,
} from "@/lib/list-import/plan"
import type { AttributeDefinition, AttributeType, AttributeValue } from "@/lib/types"
import "./import-wizard.css"

export type ImportWizardMode = "new-list" | "into-list"

export interface ImportWizardDialogProps {
  source: ImportSource
  mode: ImportWizardMode
  /** Open list name (into-list). */
  listName?: string
  /** The open list's effective attributes (into-list); empty for a new list. */
  schema: AttributeDefinition[]
  /** Items already in the open list (into-list). */
  existing: ExistingItem[]
  onClose: () => void
  onPickAnother: () => void
  onImport: (result: { plan: ImportPlan; listName: string }) => void
}

const NEW_TYPES: { id: AttributeType; label: string }[] = [
  { id: "string", label: "Text" },
  { id: "multistring", label: "Text list" },
  { id: "number", label: "Number" },
  { id: "datetime", label: "Date" },
  { id: "link", label: "Link" },
  { id: "boolean", label: "Yes / no" },
  { id: "image", label: "Image" },
]

const FORMAT_LABEL: Record<ImportSource["format"], string> = {
  json: "JSON",
  jsonl: "JSON Lines",
  csv: "CSV",
  tsv: "TSV",
  xlsx: "Excel",
}

function targetKey(t: FieldTarget | undefined): string {
  if (!t) return "skip"
  if (t.kind === "attr") return `attr:${t.attrId}`
  return t.kind
}

function showValue(v: AttributeValue): string {
  if (v === undefined || v === null) return ""
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : "file")).join(" · ")
  if (typeof v === "object") return "…"
  return String(v)
}

export function ImportWizardDialog({
  source,
  mode,
  listName: openListName,
  schema,
  existing,
  onClose,
  onPickAnother,
  onImport,
}: ImportWizardDialogProps) {
  const fields = useMemo(() => inferImportFields(source), [source])
  const usableSchema = useMemo(() => schema.filter((a) => a.type !== "formula"), [schema])
  const [namePath, setNamePath] = useState<string | null>(() => guessNamePath(fields))
  const [targets, setTargets] = useState<Record<string, FieldTarget>>(() => suggestTargets(fields, usableSchema, guessNamePath(fields)))
  const [rows, setRows] = useState<ImportRow[]>(() => matchRows(source, guessNamePath(fields), mode === "into-list" ? existing : []))
  const [policy, setPolicy] = useState<MergePolicy>("fill")
  const [newListName, setNewListName] = useState(() => importBaseName(source.fileName))
  const [stepIndex, setStepIndex] = useState(0)
  const [rowFilter, setRowFilter] = useState<"all" | RowAction>("all")

  const steps = mode === "into-list" ? ["Source", "Fields", "Match", "Review"] : ["Source", "Fields", "Review"]
  const step = steps[stepIndex]
  const existingById = useMemo(() => new Map(existing.map((e) => [e.id, e])), [existing])
  const itemChoices = useMemo<ItemChoice[]>(
    () => [...existing].sort((a, b) => a.description.localeCompare(b.description)).map((e) => ({ id: e.id, title: e.description })),
    [existing],
  )
  const [pickingRow, setPickingRow] = useState<number | null>(null)

  const changeNamePath = (path: string) => {
    setNamePath(path)
    setTargets((prev) => {
      const next = { ...prev }
      for (const [p, t] of Object.entries(next)) {
        if (t.kind === "name" && p !== path) {
          const f = fields.find((x) => x.path === p)
          next[p] = { kind: "new", name: f?.label ?? humanizePath(p), type: f?.type ?? "string" }
        }
      }
      next[path] = { kind: "name" }
      return next
    })
    setRows(matchRows(source, path, mode === "into-list" ? existing : []))
  }

  const setTarget = (path: string, key: string) => {
    if (key === "name") return changeNamePath(path)
    const field = fields.find((f) => f.path === path)
    let next: FieldTarget
    if (key === "skip") next = { kind: "skip" }
    else if (key === "new") next = { kind: "new", name: field?.label ?? humanizePath(path), type: field?.type ?? "string" }
    else next = { kind: "attr", attrId: key.slice(5) }
    if (targets[path]?.kind === "name") setNamePath(null)
    setTargets((prev) => ({ ...prev, [path]: next }))
  }

  const updateRow = (index: number, patch: Partial<ImportRow>) =>
    setRows((prev) => prev.map((r) => (r.index === index ? { ...r, ...patch } : r)))

  const plan = useMemo(
    () => buildImportPlan({ source, targets, rows, schema: usableSchema, existing, policy }),
    [source, targets, rows, usableSchema, existing, policy],
  )

  const counts = useMemo(() => {
    const c = { new: 0, merge: 0, skip: 0 }
    for (const r of rows) c[r.action] += 1
    return c
  }, [rows])

  const fieldsInUse = fields.filter((f) => targets[f.path] && targets[f.path].kind !== "skip").length
  const canNext =
    step === "Source" ? !!namePath && (mode === "into-list" || newListName.trim() !== "") : true
  const visibleRows = rowFilter === "all" ? rows : rows.filter((r) => r.action === rowFilter)
  const sampleRecord = source.records[0]

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="fm98-dialog import-wizard sm:max-w-4xl" data-ui-name="Import wizard" data-ui-docs="components/Lists/README.md">
        <DialogHeader>
          <DialogTitle>{mode === "into-list" ? `Import items into ${openListName ?? "list"}` : "Import"}</DialogTitle>
          <DialogDescription>
            {source.fileName} · {FORMAT_LABEL[source.format]} · {source.records.length} records · {fields.length} fields
          </DialogDescription>
        </DialogHeader>

        <ol className="iw-steps" aria-label="Import steps">
          {steps.map((s, i) => (
            <li key={s} className={i === stepIndex ? "is-on" : i < stepIndex ? "is-done" : ""}>
              <button type="button" className="iw-step" disabled={i > stepIndex && !canNext} onClick={() => setStepIndex(i)}>
                <span className="iw-step-n">{i + 1}</span>
                {s}
              </button>
            </li>
          ))}
        </ol>

        <div className="iw-body">
          {step === "Source" && (
            <div className="iw-source">
              {mode === "new-list" && (
                <label className="iw-row">
                  <span>List name</span>
                  <Input value={newListName} onChange={(e) => setNewListName(e.target.value)} aria-label="List name" />
                </label>
              )}
              <label className="iw-row">
                <span>Item name</span>
                <NativeSelect value={namePath ?? ""} onChange={(e) => changeNamePath(e.target.value)} aria-label="Item name field">
                  {!namePath && <option value="">—</option>}
                  {fields.map((f) => (
                    <option key={f.path} value={f.path}>
                      {f.label} ({f.path})
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <dl className="iw-facts">
                <dt>Records</dt>
                <dd>{source.records.length}</dd>
                <dt>Fields</dt>
                <dd>{fields.length}</dd>
                {mode === "into-list" && (
                  <>
                    <dt>In list now</dt>
                    <dd>{existing.length}</dd>
                    <dt>Matched</dt>
                    <dd>{counts.merge}</dd>
                  </>
                )}
              </dl>
              {sampleRecord && (
                <div className="iw-sample">
                  <div className="iw-caption">First record</div>
                  <table className="iw-table">
                    <tbody>
                      {source.paths.slice(0, 14).map((p) => (
                        <tr key={p}>
                          <th>{p}</th>
                          <td>{(sampleRecord[p] ?? []).join(" · ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {source.paths.length > 14 && <div className="iw-caption">+{source.paths.length - 14} more fields</div>}
                </div>
              )}
              <div>
                <Button variant="outline" onClick={onPickAnother}>Other file</Button>
              </div>
            </div>
          )}

          {step === "Fields" && (
            <div className="iw-scroll">
              <table className="iw-table iw-fields">
                <thead>
                  <tr>
                    <th>File field</th>
                    <th>Sample</th>
                    <th className="iw-num">Filled</th>
                    <th>Goes to</th>
                    <th>Attribute name</th>
                    <th>Type</th>
                  </tr>
                </thead>
                <tbody>
                  {fields.map((f) => {
                    const t = targets[f.path]
                    return (
                      <tr key={f.path} className={t?.kind === "skip" ? "is-skip" : ""}>
                        <td className="iw-path">{f.path}</td>
                        <td className="iw-sample-cell" title={f.samples.join(" · ")}>{f.samples.join(" · ")}</td>
                        <td className="iw-num">{f.count}/{source.records.length}</td>
                        <td>
                          <NativeSelect value={targetKey(t)} onChange={(e) => setTarget(f.path, e.target.value)} aria-label={`Target for ${f.path}`}>
                            <option value="skip">Skip</option>
                            <option value="name">Item name</option>
                            <option value="new">New attribute</option>
                            {usableSchema.length > 0 && (
                              <optgroup label="Existing attributes">
                                {usableSchema.map((a) => (
                                  <option key={a.id} value={`attr:${a.id}`}>{a.name}</option>
                                ))}
                              </optgroup>
                            )}
                          </NativeSelect>
                        </td>
                        <td>
                          {t?.kind === "new" ? (
                            <Input
                              value={t.name}
                              onChange={(e) => setTargets((prev) => ({ ...prev, [f.path]: { ...t, name: e.target.value } }))}
                              aria-label={`Attribute name for ${f.path}`}
                            />
                          ) : t?.kind === "attr" ? (
                            <span className="iw-dim">{usableSchema.find((a) => a.id === t.attrId)?.name}</span>
                          ) : null}
                        </td>
                        <td>
                          {t?.kind === "new" ? (
                            <NativeSelect
                              value={t.type}
                              onChange={(e) => setTargets((prev) => ({ ...prev, [f.path]: { ...t, type: e.target.value as AttributeType } }))}
                              aria-label={`Type for ${f.path}`}
                            >
                              {NEW_TYPES.map((nt) => (
                                <option key={nt.id} value={nt.id}>{nt.label}</option>
                              ))}
                            </NativeSelect>
                          ) : t?.kind === "attr" ? (
                            <span className="iw-dim">{NEW_TYPES.find((nt) => nt.id === usableSchema.find((a) => a.id === t.attrId)?.type)?.label ?? usableSchema.find((a) => a.id === t.attrId)?.type}</span>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {step === "Match" && (
            <div className="iw-match">
              <div className="iw-match-bar">
                <div className="iw-filter" role="group" aria-label="Show rows">
                  {(["all", "merge", "new", "skip"] as const).map((k) => (
                    <button key={k} type="button" className={rowFilter === k ? "is-on" : ""} onClick={() => setRowFilter(k)}>
                      {k === "all" ? `All ${rows.length}` : k === "merge" ? `Merge ${counts.merge}` : k === "new" ? `New ${counts.new}` : `Skip ${counts.skip}`}
                    </button>
                  ))}
                </div>
                <label className="iw-row iw-inline">
                  <span>On merge</span>
                  <NativeSelect value={policy} onChange={(e) => setPolicy(e.target.value as MergePolicy)} aria-label="Merge policy">
                    <option value="fill">Fill empty fields only</option>
                    <option value="overwrite">File values replace</option>
                  </NativeSelect>
                </label>
              </div>
              <div className="iw-scroll">
                <table className="iw-table iw-rows">
                  <thead>
                    <tr>
                      <th className="iw-num">#</th>
                      <th>From file</th>
                      <th>Action</th>
                      <th>Existing item</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((r) => (
                      <Fragment key={r.index}>
                        <tr className={`is-${r.action}`}>
                          <td className="iw-num">{r.index + 1}</td>
                          <td>
                            {r.action === "new" ? (
                              <Input value={r.name} onChange={(e) => updateRow(r.index, { name: e.target.value })} aria-label={`Name for row ${r.index + 1}`} />
                            ) : (
                              <span>{r.name}</span>
                            )}
                          </td>
                          <td>
                            <NativeSelect
                              value={r.action}
                              onChange={(e) => {
                                const action = e.target.value as RowAction
                                updateRow(r.index, { action })
                                if (action === "merge" && !r.matchId) setPickingRow(r.index)
                              }}
                              aria-label={`Action for row ${r.index + 1}`}
                            >
                              <option value="new">Add new</option>
                              <option value="merge" disabled={existing.length === 0}>Merge</option>
                              <option value="skip">Skip</option>
                            </NativeSelect>
                          </td>
                          <td>
                            {r.action === "merge" ? (
                              <div className="iw-match-cell">
                                <button
                                  type="button"
                                  className="iw-pick"
                                  aria-label={`Merge target for row ${r.index + 1}`}
                                  aria-expanded={pickingRow === r.index}
                                  onClick={() => setPickingRow((cur) => (cur === r.index ? null : r.index))}
                                >
                                  {(r.matchId && existingById.get(r.matchId)?.description) || "—"}
                                </button>
                                {r.matchedBy && <span className="iw-tag">{r.matchedBy}</span>}
                              </div>
                            ) : r.matchId && existingById.get(r.matchId) ? (
                              <span className="iw-dim">{existingById.get(r.matchId)!.description}</span>
                            ) : null}
                          </td>
                        </tr>
                        {pickingRow === r.index && r.action === "merge" && (
                          <tr className="iw-picker-row">
                            <td />
                            <td colSpan={3}>
                              <ItemPicker
                                compact
                                choices={itemChoices}
                                selected={r.matchId ? [r.matchId] : []}
                                searchLabel={`Merge row ${r.index + 1} into`}
                                onChange={(ids) => {
                                  updateRow(r.index, { matchId: ids[0] ?? null, matchedBy: "" })
                                  setPickingRow(null)
                                }}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === "Review" && (
            <div className="iw-review">
              <dl className="iw-facts">
                {mode === "new-list" && (
                  <>
                    <dt>New list</dt>
                    <dd>{newListName}</dd>
                  </>
                )}
                <dt>New items</dt>
                <dd>{plan.creates.length}</dd>
                {mode === "into-list" && (
                  <>
                    <dt>Merged items</dt>
                    <dd>
                      {plan.merges.length} ({plan.merges.reduce((n, m) => n + m.changed, 0)} values)
                    </dd>
                  </>
                )}
                <dt>Skipped</dt>
                <dd>{plan.skipped}</dd>
                <dt>Fields used</dt>
                <dd>{fieldsInUse} of {fields.length}</dd>
                <dt>New attributes</dt>
                <dd>{plan.newAttributes.length ? plan.newAttributes.map((a) => a.name).join(", ") : "none"}</dd>
              </dl>
              {(plan.creates[0] || plan.merges[0]) && (
                <div className="iw-sample">
                  <div className="iw-caption">
                    {plan.creates[0] ? `First new item: ${plan.creates[0].name}` : `First merge: ${existingById.get(plan.merges[0].id)?.description ?? ""}`}
                  </div>
                  <table className="iw-table">
                    <tbody>
                      {Object.entries(plan.creates[0]?.attributes ?? plan.merges[0]?.attributes ?? {}).slice(0, 24).map(([id, v]) => {
                        const def = usableSchema.find((a) => a.id === id) ?? plan.newAttributes.find((a) => a.id === id)
                        return (
                          <tr key={id}>
                            <th>{def?.name ?? id}</th>
                            <td>{showValue(v)}{def?.unit && typeof v === "number" ? ` ${def.unit}` : ""}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="iw-foot">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <div className="iw-foot-right">
            {stepIndex > 0 && <Button variant="outline" onClick={() => setStepIndex((i) => i - 1)}>Back</Button>}
            {stepIndex < steps.length - 1 ? (
              <Button onClick={() => setStepIndex((i) => i + 1)} disabled={!canNext}>Next</Button>
            ) : (
              <Button
                onClick={() => onImport({ plan, listName: newListName.trim() || importBaseName(source.fileName) })}
                disabled={!namePath || plan.creates.length + plan.merges.length === 0}
              >
                Import {plan.creates.length + plan.merges.length}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

