/**
 * components/Bim/onboard-card.tsx — The Setup BIMBY's card, under BIM's reply
 *
 * A reply with `onboardId` draws the card's rows (`lib/onboard-bimby/store.ts`): a checkbox each, the words as an
 * editable field, and a when (goal horizon, habit frequency, To Do day) or a list name where the row has one. Add
 * and Skip send "add them" / "skip" as your own line, so the step moves on as a normal turn and the reply says what
 * was written. Only the newest line carrying a card draws it; an older copy is a one-line stub. A card that was
 * added or skipped shows what happened and cannot be edited.
 */
"use client"

import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { ROW_HEAD, WHEN_OPTIONS } from "@/lib/onboard-bimby/script"
import { useSetupStore, type SetupRow } from "@/lib/onboard-bimby/store"
import "./report-card.css"
import "./onboard-card.css"

/** The newest open-conversation line that carries this card. */
function useNewestLineFor(id: string): string | null {
  return useBimChatStore((s) => {
    for (let i = s.lines.length - 1; i >= 0; i--) if (s.lines[i]!.onboardId === id) return s.lines[i]!.id
    return null
  })
}

export function OnboardCard({ onboardId, lineId, onSend }: { onboardId: string; lineId: string; onSend: (text: string) => void }) {
  const p = useSetupStore((s) => s.proposals[onboardId])
  const patchRow = useSetupStore((s) => s.patchRow)
  const newest = useNewestLineFor(onboardId)
  if (!p) return null
  if (newest && newest !== lineId) return <div className="rc-gone">Setup card · updated below</div>
  const open = p.status === "open"
  const focus = p.rows[0]?.kind === "focus"
  const checked = p.rows.filter((r) => r.checked).length
  const head = ROW_HEAD[p.rows[0]?.kind ?? "focus"]
  const state = p.status === "added" ? (focus ? "SAVED" : `ADDED ${p.created.length}`) : p.status === "skipped" ? "SKIPPED" : `${checked} OF ${p.rows.length}`

  return (
    <div className={`rc ob-card is-${p.status}`} data-state={p.status}>
      <div className="ob-head">
        <b>{head}</b>
        <span className="rc-status">{state}</span>
      </div>
      <ul className={focus ? "ob-rows is-focus" : "ob-rows"}>
        {p.rows.map((row) => (
          <Row key={row.id} row={row} open={open} onPatch={(patch) => patchRow(p.id, row.id, patch)} />
        ))}
      </ul>
      {open ? (
        <div className="rc-actions">
          <button type="button" data-no95 className="rc-accept" disabled={!focus && checked === 0} onClick={() => onSend(focus ? "continue" : "add them")}>
            {focus ? "Continue" : `Add ${checked}`}
          </button>
          <button type="button" data-no95 onClick={() => onSend("skip")}>
            Skip
          </button>
        </div>
      ) : null}
    </div>
  )
}

function Row({ row, open, onPatch }: { row: SetupRow; open: boolean; onPatch: (patch: Partial<SetupRow>) => void }) {
  const whenOptions = WHEN_OPTIONS[row.kind]
  const label = `Include ${row.text}`
  if (row.kind === "focus") {
    return (
      <li className={row.checked ? "ob-row is-on" : "ob-row"}>
        <label className="ob-pick">
          <input type="checkbox" aria-label={row.text} checked={row.checked} disabled={!open} onChange={(e) => onPatch({ checked: e.target.checked })} />
          <span>{row.text}</span>
        </label>
      </li>
    )
  }
  return (
    <li className={row.checked ? "ob-row is-on" : "ob-row"}>
      <input type="checkbox" aria-label={label} checked={row.checked} disabled={!open} onChange={(e) => onPatch({ checked: e.target.checked })} />
      <input
        className="ob-text"
        type="text"
        aria-label="Name"
        value={row.text}
        disabled={!open}
        onChange={(e) => onPatch({ text: e.target.value })}
        // Enter in a row field must not send the chat box's draft.
        onKeyDown={(e) => e.stopPropagation()}
      />
      {whenOptions && row.when ? (
        <select aria-label="When" value={row.when} disabled={!open} onChange={(e) => onPatch({ when: e.target.value as SetupRow["when"] })}>
          {whenOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : null}
      {row.kind === "list-item" ? (
        <input className="ob-list" type="text" aria-label="List" value={row.list ?? ""} disabled={!open} onChange={(e) => onPatch({ list: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
      ) : null}
      {row.note ? <span className="ob-note">{row.note}</span> : null}
    </li>
  )
}
