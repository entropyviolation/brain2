/**
 * components/inbox/helper/inbox-helper-dialog.tsx — The Inbox Helper BIMBY
 *
 * A small BIM console, the same as the Habits BIMBY (`habit-helper.css`): a silver mill frame
 * with a nameplate and a power lamp, one CRT glass, the command line in a glass well, and the house
 * keycaps. On the glass: the command's reply and preview (`command-box.tsx`), then one card per idea.
 * Ask puts word matches on every idea at once, then the small model reads each in turn
 * (`lib/inbox-bimby/store.ts`). The strip at the foot of the glass is the pass: scope, progress, Ask or Stop.
 * Each idea gets lists it would fit (File), items it repeats (Merge into) and questions (Clarify).
 * Nothing changes until a key is pressed; File, Merge and Apply are one undo step each.
 */
"use client"

import { useEffect, useRef } from "react"
import "@/components/Home/Habits/helper/habit-helper.css"
import "./inbox-helper.css"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { HELPER_BATCH, runInboxHelper, stopInboxHelper, useInboxHelperStore } from "@/lib/inbox-bimby/store"
import type { CommandPlan } from "@/lib/inbox-bimby/command"
import type { FileGuess, HelperSuggestion, MatchGuess } from "@/lib/inbox-bimby/types"
import type { World } from "@/lib/lists-helper/types"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import { CommandView, useInboxCommand } from "./command-box"

const EXAMPLES = [
  `everything on the list "Heroes" is "People" items, and clarify them`,
  `the Inbox items on the list "Recipes" are "Food" items`,
  `clarify everything on the list "Books to read"`,
]

