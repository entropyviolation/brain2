/**
 * components/inbox/helper/inbox-helper-dialog.tsx — The Inbox Helper BIMBY
 *
 * A small BIM console, the same as the Habits BIMBY (`habit-helper.css`): a silver mill frame
 * with a nameplate and a power lamp, one CRT glass, the command line in a glass well, and the house
 * keycaps. On the glass: the command's reply and preview (`command-box.tsx`), then the idea cards,
 * grouped by what they need. Each card has one best pick on the primary key and up to two others as
 * chips; Clarify and Skip are always there. Ask puts word matches on every idea at once, then the
 * small model reads each in turn (`lib/inbox-bimby/store.ts`). The strip at the foot of the glass is
 * the pass. Minimize hides the dialog into the dock (`helper-dock.tsx`); the pass keeps going.
 *
 * Keys on the glass: Up/Down move between cards, 1/2/3 pick, M merge, C clarify, X skip,
 * Enter (or O) opens the focused idea's item detail. Pressing a card opens that detail too; the
 * title is the card's own door, so the same click has a keyboard path. The three keys at the top
 * right are the house icon caps: clear, minimize, close.
 * A card that is acted on folds away. Nothing changes until a key is pressed.
 */
"use client"

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { Eraser, Minus } from "lucide-react"
import "@/components/Home/Habits/helper/habit-helper.css"
import "./inbox-helper.css"
import { KeycapClose } from "@/components/keycap-close"
import { useItemDetailPopup } from "@/components/Home/use-item-detail-popup"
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

export interface HelperActions {
  onFile: (task: Task, guess: FileGuess) => void
  onMerge: (task: Task, guess: MatchGuess) => void
  onClarify: (task: Task) => void
  onSplit: (task: Task, parts: string[]) => void
  onDone: (task: Task) => void
}

type OptKind = "merge" | "file" | "split" | "done"
interface Opt {
  kind: OptKind
  /** The key's words: "File to Recipes". */
  label: string
  why?: string
  sure: number
  run: () => void
}

type Group = "Duplicates" | "Past reminders" | "Split" | "Ready to file" | "Close matches" | "Needs clarifying"
const GROUP_ORDER: Group[] = ["Duplicates", "Past reminders", "Split", "Ready to file", "Close matches", "Needs clarifying"]

/** Every way to act on one card, best first. Clarify is not here: it is always its own key. */
function optionsFor(task: Task, sug: HelperSuggestion, a: HelperActions): Opt[] {
  const merge = (m: MatchGuess): Opt => {
    const n = (m.copies?.length ?? 0) + 1
    return {
      kind: "merge",
      label: n > 1 ? `Merge all ${n + 1}` : `Merge into ${m.name}`,
      why: `${m.relation === "duplicate" ? "Same as" : "Close to"} “${m.name}”, ${m.where === "inbox" ? "in the Inbox" : "filed"}.${m.why ? ` ${m.why}` : ""}`,
      sure: m.sure,
      run: () => a.onMerge(task, m),
    }
  }
  const dups = sug.matches.filter((m) => m.relation === "duplicate").map(merge)
  const near = sug.matches.filter((m) => m.relation !== "duplicate").map(merge)
  const files = sug.files.map((f): Opt => ({ kind: "file", label: `File to ${f.name}`, why: f.why, sure: f.sure, run: () => a.onFile(task, f) }))
  const next = (sug.next ?? []).map((n): Opt | null =>
    n.kind === "split"
      ? { kind: "split", label: `Split into ${n.parts.length}`, why: n.parts.join(" · "), sure: 0.7, run: () => a.onSplit(task, n.parts) }
      : n.kind === "done"
        ? { kind: "done", label: "Done", why: n.why, sure: 0.75, run: () => a.onDone(task) }
        : null,
  ).filter((o): o is Opt => !!o)
  const done = next.filter((o) => o.kind === "done")
  const split = next.filter((o) => o.kind === "split")
  return [...dups, ...done, ...split, ...files.sort((x, y) => y.sure - x.sure), ...near]
}

