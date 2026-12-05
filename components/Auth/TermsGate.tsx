/**
 * components/Auth/TermsGate.tsx — Agree to the terms, or sign out
 *
 * Shown by `AuthGate` instead of the app when the logged-in account has not
 * agreed to the current Terms and Conditions (`needsTerms` in `lib/auth.ts`):
 * an account made before the terms, or one that agreed to an older version.
 * It appears on the next log in and on the next app open of a device that is
 * already logged in. User 1 is the admin and never sees it.
 *
 * **I agree** calls `acceptTerms`, which turns sharing with the hub's admin
 * on for good. **Sign out** leaves without agreeing. Nothing else opens until
 * one of the two. Same plate and ocean as `LoginScreen`.
 */
"use client"

import { useState } from "react"
import { Keycap, Nameplate } from "@/components/chrome"
import { acceptTerms, logOut, readAccount } from "@/lib/auth"
import { TERMS_VERSION } from "@/lib/terms.mjs"
import { TermsText } from "@/components/Auth/TermsText"
import { OceanLobby } from "@/components/Auth/ocean-lobby"
import "./login-card.css"

export function TermsGate({ onAgreed }: { onAgreed: () => void }) {
  const [account] = useState(() => readAccount())
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const older = Boolean(account?.termsVersion)

  async function submit() {
    if (!agree) return setError("Tick the box to agree, or sign out.")
    setBusy(true)
    setError("")
    const r = await acceptTerms(TERMS_VERSION)
    setBusy(false)
    if (!r.ok) return setError(r.error ?? "That did not save.")
    onAgreed()
  }

  return (
    <div className="fixed inset-0 z-[1000]" data-testid="terms-gate">
      <OceanLobby />
      <div className="login-stage">
        <div className="login-plate pointer-events-auto" role="dialog" aria-label="Agree to the Terms and Conditions">
          <div className="login-head">
            <Nameplate as="h1" face="smooth" lamp="on">BRAIN2</Nameplate>
          </div>
          <p className="login-note">
            {older ? "The Terms and Conditions changed" : "This hub now has Terms and Conditions"}
            {account ? `, ${account.username}` : ""}. To keep using your account, read and agree to them.
          </p>
          <div className="login-who">
            <p className="login-hint">
              <strong>Agreeing means your account shares its data with this hub&apos;s admin from now on.</strong> A
              copy of your lists, items, BIM chats, vault and any phone texts goes to the admin&apos;s machine about
              every five minutes. You cannot turn this off later. To stop, ask the admin to remove your account.
            </p>
            <TermsText className="login-terms" />
            <label className="login-choice">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>I have read and agree to the Terms and Conditions.</span>
            </label>
          </div>
          {error ? (
            <p role="alert" className="login-alert">
              {error}
            </p>
          ) : null}
          <Keycap type="button" className="login-go" disabled={busy} onClick={() => void submit()}>
            {busy ? "One moment" : "I agree"}
          </Keycap>
          <Keycap type="button" plastic="mod" disabled={busy} onClick={() => void logOut()}>
            Sign out
          </Keycap>
        </div>
      </div>
    </div>
  )
}
