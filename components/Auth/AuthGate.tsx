/**
 * components/Auth/AuthGate.tsx — No session, no app
 *
 * Wraps every page (`app/layout.tsx`). A device with no session sees
 * `LoginScreen` instead of the app. A device with one sees the app at once
 * (offline first) and asks the hub in the background whether the session
 * still holds; a 401 forgets it and shows the login screen. A hub that is out
 * of reach changes nothing.
 *
 * The first render is the app, to match the static HTML; the check runs
 * after mount. The hub refuses every call from a device without a session,
 * so nothing loads or saves during that first tick (`scripts/auth-api.mjs`).
 *
 * `NEXT_PUBLIC_BRAIN2_SKIP_LOGIN=1` turns the gate off for automated tests.
 */
"use client"

import { useEffect, useState, type ReactNode } from "react"
import { checkSession, forgetSession, readSession } from "@/lib/auth"
import { LoginScreen } from "@/components/Auth/LoginScreen"

const SKIP = process.env.NEXT_PUBLIC_BRAIN2_SKIP_LOGIN === "1"

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"boot" | "in" | "out">(SKIP ? "in" : "boot")

  useEffect(() => {
    if (SKIP) return
    if (!readSession()) {
      setState("out")
      return
    }
    setState("in")
    let live = true
    void checkSession().then((ok) => {
      if (!live || ok !== false) return
      forgetSession()
      setState("out")
    })
    return () => {
      live = false
    }
  }, [])

  if (state === "out") return <LoginScreen />
  return <>{children}</>
}
