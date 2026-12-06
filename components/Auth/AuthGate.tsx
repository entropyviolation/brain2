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
 * An account that has not agreed to the current Terms and Conditions sees
 * `TermsGate` instead of the app: at once from this device's copy of the
 * account, and again when the background check brings a fresher copy.
 *
 * `NEXT_PUBLIC_BRAIN2_SKIP_LOGIN=1` turns the gate off for automated tests.
 *
 * Public pages (`PUBLIC_PAGES`) skip the gate: `/get` is the download page a
 * friend opens before they have an account. It reads no vault.
 */
"use client"

import { useEffect, useState, type ReactNode } from "react"
import { checkSession, forgetSession, needsTerms, readSession } from "@/lib/auth"
import { LoginScreen } from "@/components/Auth/LoginScreen"
import { TermsGate } from "@/components/Auth/TermsGate"

const SKIP = process.env.NEXT_PUBLIC_BRAIN2_SKIP_LOGIN === "1"

/** Pages anyone may open with no session. */
export const PUBLIC_PAGES = ["/get"]

export function isPublicPage(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/"
  return PUBLIC_PAGES.some((pub) => p === pub || p.startsWith(`${pub}/`))
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"boot" | "in" | "out" | "terms">(SKIP ? "in" : "boot")

  useEffect(() => {
    if (SKIP) return
    if (isPublicPage(window.location.pathname)) {
      setState("in")
      return
    }
    if (!readSession()) {
      setState("out")
      return
    }
    setState(needsTerms() ? "terms" : "in")
    let live = true
    void checkSession().then((ok) => {
      if (!live) return
      if (ok === false) {
        forgetSession()
        setState("out")
        return
      }
      if (ok) setState(needsTerms() ? "terms" : "in")
    })
    return () => {
      live = false
    }
  }, [])

  if (state === "out") return <LoginScreen />
  if (state === "terms") return <TermsGate onAgreed={() => setState("in")} />
  return <>{children}</>
}
