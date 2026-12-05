/**
 * app/bim-chat-test/layout.tsx — The BIM chat test page's own shell
 *
 * Its own route, linked from nowhere in the app. Loads the BIM chat faces (DotGothic16, Silkscreen) and DM Mono for
 * the keys. See `components/BimChatTest/README.md`.
 */
import type React from "react"
import type { Metadata } from "next"
import { dashSegmentFaces } from "@/lib/fonts/dash-segment-faces"
import { dmMonoFace } from "@/lib/fonts/dm-mono"

export const metadata: Metadata = { title: "BIM chat test" }

export default function BimChatTestLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${dashSegmentFaces} ${dmMonoFace}`}>{children}</div>
}
