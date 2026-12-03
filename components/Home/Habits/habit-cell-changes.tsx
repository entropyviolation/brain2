/**
 * components/Home/Habits/habit-cell-changes.tsx — One cell's change log, newest first
 *
 * Reads `TaskCompletion.changes` (append-only, `lib/types.ts`): when, who changed it, old → new, and the
 * note kept with it ("Accepted from BIM chat, in your own words: …"). Shown inside the habit day detail
 * (`habit-source-detail.tsx`). Display only.
 */
"use client"

import type { HabitCellChange, HabitCellChangeSource, TaskCompletion } from "@/lib/types"

const SOURCE_LABEL: Record<HabitCellChangeSource, string> = {
  "manual-desktop": "By hand",
  "manual-ios": "By hand, phone",
  "llm-suggestion": "BIM chat",
  "auto-tracking": "Tracking",
  "auto-link": "Link",
  wand: "Wand",
}

function shown(v: HabitCellChange["to"] | undefined): string {
  if (v === undefined || v === null || v === "") return "—"
  if (v === true) return "done"
  if (v === false) return "not done"
  return String(v)
}

function when(at: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

export function HabitCellChanges({ completion }: { completion: TaskCompletion | undefined }) {
  const changes = (completion?.changes ?? []).slice().reverse()
  return (
    <div className="habit95-changes">
      <p className="habit95-hint">Changes</p>
      {changes.length ? (
        <ol className="habit95-stat-readout habit95-change-list" aria-label="Changes to this day">
          {changes.map((c, i) => (
            <li key={`${c.at}-${i}`}>
              <span className="habit95-change-head">
                <span>{shown(c.from)} → {shown(c.to)}</span>
                <span>{SOURCE_LABEL[c.source] ?? c.source} · {when(c.at)}</span>
              </span>
              {c.note ? <span className="habit95-change-note">{c.note}</span> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="habit95-hint">No changes recorded for this day.</p>
      )}
    </div>
  )
}
