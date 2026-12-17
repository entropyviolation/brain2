/**
 * app/lab/self-image/page.tsx — The Self-image by Me and face, and one day's Stream
 *
 * A standalone route, like `/lab/overcome`, inside the shared lab frame. See `lib/modas/self-image/README.md` and
 * `lib/stream/README.md`.
 */
"use client"

import { LabFrame } from "@/components/Lab/LabFrame"
import { SelfImagePanel } from "@/components/Lab/SelfImage/SelfImagePanel"

export default function SelfImageLabPage() {
  return (
    <LabFrame title="Self-image" note="What Brain2 holds about you, the record it stands on, and the reads that write it.">
      <SelfImagePanel />
    </LabFrame>
  )
}
