/**
 * hooks/use-shopping-cart-inbox.ts — Take store carts the Chrome extension sent.
 *
 * Mounted once from `app/page.tsx`. Polls `/api/shopping-cart` every minute and
 * files each cart as its "{Store} cart" list (`lib/shopping-cart/inbox.ts`).
 * Quiet when the route is not there (phone, static export).
 */
"use client"

import { useEffect } from "react"
import { ingestShoppingCartInbox } from "@/lib/shopping-cart/inbox"

const POLL_MS = 60 * 1000

export function useShoppingCartInbox(): void {
  useEffect(() => {
    let cancelled = false
    let pulling = false
    const pull = () => {
      if (cancelled || pulling) return
      pulling = true
      void ingestShoppingCartInbox().finally(() => {
        pulling = false
      })
    }
    pull()
    const timer = window.setInterval(pull, POLL_MS)
    window.addEventListener("focus", pull)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener("focus", pull)
    }
  }, [])
}