function groupOf(opts: Opt[], sug: HelperSuggestion): Group {
  const top = opts[0]
  if (!top) return "Needs clarifying"
  if (top.kind === "merge") return sug.matches.some((m) => m.relation === "duplicate") ? "Duplicates" : "Close matches"
  if (top.kind === "done") return "Past reminders"
  if (top.kind === "split") return "Split"
  return "Ready to file"
}

export function InboxHelperDialog({
  open,
  onClose,
  onMinimize,
  targets,
  tasks,
  world,
  onCommand,
  ...actions
}: {
  open: boolean
  onClose: () => void
  /** Hide into the dock; the pass keeps going. */
  onMinimize: () => void
  /** The ideas to ask about: the checked ones, else every idea in view. */
  targets: Task[]
  tasks: readonly Task[]
  /** A fresh snapshot for the command line. */
  world: () => World
  /** Write a command plan; a newer plan back means the Inbox changed and nothing was written. */
  onCommand: (plan: CommandPlan) => CommandPlan | null
} & HelperActions) {
  const suggestions = useInboxHelperStore((s) => s.suggestions)
  const run = useInboxHelperStore((s) => s.run)
  const drop = useInboxHelperStore((s) => s.drop)
  const clear = useInboxHelperStore((s) => s.clear)
  const cmd = useInboxCommand(world, onCommand)
  const input = useRef<HTMLInputElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  /** The idea whose item detail is open over this console. */
  const [openItemId, setOpenItemId] = useState<string | null>(null)
  const ItemPopup = useItemDetailPopup(openItemId)

  const byId = new Set(tasks.map((t) => t.id))
  const unasked = targets.filter((t) => !suggestions[t.id])
  const askIds = (unasked.length ? unasked : targets).map((t) => t.id)
  const askCount = Math.min(askIds.length, HELPER_BATCH)
  const busy = !!run || cmd.busy

  const cards = useMemo(() => {
    const out = targets
      .filter((t) => suggestions[t.id] && byId.has(t.id))
      .map((task) => {
        const sug = suggestions[task.id]!
        const opts = optionsFor(task, sug, actions)
        return { task, sug, opts, group: groupOf(opts, sug) }
      })
    return GROUP_ORDER.flatMap((g) => out.filter((c) => c.group === g))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets, suggestions, tasks])
  const order = cards.map((c) => c.task.id)
  const focused = cards.find((c) => c.task.id === focusId) ?? cards[0]

  // A new preview or reply scrolls the glass back to the top, where it is.
  useEffect(() => {
    if (cmd.plan || cmd.reply) log.current?.scrollTo({ top: 0 })
  }, [cmd.plan, cmd.reply])

  // The item detail lives over the console; it goes with it.
  useEffect(() => {
    if (!open) setOpenItemId(null)
  }, [open])

  const move = (d: number) => {
    if (!order.length) return
    const i = Math.max(0, order.indexOf(focused?.task.id ?? order[0]!))
    const next = order[Math.min(order.length - 1, Math.max(0, i + d))]!
    setFocusId(next)
    log.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(next)}"]`)?.scrollIntoView({ block: "nearest" })
  }

  /** After acting, the next card takes focus (the acted one folds away). */
  const act = (fn: () => void) => {
    const i = order.indexOf(focused?.task.id ?? "")
    fn()
    setFocusId(order[i + 1] ?? order[i - 1] ?? null)
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement
    // A field keeps its own keys. Enter on a key inside the glass is that key's press, not the item door.
    if (el.closest("input, textarea, select, [contenteditable='true']") || e.metaKey || e.ctrlKey || e.altKey || !focused) return
    if (e.key === "Enter" && el.closest("button, a, [role='button']")) return
    const k = e.key.toLowerCase()
    const pick = (o?: Opt) => {
      if (!o) return
      e.preventDefault()
      act(o.run)
    }
    if (k === "arrowdown") (e.preventDefault(), move(1))
    else if (k === "arrowup") (e.preventDefault(), move(-1))
    else if (k === "1" || k === "2" || k === "3") pick(focused.opts[Number(k) - 1])
    else if (k === "m") pick(focused.opts.find((o) => o.kind === "merge"))
    else if (k === "c") (e.preventDefault(), actions.onClarify(focused.task))
    else if (k === "x") (e.preventDefault(), act(() => drop(focused.task.id)))
    else if (k === "enter" || k === "o") (e.preventDefault(), setOpenItemId(focused.task.id))
  }

  let lastGroup: Group | null = null

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
        <DialogContent
          className="hh-dialog ih-dialog"
          data-ui-name="Inbox Helper BIMBY"
          data-ui-docs="lib/inbox-bimby/README.md"
          hideClose
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            input.current?.focus()
          }}
        >
          <header className="hh-head">
            <span className="hh-lamp" data-busy={busy ? "1" : "0"} aria-hidden />
            <DialogTitle className="hh-plate">Inbox helper</DialogTitle>
            <DialogDescription className="hh-sub">Tell it what to do with a whole list, or ask where each idea goes. Nothing changes until you press a key.</DialogDescription>
            <span className="hh-doors ih-doors">
              <button
                type="button"
                className="hh-cap is-mod ih-icon-key"
                data-no95=""
                aria-label="Clear"
                title="Clear the cards. Nothing is written."
                disabled={!cards.length || !!run}
                onClick={clear}
              >
                <Eraser aria-hidden />
              </button>
              <button
                type="button"
                className="hh-cap is-mod ih-icon-key"
                data-no95=""
                aria-label="Minimize"
                title="Hide the helper. It keeps reading; the dock brings it back."
                onClick={onMinimize}
              >
                <Minus aria-hidden />
              </button>
              <KeycapClose
                label="Close Inbox helper"
                title="Close the helper. If it is still reading, it folds into the dock."
                onClick={onClose}
              />
            </span>
          </header>

          <div className="hh-glass" onKeyDown={onKey}>
            <div className="hh-log" ref={log} aria-live="polite" tabIndex={-1}>
              <CommandView cmd={cmd} />

              {cards.length ? (
                <section className="ih-ideas" aria-label="Suggestions">
                  <span className="ih-keys-legend">Up / Down move · 1 2 3 pick · M merge · C clarify · X skip · Enter open</span>
                  {cards.map(({ task, sug, opts, group }) => {
                    const head = group !== lastGroup ? group : null
                    lastGroup = group
                    return (
                      <div key={task.id} className="ih-card-wrap">
                        {head ? (
                          <span className="hh-who ih-group" data-group={head}>
                            <b>{head}</b>
                            <em>{cards.filter((c) => c.group === head).length}</em>
                          </span>
                        ) : null}
                        <IdeaCard
                          task={task}
                          sug={sug}
                          opts={opts}
                          group={group}
                          focused={focused?.task.id === task.id}
                          reading={run?.current === task.id}
                          onFocus={() => setFocusId(task.id)}
                          onOpen={() => setOpenItemId(task.id)}
                          onPick={(o) => act(o.run)}
                          onClarify={() => actions.onClarify(task)}
                          onSkip={() => act(() => drop(task.id))}
                        />
                      </div>
                    )
                  })}
                </section>
              ) : null}

              {!cards.length && !cmd.plan && !cmd.reply && !cmd.done && !cmd.busy ? (
                <div className="hh-empty">
                  <p className="hh-who">Try a line</p>
                  {EXAMPLES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className="hh-chip"
                      data-no95=""
                      onClick={() => {
                        cmd.setText(t)
                        input.current?.focus()
                      }}
                    >
                      {t}
                    </button>
                  ))}
                  <p className="hh-why ih-empty-note">Or press Ask to sort the ideas in scope.</p>
                </div>
              ) : null}
            </div>

            <div className="ih-status" data-ui-name="Inbox helper pass" data-busy={run ? "1" : "0"}>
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
                    {cards.length} to sort · {targets.length} in scope{targets.length > HELPER_BATCH ? ` · ${HELPER_BATCH} at a time` : ""}
                  </span>
                  <button type="button" className="hh-cap" data-no95="" disabled={!askCount} onClick={() => void runInboxHelper(askIds)}>
                    {unasked.length === 0 && cards.length ? "Ask again" : cards.length ? `Ask about ${askCount} more` : `Ask about ${askCount}`}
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
      {ItemPopup && openItemId ? <ItemPopup taskId={openItemId} open onClose={() => setOpenItemId(null)} stackAbove /> : null}
    </>
  )
}

