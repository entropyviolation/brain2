/**
 * components/Operations/panels/PlanPasteCard.tsx — A pasted plan, broken into items, under the BIMBY's reply
 *
 * Every item the Plan Paste BIMBY read (`lib/plan-paste-bimby/`), grouped by
 * kind: brief, phases with their dated steps, deadlines, to-dos, repeating
 * checks, parts by kind, rules, notes. Each has a tick; each group ticks all.
 * File writes the ticked ones onto this operation in one undo step. Open an
 * item to see the words it came from.
 */
"use client"

import { useMemo, useState } from "react"
import type { PlanBreakdown, PlanItem, PlanItemKind } from "@/lib/plan-paste-bimby/extract"
import { KIND_LABEL, KIND_ORDER } from "@/lib/plan-paste-bimby/run"

function when(item: PlanItem): string {
  const day = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number)
    return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
  }
  if (!item.due && !item.start) return ""
  const span = item.start && item.due && item.start !== item.due ? `${day(item.start)} – ${day(item.due)}` : day(item.due ?? item.start!)
  return item.time ? `${span}, ${item.time}` : span
}

export function PlanPasteCard({
  plan,
  picked,
  state,
  busy,
  onPick,
  onFile,
  onDismiss,
}: {
  plan: PlanBreakdown
  picked: readonly string[]
  state?: "filed" | "dismissed"
  busy?: boolean
  onPick: (ids: string[]) => void
  onFile: () => void
  onDismiss: () => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const [changesOpen, setChangesOpen] = useState(false)
  const [shut, setShut] = useState<Set<PlanItemKind>>(() => new Set(["note", "rule", "part"]))
  const on = useMemo(() => new Set(picked), [picked])
  const answered = Boolean(state)
  const steps = (phaseId: string) => plan.items.filter((i) => i.kind === "step" && i.parent === phaseId)

  const toggle = (ids: string[], value: boolean) => {
    const next = new Set(on)
    for (const id of ids) {
      if (value) next.add(id)
      else next.delete(id)
    }
    onPick(plan.items.filter((i) => next.has(i.id)).map((i) => i.id))
  }

  const row = (item: PlanItem, nested = false) => {
    const ids = item.kind === "phase" ? [item.id, ...steps(item.id).map((s) => s.id)] : [item.id]
    const date = when(item)
    return (
      <li key={item.id} className={`opp-item${nested ? " is-nested" : ""}`}>
        <label className="opp-tick">
          <input type="checkbox" checked={on.has(item.id)} disabled={answered} onChange={(e) => toggle(ids, e.target.checked)} />
          <span className="opp-title">
            {item.kind === "part" && item.parent ? <span className="opp-kind">{item.parent}</span> : null}
            {item.title}
            {item.added ? <span className="opp-mark" title="Added by the model; it quotes the plan">added</span> : item.by === "model" ? <span className="opp-mark" title="Title by the model">model</span> : null}
          </span>
        </label>
        {date ? <span className="opp-date">{date}</span> : null}
        {item.every ? <span className="opp-date">{item.every}</span> : null}
        {item.detail || item.source !== item.title || item.codeTitle ? (
          <button type="button" className="opp-why" data-no95="" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>
            {open === item.id ? "Hide" : "From"}
          </button>
        ) : null}
        {item.why ? <p className="opp-note">Unticked by the model: {item.why}</p> : null}
        {open === item.id ? (
          <p className="opp-source">
            {item.codeTitle ? `The rules read: ${item.codeTitle}\n` : ""}
            {item.kind === "note" ? item.detail : item.detail && item.detail !== item.title ? item.detail : item.source}
          </p>
        ) : null}
      </li>
    )
  }

  const groups = KIND_ORDER.map((kind) => ({ kind, items: plan.items.filter((i) => i.kind === kind) })).filter((g) => g.items.length)
  const pickedCount = picked.length

  const p = plan.polish
  const counts = {
    retitled: plan.items.filter((i) => i.codeTitle).length,
    added: plan.items.filter((i) => i.added).length,
    unticked: plan.items.filter((i) => i.why).length,
  }
  const status = !p
    ? ""
    : p.state === "running"
      ? `Model pass${p.model ? ` (${p.model})` : ""}: read ${p.done} of ${p.total} sections. You can File now; it stops when you do.`
      : p.state === "off"
        ? (p.note ?? "No model pass.")
        : `Model pass${p.model ? ` (${p.model})` : ""} done: ${counts.retitled} retitled, ${counts.added} added, ${counts.unticked} unticked.${p.note ? ` ${p.note}` : ""}`

  return (
    <div className={`opp-card${answered ? " is-answered" : ""}`} aria-label="Plan breakdown">
      {status ? (
        <div className="opp-status" aria-live="polite">
          <span>{status}</span>
          {p?.changes.length ? (
            <button type="button" className="opp-why" data-no95="" aria-expanded={changesOpen} onClick={() => setChangesOpen(!changesOpen)}>
              {changesOpen ? "Hide changes" : `${p.changes.length} changes`}
            </button>
          ) : null}
          {changesOpen && p?.changes.length ? (
            <ul className="opp-changes">
              {p.changes.map((c, n) => (
                <li key={n}>{c}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {groups.map(({ kind, items }) => {
        const ids = items.flatMap((i) => (i.kind === "phase" ? [i.id, ...steps(i.id).map((s) => s.id)] : [i.id]))
        const all = ids.every((id) => on.has(id))
        const some = ids.some((id) => on.has(id))
        const closed = shut.has(kind)
        const count = kind === "phase" ? `${items.length} · ${ids.length - items.length} steps` : String(items.length)
        return (
          <section key={kind} className="opp-group">
            <div className="opp-group-head">
              <label className="opp-tick">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = some && !all
                  }}
                  disabled={answered}
                  onChange={(e) => toggle(ids, e.target.checked)}
                />
                <span>{KIND_LABEL[kind]}</span>
              </label>
              <span className="opp-count">{count}</span>
              <button
                type="button"
                className="opp-why"
                data-no95=""
                aria-expanded={!closed}
                onClick={() => {
                  const next = new Set(shut)
                  if (closed) next.delete(kind)
                  else next.add(kind)
                  setShut(next)
                }}
              >
                {closed ? "Show" : "Hide"}
              </button>
            </div>
            {closed ? null : (
              <ul className="opp-list">
                {items.map((item) =>
                  item.kind === "phase" ? (
                    <li key={item.id} className="opp-phase">
                      <ul className="opp-list">
                        {row(item)}
                        {steps(item.id).map((s) => row(s, true))}
                      </ul>
                    </li>
                  ) : (
                    row(item)
                  ),
                )}
              </ul>
            )}
          </section>
        )
      })}
      {answered ? null : (
        <div className="opb-choices">
          <button type="button" className="ops-keycap is-primary opb-small" data-no95="" disabled={busy || !pickedCount} onClick={onFile}>
            File {pickedCount}
          </button>
          <button type="button" className="ops-keycap opb-small" data-no95="" disabled={busy} onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
