/**
 * components/Lab/LabHotkeys.tsx — App shortcuts inside the Agent lab
 *
 * Lab pages are their own routes with no pin bar, so the header keys are not mounted. This puts back the two
 * popups with no keycaps: ⌘J BIM Chat (`BimKey hidden`) and ⌘⇧A Quick Add (`useQuickCaptureHotkey`). They open
 * over the lab page; their Esc closes the popup only, since every lab Esc checks for an open dialog first.
 */
"use client"

import { BimKey } from "@/components/Bim/bim-key"
import { QuickAddKey } from "@/components/header-doors"
import { useQuickCaptureHotkey } from "@/hooks/useQuickCaptureHotkey"

export function LabHotkeys() {
  const capture = useQuickCaptureHotkey()
  return (
    <>
      <BimKey hidden />
      <QuickAddKey hideTrigger open={capture.open} onOpenChange={capture.setOpen} seed={capture.seed} />
    </>
  )
}
