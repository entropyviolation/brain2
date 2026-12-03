/**
 * app/lab/plan-bimby/page.tsx — Say a short-term plan, confirm it, play it through
 *
 * A standalone route, like `/lab/lists-helper`. The panel is the same one the dialog and the phone show, so it sits
 * as is inside the shared lab frame (`components/Lab/LabFrame.tsx`): back key and Esc to the Agent lab.
 * See `lib/plan-bimby/README.md`.
 */
"use client"

import { LabFrame } from "@/components/Lab/LabFrame"
import { PlanBimbyPanel } from "@/components/Lab/PlanBimby/PlanBimbyPanel"

export default function PlanBimbyLabPage() {
  return (
    <LabFrame title="Plan BIMBY" note="Say a short-term plan, confirm it, and play it through." width="narrow">
      <div className="lf-body">
        <div className="lf-sheet lf-host">
          <PlanBimbyPanel />
        </div>
      </div>
    </LabFrame>
  )
}
