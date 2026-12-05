"use client"

/**
 * components/AppHealth/AppHealthHost.tsx — Starts `lib/app-health.ts` once the user is signed in.
 * Renders nothing. Mounted inside `AuthGate` in `app/layout.tsx`, so a signed-out screen sends nothing.
 */
import { useEffect } from "react"
import { installAppHealth } from "@/lib/app-health"

export function AppHealthHost() {
  useEffect(() => {
    installAppHealth()
  }, [])
  return null
}
