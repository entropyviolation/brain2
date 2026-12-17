/**
 * app/lab/rule-ladder/page.tsx — Tonight's ladder moves
 *
 * The lab draws its own frame (`components/Lab/LabFrame.tsx`). The night's file is `data/rule-ladder/view.json`.
 */
"use client"

import { RuleLadderLab } from "@/components/Lab/RuleLadder/RuleLadderLab"

export default function RuleLadderPage() {
  return <RuleLadderLab />
}
