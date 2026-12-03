/**
 * app/lab/overcome/page.tsx — Say what you cannot start; get logged and pushed
 *
 * A standalone route, like `/lab/plan-bimby`. The panel is the same one the desk popup shows, so it sits as is
 * inside the shared lab frame (`components/Lab/LabFrame.tsx`): back key and Esc to the Agent lab.
 * See `lib/overcome-bimby/README.md`.
 */
"use client"

import { LabFrame } from "@/components/Lab/LabFrame"
import { OvercomeBimbyPanel } from "@/components/Lab/OvercomeBimby/OvercomeBimbyPanel"

export default function OvercomeLabPage() {
  return (
    <LabFrame title="Overcome BIMBY" note="Say what you cannot start. It logs the resistance, then pushes." width="narrow">
      <div className="lf-body">
        <div className="lf-sheet lf-host">
          <OvercomeBimbyPanel />
        </div>
      </div>
    </LabFrame>
  )
}
