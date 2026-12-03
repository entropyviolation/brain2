/**
 * app/lab/geniuses/page.tsx — The geniuses lab: talk back, council meetings, prompts, memory
 *
 * A standalone route, like `/lab/overcome`. The lab draws its own frame (`components/Lab/LabFrame.tsx`).
 * See `lib/geniuses/README.md`.
 */
"use client"

import { GeniusesLab } from "@/components/Lab/Geniuses/GeniusesLab"

export default function GeniusesLabPage() {
  return <GeniusesLab />
}
