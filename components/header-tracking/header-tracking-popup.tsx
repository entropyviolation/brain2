/**
 * Now popup body. The Papyrus clamshell (Current moment) is the top, and its
 * LCD folder tabs switch Tracking and Plan under it.
 * The Home → Tracking desk is a different screen.
 */
"use client"

import { lazy, Suspense, useState } from "react"
import { MachineLoading } from "@/components/machine-loading"
import { NowClamshell } from "@/components/header-tracking/papyrus/now-clamshell"
import "./header-tracking.css"

const TrackingPane = lazy(() =>
  import("@/components/header-tracking/panes/tracking-pane").then((mod) => ({ default: mod.TrackingPane })),
)
const PlanPane = lazy(() =>
  import("@/components/header-tracking/panes/plan-pane").then((mod) => ({ default: mod.PlanPane })),
)

export function HeaderTrackingPopup({
  pane: paneProp,
  onPane,
}: {
  pane?: "tracking" | "plan"
  onPane?: (pane: "tracking" | "plan") => void
} = {}) {
  const [inner, setInner] = useState<"tracking" | "plan">("tracking")
  const pane = paneProp ?? inner

  function choose(next: "tracking" | "plan") {
    setInner(next)
    onPane?.(next)
  }

  return (
    <div className="htk-body" data-ui-name="Now" data-ui-docs="components/header-tracking/README.md">
      <NowClamshell pane={pane} onPane={choose} />
      <div className="htk-scroll" id="htk-panel" role="tabpanel" aria-labelledby={`htk-tab-${pane}`}>
        <Suspense fallback={<MachineLoading />}>
          {pane === "tracking" ? <TrackingPane /> : <PlanPane onOpenTracking={() => choose("tracking")} />}
        </Suspense>
      </div>
    </div>
  )
}
