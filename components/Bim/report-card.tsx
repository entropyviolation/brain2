/**
 * components/Bim/report-card.tsx — The plan BIM proposes from a status report
 *
 * Shared by the desktop console and the phone terminal. One row per proposed change, under its heading, with Accept
 * and Reject on the row. A tap opens the row: editable fields, why, the evidence. One or two changes start open. A
 * question BIM needs answered comes first, with Yes and No, and Accept all never saves it.
 * Nothing is saved until Accept. Edits are kept as typed and used at accept time. A decided change is one line, and
 * a finished card of four or more is a single "Saved 12" line that opens to the rows (2026-12-22).
 * A change's Reply key answers it in chat: the next line you send is read against that change
 * (`lib/report-bimby/card-reply.ts`) and BIM answers with a new card.
 */
"use client"

import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { knownInstagrams, suggestInstagrams } from "@/lib/known-instagrams"
import { acceptAll, acceptEffect, reconsiderEffect, rejectAll, rejectEffect } from "@/lib/report-bimby/decide"
import { useReportStore } from "@/lib/report-bimby/store"
import { useReplyTarget } from "@/lib/report-bimby/reply-target"
import type { Effect, EffectField } from "@/lib/report-bimby/types"
import { useTaskStore } from "@/lib/task-store"
import { hasSecretSpans } from "@/lib/secrets"
import { maskSecrets, useSecretsShown } from "@/lib/secrets-store"
import "./report-card.css"

const KIND_LABEL: Record<Effect["kind"], string> = { inventory: "INVENTORY", cycle: "CYCLE", intake: "INTAKE", timeblock: "ACTIVITY", sleep: "SLEEP", line: "FILE", verdict: "LINK", feeling: "FEEL", person: "PERSON", "person-note": "NOTE", birthday: "BIRTHDAY", reminder: "REMIND", "plan-entry": "PLAN", intention: "INTENT", day: "DAY", amend: "AMEND", pattern: "PATTERN", "item-note": "NOTE", consider: "CONSIDER", fact: "FACT", place: "PLACE", kin: "RELATION", relation: "TO YOU", seen: "SEEN", todo: "TO DO", step: "PART", contact: "CONTACT", group: "GROUP", met: "MET", merge: "MERGE", "entry-edit": "EDIT", "entry-delete": "REMOVE", "entry-add": "ADD", "habit-cell": "HABIT", "todo-done": "TO DO", "day-note": "DAY LOG", file: "FILE", claim: "SELF", "operation-setup": "SETUP" }
const STATUS_LABEL: Record<Effect["status"], string> = { pending: "WAITING", working: "SAVING…", applied: "SAVED", rejected: "REJECTED", failed: "FAILED" }

/** Text fields that hold prose (a note, a line) read as a full-width box that grows with the words. */
const PROSE_KEYS = new Set(["text", "note", "notes", "body", "about"])
const isProse = (field: EffectField) => field.type === "text" && (PROSE_KEYS.has(field.key) || field.value.length > 40)

