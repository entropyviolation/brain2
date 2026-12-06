/**
 * components/Settings/data/AccountField.tsx — Your Brain2 account on this device
 *
 * Settings → Data → **Account**. Shows who is logged in (username, email),
 * which hub, and whether this is user 1 (the vault from before accounts).
 * **Sign out** forgets this device's session and shows the login screen; the
 * vault stays on the device for the next log in. Another person uses their
 * own account: sign out, then log in as them (`lib/auth.ts`).
 *
 * Sharing with the hub's admin: an account that agreed to the Terms and
 * Conditions (`lib/terms.mjs`) sees that it shares, when it agreed, and the
 * terms; there is no off switch. An account from before the terms keeps its
 * old opt-in box, and is asked to agree to the terms. User 1 is the admin, is
 * always on its own ledger, and sees one line saying so.
 */
"use client"

import { useState } from "react"
import { LogOut, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { acceptTerms, defaultHubUrl, logOut, readAccount, setLedgerSync } from "@/lib/auth"
import { TERMS_VERSION } from "@/lib/terms.mjs"
import { TermsText } from "@/components/Auth/TermsText"
import { isOwnerUser } from "@/lib/user-scope"

export function AccountField() {
  const [account, setAccount] = useState(() => readAccount())
  const [hub] = useState(() => defaultHubUrl())
  const [busy, setBusy] = useState(false)
  const [share, setShare] = useState(() => account?.ledgerSync === true)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareError, setShareError] = useState("")

  async function toggleShare(next: boolean) {
    setShareBusy(true)
    setShareError("")
    const prev = share
    setShare(next)
    const r = await setLedgerSync(next)
    setShareBusy(false)
    if (!r.ok) {
      setShare(prev)
      setShareError(r.error ?? "That did not save.")
    }
  }

  async function agreeToTerms() {
    setShareBusy(true)
    setShareError("")
    const r = await acceptTerms(TERMS_VERSION)
    setShareBusy(false)
    if (!r.ok) return setShareError(r.error ?? "That did not save.")
    setShare(true)
    setAccount(readAccount())
  }

  const owner = account ? isOwnerUser(account.id) : false
  const agreed = account?.termsVersion === TERMS_VERSION
  const oldTerms = Boolean(account?.termsVersion) && !agreed

  return (
    <div className="space-y-3 rounded-lg border p-4" data-testid="account-field">
      <div className="flex items-center gap-2">
        <UserRound className="h-4 w-4" />
        <h3 className="font-semibold">Account</h3>
      </div>
      {account ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Username</dt>
          <dd>{account.username}</dd>
          <dt className="text-muted-foreground">Email</dt>
          <dd>{account.email}</dd>
          <dt className="text-muted-foreground">Hub</dt>
          <dd className="break-all">{hub}</dd>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">Not logged in on this device.</p>
      )}
      <p className="text-sm text-muted-foreground">
        Everything you keep in Brain2 belongs to this account and syncs to your other logged-in devices. To pair
        your iPhone, open the Brain2 app on it and log in with the same email or username. Someone else uses their own
        account: sign out here, then they log in.
      </p>
      {account && !owner ? (
        <p className="text-xs text-muted-foreground">
          Sources that read user 1&apos;s Mac or iPhone (texts, contacts, Chrome history, Notes, Screen Time, Instagram)
          are not part of this account.
        </p>
      ) : null}
      {account && owner ? (
        <p className="text-xs text-muted-foreground" data-testid="account-sharing">
          This is the hub&apos;s admin account. It is on the admin ledger with every other account, from the start.
        </p>
      ) : null}
      {account && !owner && agreed ? (
        <div className="space-y-2 rounded-md border p-3 text-sm" data-testid="account-sharing">
          <p>
            This account shares its data with this hub&apos;s admin, as the Terms and Conditions you agreed to
            {account.termsAcceptedAt ? ` on ${account.termsAcceptedAt.slice(0, 10)}` : ""} say. A copy of your lists,
            items, BIM chats, vault and any phone texts goes to the admin&apos;s machine about every five minutes. To
            stop, ask the admin to remove your account.
          </p>
          <details>
            <summary className="cursor-pointer text-xs">Read the terms</summary>
            <TermsText className="mt-2 space-y-1 text-xs" />
          </details>
        </div>
      ) : null}
      {account && !owner && !agreed ? (
        <div className="space-y-2 rounded-md border p-3 text-sm" data-testid="account-sharing">
          <p className="font-semibold">{oldTerms ? "The Terms and Conditions changed." : "This hub now has Terms and Conditions."}</p>
          <p>
            Agreeing means this account shares its data with the hub&apos;s admin from now on, and you cannot turn
            sharing off again. To stop later, you would ask the admin to remove your account.
          </p>
          <details>
            <summary className="cursor-pointer text-xs">Read the terms</summary>
            <TermsText className="mt-2 space-y-1 text-xs" />
          </details>
          <Button type="button" variant="outline" disabled={shareBusy} onClick={() => void agreeToTerms()}>
            I agree to the Terms and Conditions
          </Button>
          {oldTerms ? null : (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={share}
                disabled={shareBusy}
                onChange={(e) => void toggleShare(e.target.checked)}
              />
              <span>
                Until then, the choice you made at sign up holds. Share my data with this hub&apos;s admin ledger: while
                on, a copy is sent about every five minutes. Off leaves everything on your own devices.
              </span>
            </label>
          )}
          {shareError ? <p role="alert" className="text-xs text-destructive">{shareError}</p> : null}
        </div>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="gap-2"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void logOut()
        }}
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </Button>
    </div>
  )
}
