/**
 * app/bim-chat-test/page.tsx — BIM chat test: every line you sent, the reply then, and reruns stacked under it
 *
 * Sealed: reruns run in a copy of the vault and nothing here changes Brain2. See `components/BimChatTest/README.md`.
 */
"use client"

import { BimChatTest } from "@/components/BimChatTest/BimChatTest"

export default function BimChatTestPage() {
  return <BimChatTest />
}
