/**
 * lib/first-run.ts — A new account's first minute
 *
 * A friend who just made an account sees an empty vault. The goal is a first
 * captured item inside two minutes, so a brand-new account (not a login, not
 * the one that kept this Mac's existing data) opens on the Demo profile:
 * the stock fiction in `lib/demo-vault.ts`, the same data `testpilot` has.
 * `lib/auth.ts` leaves a one-shot marker in the new account's own scope. The
 * host (`components/Auth/FirstRunHost.tsx`) reads it once, flips to Demo, and
 * shows a strip with a capture box, **Start fresh** (Live, empty) and
 * **Reset to demo**. Nothing here writes Live data.
 */

/** Set once by sign up in the new account's scope; read and cleared at first open. */
export const FIRST_RUN_KEY = "brain2-first-run"
/** Set when the person hides the Demo strip. Scoped, so it is per account. */
export const DEMO_STRIP_HIDDEN_KEY = "brain2-demo-strip-hidden"

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">

/** True once, then the marker is gone. */
export function consumeFirstRun(store: Store): boolean {
  try {
    if (store.getItem(FIRST_RUN_KEY) !== "1") return false
    store.removeItem(FIRST_RUN_KEY)
    return true
  } catch {
    return false
  }
}

export function demoStripHidden(store: Store): boolean {
  try {
    return store.getItem(DEMO_STRIP_HIDDEN_KEY) === "1"
  } catch {
    return false
  }
}

export function hideDemoStrip(store: Store): void {
  try {
    store.setItem(DEMO_STRIP_HIDDEN_KEY, "1")
  } catch {
    /* best effort */
  }
}

/** Whether sign up should leave the marker: a new, non-owner account that kept no existing data. */
export function startsFirstRun(opts: { owner: boolean; keepExisting?: boolean; legacyScope?: boolean }): boolean {
  return !opts.owner && opts.keepExisting !== true && opts.legacyScope !== true
}
