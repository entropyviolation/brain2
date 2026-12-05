/**
 * app/bim-chat-test/layout.tsx — The BIM chat test page's own shell
 *
 * Its own route, linked from nowhere in the app. Loads DM Mono for the keys and stamps; the lines themselves read
 * in Karla, which the root layout already sets. It loads neither pixel face (2026-12-04): this is a reading and
 * testing screen. See `components/BimChatTest/README.md`.
 */
import type React from "react"
import type { Metadata } from "next"
import { dmMonoFace } from "@/lib/fonts/dm-mono"

export const metadata: Metadata = { title: "BIM chat test" }

export default function BimChatTestLayout({ children }: { children: React.ReactNode }) {
  return <div className={dmMonoFace}>{children}</div>
}
