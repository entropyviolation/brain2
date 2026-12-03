/**
 * components/inbox/helper/command-box.tsx — Tell the Inbox helper what to do with a whole list
 *
 * One line: "everything on the list "Heroes" is "People" items, and clarify them".
 * Read (`lib/inbox-bimby/command.ts`, a model only for a line the code found no list in) →
 * a preview of every item it touches → Apply, one undo step. A name that fits more than one
 * thing comes back as keys; pressing one reads that exact line again. Apply re-plans first:
 * if the Inbox changed since the preview, the new preview shows instead and nothing is written.
 *
 * `useInboxCommand` reads and writes the state in the helper store. The dialog puts the line in its compose well and
 * `CommandView` (the reply, the preview, the done line) on the glass.
 */
"use client"

import { planInboxCommand, type CommandPlan } from "@/lib/inbox-bimby/command"
import { readInboxCommandLine, useInboxHelperStore, type CommandSlot } from "@/lib/inbox-bimby/store"
import type { World } from "@/lib/lists-helper/types"

/** Rows shown before "and N more". The readouts always hold the full totals. */
const SHOW_ROWS = 80

export interface InboxCommandState extends CommandSlot {
  setText: (s: string) => void
  read: (line: string) => Promise<void>
  apply: () => void
  cancel: () => void
}

/** The command line, kept in the helper store so a minimized or closed dialog loses nothing. */
export function useInboxCommand(world: () => World, onApply: (plan: CommandPlan) => CommandPlan | null): InboxCommandState {
  const slot = useInboxHelperStore((s) => s.command)
  const set = useInboxHelperStore((s) => s.setCommand)

  const read = async (line: string) => {
    set({ text: line, busy: true, plan: null, reply: null, done: null })
    try {
      const w = world()
      const r = await readInboxCommandLine(line, w)
      if (!r.ok) {
        set({ reply: { text: r.text, choices: r.choices, you: line } })
        return
      }
      const p = planInboxCommand(r.command, w)
      if (!p.rows.length) {
        set({ reply: { you: line, text: `Nothing to change on "${r.command.listName}".${p.unchanged.length ? ` All ${p.unchanged.length} items are already done.` : " The list has no items."}` } })
        return
      }
      set({ plan: p, reply: r.by === "model" ? { you: line, text: "Read with the local model. Check the list and the type before you apply." } : { you: line, text: "" } })
    } finally {
      set({ busy: false })
    }
  }

  const apply = () => {
    const plan = useInboxHelperStore.getState().command.plan
    if (!plan) return
    const newer = onApply(plan)
    if (newer) {
      set({
        plan: newer.rows.length ? newer : null,
        reply: { text: newer.rows.length ? "The Inbox changed since this preview. Here it is again; nothing was written." : "The Inbox changed and nothing is left to do. Nothing was written." },
      })
      return
    }
    const parts = [plan.retypeCount && plan.command.typeName ? `${plan.retypeCount} now ${plan.command.typeName}` : "", plan.clarifyCount ? `${plan.clarifyCount} clarified out of the Inbox` : ""].filter(Boolean)
    set({ done: `Done: ${parts.join(", ")}. Cmd/Ctrl-Z undoes.`, plan: null, reply: null, text: "" })
  }

  return { ...slot, setText: (text) => set({ text }), read, apply, cancel: () => set({ plan: null }) }
}

/** What the command said back, on the glass: your line, the reply or the preview, the done line. */
export function CommandView({ cmd }: { cmd: InboxCommandState }) {
  const { plan, reply, done, busy } = cmd
  if (!plan && !reply && !done && !busy) return null
  return (
    <section className="ih-command" data-ui-name="Inbox helper command">
      {reply?.you ? (
        <div className="hh-line" data-who="you">
          <div className="hh-bubble">
            <span className="hh-who">You</span>
            <p>{reply.you}</p>
          </div>
        </div>
      ) : null}
      {busy ? (
        <div className="hh-bubble hh-thinking" aria-label="Reading">
          <i />
          <i />
          <i />
        </div>
      ) : null}
      {done ? (
        <p className="ih-done">
          <span className="hh-who">Applied</span>
          {done}
        </p>
      ) : null}
      {reply?.text ? (
        <div className="hh-line" data-who="bimby">
          <div className="hh-bubble">
            <span className="hh-who">Inbox helper</span>
            <p>{reply.text}</p>
            {reply.choices?.length ? (
              <div className="ih-choices">
                {reply.choices.map((c) => (
                  <button key={c.text} type="button" className="hh-chip" data-no95="" onClick={() => void cmd.read(c.text)} title={c.text}>
                    {c.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {plan ? <PlanCard plan={plan} onApply={cmd.apply} onCancel={cmd.cancel} /> : null}
    </section>
  )
}

function PlanCard({ plan, onApply, onCancel }: { plan: CommandPlan; onApply: () => void; onCancel: () => void }) {
  const typeName = plan.command.typeName
  return (
    <article className="hh-row ih-plan" data-ui-name="Inbox helper command preview">
      <div className="hh-row-body">
        <span className="hh-label">Preview · nothing written yet</span>
        <span className="hh-habit-name">{plan.title}</span>
        <div className="ih-readouts">
          {typeName ? (
            <span className="ih-readout">
              <b>{plan.retypeCount}</b>
              <small>become {typeName}</small>
            </span>
          ) : null}
          {plan.command.clarify ? (
            <span className="ih-readout">
              <b>{plan.clarifyCount}</b>
              <small>out of Inbox</small>
            </span>
          ) : null}
          {plan.unchanged.length ? (
            <span className="ih-readout is-dim">
              <b>{plan.unchanged.length}</b>
              <small>already right</small>
            </span>
          ) : null}
        </div>
        {plan.summary.map((s) => (
          <span key={s} className="hh-why">{s}</span>
        ))}
        {plan.warnings.map((w) => (
          <span key={w} className="hh-needs">{w}</span>
        ))}
        <ol className="ih-plan-rows">
          {plan.rows.slice(0, SHOW_ROWS).map((r) => (
            <li key={r.id}>
              <span className="ih-plan-title">{r.title}</span>
              <span className="ih-plan-change">
                {r.retype ? (
                  <>
                    <span className="hh-from">{r.fromType}</span> <span className="hh-arrow">→</span> <span className="hh-to">{typeName}</span>
                  </>
                ) : null}
              </span>
              <span className="ih-plan-where" data-out={r.clarify ? "1" : "0"}>{r.clarify ? "out of Inbox" : r.inInbox ? "stays in Inbox" : "filed"}</span>
            </li>
          ))}
        </ol>
        {plan.rows.length > SHOW_ROWS ? <span className="hh-why">and {plan.rows.length - SHOW_ROWS} more</span> : null}
        <div className="ih-keys">
          <button type="button" className="hh-cap is-primary" data-no95="" onClick={onApply}>
            Apply to {plan.rows.length} {plan.rows.length === 1 ? "item" : "items"}
          </button>
          <button type="button" className="hh-cap is-mod" data-no95="" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </article>
  )
}
