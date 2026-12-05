/**
 * components/inbox/helper/helper-dock.tsx — The minimized Inbox helper
 *
 * A small console key in the lower right while the helper is minimized: the power lamp, the
 * nameplate, and what it is doing ("Reading 7 of 25", "12 to sort", "Preview ready"). The pass and
 * the command keep going in `lib/inbox-bimby/store.ts`. Pressing the key opens the helper again,
 * where it was. Mounted by `inbox-view.tsx`, which is always mounted behind the header key, so the
 * dock stays when the Inbox itself is closed. It portals to `body`: the Inbox lives inside the
 * header's stacking context (z-40), so a dock left there would sit under the Inbox dialog's own
 * overlay and could not be pressed while the Inbox was open.
 */
"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import "@/components/Home/Habits/helper/habit-helper.css"
import "./inbox-helper.css"
import { useInboxHelperStore } from "@/lib/inbox-bimby/store"

export function InboxHelperDock({ toSort }: { toSort: number }) {
  const minimized = useInboxHelperStore((s) => s.minimized)
  const run = useInboxHelperStore((s) => s.run)
  const command = useInboxHelperStore((s) => s.command)
  const reopen = useInboxHelperStore((s) => s.reopen)
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => setHost(document.body), [])
  if (!minimized || !host) return null
  const busy = !!run || command.busy
  const status = run
    ? run.model
      ? `Reading ${Math.min(run.done + 1, run.total)} of ${run.total}`
      : "Word matches"
    : command.busy
      ? "Reading your line"
      : command.plan
        ? "Preview ready"
        : toSort
          ? `${toSort} to sort`
          : "Ready"
  return createPortal(
    <button type="button" className="ih-dock" data-no95="" data-ui-name="Inbox helper dock" onClick={reopen} title="Open the Inbox helper">
      <span className="hh-lamp" data-busy={busy ? "1" : "0"} aria-hidden />
      <span className="ih-dock-plate">Inbox helper</span>
      <span className="ih-dock-status">{status}</span>
      {run ? (
        <span className="ih-dock-gauge" aria-hidden>
          <i style={{ width: `${Math.round((run.done / Math.max(1, run.total)) * 100)}%` }} />
        </span>
      ) : null}
    </button>,
    host,
  )
}
