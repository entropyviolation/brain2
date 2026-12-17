/**
 * app/lab/thought-see/page.tsx — Thought map and thought weather
 *
 * The lab draws its own frame (`components/Lab/LabFrame.tsx`). Engine: `lib/thought-see/`.
 */
"use client"

import { ThoughtSeeLab } from "@/components/Lab/ThoughtSee/ThoughtSeeLab"

export default function ThoughtSeePage() {
  return <ThoughtSeeLab />
}
