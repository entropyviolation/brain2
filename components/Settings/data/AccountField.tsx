/**
 * components/Settings/data/AccountField.tsx — Your Brain2 account on this device
 *
 * Settings → Data → **Account**. Shows who is logged in (username, email),
 * which hub, and whether this is user 1 (the vault from before accounts).
 * **Sign out** forgets this device's session and shows the login screen; the
 * vault stays on the device for the next log in. Another person uses their
 * own account: sign out, then log in as them (`lib/auth.ts`).
 */
"use client"

import { useState } from "react"
import { LogOut, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { defaultHubUrl, logOut, readAccount } from "@/lib/auth"
import { isOwnerUser } from "@/lib/user-scope"

export function AccountField() {
  const [account] = useState(() => readAccount())
  const [hub] = useState(() => defaultHubUrl())
  const [busy, setBusy] = useState(false)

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
        Everything you keep in Brain2 belongs to this account and syncs only to your other logged-in devices. To pair
        your iPhone, open the Brain2 app on it and log in with the same email or username. Someone else uses their own
        account: sign out here, then they log in.
      </p>
      {account && !isOwnerUser(account.id) ? (
        <p className="text-xs text-muted-foreground">
          Sources that read user 1&apos;s Mac or iPhone (texts, contacts, Chrome history, Notes, Screen Time, Instagram)
          are not part of this account.
        </p>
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