/** Five blocks, lit to how sure the best pick is, with the number beside them. */
function SureMeter({ sure }: { sure: number }) {
  const pct = Math.round(Math.min(1, Math.max(0, sure)) * 100)
  const lit = Math.max(1, Math.round((pct / 100) * 5))
  return (
    <span className="ih-sure" title={`About ${pct}% sure`} aria-label={`About ${pct}% sure`}>
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} data-on={i < lit ? "1" : "0"} />
      ))}
      <b aria-hidden>
        {pct}
        <small>%</small>
      </b>
    </span>
  )
}

function IdeaCard({
  task,
  sug,
  opts,
  group,
  focused,
  reading,
  onFocus,
  onOpen,
  onPick,
  onClarify,
  onSkip,
}: {
  task: Task
  sug: HelperSuggestion
  opts: Opt[]
  group: Group
  focused: boolean
  reading: boolean
  onFocus: () => void
  /** Open this idea's item detail over the console. */
  onOpen: () => void
  onPick: (o: Opt) => void
  onClarify: () => void
  onSkip: () => void
}) {
  const [best, ...rest] = opts
  const alts = rest.slice(0, 2)
  const question = sug.questions[0]
  const title = itemTitle(task) || "Untitled"
  return (
    <article
      className="hh-row ih-idea"
      data-card={task.id}
      data-focus={focused ? "1" : "0"}
      data-reading={reading ? "1" : "0"}
      data-group={group}
      title="Open item detail"
      onMouseDown={onFocus}
      onClick={(e) => {
        // A key inside the card does its own job; a text selection is not a click on the card.
        if ((e.target as HTMLElement).closest("button, a, input, textarea, kbd")) return
        const sel = window.getSelection()
        if (sel && !sel.isCollapsed && sel.toString().trim()) return
        onOpen()
      }}
    >
      <div className="hh-row-body">
        <div className="ih-idea-head">
          <span className="ih-lamp" data-on={focused ? "1" : "0"} aria-hidden />
          <button
            type="button"
            className="hh-habit-name ih-title"
            data-no95=""
            aria-label={`Open ${title}`}
            title="Open item detail"
            onClick={(e) => {
              e.stopPropagation()
              onOpen()
            }}
          >
            {title}
          </button>
          {reading ? <span className="hh-label ih-reading">Model reading</span> : best ? <SureMeter sure={best.sure} /> : null}
        </div>
        {best ? (
          <div className="ih-best">
            <button type="button" className="hh-cap is-primary" data-no95="" onClick={() => onPick(best)} title={best.why}>
              <kbd>1</kbd> {best.label}
            </button>
            {best.why ? <span className="hh-why">{best.why}</span> : null}
          </div>
        ) : (
          <span className="hh-why">{question ?? "No list or item fits. Clarify it by hand."}</span>
        )}
        {alts.length ? (
          <div className="ih-more">
            {alts.map((o, i) => (
              <button key={o.label} type="button" className="hh-chip ih-alt" data-no95="" onClick={() => onPick(o)} title={o.why}>
                <kbd>{i + 2}</kbd> {o.label}
              </button>
            ))}
          </div>
        ) : null}
        {best && question ? <span className="hh-needs ih-needs">{question}</span> : null}
      </div>
      <div className="ih-idea-keys">
        <button type="button" className="hh-cap" data-no95="" onClick={onClarify} title={question ?? "Open the Clarify sheet"}>
          <kbd>C</kbd> Clarify
        </button>
        <button type="button" className="hh-cap is-mod" data-no95="" onClick={onSkip} title="Drop these suggestions">
          <kbd>X</kbd> Skip
        </button>
      </div>
    </article>
  )
}