export function InboxHelperDialog({
  open,
  onClose,
  targets,
  tasks,
  onFile,
  onMerge,
  onClarify,
  world,
  onCommand,
}: {
  open: boolean
  onClose: () => void
  /** The ideas to ask about: the checked ones, else every idea in view. */
  targets: Task[]
  tasks: readonly Task[]
  onFile: (task: Task, guess: FileGuess) => void
  onMerge: (task: Task, guess: MatchGuess) => void
  onClarify: (task: Task) => void
  /** A fresh snapshot for the command line. */
  world: () => World
  /** Write a command plan; a newer plan back means the Inbox changed and nothing was written. */
  onCommand: (plan: CommandPlan) => CommandPlan | null
}) {
  const suggestions = useInboxHelperStore((s) => s.suggestions)
  const run = useInboxHelperStore((s) => s.run)
  const drop = useInboxHelperStore((s) => s.drop)
  const clear = useInboxHelperStore((s) => s.clear)
  const cmd = useInboxCommand(world, onCommand)
  const input = useRef<HTMLInputElement>(null)
  const log = useRef<HTMLDivElement>(null)

  const byId = new Set(tasks.map((t) => t.id))
  const rows = targets.map((t) => ({ task: t, sug: suggestions[t.id] })).filter((r): r is { task: Task; sug: HelperSuggestion } => !!r.sug && byId.has(r.task.id))
  const unasked = targets.filter((t) => !suggestions[t.id])
  const askIds = (unasked.length ? unasked : targets).map((t) => t.id)
  const askCount = Math.min(askIds.length, HELPER_BATCH)
  const pending = new Set(run?.pending ?? [])
  const busy = !!run || cmd.busy

  // A new preview or reply scrolls the glass back to the top, where it is.
  useEffect(() => {
    if (cmd.plan || cmd.reply) log.current?.scrollTo({ top: 0 })
  }, [cmd.plan, cmd.reply])

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="hh-dialog ih-dialog" data-ui-name="Inbox Helper BIMBY" data-ui-docs="lib/inbox-bimby/README.md" onOpenAutoFocus={(e) => { e.preventDefault(); input.current?.focus() }}>
        <header className="hh-head">
          <span className="hh-lamp" data-busy={busy ? "1" : "0"} aria-hidden />
          <DialogTitle className="hh-plate">Inbox helper</DialogTitle>
          <DialogDescription className="hh-sub">Tell it what to do with a whole list, or ask where each idea goes. Nothing changes until you press a key.</DialogDescription>
          <span className="hh-doors">
            {rows.length && !run ? (
              <button type="button" className="hh-cap is-mod" data-no95="" onClick={clear}>Clear</button>
            ) : null}
          </span>
        </header>

        <div className="hh-glass">
          <div className="hh-log" ref={log} aria-live="polite">
            <CommandView cmd={cmd} />

            {rows.length ? (
              <section className="ih-ideas">
                <span className="hh-who">Suggestions · {rows.length} {rows.length === 1 ? "idea" : "ideas"}</span>
                <ul className="hh-list">
                  {rows.map(({ task, sug }) => (
                    <IdeaCard
                      key={task.id}
                      task={task}
                      sug={sug}
                      state={run?.current === task.id ? "reading" : pending.has(task.id) ? "waiting" : sug.by}
                      onDrop={() => drop(task.id)}
                      onFile={(g) => onFile(task, g)}
                      onMerge={(g) => onMerge(task, g)}
                      onClarify={() => onClarify(task)}
                    />
                  ))}
                </ul>
              </section>
            ) : null}

            {!rows.length && !cmd.plan && !cmd.reply && !cmd.done && !cmd.busy ? (
              <div className="hh-empty">
                <p className="hh-who">Try a line</p>
                {EXAMPLES.map((t) => (
                  <button key={t} type="button" className="hh-chip" data-no95="" onClick={() => { cmd.setText(t); input.current?.focus() }}>
                    {t}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="ih-status" data-ui-name="Inbox helper pass">
            {run ? (
              <>
                <span className="ih-status-text">
                  {run.model ? `Reading ${Math.min(run.done + 1, run.total)} of ${run.total}` : "Word matches"}
                  {run.failed ? ` · ${run.failed} failed` : ""}
                </span>
                <span className="ih-gauge" aria-hidden>
                  {Array.from({ length: run.total }, (_, i) => (
                    <i key={i} data-on={i < run.done ? "1" : i === run.done ? "now" : "0"} />
                  ))}
                </span>
                {run.model ? <span className="ih-status-model">{run.model}</span> : null}
                <button type="button" className="hh-cap is-mod" data-no95="" onClick={stopInboxHelper}>Stop</button>
              </>
            ) : (
              <>
                <span className="ih-status-text">
                  {rows.length} read · {targets.length} in scope{targets.length > HELPER_BATCH ? ` · ${HELPER_BATCH} at a time` : ""}
                </span>
                <button type="button" className="hh-cap" data-no95="" disabled={!askCount} onClick={() => void runInboxHelper(askIds)}>
                  {unasked.length === 0 && rows.length ? "Ask again" : rows.length ? `Ask about ${askCount} more` : `Ask about ${askCount}`}
                </button>
              </>
            )}
          </div>
        </div>

        <form
          className="hh-compose"
          onSubmit={(e) => {
            e.preventDefault()
            if (cmd.text.trim() && !cmd.busy) void cmd.read(cmd.text)
          }}
        >
          <label className="hh-well">
            <input
              ref={input}
              className="ih-input"
              value={cmd.text}
              onChange={(e) => cmd.setText(e.target.value)}
              placeholder={`Everything on the list "Heroes" is "People" items, and clarify them`}
              aria-label="Tell the Inbox helper"
              spellCheck
            />
            <span className="hh-hint">Enter reads · a preview first</span>
          </label>
          <button type="submit" className="hh-cap is-primary hh-send" data-no95="" disabled={cmd.busy || !cmd.text.trim()}>
            {cmd.busy ? "Reading" : "Read"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function IdeaCard({
  task,
  sug,
  state,
  onDrop,
  onFile,
  onMerge,
  onClarify,
}: {
  task: Task
  sug: HelperSuggestion
  /** `waiting`: word matches shown, the model has not read it yet. */
  state: "reading" | "waiting" | "model" | "rules"
  onDrop: () => void
  onFile: (g: FileGuess) => void
  onMerge: (g: MatchGuess) => void
  onClarify: () => void
}) {
  const empty = !sug.files.length && !sug.matches.length && !sug.questions.length
  const legend = state === "reading" ? "Model reading" : state === "waiting" ? "Word match · model next" : state === "model" ? "Model" : "Word match"
  return (
    <li className="hh-row ih-idea" data-state={state}>
      <div className="hh-row-body">
        <div className="ih-idea-head">
          <span className="hh-habit-name">{itemTitle(task) || "Untitled"}</span>
          <span className="hh-label">{legend}</span>
          <button type="button" className="hh-cap is-mod hh-x" data-no95="" title="Drop these suggestions" aria-label="Drop these suggestions" onClick={onDrop}>
            ×
          </button>
        </div>
        {empty ? <span className="hh-why">Nothing to suggest{sug.fallback && sug.fallback !== "word match" ? ` (${sug.fallback})` : ""}.</span> : null}
        {sug.matches.map((m) => (
          <div key={m.id} className="ih-line">
            <span className="ih-line-text">
              <span className="hh-from">{m.relation === "duplicate" ? "Duplicate of" : "Close to"}</span> <span className="hh-to">{m.name}</span>{" "}
              <span className="hh-from">{m.where === "inbox" ? "in Inbox" : "filed"}</span>
              {m.why ? <span className="hh-why">{m.why}</span> : null}
            </span>
            <button type="button" className="hh-cap" data-no95="" onClick={() => onMerge(m)} title="Fold this idea into that one. Undo with Cmd/Ctrl-Z.">
              Merge into
            </button>
          </div>
        ))}
        {sug.files.map((f) => (
          <div key={f.listId} className="ih-line">
            <span className="ih-line-text">
              <span className="hh-from">File to</span> <span className="hh-to">{f.name}</span>
              {f.why ? <span className="hh-why">{f.why}</span> : null}
            </span>
            <button type="button" className="hh-cap" data-no95="" onClick={() => onFile(f)} title="Add that list and take the idea out of the Inbox">
              File
            </button>
          </div>
        ))}
        {sug.questions.length ? (
          <div className="ih-line">
            <span className="ih-line-text">
              <span className="hh-from">Clarify</span> <span className="hh-needs">{sug.questions.join(" ")}</span>
            </span>
            <button type="button" className="hh-cap" data-no95="" onClick={onClarify}>
              Clarify
            </button>
          </div>
        ) : null}
      </div>
    </li>
  )
}