function ProseInput({ id, value, disabled, onChange }: { id: string; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight + 2}px`
  }, [value])
  return <textarea ref={ref} id={id} rows={1} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
}

/**
 * The Instagram box: typing suggests handles the vault knows (people's accounts, Instagram import rows).
 * Several handles may be typed with commas; suggestions follow the last one. A handle not in the list is
 * kept as typed, and Accept saves it on the person, so it is known from then on. ↑ ↓ Enter/Tab Esc.
 */
function InstagramInput({ id, value, disabled, onChange }: { id: string; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const known = useMemo(() => (open ? knownInstagrams(tasks, lists) : []), [open, tasks, lists])
  const cut = Math.max(value.lastIndexOf(","), value.lastIndexOf(" ")) + 1
  const last = value.slice(cut)
  const rows = useMemo(() => suggestInstagrams(known, last), [known, last])
  const exact = rows[0]?.handle.toLowerCase() === last.replace(/^@+/, "").trim().toLowerCase()
  const show = open && rows.length > 0 && !(exact && rows.length === 1)
  const pick = (handle: string) => {
    onChange(value.slice(0, cut) + handle)
    setOpen(false)
  }
  return (
    <div className="rc-combo">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={show}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        disabled={disabled}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (!show) return
          if (e.key === "ArrowDown") {
            e.preventDefault()
            setActive((i) => Math.min(rows.length - 1, i + 1))
          } else if (e.key === "ArrowUp") {
            e.preventDefault()
            setActive((i) => Math.max(0, i - 1))
          } else if (e.key === "Enter" || e.key === "Tab") {
            if (!rows[active]) return
            e.preventDefault()
            pick(rows[active]!.handle)
          } else if (e.key === "Escape") {
            e.stopPropagation()
            setOpen(false)
          }
        }}
      />
      {show ? (
        <ul id={`${id}-list`} role="listbox" className="rc-menu" aria-label="Known Instagram handles">
          {rows.map((k, i) => (
            <li
              key={k.handle}
              role="option"
              aria-selected={i === active}
              data-active={i === active ? "true" : undefined}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(k.handle)
              }}
              onMouseEnter={() => setActive(i)}
            >
              <b>@{k.handle}</b>
              {k.who ? <span>{k.who}</span> : null}
            </li>
          ))}
          {!exact && last.trim() ? <li className="rc-menu-new" aria-disabled="true">or keep @{last.replace(/^@+/, "").trim()} as new</li> : null}
        </ul>
      ) : null}
    </div>
  )
}

function FieldInput({ planId, effectId, field, locked }: { planId: string; effectId: string; field: EffectField; locked: boolean }) {
  const setField = useReportStore((s) => s.setField)
  const id = `${effectId}-${field.key}`
  const common = { id, value: field.value, disabled: locked, onChange: (v: string) => setField(planId, effectId, field.key, v) }
  // Decided once, so the box never swaps under the cursor while typing.
  const [prose] = useState(() => isProse(field))
  return (
    <label className={`rc-field${prose ? " is-prose" : ""}`} htmlFor={id}>
      <span>{field.label}</span>
      {prose ? (
        <ProseInput {...common} />
      ) : field.key === "instagram" && field.type === "text" ? (
        <InstagramInput {...common} />
      ) : field.type === "select" ? (
        <select id={id} value={common.value} disabled={locked} onChange={(e) => common.onChange(e.target.value)}>
          {field.options?.map((o) => <option key={o}>{o}</option>)}
        </select>
      ) : (
        <input
          id={id}
          type={field.type === "datetime" ? "datetime-local" : field.type === "number" ? "number" : "text"}
          min={field.type === "number" ? 0 : undefined}
          value={common.value}
          disabled={locked}
          onChange={(e) => common.onChange(e.target.value)}
        />
      )}
    </label>
  )
}

/** Mark this change as the one the next chat line answers, and put the cursor in the well. Again unmarks it. */
function useReplyTo(planId: string, effect: Effect) {
  const target = useReplyTarget((s) => s.target)
  const set = useReplyTarget((s) => s.set)
  const on = target?.planId === planId && target.effectId === effect.id
  const toggle = () => {
    set(on ? null : { planId, effectId: effect.id, label: `${KIND_LABEL[effect.kind]} · ${effect.title}` })
    if (!on && typeof document !== "undefined") document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message BIM"]')?.focus()
  }
  return { on, toggle }
}

/** Your notes on a change. Shown wherever the change is; the box to add one only on the boards (`commentable`). */
function Comments({ planId, effect, commentable }: { planId: string; effect: Effect; commentable: boolean }) {
  const addComment = useReportStore((s) => s.addComment)
  const [draft, setDraft] = useState("")
  const list = effect.comments ?? []
  if (!list.length && !commentable) return null
  const save = () => {
    if (!draft.trim()) return
    addComment(planId, effect.id, draft)
    setDraft("")
  }
  return (
    <div className="rc-comments">
      {list.map((c, i) => (
        <p key={i} className="rc-comment">
          <span>{new Date(c.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
          {c.text}
        </p>
      ))}
      {commentable ? (
        <div className="rc-comment-add">
          <input
            type="text"
            aria-label={`Comment on ${effect.title}`}
            placeholder="Leave a comment on this change…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                save()
              }
            }}
          />
          <button type="button" data-no95 disabled={!draft.trim()} onClick={save}>Comment</button>
        </div>
      ) : null}
    </div>
  )
}

/** What a saved change says once it is one line: its title, without the "said again" tail or a trailing question. */
const savedTitle = (effect: Effect) => effect.title.replace(/, maybe .*$/, "").replace(/: said again.*$/, "")

/**
 * One change. Closed, it is a row: the kind, the words, and its two keys. Open, it shows the fields to edit, why, and
 * Reply. A question (`ask`) reads as the question, with Yes and No. Once decided it is one quiet line.
 */
export function EffectBlock({ planId, effect, sealed = false, commentable = false, startOpen = true }: { planId: string; effect: Effect; sealed?: boolean; commentable?: boolean; startOpen?: boolean }) {
  // `sealed`: a field holds a `\secret` span and secrets are hidden, so the field is drawn stripped and cannot be
  // edited (saving the stripped words would delete the secret).
  // SAVING keeps Accept/Reject off, not the fields: edits while queued or writing are read at save time (`decide.ts`).
  const locked = sealed || effect.status === "applied" || effect.status === "rejected"
  const reply = useReplyTo(planId, effect)
  const decided = effect.status === "applied" || effect.status === "rejected"
  const [open, setOpen] = useState(startOpen && !decided)
  // Accepting folds the change to its line; Reconsider and a failed save open it again.
  const [was, setWas] = useState(effect.status)
  if (was !== effect.status) {
    setWas(effect.status)
    if (decided) setOpen(false)
    else if (effect.status === "failed") setOpen(true)
  }
  const failed = effect.status === "failed"
  const waiting = effect.status === "pending" || failed
  const said = decided ? savedTitle(effect) : (effect.ask ?? effect.title)
  return (
    <article className={`rc-effect is-${effect.status}${open ? " is-open" : ""}${reply.on ? " is-reply" : ""}${effect.ask && !decided ? " is-ask" : ""}`} data-kind={effect.kind}>
      <div className="rc-row">
        <button type="button" data-no95 className="rc-head" aria-expanded={open} title={open ? "Close the details" : "Edit it, or see why"} onClick={() => setOpen(!open)}>
          <span className="rc-mark" aria-hidden="true">{effect.status === "applied" ? "✓" : effect.status === "rejected" ? "×" : open ? "▾" : "▸"}</span>
          <span className="rc-kind">{KIND_LABEL[effect.kind]}</span>
          <b>{said}</b>
          {effect.sure && !decided && !effect.ask ? <span className="rc-sure">{effect.sure}</span> : null}
          {effect.status !== "pending" && effect.status !== "applied" ? <span className="rc-status">{STATUS_LABEL[effect.status]}</span> : null}
          {effect.status === "applied" ? <span className="rc-sr">{STATUS_LABEL.applied}</span> : null}
        </button>
        {waiting ? (
          <span className="rc-keys">
            <button type="button" data-no95 className="rc-accept" onClick={() => acceptEffect(planId, effect.id)}>{failed ? "Try again" : effect.ask ? "Yes" : "Accept"}</button>
            <button type="button" data-no95 className="rc-reject" onClick={() => rejectEffect(planId, effect.id)}>{effect.ask ? "No" : "Reject"}</button>
          </span>
        ) : null}
      </div>
      {effect.status === "working" ? <div className="rc-bar" role="progressbar" aria-label="Saving" aria-busy="true"><i /></div> : null}
      {failed && effect.result ? <p className="rc-result is-bad">{effect.result}</p> : null}
      {open ? (
        <div className="rc-more">
          {effect.status === "applied" ? (
            <>
              {effect.result ? <p className="rc-result">{effect.result}</p> : null}
              <dl className="rc-kept">
                {effect.fields.filter((f) => f.value).map((f) => (
                  <div key={f.key}><dt>{f.label}</dt><dd>{f.type === "datetime" ? f.value.replace("T", " ") : f.value}</dd></div>
                ))}
              </dl>
            </>
          ) : (
            <div className="rc-fields">
              {effect.fields.map((f) => <FieldInput key={f.key} planId={planId} effectId={effect.id} field={f} locked={locked} />)}
            </div>
          )}
          {effect.reasoning.length || effect.evidence.length ? (
            <details>
              <summary>why</summary>
              {effect.reasoning.length ? <ul className="rc-why">{effect.reasoning.map((r, i) => <li key={i}>{r}</li>)}</ul> : null}
              {effect.evidence.length ? <div className="rc-evidence">{effect.evidence.map((r, i) => <p key={i}>{r}</p>)}</div> : null}
            </details>
          ) : null}
          <div className="rc-actions">
            {effect.status === "rejected" ? <button type="button" data-no95 onClick={() => reconsiderEffect(planId, effect.id)}>Reconsider</button> : null}
            <button type="button" data-no95 className="rc-reply" aria-pressed={reply.on} onClick={reply.toggle}>{reply.on ? "Replying…" : "Reply"}</button>
          </div>
        </div>
      ) : null}
      <Comments planId={planId} effect={effect} commentable={commentable} />
    </article>
  )
}

export { KIND_LABEL }

/** Past this many changes, each starts as a row and opens on a tap. */
const OPEN_UP_TO = 2
/** Past this many decided changes, the finished card is one line that opens to the rows. */
const LINES_UP_TO = 3

/** The changes under their headings: questions first, then each group in order. A card with no groups is one list. */
function sections(effects: Effect[]): { name: string; effects: Effect[] }[] {
  const out: { name: string; effects: Effect[] }[] = []
  const add = (name: string, e: Effect) => {
    const at = out.find((s) => s.name === name)
    if (at) at.effects.push(e)
    else out.push({ name, effects: [e] })
  }
  for (const e of effects) if (e.ask && (e.status === "pending" || e.status === "working" || e.status === "failed")) add("To check", e)
  for (const e of effects) if (!out[0]?.effects.includes(e) || out[0].name !== "To check") add(e.group ?? "", e)
  return out
}

export function ReportCard({ reportId }: { reportId: string }) {
  const asWritten = useReportStore((s) => s.plans[reportId])
  const shown = useSecretsShown("chat")
  // Locked, no `\secret` span is drawn anywhere on the card: title, why, evidence, fields, result (`docs/SECRETS.md`).
  const plan = useMemo(() => (asWritten ? maskSecrets(asWritten, shown) : undefined), [asWritten, shown])
  if (!plan || !asWritten) return <p className="rc-gone">This plan is no longer kept on this device.</p>
  const n = (s: Effect["status"]) => plan.effects.filter((e) => e.status === s).length
  const sweep = plan.effects.filter((e) => e.status === "pending" && !e.ask).length
  const [saved, left] = [n("applied"), n("rejected")]
  const finished = saved + left === plan.effects.length
  const sealed = (e: Effect) => !shown && !!asWritten.effects.find((x) => x.id === e.id)?.fields.some((f) => typeof f.value === "string" && hasSecretSpans(f.value))
  const rows = (list: Effect[]) => list.map((e) => <EffectBlock key={e.id} planId={plan.id} effect={e} startOpen={plan.effects.length <= OPEN_UP_TO} sealed={sealed(e)} />)
  if (finished && plan.effects.length > LINES_UP_TO)
    return (
      <section className="rc is-done" aria-label="BIM's plan for your report">
        <details className="rc-done">
          <summary>
            <b>{saved ? `✓ Saved ${saved}` : "Nothing saved"}</b>
            {left ? ` · left out ${left}` : ""}
          </summary>
          {rows(plan.effects)}
          {saved ? <p className="rc-undo">Send undo to take back the last one.</p> : null}
        </details>
      </section>
    )
  return (
    <section className={`rc${finished ? " is-done" : ""}`} aria-label="BIM's plan for your report">
      {sections(plan.effects).map((s) => (
        <div key={s.name} className={`rc-group${s.name === "To check" ? " is-check" : ""}`}>
          {s.name ? <h4>{s.name}</h4> : null}
          {rows(s.effects)}
        </div>
      ))}
      {sweep > 1 ? (
        <div className="rc-actions rc-all">
          <button type="button" data-no95 className="rc-accept" onClick={() => acceptAll(plan.id)}>Accept all {sweep}</button>
          <button type="button" data-no95 onClick={() => rejectAll(plan.id)}>Reject all</button>
        </div>
      ) : null}
      {plan.trace.length && !finished ? (
        <details className="rc-trace">
          <summary>how I read it</summary>
          <ol>{plan.trace.map((t, i) => <li key={i}>{t}</li>)}</ol>
        </details>
      ) : null}
      {finished && saved ? <p className="rc-undo">Send undo to take back the last one.</p> : null}
    </section>
  )
}
