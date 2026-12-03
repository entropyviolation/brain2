/**
 * Inbox mast, partition keycaps, and the chord legend.
 * The mast is a device nameplate: smoked glass band, wide wordmark, a
 * phosphor pinstripe, a vent grille, and the KEYS slide switch that shows or
 * hides the chord legend (remembered in localStorage).
 * Links sits between the keycaps and the legend so that tab keeps its place.
 */
"use client"

import { useEffect, useState } from "react"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { InboxLinks } from "@/components/inbox-links"
import type { InboxPartition } from "@/lib/inbox-batch"
import type { Task } from "@/lib/types"
import { InboxIcon } from "lucide-react"

/** Key, verb. The legend under the partition keys, set as small legends instead of one run-on line. */
const CHORDS: [string, string][] = [
  ["j/k", "move"],
  ["x", "select"],
  ["⇧-click", "range"],
  ["a", "all"],
  ["n", "select N"],
  ["s", "unsorted"],
  ["/", "slice"],
  ["↵", "clarify"],
  ["y", "file"],
  ["t", "log"],
  ["w", "walk"],
  ["l", "list"],
  ["d", "due"],
  ["m", "merge"],
  ["b", "monkey"],
  ["i", "inbox"],
  ["e", "edit"],
  ["#", "delete"],
]

const LEGEND_KEY = "brain2.inbox.chordLegend"

/** Shown unless the person switched it off. */
function useChordLegend(): [boolean, (next: boolean) => void] {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    try {
      if (window.localStorage.getItem(LEGEND_KEY) === "off") setShown(false)
    } catch {
      /* private mode: keep the default */
    }
  }, [])
  const set = (next: boolean) => {
    setShown(next)
    try {
      window.localStorage.setItem(LEGEND_KEY, next ? "on" : "off")
    } catch {
      /* not saved; the switch still works this sitting */
    }
  }
  return [shown, set]
}

const MAST: Record<InboxPartition, { word: string; model: string; blurb: string | null }> = {
  inbox: { word: "Inbox", model: "Clarify your ideas", blurb: null },
  monkey: {
    word: "Monkey brain",
    model: "Loop holding tank",
    blurb: "A dump for compulsive, repetitive thoughts. Less weight than Inbox — promote one when you actually mean to revisit it.",
  },
  links: { word: "Links", model: "Sent to BIM", blurb: "Links sent to BIM, with the note that came after each one." },
}

export function InboxChrome({
  partition,
  showPartition,
  revisitTasks,
  monkeyTasks,
  linkTasks,
}: {
  partition: InboxPartition
  showPartition: (next: InboxPartition) => void
  revisitTasks: Task[]
  monkeyTasks: Task[]
  linkTasks: Task[]
}) {
  const [legendShown, setLegendShown] = useChordLegend()
  const mast = MAST[partition]
  return (
    <>
    <DialogHeader className="inbox-mast" data-partition={partition}>
      <div className="inbox-mast-band">
        <span className="inbox-mast-badge" aria-hidden="true">
          <InboxIcon />
        </span>
        <DialogTitle className="inbox-mast-title" aria-label={partition === "inbox" ? "Inbox — Clarify Your Ideas" : mast.word}>
          <span className="inbox-mast-word">{mast.word}</span>
          <span className="inbox-mast-model">{mast.model}</span>
        </DialogTitle>
        <span className="inbox-mast-grille" aria-hidden="true" />
        {partition === "links" ? null : (
          <button
            type="button"
            role="switch"
            aria-checked={legendShown}
            aria-label="Show key legend"
            title={legendShown ? "Hide the key legend" : "Show the key legend"}
            className="inbox-mast-switch"
            onClick={() => setLegendShown(!legendShown)}
          >
            <span className="inbox-mast-switch-legend">Keys</span>
            <span className="inbox-mast-switch-slot">
              <span className="inbox-mast-switch-nub" />
            </span>
          </button>
        )}
      </div>
      <DialogDescription className={mast.blurb ? "inbox-mast-blurb" : "sr-only"}>
        {mast.blurb ?? "The pile you mean to revisit."}
      </DialogDescription>
    </DialogHeader>

    <div className="inbox-partitions b2-keycap-tab" role="tablist" aria-label="Inbox partitions">
      <button
        type="button"
        role="tab"
        aria-selected={partition === "inbox"}
        className="inbox-partition"
        onClick={() => showPartition("inbox")}
      >
        <span className="inbox-power-lamp" aria-hidden="true" />
        <span className="inbox-partition-label">Inbox</span>
        <i className="inbox-crt-count" data-heavy={revisitTasks.length >= 10 ? "true" : undefined}>{revisitTasks.length}</i>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={partition === "monkey"}
        className="inbox-partition inbox-partition-monkey"
        onClick={() => showPartition("monkey")}
      >
        <span className="inbox-power-lamp" aria-hidden="true" />
        <span className="inbox-partition-label">Monkey brain</span>
        <i className="inbox-crt-count" data-heavy={monkeyTasks.length >= 10 ? "true" : undefined}>{monkeyTasks.length}</i>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={partition === "links"}
        className="inbox-partition inbox-partition-links"
        onClick={() => showPartition("links")}
      >
        <span className="inbox-power-lamp" aria-hidden="true" />
        <span className="inbox-partition-label">Links</span>
        <i className="inbox-crt-count" data-heavy={linkTasks.length >= 10 ? "true" : undefined}>{linkTasks.length}</i>
      </button>
    </div>
    {partition === "links" ? <InboxLinks links={linkTasks} /> : null}
    <p className="inbox-chord-manual" hidden={partition === "links" || !legendShown}>
      {CHORDS.map(([key, verb]) => (
        <span key={key} className="inbox-chord">
          <kbd>{key}</kbd>
          {verb}
        </span>
      ))}
    </p>
    </>
  )
}
